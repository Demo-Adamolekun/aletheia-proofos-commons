// Interface coverage test (v20 WS-E, V18-UI-003).
// Every API route must be reachable from the UI, and every route the UI
// calls must exist in the router. UI references are found by scanning
// web/src for get/post/patch/execute/download calls with an /api/... path;
// route templates are normalized so `${x.id}` and `:param` both become `:p`.
//
// Documented exceptions (route has no UI entry point, by design or as
// recorded remaining work — see docs/V20_FINAL_REPORT.md / KNOWN_LIMITATIONS):
//   * GET /api/health — ops-only endpoint; no UI by design.
//   * GET /api/auth/oidc/callback — the identity provider redirects the
//     browser here after sign-in; it is not an XHR call the UI can make.
//   * GET /api/matters/:matterId/recommendations and
//     POST /api/matters/:matterId/recommendations — the list is embedded in
//     GET /api/matters/:matterId, which the Matter page renders, and new
//     suggestions are made only through /recommendations/generate.
//   * GET /api/matters/:matterId/consents — the list is embedded in
//     GET /api/matters/:matterId; recording uses POST and revoking uses
//     POST /api/consents/:consentId/revoke, both wired in the UI.
//   * GET /api/matters/:matterId/retention — per-matter status; the Admin
//     retention tab covers policy + holds. A future purge UI would use it.
//   * /api/matters/:matterId/analysis (GET, PUT, check, adopt) — RFC-075:
//     the Legal Analysis Record ships with its API and CLI first; the
//     console view is recorded remaining work in RFC-075's rollout.
//   * GET /api/admin/pending-changes/:pendingChangeId — single-item read;
//     the Admin pending-approvals tab lists and decides from the list.
//   * POST /api/auth/enrol (v23 pilot provisioning, ADR 040) — the
//     single-use enrolment link target: the person arrives from an
//     out-of-band link issued at provisioning, not from a UI page. A
//     dedicated enrol landing page in the client is recorded
//     remaining work.
//
// Closed in v20 (previously exceptions, now wired in the UI):
//   * OIDC / TOTP / WebAuthn / step-up — web/src/pages/Security.tsx and the
//     sign-in page (web/src/App.tsx, web/src/webauthn-client.ts).
//   * POST /api/admin/oidc-links — Security page, administrator section.
//   * POST /api/admin/keys/rotate, POST /api/admin/keys/:keyId/revoke —
//     Admin page, Signing keys tab (two-person approval still applies: the
//     request files a pending change; a second administrator approves it).
//   * /api/matters/:matterId/acl (+ POST, grant, revoke) — Matter page,
//     Access tab.
//
// Further documented exceptions:
//   * /api/v1/rule-templates… and /api/v1/matters/:matterId/rule-citations
//     (RFC-062) — the Rule Template Registry ships as an API and
//     offline-verifier surface in this build; a console page for it is
//     remaining work (RFC-062 rollout step 2), recorded in the PR body.
//   * POST /api/matters/:matterId/contradictions,
//     POST /api/contradictions/:contradictionId/dispose,
//     POST /api/matters/:matterId/manual-path and
//     POST /api/matters/:matterId/dissent-overrides (WP1) — the records are
//     listed inside GET /api/matters/:matterId, which the Matter page
//     renders; the write entry points land with the console's
//     proof-readiness checklist (work package 2, A10). Until then these are
//     API-first records, exercised by the integration tests.
//   * /api/matters/:matterId/risk-mode (+ proposals, enter,
//     stabilisation-reviews) — RFC-056 Matter Risk Mode, landed API-first
//     in v23 package 5; a console interface is recorded remaining work in
//     RFC-056's implementation note (2026-12-02).
//   * /api/v1/graph/… (RFC-014) — the Integrity Graph record layer shipped
//     API-first in Slice 1 of the compliance-engine build (2026-12-15);
//     its console graph/trace view landed with the AOCA slice, so the
//     graph routes are covered by the UI and carry no exception.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { buildRouter } from "../../src/server/routes.js";

/** Repo root, found by walking up to package.json (works from src/ and dist/, node and bun). */
function findRoot(): string {
  let dir = import.meta.dirname;
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "package.json"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("repo root not found");
}

function normalize(path: string): string {
  return path
    .split("?")[0]!
    .replace(/\$\{[^}]+\}/g, ":p")
    .replace(/:[A-Za-z_][A-Za-z0-9_]*/g, ":p");
}

/**
 * Segment-wise match: a UI call matches a route template when they have the
 * same number of segments and every segment is equal, or is a parameter on
 * either side. (The UI hardcodes `release-policy` where the router has
 * `:policyId`, and passes `${decision}` where the router has `approve` /
 * `reject` — both are legitimate parameter bindings, not mismatches.)
 */
function matches(uiPath: string, routePath: string): boolean {
  const u = normalize(uiPath).split("/");
  const r = normalize(routePath).split("/");
  return u.length === r.length && u.every((seg, i) => seg === r[i] || seg === ":p" || r[i] === ":p");
}

function webFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...webFiles(full));
    else if (/\.(tsx?|ts)$/.test(entry)) out.push(full);
  }
  return out;
}

/** "METHOD /api/..." pairs the UI calls, with template params normalized. */
function uiCalls(): Set<string> {
  const calls = new Set<string>();
  const re = /(get|post|patch|put|execute|download)(?:<[^>]+>)?\(\s*[`"'](\/api\/[^`"']+)[`"']/g;
  for (const file of webFiles(join(findRoot(), "web", "src"))) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(re)) {
      // execute() POSTs with an idempotency key; download() is a plain GET.
      const realMethod = m[1] === "download" ? "GET" : m[1] === "execute" ? "POST" : m[1]!.toUpperCase();
      calls.add(`${realMethod} ${normalize(m[2]!)}`);
    }
  }
  return calls;
}

const EXCEPTIONS = new Set([
  "POST /api/v1/rule-templates",
  "GET /api/v1/rule-templates",
  "POST /api/v1/rule-templates/resolve",
  "GET /api/v1/rule-templates/:p",
  "POST /api/v1/rule-templates/:p/activate",
  "POST /api/v1/rule-templates/:p/retire",
  "POST /api/v1/rule-templates/:p/reclassify",
  "GET /api/v1/matters/:p/rule-citations",
  "POST /api/v1/matters/:p/rule-citations",
  "POST /api/matters/:p/contradictions",
  "POST /api/contradictions/:p/dispose",
  "POST /api/matters/:p/manual-path",
  "POST /api/matters/:p/dissent-overrides",
  "GET /api/matters/:p/recommendations/:p/snapshot",
  "GET /api/snapshots/:p",
  "GET /api/matters/:p/risk-mode",
  "POST /api/matters/:p/risk-mode/proposals",
  "POST /api/matters/:p/risk-mode/enter",
  "POST /api/matters/:p/risk-mode/stabilisation-reviews",
  "GET /api/health",
  "GET /api/auth/oidc/callback",
  // RFC-063: the by-hash manifest fetch and the manifest recompute check
  // are verifier/operator paths; the console's Specifications page calls
  // GET /api/source-manifest for the running build's manifest.
  "GET /api/source-manifest/:p",
  "POST /api/source-manifest/verify",
  "GET /api/matters/:p/recommendations",
  "POST /api/matters/:p/recommendations",
  "GET /api/matters/:p/consents",
  "GET /api/matters/:p/retention",
  "GET /api/admin/pending-changes/:p",
  "GET /api/matters/:p/analysis",
  "PUT /api/matters/:p/analysis",
  "GET /api/matters/:p/analysis/check",
  "POST /api/matters/:p/analysis/elements/:p/adopt",
  "POST /api/auth/enrol",
  // RL-9 (backlog 18A): the resource-allocation exercise routes are
  // API-only in this slice; the console surface (the tradeoff and
  // sensitivity page) is RL-10's manifest, which removes these
  // exceptions when it lands.
  "POST /api/v1/resource-allocation/exercises",
  "GET /api/v1/resource-allocation/exercises",
  "GET /api/v1/resource-allocation/exercises/:p",
  "GET /api/v1/resource-allocation/exercises/:p/versions",
  "POST /api/v1/resource-allocation/exercises/:p/amend",
  "POST /api/v1/resource-allocation/exercises/:p/withdraw",
  // DR-1: Decision Receipts are issued by the gate-decision recording
  // path and read through these two routes; the console surface is the
  // Verify page's Decision Receipt panel, which lands with DR-2.
  "GET /api/matters/:p/decision-receipts",
  "GET /api/decision-receipts/:p",
]);

describe("interface coverage: every API route is reachable in the UI", () => {
  test("no route is missing from the UI except documented exceptions", () => {
    const routes = buildRouter().list();
    const calls = uiCalls();
    const missing = routes
      .filter((r) => !EXCEPTIONS.has(`${r.method} ${normalize(r.path)}`))
      .filter((r) => ![...calls].some((c) => c.startsWith(`${r.method} `) && matches(c.slice(r.method.length + 1), r.path)))
      .map((r) => `${r.method} ${r.path}`);
    assert.deepEqual(missing, [], `routes with no UI entry point: ${missing.join(", ")}`);
  });

  test("every route the UI calls exists in the router", () => {
    const routes = buildRouter().list();
    const calls = uiCalls();
    const dead = [...calls].filter((c) => {
      const [method, ...rest] = c.split(" ");
      const path = rest.join(" ");
      return !routes.some((r) => r.method === method && matches(path, r.path));
    });
    assert.deepEqual(dead, [], `UI calls routes that do not exist: ${dead.join(", ")}`);
  });

  test("the exception list only names routes that exist", () => {
    const routes = new Set(buildRouter().list().map((r) => `${r.method} ${normalize(r.path)}`));
    const stale = [...EXCEPTIONS].filter((e) => !routes.has(e));
    assert.deepEqual(stale, [], `stale exceptions (route no longer exists): ${stale.join(", ")}`);
  });
});
