import { sha256Hex } from "../crypto/hash.js";
import { badRequest } from "../util.js";
import { decryptContent, encryptContent, type ContentEnvelope, type ContentKek } from "../crypto/envelope.js";
import { type Store, type TxStore } from "../db/store.js";

export const MAX_CONTENT_LENGTH = 50_000;

// ---------------------------------------------------------------------------------------------
// Envelope-encrypted copies (V18-OPS-003). The plaintext contents row above is still the
// hash-addressed record the release gate verifies; the envelope row is an additional
// at-rest copy sealed under the operator's KEK. See src/server/crypto/envelope.ts.
// ---------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Async-only (v21 Postgres cutover, V18-OPS-001, ADR 010): every function
// here runs on `app.store` (Postgres by default; SqliteStore fallback)
// with SERIALIZABLE transactions and the async event append
// (appendEventStore). The sync SQLite variants were deleted in v21; there
// is no sync path left in this file.
// ---------------------------------------------------------------------------
export async function putContentAsync(db: Store | TxStore, body: string, nowIso: string): Promise<string> {
  if (body.length === 0) throw badRequest("CONTENT_REQUIRED", "The document text cannot be empty.");
  if (body.length > MAX_CONTENT_LENGTH) throw badRequest("CONTENT_TOO_LONG", `The document text is limited to ${MAX_CONTENT_LENGTH} characters.`);
  const hash = sha256Hex(body);
  await db.run("INSERT OR IGNORE INTO contents (sha256, body, created_at) VALUES (?, ?, ?)", hash, body, nowIso);
  return hash;
}
export async function getContentAsync(db: Store | TxStore, hash: string): Promise<{ body: string; intact: boolean } | null> {
  const row = await db.get<{ body: string }>("SELECT body FROM contents WHERE sha256 = ?", hash);
  if (!row) return null;
  return { body: row.body, intact: sha256Hex(row.body) === hash };
}
export async function putEncryptedContentAsync(db: Store | TxStore, body: string, kek: ContentKek, nowIso: string): Promise<ContentEnvelope> {
  const hash = sha256Hex(body);
  if (!await db.get("SELECT 1 FROM contents WHERE sha256 = ?", hash)) throw badRequest("CONTENT_NOT_FOUND", "Store the content before encrypting a copy of it.");
  const envelope = encryptContent(body, kek);
  await db.run(
    "INSERT OR IGNORE INTO content_envelopes (sha256, envelope_json, kek_id, created_at) VALUES (?, ?, ?, ?)",
    hash,
    JSON.stringify(envelope),
    kek.id,
    nowIso,
  );
  return envelope;
}
export async function getEncryptedContentAsync(db: Store | TxStore, hash: string, kek: ContentKek): Promise<{ body: string; intact: boolean } | null> {
  const row = await db.get<{ envelope_json: string }>("SELECT envelope_json FROM content_envelopes WHERE sha256 = ?", hash);
  if (!row) return null;
  const envelope = JSON.parse(row.envelope_json) as ContentEnvelope;
  const body = decryptContent(envelope, kek, hash);
  return { body, intact: sha256Hex(body) === hash };
}
