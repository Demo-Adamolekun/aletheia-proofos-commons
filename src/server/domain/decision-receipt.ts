// SPDX-License-Identifier: MPL-2.0
//
// Decision Receipt DR-1 — the signed receipt issued for one
// authorized, recorded decision.
//
// A receipt binds the decision to the evaluation that authorized
// it, the human authority who decided it, the policy version in
// force, and the matter's event-chain head at issuance. It is
// signed with the tenant's asymmetric event-signing key (Ed25519)
// so any holder of the public key can verify it offline — no
// shared secret, no server access. (The legacy export-receipt
// HMAC design, under which the verifier needed the secret, is
// recorded as defective in docs/V16_AUDIT.md §3.2 and is not
// repeated here.)
//
// A receipt carries the recorded outcome and its bindings only:
// no computed per-person score, and no M0-quarantined quantity,
// is computed, stored, shown, or exported by this module.
//
// Verification establishes that the receipt was signed by the
// named key, that its payload is unchanged, and that its bindings
// match the records presented with it. It does not establish
// that the underlying decision was correct.

import { createHash, sign as edSign, verify as edVerify } from "node:crypto";

export const DECISION_RECEIPT_FORMAT = "aletheia.decision-receipt/v1";

export interface DecisionReceiptPayload {
  receiptId: string;
  tenantId: string;
  matterId: string;
  matterReference: string;
  decisionId: string;
  outcome: string;
  evaluationHash: string;
  decidedBy: { actorId: string; role: string };
  policyVersion: string;
  chainHeadHash: string;
  issuedAt: string;
}

export interface DecisionReceipt extends DecisionReceiptPayload {
  format: typeof DECISION_RECEIPT_FORMAT;
  recordHash: string;
  signature: string; // base64 Ed25519 signature over recordHash (utf8)
  signingKeyId: string;
}

/** Canonical JSON: object keys sorted recursively, no whitespace. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

export function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

export function decisionReceiptRecordHash(payload: DecisionReceiptPayload): string {
  return sha256Hex(canonicalJson({ format: DECISION_RECEIPT_FORMAT, ...payload }));
}

export interface DecisionBindings {
  evaluationHash: string;
  decidedBy: { actorId: string; role: string };
  policyVersion: string;
  chainHeadHash: string;
}

/**
 * Issue a receipt for a recorded decision. Fail-closed: every
 * binding must be present and well-formed, or no receipt exists.
 * `signingKey` is the tenant event-signing private key (Ed25519),
 * supplied by the caller's key seam; this module never loads keys.
 */
export interface DecisionReceiptInput {
  receiptId: string;
  tenantId: string;
  matterId: string;
  matterReference: string;
  decisionId: string;
  outcome: string;
  issuedAt: string;
  bindings: DecisionBindings;
}

function buildPayload(input: DecisionReceiptInput): DecisionReceiptPayload {
  const b = input.bindings;
  for (const [name, v] of Object.entries({
    evaluationHash: b?.evaluationHash,
    policyVersion: b?.policyVersion,
    chainHeadHash: b?.chainHeadHash,
    "decidedBy.actorId": b?.decidedBy?.actorId,
    "decidedBy.role": b?.decidedBy?.role,
  })) {
    if (typeof v !== "string" || v.length === 0) {
      throw new Error(`decision receipt issuance refused: missing binding ${name}`);
    }
  }
  for (const [name, v] of Object.entries({ evaluationHash: b.evaluationHash, chainHeadHash: b.chainHeadHash })) {
    if (!/^[0-9a-f]{64}$/.test(v)) throw new Error(`decision receipt issuance refused: ${name} is not a SHA-256 hex digest`);
  }
  return {
    receiptId: input.receiptId,
    tenantId: input.tenantId,
    matterId: input.matterId,
    matterReference: input.matterReference,
    decisionId: input.decisionId,
    outcome: input.outcome,
    evaluationHash: b.evaluationHash,
    decidedBy: b.decidedBy,
    policyVersion: b.policyVersion,
    chainHeadHash: b.chainHeadHash,
    issuedAt: input.issuedAt,
  };
}

export function issueDecisionReceipt(
  input: DecisionReceiptInput,
  signingKey: { privateKey: Parameters<typeof edSign>[2]; keyId: string },
): DecisionReceipt {
  const payload = buildPayload(input);
  const recordHash = decisionReceiptRecordHash(payload);
  const signature = edSign(null, Buffer.from(recordHash, "utf8"), signingKey.privateKey).toString("base64");
  return { format: DECISION_RECEIPT_FORMAT, ...payload, recordHash, signature, signingKeyId: signingKey.keyId };
}

/** Anything that can sign raw bytes with an Ed25519 key and name the key: the
 *  file event KeyStore and the key-service AsyncSigner both qualify. */
export interface ReceiptSigner {
  sign(message: Uint8Array): Promise<{ keyId: string; signature: Buffer }> | { keyId: string; signature: Buffer };
}

/**
 * Issue a receipt through a ReceiptSigner (the platform's event-signing
 * seam). Same fail-closed binding validation as issueDecisionReceipt;
 * a signer that cannot sign throws, and no receipt exists.
 */
export async function issueDecisionReceiptWithSigner(
  input: DecisionReceiptInput,
  signer: ReceiptSigner,
): Promise<DecisionReceipt> {
  const payload = buildPayload(input);
  const recordHash = decisionReceiptRecordHash(payload);
  const { keyId, signature } = await signer.sign(Buffer.from(recordHash, "utf8"));
  if (!keyId) throw new Error("decision receipt issuance refused: signer returned no key id");
  return { format: DECISION_RECEIPT_FORMAT, ...payload, recordHash, signature: signature.toString("base64"), signingKeyId: keyId };
}

export interface DecisionReceiptCheck {
  id: string;
  ok: boolean;
  message: string;
}

export interface DecisionReceiptVerification {
  valid: boolean;
  checks: DecisionReceiptCheck[];
}

/**
 * Verify a receipt against a trusted public key. Pure: no I/O, no
 * shared secret. Binding checks against a presented evidence
 * package are the verifier's additional step (DR-2), not this
 * function's — this function establishes signature, payload
 * integrity, and format only, and says so in its check ids.
 */
export function verifyDecisionReceipt(
  receipt: DecisionReceipt,
  publicKey: Parameters<typeof edVerify>[2],
): DecisionReceiptVerification {
  const checks: DecisionReceiptCheck[] = [];
  const formatOk = receipt?.format === DECISION_RECEIPT_FORMAT;
  checks.push({ id: "receipt.format", ok: formatOk, message: formatOk ? `format is ${DECISION_RECEIPT_FORMAT}` : "unrecognized receipt format" });

  const { format: _f, recordHash, signature, signingKeyId: _k, ...payload } = receipt ?? ({} as DecisionReceipt);
  const recomputed = formatOk ? decisionReceiptRecordHash(payload as DecisionReceiptPayload) : "";
  const hashOk = formatOk && recomputed === recordHash;
  checks.push({ id: "receipt.record-hash", ok: hashOk, message: hashOk ? "record hash recomputes from the payload" : "record hash does not recompute from the payload" });

  let sigOk = false;
  if (hashOk) {
    try {
      sigOk = edVerify(null, Buffer.from(recordHash, "utf8"), publicKey, Buffer.from(signature, "base64"));
    } catch {
      sigOk = false;
    }
  }
  checks.push({ id: "receipt.signature", ok: sigOk, message: sigOk ? "Ed25519 signature verifies against the trusted public key" : "signature does not verify against the trusted public key" });

  return { valid: checks.every((c) => c.ok), checks };
}
