// Deterministic replay of a recorded gate evaluation.
//
// Replay re-runs the pure decision function on the exact input snapshot stored in the signed
// evaluation, under the exact policy version it names, and compares the result field by field.
// What a successful replay shows: the recorded decision follows deterministically from the
// recorded inputs under the recorded policy. What it does not show: that the recorded inputs were
// a truthful picture of the world (see docs/CRYPTOGRAPHY.md §6).
//
// Async Postgres cutover (v21, full): the synchronous loadEvaluation / replayEvaluation
// (SQLite, app.db) are deleted. Replay now runs on the v21 store (Postgres by default;
// SqliteStore fallback), with the async event append.

import { canonicalize } from "../../../core/canonical.js";
import { decide, ENGINE } from "../../../core/gate-decision.js";
import type { AppContext } from "../context.js";
import { appendEventAsync, matterScope } from "../events.js";
import { recordHash, sha256Hex } from "../crypto/hash.js";
import { envelopeHash, signPayloadForPurposeAsync, verifyEnvelope, type Envelope } from "../crypto/signing.js";
import type { KeyMetadata } from "../crypto/keystore.js";
import { newId, notFound } from "../util.js";
import { getPolicyVersionAsync } from "../domain/policies.js";
import type { ReleaseGateEvaluation } from "./records.js";

export interface ReplayVerification {
  schema: "aletheia.replay-verification/v1";
  replayId: string;
  matterId: string;
  evaluationId: string;
  evaluationEnvelopeHash: string;
  signatureValid: boolean;
  snapshotHashMatches: boolean;
  policyDefinitionHashMatches: boolean;
  recorded: { decision: string; reasons: string[]; checksHash: string };
  recomputed: { decision: string; reasons: string[]; checksHash: string };
  matches: boolean;
  engine: { name: string; version: string };
  replayedBy: string;
  replayedAt: string;
}

export async function loadEvaluationAsync(app: AppContext, evaluationId: string): Promise<{ envelope: Envelope<ReleaseGateEvaluation>; storedHash: string }> {
  const row = await app.store.get<{ envelope_json: string; envelope_hash: string }>("SELECT envelope_json, envelope_hash FROM gate_evaluations WHERE id = ?", evaluationId);
  if (!row) throw notFound("Evaluation");
  return { envelope: JSON.parse(row.envelope_json) as Envelope<ReleaseGateEvaluation>, storedHash: row.envelope_hash };
}

export interface RecordedDecisionReplay {
  signatureValid: boolean;
  snapshotHashMatches: boolean;
  policyDefinitionHashMatches: boolean;
  recorded: { decision: string; reasons: string[]; checksHash: string };
  recomputed: { decision: string; reasons: string[]; checksHash: string };
  matches: boolean;
  /** One entry per failed component, in check order; empty when the replay matches. */
  failures: string[];
}

/**
 * Replay a recorded gate evaluation without persisting anything: verify the envelope
 * signature against the trusted keys, check the stored snapshot hash, check the recorded
 * policy version's definition hash, re-run the pure decision function on the recorded
 * snapshot under the recorded policy version, and compare decision, reasons and checks
 * hash field by field — exactly the comparisons replayEvaluationAsync records. `policy`
 * is the recorded policy version as loaded by the caller (null when it no longer exists).
 * The dispatchers enforce this at release: an authorizing evaluation that does not
 * reproduce is refused before anything is sent.
 */
export function replayRecordedDecision(
  envelope: Envelope<ReleaseGateEvaluation>,
  policy: { definition: Parameters<typeof decide>[1]; definitionHash: string; integrityVerified: boolean } | null,
  trustedKeys: readonly KeyMetadata[],
): RecordedDecisionReplay {
  const ev = envelope.payload;
  const signatureValid = verifyEnvelope(envelope, trustedKeys).valid;
  const snapshotHashMatches = recordHash(ev.inputSnapshot) === ev.inputSnapshotHash;
  const policyDefinitionHashMatches = !!policy && policy.integrityVerified && policy.definitionHash === ev.policyRef.definitionHash;
  const result = decide(ev.inputSnapshot, policy?.definition ?? null);
  const recorded = { decision: ev.decision, reasons: ev.reasons, checksHash: sha256Hex(canonicalize(ev.checks)) };
  const recomputed = { decision: result.decision, reasons: result.reasons, checksHash: sha256Hex(canonicalize(result.checks)) };
  const failures: string[] = [];
  if (!signatureValid) failures.push("the evaluation envelope signature does not verify");
  if (!snapshotHashMatches) failures.push("the recorded snapshot hash does not match the stored snapshot");
  if (!policyDefinitionHashMatches) failures.push("the recorded policy definition hash does not match the stored policy version");
  if (recorded.decision !== recomputed.decision) failures.push(`the replayed decision is ${recomputed.decision}, not the recorded ${recorded.decision}`);
  if (recorded.checksHash !== recomputed.checksHash) failures.push("the replayed checks differ from the recorded checks");
  if (canonicalize(recorded.reasons) !== canonicalize(recomputed.reasons)) failures.push("the replayed reasons differ from the recorded reasons");
  return { signatureValid, snapshotHashMatches, policyDefinitionHashMatches, recorded, recomputed, matches: failures.length === 0, failures };
}

export async function replayEvaluationAsync(app: AppContext, evaluationId: string, replayedBy: string): Promise<{ envelope: Envelope<ReplayVerification>; envelopeHash: string }> {
  const { envelope } = await loadEvaluationAsync(app, evaluationId);
  const ev = envelope.payload;
  const policyRow = await getPolicyVersionAsync(app.store, ev.policyRef.policyId, ev.policyRef.version);
  const replay = replayRecordedDecision(
    envelope,
    policyRow ? { definition: policyRow.record.definition, definitionHash: policyRow.record.definitionHash, integrityVerified: policyRow.integrityVerified } : null,
    app.keystore.list(),
  );
  const { signatureValid, snapshotHashMatches, policyDefinitionHashMatches, recorded, recomputed, matches } = replay;
  const now = app.clock.now().toISOString();
  const payload: ReplayVerification = {
    schema: "aletheia.replay-verification/v1",
    replayId: newId("rpl"),
    matterId: ev.matterId,
    evaluationId,
    evaluationEnvelopeHash: envelopeHash(envelope),
    signatureValid,
    snapshotHashMatches,
    policyDefinitionHashMatches,
    recorded,
    recomputed,
    matches,
    engine: { ...ENGINE },
    replayedBy,
    replayedAt: now,
  };
  return app.store.transaction(async (tx) => {
    const signed = await signPayloadForPurposeAsync(app.releaseSigner, payload, now, "release");
    const hash = envelopeHash(signed);
    await tx.run(
      "INSERT INTO replay_verifications (id, matter_id, evaluation_id, envelope_json, envelope_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      payload.replayId,
      payload.matterId,
      evaluationId,
      JSON.stringify(signed),
      hash,
      now,
    );
    await appendEventAsync(tx, {
      scope: matterScope(payload.matterId),
      type: "replay.recorded",
      actor: { kind: "user", userId: replayedBy },
      occurredAt: now,
      subjectHash: hash,
      payload: { replayId: payload.replayId, evaluationId, matches, envelopeHash: hash },
    }, { eventKeys: app.store.eventKeys });
    return { envelope: signed, envelopeHash: hash };
  });
}
