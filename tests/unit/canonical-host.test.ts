// Canonical-host redirect: the demo deployment hostname redirects
// permanently to the custom domain, preserving path and query;
// every other host passes through and is served normally.

import assert from "node:assert/strict";
import { test } from "node:test";
import { canonicalRedirectTarget } from "../../src/server/http/canonical-host.js";

test("the Replit deployment hostname redirects to the custom domain", () => {
  assert.equal(canonicalRedirectTarget("aletheia-proofos-commons.replit.app", "/"), "https://aletheiaproofos.com/");
});

test("the redirect preserves the path and query string exactly", () => {
  assert.equal(
    canonicalRedirectTarget("aletheia-proofos-commons.replit.app", "/verify?package=abc%20123&view=full"),
    "https://aletheiaproofos.com/verify?package=abc%20123&view=full",
  );
});

test("the match ignores case and an optional port", () => {
  assert.equal(canonicalRedirectTarget("ALETHEIA-PROOFOS-COMMONS.REPLIT.APP", "/"), "https://aletheiaproofos.com/");
  assert.equal(canonicalRedirectTarget("aletheia-proofos-commons.replit.app:443", "/"), "https://aletheiaproofos.com/");
});

test("the custom domain itself is served, not redirected", () => {
  assert.equal(canonicalRedirectTarget("aletheiaproofos.com", "/"), null);
  assert.equal(canonicalRedirectTarget("aletheiaproofos.com:443", "/"), null);
});

test("localhost and Replit preview hosts are served, not redirected", () => {
  assert.equal(canonicalRedirectTarget("localhost:5000", "/"), null);
  assert.equal(canonicalRedirectTarget("127.0.0.1:5000", "/"), null);
  assert.equal(canonicalRedirectTarget("aletheia-proofos-commons.replit.dev", "/"), null);
  assert.equal(canonicalRedirectTarget("abc123.aletheia-proofos-commons.replit.dev", "/"), null);
});

test("other replit.app hosts are served, not redirected", () => {
  // The Brightfield evaluation deployment keeps its own address.
  assert.equal(canonicalRedirectTarget("aletheia-proofos-brightfield.replit.app", "/enrol?token=abc"), null);
  assert.equal(canonicalRedirectTarget("some-other-app.replit.app", "/"), null);
});

test("a missing Host header is served, not redirected", () => {
  assert.equal(canonicalRedirectTarget(undefined, "/"), null);
  assert.equal(canonicalRedirectTarget("", "/"), null);
});
