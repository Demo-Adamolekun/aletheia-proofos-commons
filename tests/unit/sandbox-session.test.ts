// SPDX-License-Identifier: MPL-2.0
// Sandbox session isolation and reset (SB-1; SANDBOX-SPEC §5, the
// hard isolation rule). The mandatory isolation-refusal test: load
// and reset against a non-sandbox tenant target are refused, as are
// targets a session was never issued and session ids not created by
// createSandboxSession. Cross-session reads are refused. Reset
// restores the byte-identical initial state and discards
// session-created records entirely.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  InMemorySandboxSessionStore,
  SANDBOX_TENANT_CLASS,
  SandboxRefusalError,
  addSessionRecord,
  assumeSandboxRole,
  createSandboxSession,
  loadPackIntoSession,
  readSessionState,
  resetSandboxSession,
} from "../../src/server/domain/sandbox-session.js";

function loadedSession(store: InMemorySandboxSessionStore, packId = "university", seed = 11) {
  const session = createSandboxSession(store, packId, seed);
  loadPackIntoSession(store, { sessionId: session.sessionId, tenantId: session.tenantId, tenantClass: session.tenantClass });
  return session;
}

test("session: creation issues a tenant scope under the reserved sandbox class only", () => {
  const store = new InMemorySandboxSessionStore();
  const session = createSandboxSession(store, "university", 11);
  assert.equal(session.tenantClass, SANDBOX_TENANT_CLASS);
  assert.ok(session.tenantId.startsWith("sandbox-tenant:"));
  assert.equal(session.pack, null, "creation reserves the scope; the guarded load materializes the pack");
  const loaded = loadPackIntoSession(store, { sessionId: session.sessionId, tenantId: session.tenantId, tenantClass: session.tenantClass });
  assert.ok(loaded.pack);
  assert.equal(loaded.pack?.manifest.packId, "university");
  assert.equal(loaded.pack?.manifest.isSyntheticData, true);
});

test("isolation-refusal: load and reset against a non-sandbox tenant target are refused", () => {
  const store = new InMemorySandboxSessionStore();
  const session = createSandboxSession(store, "university", 11);
  const foreignTarget = { sessionId: session.sessionId, tenantId: session.tenantId, tenantClass: "customer" };
  assert.throws(() => loadPackIntoSession(store, foreignTarget), SandboxRefusalError);
  assert.throws(() => resetSandboxSession(store, foreignTarget), SandboxRefusalError);
  // A tenant id the session was never issued is refused even under the sandbox class.
  const widenedTarget = { sessionId: session.sessionId, tenantId: "sandbox-tenant:someone-else", tenantClass: SANDBOX_TENANT_CLASS };
  assert.throws(() => loadPackIntoSession(store, widenedTarget), SandboxRefusalError);
  assert.throws(() => resetSandboxSession(store, widenedTarget), SandboxRefusalError);
});

test("isolation-refusal: session ids not created by createSandboxSession are refused", () => {
  const store = new InMemorySandboxSessionStore();
  const ghost = { sessionId: "sandbox-session:university:999", tenantId: "sandbox-tenant:sandbox-session:university:999", tenantClass: SANDBOX_TENANT_CLASS };
  assert.throws(() => loadPackIntoSession(store, ghost), SandboxRefusalError);
  assert.throws(() => resetSandboxSession(store, ghost), SandboxRefusalError);
  assert.throws(() => readSessionState(store, ghost.sessionId, ghost.sessionId), SandboxRefusalError);
});

test("isolation: cross-session reads are refused; a session reads its own scope", () => {
  const store = new InMemorySandboxSessionStore();
  const a = loadedSession(store, "university", 11);
  const b = loadedSession(store, "alder-creek", 11);
  assert.throws(() => readSessionState(store, a.sessionId, b.sessionId), SandboxRefusalError);
  assert.throws(() => readSessionState(store, b.sessionId, a.sessionId), SandboxRefusalError);
  assert.equal(readSessionState(store, a.sessionId, a.sessionId).sessionId, a.sessionId);
});

test("reset: restores the byte-identical initial state and discards session-created records", () => {
  const store = new InMemorySandboxSessionStore();
  const session = loadedSession(store, "university", 23);
  const initialHash = session.pack?.manifest.packHash;
  const initialRecords = structuredClone(session.pack?.records);
  addSessionRecord(store, session.sessionId, { kind: "note", text: "created inside the session" });
  assumeSandboxRole(store, session.sessionId, "HR Case Coordinator");
  assert.equal(session.sessionRecords.length, 1);
  const reset = resetSandboxSession(store, { sessionId: session.sessionId, tenantId: session.tenantId, tenantClass: session.tenantClass });
  assert.equal(reset.sessionRecords.length, 0, "session-created records are discarded, not archived");
  assert.equal(reset.assumedRole, null);
  assert.equal(reset.pack?.manifest.packHash, initialHash, "same (pack version, seed) → the identical pack hash");
  assert.deepEqual(reset.pack?.records, initialRecords, "reset restores the byte-identical initial state");
});

test("reset: one session's reset leaves another session untouched", () => {
  const store = new InMemorySandboxSessionStore();
  const a = loadedSession(store, "university", 1);
  const b = loadedSession(store, "university", 2);
  addSessionRecord(store, b.sessionId, { kind: "note", text: "belongs to b" });
  resetSandboxSession(store, { sessionId: a.sessionId, tenantId: a.tenantId, tenantClass: a.tenantClass });
  assert.equal(b.sessionRecords.length, 1);
  assert.notEqual(a.pack?.manifest.packHash, b.pack?.manifest.packHash);
});

test("role assumption: only roles the pack's authority data names, and only inside the session", () => {
  const store = new InMemorySandboxSessionStore();
  const session = loadedSession(store, "university", 11);
  const assumed = assumeSandboxRole(store, session.sessionId, "Appeals Committee Chair");
  assert.equal(assumed.assumedRole, "Appeals Committee Chair");
  assert.throws(() => assumeSandboxRole(store, session.sessionId, "Compliance Lead"), SandboxRefusalError, "a role from another pack is not assumable here");
  assert.throws(() => assumeSandboxRole(store, session.sessionId, "Platform Administrator"), SandboxRefusalError);
});
