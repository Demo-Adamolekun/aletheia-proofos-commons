// SPDX-License-Identifier: MPL-2.0
// WebAuthn assertions over decisions (v23 Phase 5, F12).
//
// An approval, rejection or redaction review is attributable to a PERSON,
// not to the server, when it carries the reviewer's own passkey assertion
// over the decision. The assertion's WebAuthn challenge is the decision
// digest: base64url(SHA-256(canonical {
//   schema: "aletheia.decision-assertion/v1", kind, actionId,
//   actionRevision, payloadHash, decision, reviewerId })). The digest is
// computable by anyone from the record's own fields, so both offline
// verifiers recompute it and check the assertion against the reviewer's
// registered credential public key — no server round-trip, no trust in
// the database. An approval inserted straight into the database has no
// assertion (and cannot forge one without the reviewer's private key),
// so it fails verification (see docs/EVIDENCE_FORMAT.md Phase 5 addendum).

import { createHash } from "node:crypto";
import { canonicalize } from "../../../core/canonical.js";
import type { AppContext } from "../context.js";
import { AppError } from "../util.js";
import { b64urlEncode, verifyAssertionForUserAsync, type AssertionInput } from "./webauthn.js";

export interface DecisionAssertion {
  credentialId: string;
  authenticatorData: string;
  clientDataJson: string;
  signature: string;
  rpId: string;
}

export interface DecisionBinding {
  kind: "approval" | "redaction-review";
  actionId: string;
  actionRevision: number;
  payloadHash: string;
  decision: string;
  reviewerId: string;
}

export function decisionDigest(binding: DecisionBinding): string {
  const canonical = canonicalize({
    schema: "aletheia.decision-assertion/v1",
    kind: binding.kind,
    actionId: binding.actionId,
    actionRevision: binding.actionRevision,
    payloadHash: binding.payloadHash,
    decision: binding.decision,
    reviewerId: binding.reviewerId,
  });
  return b64urlEncode(createHash("sha256").update(canonical, "utf8").digest());
}

export function toAssertionInput(assertion: DecisionAssertion): AssertionInput {
  return {
    credentialIdB64: assertion.credentialId,
    authenticatorDataB64: assertion.authenticatorData,
    clientDataJsonB64: assertion.clientDataJson,
    signatureB64: assertion.signature,
  };
}

/** Verify a decision assertion server-side at record time (fail closed). */
export async function verifyDecisionAssertionAsync(app: AppContext, binding: DecisionBinding, assertion: DecisionAssertion): Promise<void> {
  if (assertion.rpId !== app.config.webauthnRpId) {
    throw new AppError(400, "WEBAUTHN_RP_MISMATCH", "The assertion was made for a different relying party.");
  }
  await verifyAssertionForUserAsync(app, binding.reviewerId, toAssertionInput(assertion), { expectedChallenge: decisionDigest(binding) });
}

/** Must this reviewer present an assertion? Passkeys are the default for reviewers. */
export async function assertionRequiredAsync(app: AppContext, userId: string): Promise<boolean> {
  if (app.config.requireApproverAssertions) return true;
  const cred = await app.store.get<{ n: number }>("SELECT COUNT(*) AS n FROM webauthn_credentials WHERE user_id = ?", userId);
  return Number(cred?.n ?? 0) > 0;
}
