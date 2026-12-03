// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Aletheia ProofOS v23 (F6) — C2SP checkpoints, witness cosignatures,
// heartbeat scheduling and gap detection.
//
// Standards read before implementing (2026-12-01): RFC 3161 (Time-Stamp
// Protocol — see src/server/crypto/tsa.ts), RFC 9162 (Certificate
// Transparency v2 — Merkle tree, inclusion/consistency proofs; the tree
// itself is core/merkle-log.js), C2SP signed-note v1.1.0, C2SP
// tlog-checkpoint v1.1.0, C2SP tlog-cosignature v1.1.0 and C2SP
// tlog-witness v1.1.0 (formats in core/checkpoint-note.js).
//
// A checkpoint here is a C2SP signed note whose text is
//   <origin>\n<treeSize>\n<base64 root>\naletheia-timestamp <ISO>\n
// signed by the Phase 1 checkpoint-purpose key as an Ed25519 log
// signature (type 0x01, over the note text). The `aletheia-timestamp`
// extension line is what makes heartbeat checkpoints distinct when the
// tree has not grown (Ed25519 log signatures carry no timestamp in
// C2SP); Ed25519 witness cosignatures (type 0x04) cover extension lines.
// Witnesses are C2SP cosigners: a witness verifies consistency with the
// last checkpoint it cosigned, then returns a timestamped cosignature
// line. NO independent witness operators exist yet (2026-12-01): this
// module implements the format, a cosigner for tests/operators, and
// verification; production checkpoints are published from CI to the
// public checkpoint repository (operator-adjacent — see ADR 041).

import { createHash, createPublicKey, verify as edVerify } from "node:crypto";
import {
  NOTE_SIG_TYPE_COSIGNATURE, NOTE_SIG_TYPE_ED25519, b64, checkpointText, cosignatureMessage,
  joinCosignature, noteKeyId, parseCheckpointText, parseSignedNote, parseVkey, signatureLine,
  splitCosignature, unb64, formatVkey,
} from "../../../core/checkpoint-note.js";
import type { Signer } from "../crypto/signer.js";

export const DEFAULT_CHECKPOINT_ORIGIN = "aletheia-proofos/transparency-log";
export const DEFAULT_CHECKPOINT_INTERVAL_MS = 5 * 60 * 1000;
export const TIMESTAMP_EXTENSION_PREFIX = "aletheia-timestamp ";

export function sha256Sync(data: Uint8Array): Uint8Array {
  return new Uint8Array(createHash("sha256").update(data).digest());
}
function rawPub(signer: Signer): Buffer {
  return Buffer.from(signer.activeKeyMetadata().publicKey, "base64url");
}
function edVerifyRaw(pubRaw: Uint8Array, message: Uint8Array, signature: Uint8Array): boolean {
  try {
    const key = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: Buffer.from(pubRaw).toString("base64url") }, format: "jwk" });
    return edVerify(null, Buffer.from(message), key, Buffer.from(signature));
  } catch { return false; }
}

/** Log vkey (type 0x01) for a checkpoint signer, for verifier configuration. */
export function logVkey(origin: string, signer: Signer): string {
  return formatVkey(origin, NOTE_SIG_TYPE_ED25519, rawPub(signer), sha256Sync);
}

/**
 * Sign a checkpoint note for (treeSize, rootHashHex) at `nowIso`.
 * The signer MUST be the checkpoint-purpose key (Phase 1); its C2SP key
 * name is the log origin.
 */
export function signCheckpointNote(signer: Signer, input: { origin?: string; treeSize: number; rootHashHex: string; nowIso: string }): string {
  const origin = input.origin ?? DEFAULT_CHECKPOINT_ORIGIN;
  const text = checkpointText(origin, input.treeSize, Buffer.from(input.rootHashHex, "hex"), [`${TIMESTAMP_EXTENSION_PREFIX}${input.nowIso}`]);
  const { signature } = signer.sign(new TextEncoder().encode(text));
  const keyId = noteKeyId(origin, NOTE_SIG_TYPE_ED25519, rawPub(signer), sha256Sync);
  return `${text}\n${signatureLine(origin, keyId, signature)}`;
}

export interface ParsedCheckpoint {
  origin: string; treeSize: number; rootHashHex: string; extensions: string[];
  timestampIso: string | null; text: string;
  signatures: { name: string; keyId: Uint8Array; signature: Uint8Array }[];
}

/** Parse a checkpoint signed note; null when malformed. */
export function parseCheckpointNote(note: string): ParsedCheckpoint | null {
  const parsed = parseSignedNote(note);
  if (!parsed) return null;
  const body = parseCheckpointText(parsed.text);
  if (!body) return null;
  const tsLine = body.extensions.find((e) => e.startsWith(TIMESTAMP_EXTENSION_PREFIX));
  return {
    origin: body.origin!, treeSize: body.treeSize,
    rootHashHex: Buffer.from(body.rootBytes).toString("hex"),
    extensions: body.extensions,
    timestampIso: tsLine ? tsLine.slice(TIMESTAMP_EXTENSION_PREFIX.length) : null as string | null,
    text: parsed.text, signatures: parsed.signatures,
  };
}

/** Verify the Ed25519 log signature (type 0x01) against a log vkey. */
export function verifyCheckpointLogSignature(note: string, vkey: string): { ok: boolean; reason: string } {
  const vk = parseVkey(vkey);
  if (!vk || vk.type !== NOTE_SIG_TYPE_ED25519) return { ok: false, reason: "BAD_LOG_VKEY" };
  const cp = parseCheckpointNote(note);
  if (!cp) return { ok: false, reason: "MALFORMED_CHECKPOINT" };
  if (cp.origin !== vk.name) return { ok: false, reason: "ORIGIN_MISMATCH" };
  const expectedId = noteKeyId(vk.name, NOTE_SIG_TYPE_ED25519, vk.publicKey, sha256Sync);
  const line = cp.signatures.find((s) => s.name === vk.name && Buffer.from(s.keyId).equals(Buffer.from(expectedId)));
  if (!line) return { ok: false, reason: "NO_LOG_SIGNATURE" };
  return edVerifyRaw(vk.publicKey, new TextEncoder().encode(cp.text), line.signature)
    ? { ok: true, reason: "OK" } : { ok: false, reason: "BAD_LOG_SIGNATURE" };
}

/**
 * A C2SP witness cosigner (Ed25519, type 0x04). Tracks the last
 * checkpoint it cosigned per origin and refuses to cosign a checkpoint
 * that is not consistent with it — the caller supplies the consistency
 * verdict (computed from a Merkle consistency proof, e.g. by the log's
 * transparency-log-pg helpers) so this class stays storage-free.
 * Used by tests and by any future witness operator; no production
 * witness operator exists yet.
 */
export class WitnessCosigner {
  private last = new Map<string, { treeSize: number; rootHashHex: string }>();
  constructor(
    readonly name: string,
    private readonly signer: Signer,
  ) {}
  vkey(): string {
    return formatVkey(this.name, NOTE_SIG_TYPE_COSIGNATURE, rawPub(this.signer), sha256Sync);
  }
  lastCosigned(origin: string): { treeSize: number; rootHashHex: string } | null {
    return this.last.get(origin) ?? null;
  }
  /**
   * Cosign `note`. `consistent` must be the result of checking a
   * consistency proof from this witness's last checkpoint to `note`
   * (true when there is no prior checkpoint, or sizes are equal with
   * equal roots). Returns the cosignature LINE to append to the note.
   */
  cosign(note: string, opts: { consistent: boolean; nowSeconds: number }): string {
    const cp = parseCheckpointNote(note);
    if (!cp) throw new Error("witness: malformed checkpoint");
    const prev = this.last.get(cp.origin);
    if (prev && cp.treeSize < prev.treeSize) throw new Error("witness: checkpoint size regressed");
    if (prev && cp.treeSize === prev.treeSize && cp.rootHashHex !== prev.rootHashHex) throw new Error("witness: same-size root mismatch (possible fork)");
    if (!opts.consistent) throw new Error("witness: checkpoint is not consistent with the last cosigned checkpoint");
    const { signature } = this.signer.sign(cosignatureMessage(cp.text, opts.nowSeconds));
    const value = joinCosignature(opts.nowSeconds, signature);
    const keyId = noteKeyId(this.name, NOTE_SIG_TYPE_COSIGNATURE, rawPub(this.signer), sha256Sync);
    this.last.set(cp.origin, { treeSize: cp.treeSize, rootHashHex: cp.rootHashHex });
    return signatureLine(this.name, keyId, value);
  }
}

/** Verify one witness cosignature line on a checkpoint against a witness vkey (type 0x04). */
export function verifyWitnessCosignature(note: string, vkey: string): { ok: boolean; reason: string; timestampSeconds?: number } {
  const vk = parseVkey(vkey);
  if (!vk || vk.type !== NOTE_SIG_TYPE_COSIGNATURE) return { ok: false, reason: "BAD_WITNESS_VKEY" };
  const cp = parseCheckpointNote(note);
  if (!cp) return { ok: false, reason: "MALFORMED_CHECKPOINT" };
  const expectedId = noteKeyId(vk.name, NOTE_SIG_TYPE_COSIGNATURE, vk.publicKey, sha256Sync);
  const line = cp.signatures.find((s) => s.name === vk.name && Buffer.from(s.keyId).equals(Buffer.from(expectedId)));
  if (!line) return { ok: false, reason: "NO_COSIGNATURE" };
  const split = splitCosignature(line.signature);
  if (!split) return { ok: false, reason: "BAD_COSIGNATURE_FORMAT" };
  const ok = edVerifyRaw(vk.publicKey, cosignatureMessage(cp.text, split.timestampSeconds), split.signature);
  return ok ? { ok: true, reason: "OK", timestampSeconds: split.timestampSeconds } : { ok: false, reason: "BAD_COSIGNATURE" };
}

/** Append cosignature lines to a checkpoint note (returns a new note). */
export function appendCosignatures(note: string, lines: string[]): string {
  const trimmed = note.endsWith("\n") ? note : `${note}\n`;
  return trimmed + lines.map((l) => (l.endsWith("\n") ? l : `${l}\n`)).join("");
}

/**
 * Heartbeat-gap detection: given checkpoint timestamps (ISO, ascending)
 * and the expected interval, return every gap longer than
 * `maxGapMs` (default 2× interval) — including the trailing gap from the
 * last checkpoint to `nowIso` when supplied. A gap means checkpointing
 * stopped (or checkpoints were withheld): either is detectable here.
 */
export function detectHeartbeatGaps(timestampsIso: string[], intervalMs: number, nowIso?: string, maxGapMs?: number): { fromIso: string; toIso: string; gapMs: number }[] {
  const limit = maxGapMs ?? intervalMs * 2;
  const gaps: { fromIso: string; toIso: string; gapMs: number }[] = [];
  const points = nowIso ? [...timestampsIso, nowIso] : [...timestampsIso];
  for (let i = 1; i < points.length; i += 1) {
    const gap = Date.parse(points[i]!) - Date.parse(points[i - 1]!);
    if (Number.isFinite(gap) && gap > limit) gaps.push({ fromIso: points[i - 1]!, toIso: points[i]!, gapMs: gap });
  }
  return gaps;
}

/**
 * Checkpoint scheduler: signs a checkpoint every `intervalMs`
 * (default 5 minutes) EVEN when the tree has not grown — the heartbeat
 * that makes a backdated insertion or a silent log detectable.
 * Storage/signing are injected (`produce`) so the scheduler is testable
 * without Postgres and the app can wire it to the Pg log.
 */
export class CheckpointScheduler {
  private timer: ReturnType<typeof setInterval> | null = null;
  lastError: string | null = null;
  constructor(
    private readonly produce: (nowIso: string) => Promise<unknown>,
    private readonly opts: { intervalMs?: number; now?: () => Date } = {},
  ) {}
  get intervalMs(): number { return this.opts.intervalMs ?? DEFAULT_CHECKPOINT_INTERVAL_MS; }
  async tick(): Promise<unknown> {
    const nowIso = (this.opts.now?.() ?? new Date()).toISOString();
    try { const out = await this.produce(nowIso); this.lastError = null; return out; }
    catch (e) { this.lastError = e instanceof Error ? e.message : String(e); throw e; }
  }
  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => { void this.tick().catch(() => undefined); }, this.intervalMs);
    if (typeof this.timer === "object" && "unref" in this.timer) (this.timer as { unref(): void }).unref();
  }
  stop(): void { if (this.timer) { clearInterval(this.timer); this.timer = null; } }
}

export { b64, unb64 };
