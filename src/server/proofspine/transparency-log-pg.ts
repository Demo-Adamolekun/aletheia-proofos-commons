// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Aletheia ProofOS v23 (F6) — Postgres transparency log (migration 017).
//
// The log is an append-only Postgres table (triggers forbid UPDATE and
// DELETE). Every signed record's hash is appended IN THE SAME
// TRANSACTION that writes the record — see appendRecordToLogPg (Pg gate
// paths) and appendRecordToLogStore (store-transaction paths: ledger,
// approvals, consents, redaction reviews). Checkpoints are C2SP signed
// notes (checkpoint.ts) signed with the checkpoint-purpose key.
//
// Leaf bytes (both verifiers recompute exactly this):
//   UTF-8( canonicalize({ recordHash, recordId, recordKind }) )
// The legacy file log (transparency-log.ts) is kept as a compatibility
// read path for existing v2 packages only; new records go here.

import { createHash } from "node:crypto";
import { canonicalize } from "../../../core/canonical.js";
import { consistencyProof, inclusionProof, merkleRoot, toHex, verifyConsistency } from "../../../core/merkle-log.js";
import type { PgTxClient } from "../db/postgres.js";
import type { TxStore } from "../db/store.js";
import type { Signer } from "../crypto/signer.js";
import { sha256Bytes } from "./transparency-log.js";
import { signCheckpointNote, DEFAULT_CHECKPOINT_ORIGIN } from "./checkpoint.js";

export type LogRecordKind =
  | "gate_evaluation" | "approval" | "consent" | "redaction_review"
  | "receipt" | "ledger_record" | "replay_verification" | "manifest"
  | "keyset_statement" | "revocation_statement" | "event_attestation"
  | "purge_event";

export function leafBytesForRecord(input: { recordKind: string; recordId: string; recordHash: string }): Uint8Array {
  return new TextEncoder().encode(canonicalize({ recordHash: input.recordHash, recordId: input.recordId, recordKind: input.recordKind }));
}
export function leafHashHex(input: { recordKind: string; recordId: string; recordHash: string }): string {
  return createHash("sha256").update(leafBytesForRecord(input)).digest("hex");
}

/**
 * Append a record's hash inside a Pg transaction (the caller owns the
 * transaction — this MUST be the transaction that wrote the record).
 * Idempotent per (kind, id, hash): re-appending the same record returns
 * its existing index instead of duplicating the leaf.
 */
export async function appendRecordToLogPg(
  client: PgTxClient,
  input: { recordKind: LogRecordKind | string; recordId: string; recordHash: string; nowIso: string },
): Promise<{ leafIndex: number }> {
  const existing = await client.query<{ leaf_index: string | number }>(
    "SELECT leaf_index FROM transparency_log_entries WHERE record_kind = $1 AND record_id = $2 AND record_hash = $3",
    [input.recordKind, input.recordId, input.recordHash],
  );
  if (existing.rows[0]) return { leafIndex: Number(existing.rows[0].leaf_index) };
  const max = await client.query<{ next: string | number }>(
    "SELECT COALESCE(MAX(leaf_index), -1) + 1 AS next FROM transparency_log_entries",
  );
  const leafIndex = Number(max.rows[0]!.next);
  await client.query(
    "INSERT INTO transparency_log_entries (leaf_index, record_kind, record_id, record_hash, leaf_hash, created_at) VALUES ($1, $2, $3, $4, $5, $6)",
    [leafIndex, input.recordKind, input.recordId, input.recordHash, leafHashHex(input), input.nowIso],
  );
  return { leafIndex };
}

/**
 * Store-transaction variant (SQLite-style `?` placeholders, translated
 * by the store layer for Postgres). Used by the ledger and the domain
 * record writers. On a database where migration 017 has not been
 * applied (pre-v23 test fixtures), the append is skipped and reported
 * via the return value — production databases run migrations at
 * startup, so the table exists there; the skip is never silent in the
 * return value and `aletheia audit-log` reports the gap.
 */
export async function appendRecordToLogStore(
  tx: TxStore,
  input: { recordKind: LogRecordKind | string; recordId: string; recordHash: string; nowIso: string },
): Promise<{ leafIndex: number } | { skipped: "no-log-table" }> {
  try {
    const existing = await tx.get<{ leaf_index: number }>(
      "SELECT leaf_index FROM transparency_log_entries WHERE record_kind = ? AND record_id = ? AND record_hash = ?",
      input.recordKind, input.recordId, input.recordHash,
    );
    if (existing) return { leafIndex: Number(existing.leaf_index) };
    const max = await tx.get<{ next: number }>("SELECT COALESCE(MAX(leaf_index), -1) + 1 AS next FROM transparency_log_entries");
    const leafIndex = Number(max?.next ?? 0);
    await tx.run(
      "INSERT INTO transparency_log_entries (leaf_index, record_kind, record_id, record_hash, leaf_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      leafIndex, input.recordKind, input.recordId, input.recordHash, leafHashHex(input), input.nowIso,
    );
    return { leafIndex };
  } catch (e) {
    if (/no such table|does not exist|undefined table/i.test(e instanceof Error ? e.message : String(e))) return { skipped: "no-log-table" };
    throw e;
  }
}

export interface LogEntryRow { leafIndex: number; recordKind: string; recordId: string; recordHash: string; createdAt: string }

/** Read all leaves (raw leaf bytes, index order) from a Pg client/pool query function. */
export async function readLeavesPg(query: PgTxClient["query"]): Promise<{ entries: LogEntryRow[]; leaves: Uint8Array[]; rootHashHex: string }> {
  const res = await query<{ leaf_index: string | number; record_kind: string; record_id: string; record_hash: string; created_at: string }>(
    "SELECT leaf_index, record_kind, record_id, record_hash, created_at FROM transparency_log_entries ORDER BY leaf_index",
  );
  const entries = res.rows.map((r) => ({ leafIndex: Number(r.leaf_index), recordKind: r.record_kind, recordId: r.record_id, recordHash: r.record_hash, createdAt: r.created_at }));
  const leaves = entries.map((e) => leafBytesForRecord(e));
  return { entries, leaves, rootHashHex: toHex(merkleRoot(leaves, sha256Bytes)) };
}

export function inclusionProofHex(leaves: Uint8Array[], index: number, treeSize: number): string[] {
  return inclusionProof(leaves, sha256Bytes, index, treeSize).map((h) => toHex(h));
}
export function consistencyProofFor(leaves: Uint8Array[], first: number, second: number) {
  return consistencyProof(leaves, sha256Bytes, first, second);
}
export { verifyConsistency };

/**
 * Create + persist a checkpoint for the current Pg log state and return
 * the C2SP note. Runs inside the caller's transaction when `client` is
 * a transaction client; heartbeat checkpoints (unchanged tree) still
 * persist a new row — that is the point of the heartbeat.
 */
export async function createCheckpointPg(
  client: PgTxClient,
  signer: Signer,
  input: { nowIso: string; origin?: string; tsaTokensJson?: string },
): Promise<{ note: string; treeSize: number; rootHashHex: string }> {
  const { leaves, rootHashHex } = await readLeavesPg(client.query.bind(client));
  const note = signCheckpointNote(signer, { origin: input.origin ?? DEFAULT_CHECKPOINT_ORIGIN, treeSize: leaves.length, rootHashHex, nowIso: input.nowIso });
  const id = `chk_${createHash("sha256").update(note).digest("hex").slice(0, 24)}`;
  await client.query(
    "INSERT INTO transparency_checkpoints (id, tree_size, root_hash, checkpoint_note, tsa_tokens_json, created_at) VALUES ($1, $2, $3, $4, $5, $6)",
    [id, leaves.length, rootHashHex, note, input.tsaTokensJson ?? "[]", input.nowIso],
  );
  return { note, treeSize: leaves.length, rootHashHex };
}

// ---------------------------------------------------------------- audit-log

export interface AuditableRecord { recordKind: string; recordId: string; recordHash: string }

/** Tables audited by `aletheia audit-log`: [table, kind, id column, hash column]. */
export const AUDITED_TABLES: { table: string; kind: LogRecordKind; idColumn: string; hashColumn: string }[] = [
  { table: "gate_evaluations", kind: "gate_evaluation", idColumn: "id", hashColumn: "envelope_hash" },
  { table: "export_receipts", kind: "receipt", idColumn: "id", hashColumn: "envelope_hash" },
  { table: "replay_verifications", kind: "replay_verification", idColumn: "id", hashColumn: "envelope_hash" },
  { table: "ledger_records", kind: "ledger_record", idColumn: "id", hashColumn: "envelope_hash" },
  { table: "manifests", kind: "manifest", idColumn: "id", hashColumn: "envelope_hash" },
  { table: "approvals", kind: "approval", idColumn: "id", hashColumn: "record_hash" },
  { table: "consents", kind: "consent", idColumn: "id", hashColumn: "record_hash" },
  { table: "redaction_reviews", kind: "redaction_review", idColumn: "id", hashColumn: "record_hash" },
];

/**
 * Pure audit: the records present in the database but MISSING from the
 * log. A record inserted directly into the database (bypassing the
 * application writers) has no log entry and is caught here.
 */
export function findUnloggedRecords(records: AuditableRecord[], logged: { recordKind: string; recordId: string; recordHash: string }[]): AuditableRecord[] {
  const seen = new Set(logged.map((l) => `${l.recordKind}\u0000${l.recordId}\u0000${l.recordHash}`));
  return records.filter((r) => !seen.has(`${r.recordKind}\u0000${r.recordId}\u0000${r.recordHash}`));
}
