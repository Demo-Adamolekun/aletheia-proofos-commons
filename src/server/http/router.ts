import type { IncomingMessage, ServerResponse } from "node:http";
import type { AppContext } from "../context.js";
import type { Permission } from "../auth/permissions.js";
import type { SessionUser } from "../auth/users.js";

export type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

export interface RequestContext {
  app: AppContext;
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  params: Record<string, string>;
  body: unknown;
  user: SessionUser | null;
  requestId: string;
  ip: string;
}

export interface HandlerResult {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
  /** Send this exact payload instead of JSON-encoding `body`. */
  raw?: { contentType: string; data: string | Buffer; filename?: string };
}

export interface RouteDef {
  method: Method;
  path: string;
  /** "public": no session required. "session": any signed-in user. A Permission: signed-in user holding it. */
  access: "public" | "session" | Permission;
  /** Maximum request body in bytes (default 64 KiB). */
  bodyLimit?: number;
  /** Reachable by a user who must still replace a password someone else set (sign out, change password). */
  allowedBeforePasswordChange?: boolean;
  /** Reachable by an MFA-required user who has not enrolled a second factor yet (PRV-1):
   *  the MFA enrolment routes themselves, plus the password-change set. Everything else
   *  is refused by the dispatcher until a factor exists. */
  allowedBeforeMfaEnrolment?: boolean;
  handler: (ctx: RequestContext & { user: SessionUser }) => Promise<HandlerResult> | HandlerResult;
  publicHandler?: (ctx: RequestContext) => Promise<HandlerResult> | HandlerResult;
}

interface CompiledRoute extends RouteDef {
  regex: RegExp;
  names: string[];
}

export class Router {
  readonly routes: CompiledRoute[] = [];

  add(def: RouteDef): void {
    const names: string[] = [];
    const pattern = def.path
      .split("/")
      .map((part) => {
        if (part.startsWith(":")) {
          names.push(part.slice(1));
          // Key IDs are `ed25519:<hex>` (see keyIdFor in crypto/keystore.ts),
          // so a path parameter must accept ":". Without it, key revocation
          // (POST /api/admin/keys/:keyId/revoke) could never match and the
          // UI's "Request revocation" always answered 404.
          // Clients percent-encode path parameters (the console sends
          // encodeURIComponent(key)), and matching runs against the raw
          // request path, so a parameter must also accept %XX triplets:
          // without them, every encoded key — graph node keys and
          // resolution keys carry ":" — fell through to "No such
          // endpoint." even though the route exists. The repetition
          // bound counts encoded triplets as one unit, so a 200-
          // character key (the graph's key bound) matches however much
          // of it is encoded. Handlers decode the captured value (the
          // key-revocation handler's decodeURIComponent is the model).
          return "((?:[A-Za-z0-9_\\-:.]|%[0-9A-Fa-f]{2}){1,200})";
        }
        return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      })
      .join("/");
    this.routes.push({ ...def, regex: new RegExp(`^${pattern}$`), names });
  }

  match(method: string, path: string): { route: CompiledRoute; params: Record<string, string> } | { allowed: string[] } | null {
    const allowed: string[] = [];
    for (const route of this.routes) {
      const m = route.regex.exec(path);
      if (!m) continue;
      if (route.method !== method) {
        allowed.push(route.method);
        continue;
      }
      const params: Record<string, string> = {};
      route.names.forEach((name, i) => {
        params[name] = m[i + 1] ?? "";
      });
      return { route, params };
    }
    return allowed.length > 0 ? { allowed } : null;
  }

  /** Every route, for the inventory test and documentation. */
  list(): { method: Method; path: string; access: string }[] {
    return this.routes.map((r) => ({ method: r.method, path: r.path, access: r.access }));
  }
}
