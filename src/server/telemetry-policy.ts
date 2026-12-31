// Telemetry attribute policy — the exclusion mechanism for operational
// telemetry (Phase 6 observability completion).
//
// Telemetry is operational data, never evidence. It must never carry
// private evidence content, confidential records, personal information,
// credentials, or signing material — even if a future instrumentation
// call site mistakenly tries to attach them. This module is the single
// enforcement point: a span processor (Node) and its Python mirror
// (services/advisor-science/app/telemetry.py) filter every span's
// attributes against this policy before export.
//
// Policy shape:
//  - `aletheia.*` attributes are ALLOWLISTED: only the named,
//    low-cardinality code/id attributes the domain code is documented
//    to emit (docs/observability/OPENTELEMETRY.md) survive. Any other
//    `aletheia.*` key is dropped — a new attribute must be added here,
//    deliberately, before it can leave the process.
//  - Known infrastructure attributes emitted by auto-instrumentation
//    (HTTP, pg, net, url parts, exception type) survive only if their
//    key is on the infrastructure allowlist. URL query strings, request
//    headers, and bodies are never on it.
//  - Independently of the allowlists, any key whose name matches the
//    credential/content denylist (password, token, secret, key material,
//    evidence/payload content, personal names/emails, free-text bodies)
//    is dropped. Defence in depth: the denylist also catches keys from
//    instrumentations whose attribute sets change upstream.
//  - Span EVENTS are filtered the same way, and exception events keep
//    only `exception.type`: exception messages and stack traces can
//    embed record content and are never exported.

import type { Attributes, AttributeValue } from "@opentelemetry/api";

/** The complete set of `aletheia.*` attribute keys domain code may emit. */
export const ALETHEIA_ATTRIBUTE_ALLOWLIST: ReadonlySet<string> = new Set([
  "aletheia.operation",
  "aletheia.authorized",
  "aletheia.event_type",
  "aletheia.system_scope",
  "aletheia.event_seq",
  "aletheia.event_count",
  "aletheia.verified",
  "aletheia.science_path",
  "aletheia.key_operation",
  "aletheia.error",
]);

/** Infrastructure attribute keys (semantic-convention, stable + legacy
 *  names the bundled instrumentations emit) that are safe to export:
 *  codes, methods, routes (templates, never raw paths with ids — the
 *  HTTP instrumentation emits the route template), status codes, and
 *  system/db identifiers. No values from request or record bodies. */
export const INFRA_ATTRIBUTE_ALLOWLIST: ReadonlySet<string> = new Set([
  "http.request.method",
  "http.response.status_code",
  "http.route",
  "http.method",
  "http.status_code",
  "url.scheme",
  "server.address",
  "server.port",
  "network.protocol.version",
  "db.system",
  "db.operation",
  "db.operation.name",
  "db.statement",
  "rpc.system",
  "rpc.method",
  "rpc.service",
  "error.type",
  "exception.type",
  "otel.status_code",
  "otel.status_description",
]);

/** Substrings that mark a key as credential/content-bearing. Matching
 *  is on the lowercased key name. `db.statement` is allowlisted above
 *  but is still value-checked (see sanitizeValue): SQL text can embed
 *  literal record values, so its value is reduced to the operation
 *  keyword only. */
export const DENYLIST_SUBSTRINGS: readonly string[] = [
  "password",
  "passwd",
  "secret",
  "token",
  "authorization",
  "cookie",
  "credential",
  "private_key",
  "privatekey",
  "key_material",
  "passphrase",
  "api_key",
  "apikey",
  "evidence",
  "payload",
  "body",
  "content",
  "email",
  "name",
  "title",
  "description",
  "comment",
  "note",
  "text",
  "message",
  "stacktrace",
  "query",
];

function isDenied(key: string): boolean {
  const lower = key.toLowerCase();
  return DENYLIST_SUBSTRINGS.some((s) => lower.includes(s));
}

/** Reduce a `db.statement` value to its leading SQL keyword so query
 *  structure is visible without literal record values. */
function sanitizeDbStatement(value: AttributeValue): AttributeValue {
  if (typeof value !== "string") return value;
  const keyword = value.trim().split(/\s+/, 1)[0]?.toUpperCase() ?? "";
  return keyword ? `${keyword} …` : "…";
}

/**
 * Filter one attribute set against the policy. Pure and total: returns
 * a new object containing only surviving attributes. Exported for tests
 * and for the Python mirror's conformance expectations.
 */
export function sanitizeAttributes(attrs: Attributes | undefined): Attributes {
  if (!attrs) return {};
  const out: Attributes = {};
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined) continue;
    if (isDenied(key)) {
      // db.statement is the one allowlisted key whose NAME is not on
      // the denylist; it is handled below. Denied keys never survive.
      continue;
    }
    if (key.startsWith("aletheia.")) {
      if (ALETHEIA_ATTRIBUTE_ALLOWLIST.has(key)) out[key] = value;
      continue;
    }
    if (INFRA_ATTRIBUTE_ALLOWLIST.has(key)) {
      out[key] = key === "db.statement" ? sanitizeDbStatement(value) : value;
      continue;
    }
    // Unknown key from an unknown instrumentation: drop by default.
  }
  return out;
}

/** Attributes that may survive on a span EVENT (e.g. exceptions). */
export function sanitizeEventAttributes(attrs: Attributes | undefined): Attributes {
  if (!attrs) return {};
  const out: Attributes = {};
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined) continue;
    if (key === "exception.type") out[key] = value;
    // exception.message / exception.stacktrace are deliberately never
    // exported: messages can embed record content.
  }
  return out;
}
