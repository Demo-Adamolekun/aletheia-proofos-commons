// Canonical-host redirect for the public demo deployment.
//
// The demo's public address is its canonical custom domain,
// aletheiaproofos.com. Requests that still arrive on the original
// Replit deployment hostname are answered with a permanent redirect
// to the same path and query on
// the canonical domain, so links shared before the custom domain was
// connected keep working and land in the right place. The match is
// the exact hostname only: the canonical domain itself, localhost,
// Replit editor/preview hosts, and every other host — including the
// separate Brightfield evaluation deployment's hostname — are served
// normally.

const CANONICAL_REDIRECTS: ReadonlyMap<string, string> = new Map([
  ["aletheia-proofos-commons.replit.app", "aletheiaproofos.com"],
]);

/**
 * The redirect target for a request, or null when the request's host
 * is not a redirected hostname. `hostHeader` is the raw Host header
 * (an optional port is ignored for the match, as is case);
 * `requestTarget` is the raw request target, preserved verbatim so
 * the path and query string carry over exactly.
 */
export function canonicalRedirectTarget(hostHeader: string | undefined, requestTarget: string): string | null {
  if (!hostHeader) return null;
  const hostname = hostHeader.trim().toLowerCase().split(":")[0] ?? "";
  const canonical = CANONICAL_REDIRECTS.get(hostname);
  if (!canonical) return null;
  const target = requestTarget.startsWith("/") ? requestTarget : "/";
  return `https://${canonical}${target}`;
}
