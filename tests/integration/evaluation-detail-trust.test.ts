// Regression: GET /api/evaluations/:evaluationId must verify the stored
// envelope against the EFFECTIVE trust set, not the file keystore alone.
//
// Live defect (2026-12-31, reseeded demo, matter M-2027-282942): gate
// evaluations are signed by the app's release signer — in a key-service
// deployment that is the key service (ed25519:c459311d…), whose public
// metadata is NOT in the file keystore's keyset.json. The detail route
// verified against ctx.app.keystore.list() only, so the decision detail
// displayed "signature check: INVALID (UNKNOWN_KEY)" for envelopes the
// gate itself, the release path and both standalone verifiers all accept.
//
// This test reproduces the same structural shape without a key service:
// the harness app binds a SEPARATE matter-events keystore to the store
// (store.eventKeys), distinct from the release file keystore
// (app.keystore). An evaluation envelope signed by the matter-events key
// is reachable only through the event-key trust channel
// (eventKeysForPublication), exactly as the key-service key is reachable
// only through the gate's signer/trust union in production.
//
// Pins both directions:
//  - signed by a key in the effective trust set (event channel) → valid;
//  - signed by the release file keystore itself → valid (no regression);
//  - signed by a key in NO trust source → INVALID (UNKNOWN_KEY) — the
//    check is not weakened.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startTestEnv } from "../helpers/harness.js";
import { KeyStore } from "../../src/server/crypto/keystore.js";
import { FileKeyStoreAsyncSigner } from "../../src/server/crypto/signer.js";
import { envelopeHash, signPayloadForPurposeAsync, type Envelope } from "../../src/server/crypto/signing.js";

interface EvaluationPayload {
  schema: "aletheia.release-gate-evaluation/v1";
  evaluationId: string;
  matterId: string;
  actionId: string;
  phase: "execute";
  origin: "api";
  decision: "PERMIT";
  evaluatedAt: string;
}

test("evaluation detail verifies against the effective trust set, not the file keystore alone", async () => {
  const env = await startTestEnv();
  const strangerDir = mkdtempSync(join(tmpdir(), "aletheia-stranger-keys-"));
  try {
    const cw = await env.as("caseworker");
    const matter = await cw.post("/api/matters", {
      title: "SYNTHETIC evaluation-detail trust matter",
      category: "housing",
      clientName: "Jordan Example",
      description: "Synthetic test.",
      isSynthetic: true,
    });
    assert.equal(matter.status, 201, `create matter: ${matter.text}`);
    const matterId: string = matter.body.matter.id;
    const action = await cw.post(`/api/matters/${matterId}/actions`, {
      type: "send_client_notice",
      title: "Advice letter",
      recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" },
      content: "Synthetic content for the trust-set regression test.",
      recommendationId: null,
    });
    assert.equal(action.status, 201, `create action: ${action.text}`);
    const actionId: string = action.body.action.id;

    const ctx = env.app.context;
    const now = env.clock.now().toISOString();

    const insertEvaluation = (envelope: Envelope<EvaluationPayload>): void => {
      ctx.db.run(
        "INSERT INTO gate_evaluations (id, matter_id, action_id, phase, origin, decision, envelope_json, envelope_hash, evaluated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        envelope.payload.evaluationId,
        matterId,
        actionId,
        envelope.payload.phase,
        envelope.payload.origin,
        envelope.payload.decision,
        JSON.stringify(envelope),
        envelopeHash(envelope),
        envelope.payload.evaluatedAt,
      );
    };
    const payloadFor = (evaluationId: string): EvaluationPayload => ({
      schema: "aletheia.release-gate-evaluation/v1",
      evaluationId,
      matterId,
      actionId,
      phase: "execute",
      origin: "api",
      decision: "PERMIT",
      evaluatedAt: now,
    });

    // -- Direction 1: signed by the matter-events key — in the effective
    // trust set via the event channel, NOT in the release file keystore.
    const eventKeys = ctx.store.eventKeys;
    assert.ok(eventKeys, "the harness app must bind a matter-event keystore to the store");
    assert.ok(
      !ctx.keystore.list().some((k) => k.keyId === eventKeys.activeKeyId),
      "precondition: the event signer's key must be absent from the release file keystore (the live defect's shape)",
    );
    const eventSigned = await signPayloadForPurposeAsync(
      new FileKeyStoreAsyncSigner(eventKeys),
      payloadFor("gev_trust_event_channel"),
      now,
      "release",
    );
    insertEvaluation(eventSigned);
    const viaEventChannel = await cw.get("/api/evaluations/gev_trust_event_channel");
    assert.equal(viaEventChannel.status, 200, `detail (event channel): ${viaEventChannel.text}`);
    assert.equal(viaEventChannel.body.signatureCheck.valid, true, `event-channel signature must verify: ${viaEventChannel.text}`);
    assert.equal(viaEventChannel.body.signatureCheck.reason, "OK");

    // -- Direction 2 (no regression): signed by the release file keystore
    // itself — the file-deployment shape that always worked.
    const releaseSigned = await signPayloadForPurposeAsync(
      new FileKeyStoreAsyncSigner(ctx.keystore),
      payloadFor("gev_trust_release_keystore"),
      now,
      "release",
    );
    insertEvaluation(releaseSigned);
    const viaRelease = await cw.get("/api/evaluations/gev_trust_release_keystore");
    assert.equal(viaRelease.status, 200, `detail (release keystore): ${viaRelease.text}`);
    assert.equal(viaRelease.body.signatureCheck.valid, true, `release-keystore signature must verify: ${viaRelease.text}`);

    // -- Direction 3: signed by a stranger key in NO trust source — the
    // check must still fail closed with UNKNOWN_KEY.
    const stranger = KeyStore.initialize(strangerDir, null, now).store;
    const strangerSigned = await signPayloadForPurposeAsync(
      new FileKeyStoreAsyncSigner(stranger),
      payloadFor("gev_trust_stranger"),
      now,
      "release",
    );
    insertEvaluation(strangerSigned);
    const viaStranger = await cw.get("/api/evaluations/gev_trust_stranger");
    assert.equal(viaStranger.status, 200, `detail (stranger): ${viaStranger.text}`);
    assert.equal(viaStranger.body.signatureCheck.valid, false, "an untrusted key must not verify");
    assert.equal(viaStranger.body.signatureCheck.reason, "UNKNOWN_KEY");
  } finally {
    await env.close();
    rmSync(strangerDir, { recursive: true, force: true });
  }
});
