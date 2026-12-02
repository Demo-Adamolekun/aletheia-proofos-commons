// v21 testing slice — domain and crypto branch gaps (SQLite harness):
// contents envelope copies, consents validation/statuses, actions
// redaction + stale revision, template advisor categories, config int/bool
// validation, TOTP store envelope paths, revocation-list accessors, and
// content-envelope decryption failures.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, createCipheriv } from "node:crypto";
import { startTestEnv, testDb } from "../helpers/harness.js";
import { AppError, newId } from "../../src/server/util.js";
import { loadConfig } from "../../src/server/config.js";
import { TemplateAdvisor } from "../../src/server/advisor/template-advisor.js";
import { putContentAsync, getContentAsync, putEncryptedContentAsync, getEncryptedContentAsync } from "../../src/server/domain/contents.js";
import { recordConsentAsync, revokeConsentAsync, listConsentsAsync } from "../../src/server/domain/consents.js";
import { reviseActionAsync, applyRedactionsToActionAsync } from "../../src/server/domain/actions.js";
import { finalizeMatterAsync } from "../../src/server/proofspine/ledger.js";
import { scanText } from "../../core/redaction-scan.js";
import { loadContentKek, encryptContent, decryptContent, encryptSecret, decryptSecret } from "../../src/server/crypto/envelope.js";
import { loadTotpSecretAsync, storeTotpSecretAsync } from "../../src/server/auth/totp-store.js";
import { signRevocationList, verifyRevocationListSignature, revokedKeyIds, isKeyRevoked, revocationSigningInput } from "../../src/server/crypto/revocation.js";
import { SIGNATURE_DOMAIN } from "../../src/server/crypto/signing.js";
import { sha256Hex, sealRecord } from "../../src/server/crypto/hash.js";

const KEK_B64 = randomBytes(32).toString("base64");
function kek() {
  const k = loadContentKek({ kekBase64: KEK_B64, kekFile: null });
  assert.ok(k);
  return k;
}

async function throwsCodeAsync(fn: () => Promise<unknown>, code: string) {
  await assert.rejects(fn, (e: unknown) => e instanceof AppError && e.code === code);
}

// ---------------------------------------------------------------------------
// contents: envelope copies
// ---------------------------------------------------------------------------

test("contents envelope: CONTENT_NOT_FOUND, round-trip, null when absent, tampered plaintext", async () => {
  const env = await startTestEnv();
  try {
    const app = env.app.context;
    const now = env.clock.now().toISOString();
    const body = "Synthetic envelope test body. No client data.";
    await throwsCodeAsync(() => putEncryptedContentAsync(app.store, body, kek(), now), "CONTENT_NOT_FOUND");
    assert.equal(await getEncryptedContentAsync(app.store, "0".repeat(64), kek()), null);
    const hash = await putContentAsync(app.store, body, now);
    const envelope = await putEncryptedContentAsync(app.store, body, kek(), now);
    assert.equal(envelope.kekId, kek().id);
    const back = await getEncryptedContentAsync(app.store, hash, kek());
    assert.ok(back);
    assert.equal(back.body, body);
    assert.equal(back.intact, true);
    // A contents row whose body no longer matches its hash is reported, not
    // trusted. (contents is append-only, so the mismatched row is inserted
    // with a hash of a different body, never updated into place.)
    const tamperedHash = sha256Hex("a different body");
    testDb(app).run("INSERT INTO contents (sha256, body, created_at) VALUES (?, ?, ?)", tamperedHash, body, now);
    assert.equal((await getContentAsync(app.store, tamperedHash))?.intact, false);
  } finally {
    await env.close();
  }
});

test("envelope decryptContent: wrong format, wrong KEK id, wrong KEK, hash mismatch", () => {
  const k = kek();
  const other = loadContentKek({ kekBase64: randomBytes(32).toString("base64"), kekFile: null });
  assert.ok(other);
  const body = "Synthetic body for decrypt failure tests.";
  const env1 = encryptContent(body, k);
  assert.throws(() => decryptContent({ ...env1, format: "bogus/v1" } as never, k, "00"), /Unknown content envelope format/);
  assert.throws(() => decryptContent(env1, other, "00"), /different KEK/);
  // Wrong KEK with a matching kekId cannot open the wrapped DEK (GCM tag).
  assert.throws(() => decryptContent(env1, { ...other, id: k.id }, "00"), /authenticate data/);
  // Hash mismatch: seal a body under an AAD bound to a DIFFERENT hash, so
  // the GCM tag still opens and the hash check is what fails.
  const wrongHash = sha256Hex("a different body");
  const manual = sealManual(body, k, wrongHash);
  assert.throws(() => decryptContent(manual, k, wrongHash), /does not match its expected hash/);
  // Secret envelopes: round-trip, wrong format, wrong KEK.
  const secret = encryptSecret("JBSWY3DPEHPK3PXP", k);
  assert.equal(decryptSecret(secret, k), "JBSWY3DPEHPK3PXP");
  assert.throws(() => decryptSecret({ ...secret, format: "bogus/v1" } as never, k), /Unknown secret envelope format/);
  assert.throws(() => decryptSecret(secret, other), /different KEK/);
});

// Minimal re-implementation of envelope.ts's seal() for the hash-mismatch
// case (the module does not export seal). Same AES-256-GCM construction.
function sealManual(plaintext: string, k: ReturnType<typeof kek>, boundHash: string) {
  const seal = (key: Buffer, data: Buffer, aad: string) => {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(Buffer.from(aad, "utf8"));
    const ciphertext = Buffer.concat([cipher.update(data), cipher.final()]);
    return { iv: iv.toString("base64"), ciphertext: ciphertext.toString("base64"), tag: cipher.getAuthTag().toString("base64") };
  };
  const dek = randomBytes(32);
  const wrapped = seal(k.key, dek, "aletheia-dek-wrap/v1");
  const sealed = seal(dek, Buffer.from(plaintext, "utf8"), `aletheia-content/v1:sha256:${boundHash}`);
  return {
    format: "aletheia.content-envelope/v1" as const,
    kekId: k.id,
    dekWrapped: wrapped.ciphertext,
    wrapIv: wrapped.iv,
    wrapTag: wrapped.tag,
    iv: sealed.iv,
    ciphertext: sealed.ciphertext,
    tag: sealed.tag,
  };
}

// ---------------------------------------------------------------------------
// consents: validation + list statuses
// ---------------------------------------------------------------------------

async function consentEnv() {
  const env = await startTestEnv();
  const cw = await env.as("caseworker");
  const matter = await cw.post("/api/matters", { title: "SYNTHETIC consent matter", category: "housing", clientName: "Jordan Example", description: "Synthetic test.", isSynthetic: true });
  assert.equal(matter.status, 201, matter.text);
  return { env, matterId: matter.body.matter.id as string, actor: { kind: "user" as const, userId: env.users.caseworker.id } };
}

const CONSENT_INPUT = {
  subjectName: "Jordan Example",
  scope: ["send_client_notice"],
  recipient: null,
  method: "written" as const,
  evidenceReference: "FORM-2026-11-23",
  grantedAt: null,
  expiresAt: null,
};

test("recordConsent validates scope, dates, subject and evidence reference", async () => {
  const { env, matterId, actor } = await consentEnv();
  try {
    const app = env.app.context;
    await throwsCodeAsync(() => recordConsentAsync(app, matterId, { ...CONSENT_INPUT, scope: [] }, actor), "INVALID_SCOPE");
    await throwsCodeAsync(() => recordConsentAsync(app, matterId, { ...CONSENT_INPUT, scope: ["bogus_type"] }, actor), "INVALID_SCOPE");
    await throwsCodeAsync(() => recordConsentAsync(app, matterId, { ...CONSENT_INPUT, grantedAt: "not-a-date" }, actor), "INVALID_DATE");
    await throwsCodeAsync(() => recordConsentAsync(app, matterId, { ...CONSENT_INPUT, grantedAt: new Date(env.clock.now().getTime() + 10 * 60_000).toISOString() }, actor), "INVALID_DATE");
    await throwsCodeAsync(() => recordConsentAsync(app, matterId, { ...CONSENT_INPUT, expiresAt: "junk" }, actor), "INVALID_DATE");
    await throwsCodeAsync(() => recordConsentAsync(app, matterId, { ...CONSENT_INPUT, expiresAt: new Date(env.clock.now().getTime() - 60_000).toISOString() }, actor), "INVALID_DATE");
    await throwsCodeAsync(() => recordConsentAsync(app, matterId, { ...CONSENT_INPUT, subjectName: "   " }, actor), "INVALID_SUBJECT");
    await throwsCodeAsync(() => recordConsentAsync(app, matterId, { ...CONSENT_INPUT, subjectName: "x".repeat(201) }, actor), "INVALID_SUBJECT");
    await throwsCodeAsync(() => recordConsentAsync(app, matterId, { ...CONSENT_INPUT, evidenceReference: " " }, actor), "EVIDENCE_REFERENCE_REQUIRED");
    await throwsCodeAsync(() => recordConsentAsync(app, matterId, { ...CONSENT_INPUT, evidenceReference: "x".repeat(501) }, actor), "EVIDENCE_REFERENCE_REQUIRED");
    // A valid consent with a future expiry records and lists as active.
    const rec = await recordConsentAsync(app, matterId, { ...CONSENT_INPUT, expiresAt: new Date(env.clock.now().getTime() + 3600_000).toISOString() }, actor);
    assert.equal(rec.subjectName, "Jordan Example");
    assert.deepEqual((await listConsentsAsync(app, matterId)).map((c) => c.status), ["active"]);
  } finally {
    await env.close();
  }
});

test("listConsents statuses: expired, not_yet_valid, revoked, tampered integrity", async () => {
  const { env, matterId, actor } = await consentEnv();
  try {
    const app = env.app.context;
    const now = env.clock.now();
    // Expired: granted 2h ago, expired 1h ago.
    const expired = await recordConsentAsync(app, matterId, {
      ...CONSENT_INPUT,
      grantedAt: new Date(now.getTime() - 2 * 3600_000).toISOString(),
      expiresAt: new Date(now.getTime() - 3600_000).toISOString(),
    }, actor);
    // Revoked: record then revoke; a second revoke conflicts.
    const toRevoke = await recordConsentAsync(app, matterId, CONSENT_INPUT, actor);
    const rev = await revokeConsentAsync(app, toRevoke.id, "client withdrew", actor);
    assert.equal(rev.consentId, toRevoke.id);
    await throwsCodeAsync(() => revokeConsentAsync(app, toRevoke.id, "again", actor), "ALREADY_REVOKED");
    await assert.rejects(() => revokeConsentAsync(app, "cns-nope", "x", actor), (e: unknown) => e instanceof AppError && e.status === 404);
    const statuses = new Map((await listConsentsAsync(app, matterId)).map((c) => [c.id, c.status]));
    assert.equal(statuses.get(expired.id), "expired");
    assert.equal(statuses.get(toRevoke.id), "revoked");
    // not_yet_valid: record at now, then move the clock back before grantedAt.
    const future = await recordConsentAsync(app, matterId, CONSENT_INPUT, actor);
    env.clock.set(new Date(now.getTime() - 60_000));
    assert.equal((await listConsentsAsync(app, matterId)).find((c) => c.id === future.id)?.status, "not_yet_valid");
    env.clock.set(now);
    // Tampered record_json: insert a second consent whose JSON was changed
    // after sealing (subjectName) but whose stored hash is the original, so
    // the record no longer verifies. (consents is append-only: insert, not
    // update.)
    const c2 = {
      schema: "aletheia.consent/v1",
      id: newId("cns"),
      matterId,
      subjectName: "Jordan Example",
      scope: ["send_client_notice"],
      recipient: null,
      method: "written",
      evidenceReference: "FORM-TAMPER",
      grantedAt: now.toISOString(),
      expiresAt: null,
      recordedBy: actor.userId,
      recordedAt: now.toISOString(),
    };
    const sealed2 = sealRecord(c2);
    const tamperedJson = JSON.stringify({ ...JSON.parse(sealed2.json), subjectName: "Mallory Tamper" });
    testDb(app).run("INSERT INTO consents (id, matter_id, record_json, record_hash, created_at) VALUES (?, ?, ?, ?, ?)", c2.id, matterId, tamperedJson, sealed2.hash, now.toISOString());
    const listed = (await listConsentsAsync(app, matterId)).find((c) => c.id === c2.id);
    assert.equal(listed?.integrityVerified, false);
    assert.equal(listed?.subjectName, "Mallory Tamper");
    // Revoking on a closed matter conflicts (close via finalizeMatterAsync:
    // direct status flips are blocked, closing requires a ledger record).
    await finalizeMatterAsync(app, matterId, "closing for test", env.users.admin.id);
    await throwsCodeAsync(() => revokeConsentAsync(app, expired.id, "too late", actor), "MATTER_CLOSED");
  } finally {
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// actions: stale revision + applyRedactionsToAction
// ---------------------------------------------------------------------------

test("reviseAction rejects a stale revision; applyRedactionsToAction validates findings", async () => {
  const env = await startTestEnv();
  try {
    const app = env.app.context;
    const cw = await env.as("caseworker");
    const matter = await cw.post("/api/matters", { title: "SYNTHETIC redaction matter", category: "housing", clientName: "Jordan Example", description: "Synthetic test.", isSynthetic: true });
    const matterId = matter.body.matter.id as string;
    const content = "Dear Jordan Example,\n\nCall us at 555-201-3344.\nSynthetic test text.";
    const action = await cw.post(`/api/matters/${matterId}/actions`, {
      type: "send_client_notice",
      title: "Advice letter",
      recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" },
      content,
      recommendationId: null,
    });
    assert.equal(action.status, 201, action.text);
    const actionId = action.body.action.id as string;
    const actor = { kind: "user" as const, userId: env.users.caseworker.id };
    await throwsCodeAsync(() => reviseActionAsync(app, actionId, { title: "Changed", expectedRevision: 99 }, actor), "STALE_REVISION");
    const findings = scanText(content);
    assert.ok(findings.length >= 1, "fixture content has at least one redaction finding");
    const fp = findings[0]?.fingerprint;
    assert.ok(fp, "first finding has a fingerprint");
    await throwsCodeAsync(() => applyRedactionsToActionAsync(app, actionId, { fingerprints: ["no-such-fingerprint"], expectedRevision: 1 }, actor), "UNKNOWN_FINDINGS");
    await throwsCodeAsync(() => applyRedactionsToActionAsync(app, actionId, { fingerprints: [], expectedRevision: 1 }, actor), "NO_FINDINGS_SELECTED");
    const revised = await applyRedactionsToActionAsync(app, actionId, { fingerprints: [fp], expectedRevision: 1 }, actor);
    assert.equal(revised.revision, 2);
    assert.ok(!(await getContentAsync(app.store, revised.payloadHash))!.body.includes("555-201-3344"), "phone number is redacted");
    // Missing content row: insert an action row whose payload hash has no
    // contents row at all. actions.payload_hash FK-references contents, so
    // foreign keys are switched off on this disposable in-memory database
    // for the one insert, then switched back on.
    const ghostId = newId("act");
    const ghostNow = env.clock.now().toISOString();
    try {
      testDb(app).raw.exec("PRAGMA foreign_keys = OFF");
      testDb(app).run(
        "INSERT INTO actions (id, matter_id, action_type, title, status, revision, payload_hash, recipient_json, proposed_by, created_at, updated_at) VALUES (?, ?, 'send_client_notice', 'Ghost letter', 'draft', 1, ?, ?, ?, ?, ?)",
        ghostId, matterId, "f".repeat(64), JSON.stringify({ kind: "client", name: "Jordan Example", address: "jordan@example.invalid" }), env.users.caseworker.id, ghostNow, ghostNow,
      );
    } finally {
      testDb(app).raw.exec("PRAGMA foreign_keys = ON");
    }
    await assert.rejects(() => applyRedactionsToActionAsync(app, ghostId, { fingerprints: [fp], expectedRevision: 1 }, actor), (e: unknown) => e instanceof AppError && e.status === 404);
  } finally {
    await env.close();
  }
});

// ---------------------------------------------------------------------------
// template advisor + config validation
// ---------------------------------------------------------------------------

test("TemplateAdvisor: public_benefits files a fair-hearing request; other categories get a letter", async () => {
  const advisor = new TemplateAdvisor();
  const base = { reference: "MAT-2026-001", title: "Benefits dispute", clientName: "Jordan Example", description: "Benefits were cut without notice." };
  const benefits = await advisor.recommend({ ...base, category: "public_benefits" });
  assert.ok(benefits.output.draftContent?.startsWith("REQUEST FOR FAIR HEARING"));
  assert.equal(benefits.output.proposedActionType, "submit_agency_filing");
  assert.equal(benefits.output.proposedRecipientKind, "agency");
  assert.equal(benefits.source.isAiModel, false);
  const housing = await advisor.recommend({ ...base, category: "housing", description: "Eviction notice received." });
  assert.ok(housing.output.draftContent?.startsWith("Dear Jordan Example,"));
  assert.equal(housing.output.proposedActionType, "send_client_notice");
  assert.equal(housing.output.proposedRecipientKind, "client");
  // An unknown category falls back to the "other" next-steps text.
  const other = await advisor.recommend({ ...base, category: "weird_category" as never });
  assert.ok(other.output.draftContent?.includes("Keep copies of all documents related to this issue."));
});

test("loadConfig rejects out-of-range integers and non-boolean booleans", () => {
  assert.throws(() => loadConfig({ ALETHEIA_PORT: "abc" }), /must be an integer between/);
  assert.throws(() => loadConfig({ ALETHEIA_PORT: "99999" }), /must be an integer between/);
  assert.equal(loadConfig({ ALETHEIA_PORT: "8123" }).port, 8123);
  assert.throws(() => loadConfig({ ALETHEIA_COOKIE_SECURE: "maybe" }), /must be true or false/);
  assert.equal(loadConfig({ ALETHEIA_COOKIE_SECURE: "1" }).cookieSecure, true);
  assert.equal(loadConfig({ ALETHEIA_COOKIE_SECURE: "0" }).cookieSecure, false);
});

// ---------------------------------------------------------------------------
// TOTP store: plaintext legacy, envelope, and fail-closed branches
// ---------------------------------------------------------------------------

test("totp store: envelope-only round-trip (F11: no plaintext path, even without a configured KEK); envelope round-trip with a KEK", async () => {
  const env = await startTestEnv();
  try {
    const app = env.app.context;
    const userId = env.users.caseworker.id;
    assert.equal(await loadTotpSecretAsync(app, userId), null);
    // F11: with no configured KEK the store uses a process-ephemeral KEK —
    // the secret is STILL envelope-encrypted, never plaintext.
    assert.deepEqual(await storeTotpSecretAsync(app, userId, "JBSWY3DPEHPK3PXP", env.clock.now().toISOString()), { encrypted: true });
    const loaded = await loadTotpSecretAsync(app, userId);
    assert.equal(loaded?.secret, "JBSWY3DPEHPK3PXP");
    assert.equal(loaded?.encrypted, true);
    assert.equal(loaded?.legacy, false);
    const row = testDb(app).get<{ secret: string; secret_envelope: string | null }>("SELECT secret, secret_envelope FROM user_totp WHERE user_id = ?", userId);
    assert.equal(row?.secret, "", "plaintext column is never written");
    assert.ok(row?.secret_envelope, "envelope column carries the secret");
  } finally {
    await env.close();
  }
  const env2 = await startTestEnv({ configOverrides: { totpKekBase64: KEK_B64 } });
  try {
    const app = env2.app.context;
    const userId = env2.users.caseworker.id;
    assert.deepEqual(await storeTotpSecretAsync(app, userId, "JBSWY3DPEHPK3PXP", env2.clock.now().toISOString()), { encrypted: true });
    const loaded = await loadTotpSecretAsync(app, userId);
    // v22 (D4): KEK enrollments are owner-bound (AAD includes the user id).
    assert.deepEqual(loaded, { secret: "JBSWY3DPEHPK3PXP", enabled: false, encrypted: true, legacy: false, ownerBound: true });
    // Wrong KEK, no KEK, and a corrupt envelope all fail closed (503).
    const wrongKekApp = { ...app, config: { ...app.config, totpKekBase64: randomBytes(32).toString("base64") } } as typeof app;
    await assert.rejects(() => loadTotpSecretAsync(wrongKekApp, userId), (e: unknown) => e instanceof AppError && e.status === 503 && e.code === "TOTP_UNAVAILABLE");
    const noKekApp = { ...app, config: { ...app.config, totpKekBase64: null } } as typeof app;
    await assert.rejects(() => loadTotpSecretAsync(noKekApp, userId), (e: unknown) => e instanceof AppError && e.status === 503 && e.code === "TOTP_UNAVAILABLE");
    testDb(app).run("UPDATE user_totp SET secret_envelope = 'not-json' WHERE user_id = ?", userId);
    await assert.rejects(() => loadTotpSecretAsync(app, userId), (e: unknown) => e instanceof AppError && e.status === 503 && e.code === "TOTP_UNAVAILABLE");
  } finally {
    await env2.close();
  }
});

test("totp store: empty secret row is unreadable; a legacy plaintext row is migrated on load (F11)", async () => {
  const env = await startTestEnv();
  try {
    const app = env.app.context;
    const userId = env.users.caseworker.id;
    testDb(app).run("INSERT INTO user_totp (user_id, secret, secret_envelope, enabled, created_at, verified_at) VALUES (?, '', NULL, 0, ?, NULL)", userId, env.clock.now().toISOString());
    await assert.rejects(() => loadTotpSecretAsync(app, userId), (e: unknown) => e instanceof AppError && e.status === 503 && e.code === "TOTP_UNAVAILABLE");
  } finally {
    await env.close();
  }
  const env2 = await startTestEnv();
  try {
    const app = env2.app.context;
    const userId = env2.users.caseworker.id;
    // Simulate a pre-F11 database row: plaintext secret, no envelope.
    testDb(app).run("INSERT INTO user_totp (user_id, secret, secret_envelope, enabled, created_at, verified_at) VALUES (?, 'JBSWY3DPEHPK3PXP', NULL, 0, ?, NULL)", userId, env2.clock.now().toISOString());
    const loaded = await loadTotpSecretAsync(app, userId);
    assert.equal(loaded?.secret, "JBSWY3DPEHPK3PXP", "the legacy secret still loads");
    // F11: loading a legacy row migrates it — plaintext cleared, envelope written.
    const row = testDb(app).get<{ secret: string; secret_envelope: string | null }>("SELECT secret, secret_envelope FROM user_totp WHERE user_id = ?", userId);
    assert.equal(row?.secret, "", "plaintext column cleared by migration on load");
    assert.ok(row?.secret_envelope, "envelope written by migration on load");
  } finally {
    await env2.close();
  }
});

// ---------------------------------------------------------------------------
// revocation list: malformed branch, accessors, signing input
// ---------------------------------------------------------------------------

test("revocation list: malformed lists, revokedKeyIds, signing input", async () => {
  const env = await startTestEnv();
  try {
    const store = env.app.context.keystore;
    const now = env.clock.now().toISOString();
    const list = signRevocationList(store, { issuer: "Test Legal Aid (synthetic)", issuedAt: now, entries: [{ keyId: store.activeKeyId, revokedAt: now, reason: "suspected compromise" }] });
    assert.equal(verifyRevocationListSignature(list, store.list()).valid, true);
    assert.deepEqual([...revokedKeyIds(list)], [store.activeKeyId]);
    assert.equal(isKeyRevoked(null, store.activeKeyId), false);
    assert.equal(isKeyRevoked(list, "key-someone-else"), false);
    // Malformed: null, wrong format, entries not an array.
    assert.deepEqual(verifyRevocationListSignature(null as never, store.list()), { valid: false, reason: "MALFORMED_REVOCATION_LIST" });
    assert.deepEqual(verifyRevocationListSignature({ ...list, format: "other/v1" } as never, store.list()), { valid: false, reason: "MALFORMED_REVOCATION_LIST" });
    assert.deepEqual(verifyRevocationListSignature({ ...list, entries: "nope" } as never, store.list()), { valid: false, reason: "MALFORMED_REVOCATION_LIST" });
    // Signing input is deterministic and starts with the signature domain.
    const input = revocationSigningInput(list);
    assert.ok(input instanceof Uint8Array);
    assert.equal(new TextDecoder().decode(input.slice(0, SIGNATURE_DOMAIN.length)), SIGNATURE_DOMAIN);
  } finally {
    await env.close();
  }
});
