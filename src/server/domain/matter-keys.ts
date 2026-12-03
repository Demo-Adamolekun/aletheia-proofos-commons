// SPDX-License-Identifier: MPL-2.0
// Per-matter data keys, encrypted content copies, and the legacy
// plaintext-row report (F13, v23 Phase 6).
//
// Model:
//   * Every matter gets ONE random 32-byte data key (matter_data_keys),
//     wrapped under the operator KEK (src/server/crypto/envelope.ts —
//     the ContentKek abstraction fed by the Phase 1 backend machinery's
//     configuration: ALETHEIA_CONTENT_KEK_BASE64 / _FILE today, the
//     key-service / KMS-held KEK when a deployment configures one).
//   * When envelope encryption is on, every content body written for a
//     matter ALSO gets a copy sealed under that matter's data key
//     (matter_content_copies). The plaintext `contents` row remains the
//     hash-addressed record the release gate verifies — that is the
//     legacy design the OWNER decision governs (see the report below).
//   * Crypto-shredding a matter (domain/retention.ts purge) destroys
//     the matter's wrapped key material. Every copy sealed under it —
//     and the legacy per-content envelopes, whose rows the purge also
//     deletes — becomes permanently undecryptable. Hashes and signed
//     commitments never depended on the key and keep verifying.
//
// Legacy plaintext rows (OWNER decision 2026-12-01, item 7): REPORT-ONLY.
// plaintextContentReportAsync lists, per matter, the content hashes
// whose only stored copy is the plaintext `contents` row (no envelope
// copy of any kind). It deletes NOTHING, and no code path in this
// change-set bulk-deletes evidence-bearing rows; crypto-shredding via
// the per-matter purge is the deletion mechanism going forward.

import { randomBytes } from "node:crypto";
import type { AppContext } from "../context.js";
import {
  decryptContentWithDek,
  encryptContentWithDek,
  loadContentKek,
  unwrapMatterKey,
  wrapMatterKey,
  type ContentKek,
  type WrappedMatterKey,
} from "../crypto/envelope.js";
import { sha256Hex } from "../crypto/hash.js";
import type { Store, TxStore } from "../db/store.js";
import { DEFAULT_TENANT_ID } from "../tenancy.js";
import { matterContentHashesAsync } from "./retention.js";

/** The configured content KEK, or null when envelope encryption is not configured. */
export function contentKekFor(app: Pick<AppContext, "config">): ContentKek | null {
  return loadContentKek({ kekBase64: app.config.contentKekBase64, kekFile: app.config.contentKekFile });
}

/** True when this deployment writes per-matter envelope copies of new content. */
export function envelopeEncryptionActive(app: Pick<AppContext, "config">): boolean {
  return app.config.contentEncryption === "envelope" && contentKekFor(app) !== null;
}

interface MatterKeyRow {
  wrapped_key: string;
  kek_id: string;
  destroyed_at: string | null;
}

/**
 * Get the matter's data key, creating and wrapping a fresh one when the
 * matter has none. Returns null when the key has been destroyed
 * (crypto-shredded): a destroyed key is never silently recreated for an
 * existing matter — that would resurrect access the purge removed.
 */
export async function ensureMatterDataKeyAsync(
  db: Store | TxStore,
  matterId: string,
  kek: ContentKek,
  nowIso: string,
): Promise<Buffer | null> {
  const row = await db.get<MatterKeyRow>("SELECT wrapped_key, kek_id, destroyed_at FROM matter_data_keys WHERE matter_id = ?", matterId);
  if (row) {
    if (row.destroyed_at) return null;
    return unwrapMatterKey(JSON.parse(row.wrapped_key) as WrappedMatterKey, kek, matterId);
  }
  const tenant = await db.get<{ tenant_id: string }>("SELECT tenant_id FROM matters WHERE id = ?", matterId);
  const dek = randomBytes(32);
  const wrapped = wrapMatterKey(dek, kek, matterId);
  await db.run(
    "INSERT OR IGNORE INTO matter_data_keys (matter_id, tenant_id, wrapped_key, kek_id, created_at) VALUES (?, ?, ?, ?, ?)",
    matterId,
    tenant?.tenant_id ?? DEFAULT_TENANT_ID,
    JSON.stringify(wrapped),
    kek.id,
    nowIso,
  );
  const stored = await db.get<MatterKeyRow>("SELECT wrapped_key, kek_id, destroyed_at FROM matter_data_keys WHERE matter_id = ?", matterId);
  if (!stored || stored.destroyed_at) return null;
  return unwrapMatterKey(JSON.parse(stored.wrapped_key) as WrappedMatterKey, kek, matterId);
}

/**
 * Store the per-matter envelope copy of a content body (sealed under the
 * matter's data key). No-op when envelope encryption is not active or
 * the matter's key has been destroyed. The plaintext row is written by
 * putContentAsync as before; this is the additional sealed copy.
 */
export async function storeMatterContentCopyAsync(
  db: Store | TxStore,
  matterId: string,
  body: string,
  kek: ContentKek,
  nowIso: string,
): Promise<void> {
  const dek = await ensureMatterDataKeyAsync(db, matterId, kek, nowIso);
  if (!dek) return;
  const hash = sha256Hex(body);
  const sealed = encryptContentWithDek(body, dek);
  await db.run(
    "INSERT OR IGNORE INTO matter_content_copies (sha256, matter_id, envelope_json, created_at) VALUES (?, ?, ?, ?)",
    hash,
    matterId,
    JSON.stringify({ format: "aletheia.matter-content-copy/v1", ...sealed }),
    nowIso,
  );
}

/** Read a matter's sealed copy of a content body. Null when no copy exists or the matter key is destroyed. */
export async function getMatterContentCopyAsync(
  db: Store | TxStore,
  matterId: string,
  hash: string,
  kek: ContentKek,
): Promise<{ body: string; intact: boolean } | null> {
  const row = await db.get<{ envelope_json: string }>("SELECT envelope_json FROM matter_content_copies WHERE sha256 = ? AND matter_id = ?", hash, matterId);
  if (!row) return null;
  const keyRow = await db.get<MatterKeyRow>("SELECT wrapped_key, kek_id, destroyed_at FROM matter_data_keys WHERE matter_id = ?", matterId);
  if (!keyRow || keyRow.destroyed_at) return null;
  const dek = unwrapMatterKey(JSON.parse(keyRow.wrapped_key) as WrappedMatterKey, kek, matterId);
  const sealed = JSON.parse(row.envelope_json) as { iv: string; ciphertext: string; tag: string };
  const body = decryptContentWithDek(sealed, dek, hash);
  return { body, intact: sha256Hex(body) === hash };
}

// ---------------------------------------------------------------------------------------------
// Legacy plaintext-row report (OWNER decision 7: report-only).
// ---------------------------------------------------------------------------------------------

export interface PlaintextMatterEntry {
  matterId: string;
  tenantId: string;
  /** Content hashes whose ONLY stored copy is the plaintext contents row. */
  plaintextHashes: string[];
  /** Content hashes that also have an envelope copy (legacy or per-matter). */
  envelopedHashes: string[];
}

export interface PlaintextContentReport {
  generatedAt: string;
  totals: { contentsRows: number; plaintextRows: number; envelopedRows: number };
  matters: PlaintextMatterEntry[];
}

/**
 * List the legacy plaintext contents rows, per matter. A contents row is
 * "plaintext" when no envelope copy of it exists anywhere (neither the
 * legacy content_envelopes table nor a per-matter matter_content_copies
 * row). REPORT-ONLY: this function performs no writes and deletes
 * nothing (OWNER decision 2026-12-01 item 7).
 */
export async function plaintextContentReportAsync(db: Store, nowIso: string = new Date().toISOString()): Promise<PlaintextContentReport> {
  const matters = await db.all<{ id: string; tenant_id: string }>("SELECT id, tenant_id FROM matters ORDER BY id");
  const entries: PlaintextMatterEntry[] = [];
  let plaintextRows = 0;
  let envelopedRows = 0;
  for (const m of matters) {
    const hashes = await matterContentHashesAsync(db, m.id);
    const plaintextHashes: string[] = [];
    const envelopedHashes: string[] = [];
    for (const hash of hashes) {
      if (!await db.get("SELECT 1 FROM contents WHERE sha256 = ?", hash)) continue;
      const legacy = await db.get("SELECT 1 FROM content_envelopes WHERE sha256 = ?", hash);
      const perMatter = await db.get("SELECT 1 FROM matter_content_copies WHERE sha256 = ?", hash);
      if (legacy || perMatter) envelopedHashes.push(hash);
      else plaintextHashes.push(hash);
    }
    if (plaintextHashes.length > 0 || envelopedHashes.length > 0) {
      entries.push({ matterId: m.id, tenantId: m.tenant_id ?? DEFAULT_TENANT_ID, plaintextHashes, envelopedHashes });
    }
    plaintextRows += plaintextHashes.length;
    envelopedRows += envelopedHashes.length;
  }
  const total = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM contents");
  return {
    generatedAt: nowIso,
    totals: { contentsRows: Number(total?.n ?? 0), plaintextRows, envelopedRows },
    matters: entries,
  };
}
