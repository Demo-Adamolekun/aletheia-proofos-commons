// HTTP server built on node:http. Responsibilities: security headers, request IDs, body limits,
// JSON parsing, session authentication, CSRF checks, permission checks, error mapping, static files.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readFileSync, statSync } from "node:fs";
import { extname, join, normalize, resolve, sep } from "node:path";
import { timingSafeEqual } from "node:crypto";
import type { AppContext } from "../context.js";
import { hasPermission, type Permission } from "../auth/permissions.js";
import { resolveSessionAsync, type SessionUser } from "../auth/users.js";
import { securityLogAsync } from "../auth/security-log.js";
import { AppError, newId } from "../util.js";
import { canonicalRedirectTarget } from "./canonical-host.js";
import type { RequestContext, Router } from "./router.js";

export const SESSION_COOKIE = "aletheia_session";

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join("; ");

function securityHeaders(res: ServerResponse, secure: boolean): void {
  res.setHeader("Content-Security-Policy", CSP);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  if (secure) res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(value);
    } catch {
      // A malformed %-escape: ignore this cookie rather than fail the request.
    }
  }
  return out;
}

export function sessionCookie(token: string, maxAgeSeconds: number, secure: boolean): string {
  return [`${SESSION_COOKIE}=${encodeURIComponent(token)}`, "Path=/", "HttpOnly", "SameSite=Strict", `Max-Age=${maxAgeSeconds}`, ...(secure ? ["Secure"] : [])].join("; ");
}

export function clearSessionCookie(secure: boolean): string {
  return [`${SESSION_COOKIE}=`, "Path=/", "HttpOnly", "SameSite=Strict", "Max-Age=0", ...(secure ? ["Secure"] : [])].join("; ");
}

function sendJson(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  const data = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers });
  res.end(data);
}

async function readBody(req: IncomingMessage, limit: number): Promise<string> {
  const declared = Number(req.headers["content-length"] ?? "0");
  if (declared > limit) throw new AppError(413, "BODY_TOO_LARGE", `Request body exceeds ${limit} bytes.`);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = chunk as Buffer;
    size += buf.length;
    if (size > limit) throw new AppError(413, "BODY_TOO_LARGE", `Request body exceeds ${limit} bytes.`);
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
  ".py": "text/x-python; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};

function serveStatic(webRoot: string, pathname: string, res: ServerResponse): boolean {
  const root = resolve(webRoot);
  let rel: string;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    throw new AppError(400, "INVALID_PATH", "The path is not valid.");
  }
  if (rel === "/" || !extname(rel)) rel = "/index.html"; // client-side routes fall back to the app shell
  const full = normalize(join(root, rel));
  if (full !== root && !full.startsWith(root + sep)) return false;
  let stat;
  try {
    stat = statSync(full);
  } catch {
    return false;
  }
  if (!stat.isFile()) return false;
  const type = MIME[extname(full)] ?? "application/octet-stream";
  const headers: Record<string, string> = { "Content-Type": type, "Cache-Control": rel === "/index.html" ? "no-store" : "public, max-age=300" };
  if (rel.startsWith("/downloads/")) headers["Content-Disposition"] = `attachment; filename="${rel.split("/").pop()}"`;
  res.writeHead(200, headers);
  res.end(readFileSync(full));
  return true;
}

export function createHttpServer(app: AppContext, router: Router, webRoot: string | null): Server {
  return createServer((req, res) => {
    void handle(app, router, webRoot, req, res);
  });
}

async function handle(app: AppContext, router: Router, webRoot: string | null, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const requestId = newId("req");
  const started = Date.now();
  const forwarded = app.config.trustProxy ? String(req.headers["x-forwarded-for"] ?? "").split(",")[0]?.trim() : "";
  const ip = forwarded || req.socket.remoteAddress || "unknown";
  securityHeaders(res, app.config.cookieSecure);
  res.setHeader("X-Request-Id", requestId);
  let status = 500;
  let userId: string | null = null;
  let routeTemplate = "unmatched";
  let method = "GET";
  try {
    const url = new URL(req.url ?? "/", "http://localhost");
    method = (req.method ?? "GET").toUpperCase();

    // Canonical-host redirect, before static files and routes: a
    // request on the original Replit deployment hostname is answered
    // with a permanent redirect to the same path and query on the
    // canonical custom domain (see canonical-host.ts). Every other
    // host is served normally.
    const redirectTarget = canonicalRedirectTarget(req.headers.host, req.url ?? "/");
    if (redirectTarget) {
      status = 301;
      routeTemplate = "canonical-redirect";
      res.writeHead(301, { Location: redirectTarget });
      res.end();
      return;
    }

    if (!url.pathname.startsWith("/api/")) {
      if ((method === "GET" || method === "HEAD") && webRoot && serveStatic(webRoot, url.pathname, res)) {
        status = 200;
        routeTemplate = "static";
        return;
      }
      throw new AppError(404, "NOT_FOUND", "Not found.");
    }

    const matched = router.match(method, url.pathname);
    if (!matched) throw new AppError(404, "NOT_FOUND", "No such endpoint.");
    if ("allowed" in matched) throw new AppError(405, "METHOD_NOT_ALLOWED", `Use ${matched.allowed.join(" or ")}.`);
    const { route, params } = matched;
    routeTemplate = route.path;

    let user: SessionUser | null = null;
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (token) user = await resolveSessionAsync(app, token);
    userId = user?.id ?? null;

    if (route.access !== "public") {
      if (!user) throw new AppError(401, "AUTHENTICATION_REQUIRED", "Sign in to continue.");
      if (method !== "GET") {
        const csrf = req.headers["x-csrf-token"];
        if (typeof csrf !== "string" || !safeEqual(csrf, user.csrfToken)) {
          await securityLogAsync(app, "csrf.rejected", user.id, ip, { path: url.pathname });
          throw new AppError(403, "CSRF_TOKEN_INVALID", "The request is missing a valid CSRF token. Reload the page.");
        }
      }
      if (user.passwordChangeRequired && !route.allowedBeforePasswordChange) {
        throw new AppError(403, "PASSWORD_CHANGE_REQUIRED", "Choose your own password before continuing. The current one was set by someone else.");
      }
      if (user.mfaEnrolmentRequired && !route.allowedBeforeMfaEnrolment) {
        // PRV-1: an MFA-required account (pilot-provisioned reviewer) with no
        // second factor enrolled can reach only the enrolment routes. The
        // flag is recomputed at session resolution, so enrolling a factor
        // lifts this on the very next request.
        await securityLogAsync(app, "mfa_enrolment.blocked", user.id, ip, { path: url.pathname, method });
        throw new AppError(403, "MFA_ENROLMENT_REQUIRED", "Your account requires a second factor. Enrol an authenticator app or a passkey before continuing.");
      }
      if (route.access !== "session" && !hasPermission(user.roles, route.access as Permission)) {
        await securityLogAsync(app, "permission.denied", user.id, ip, { path: url.pathname, method, permission: route.access });
        throw new AppError(403, "FORBIDDEN", "Your role does not permit this action.");
      }
    }

    let body: unknown = undefined;
    if (method !== "GET" && method !== "HEAD") {
      const text = await readBody(req, route.bodyLimit ?? 64 * 1024);
      if (text.length > 0) {
        const type = String(req.headers["content-type"] ?? "");
        if (!type.toLowerCase().startsWith("application/json")) throw new AppError(415, "UNSUPPORTED_MEDIA_TYPE", "Send JSON with Content-Type: application/json.");
        try {
          body = JSON.parse(text);
        } catch {
          throw new AppError(400, "INVALID_JSON", "The request body is not valid JSON.");
        }
      }
    }

    const ctx: RequestContext = { app, req, res, url, params, body, user, requestId, ip };
    const result = route.access === "public" && route.publicHandler ? await route.publicHandler(ctx) : await route.handler(ctx as RequestContext & { user: SessionUser });
    status = result.status ?? 200;
    if (result.raw) {
      const headers: Record<string, string> = { "Content-Type": result.raw.contentType, "Cache-Control": "no-store", ...(result.headers ?? {}) };
      if (result.raw.filename) headers["Content-Disposition"] = `attachment; filename="${result.raw.filename.replace(/[^A-Za-z0-9._-]/g, "_")}"`;
      res.writeHead(status, headers);
      res.end(result.raw.data);
    } else {
      sendJson(res, status, result.body ?? {}, result.headers);
    }
  } catch (error) {
    if (error instanceof AppError) {
      status = error.status;
      if (error.code === "AUTHORIZATION_ASSERTION_REJECTED") {
        await securityLogAsync(app, "authorization_assertion.rejected", userId, ip, { path: req.url ?? "", details: error.details as Record<string, unknown> });
      }
      sendJson(res, error.status, { error: { code: error.code, message: error.message, details: error.details ?? null, requestId } });
    } else {
      status = 500;
      app.log.error("unhandled error", { requestId, error: error instanceof Error ? (error.stack ?? error.message) : String(error) });
      // Never leak internals. Database constraint failures land here too: the operation did not happen.
      sendJson(res, 500, { error: { code: "INTERNAL_ERROR", message: "The request failed. No partial changes were saved.", details: null, requestId } });
    }
  } finally {
    const ms = Date.now() - started;
    app.metrics?.record(method, routeTemplate, status, ms);
    app.log.info("request", { requestId, method: req.method, path: (req.url ?? "").split("?")[0], status, ms, userId });
  }
}
