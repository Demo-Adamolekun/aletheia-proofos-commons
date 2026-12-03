// TOTP secret storage (v20 envelope; v23 Phase 5, F11: envelope ONLY).
//
//   * Secrets are ALWAYS stored as an AES-256-GCM envelope
//     (envelope.ts encryptSecret) in `user_totp.secret_envelope` with the
//     plaintext `secret` column empty. There is no plaintext write path.
//   * The KEK comes from ALETHEIA_TOTP_KEK_BASE64 / ALETHEIA_TOTP_KEK_FILE.
//     Production refuses to start without one (config gate). When none is
//     configured outside production, a process-ephemeral KEK is generated
//     (never persisted, never the plaintext): enrolments survive for the
//     process lifetime only, which is the honest dev/test behaviour.
//   * Legacy plaintext rows (enrolled before F11) are MIGRATED on first
//     load: the row is rewritten envelope-wrapped and the plaintext
//     cleared, in the same call. migrateLegacyTotpSecretsAsync sweeps all
//     remaining plaintext rows at once.
//   * When an envelope is present but cannot be decrypted with the
//     configured KEK, verification fails closed with TOTP_UNAVAILABLE.
//
// All readers (login, step-up, TOTP verify/disable routes) go through
// loadTotpSecretAsync; nothing reads user_totp.secret directly any more.

import { randomBytes } from "node:crypto";
import { AppError } from "../util.js";
import type { AppContext } from "../context.js";
import { decryptSecretDetailed, encryptSecret, loadContentKek, type ContentKek } from "../crypto/envelope.js";
import { verifyTotp } from "./totp.js";

const ephemeralKeks = new WeakMap<object, ContentKek>();

export function totpKekFor(app: Pick<AppContext, "config">): ContentKek {
  const configured = loadContentKek({ kekBase64: app.config.totpKekBase64, kekFile: app.config.totpKekFile });
  if (configured) return configured;
  let kek = ephemeralKeks.get(app.config);
  if (!kek) {
    kek = loadContentKek({ kekBase64: randomBytes(32).toString("base64"), kekFile: null }) as ContentKek;
    ephemeralKeks.set(app.config, kek);
  }
  return kek;
}

export interface StoredTotp {
  /** The base32 secret, decrypted when envelope-wrapped. */
  secret: string;
  enabled: boolean;
  /** True when the secret was stored envelope-wrapped under the KEK. */
  encrypted: boolean;
  /** True when the row is a pre-envelope plaintext row. */
  legacy: boolean;
  /** True when the envelope's AAD is bound to this user (v22, D4). False
      for plaintext legacy rows and for pre-v22 constant-AAD envelopes. */
  ownerBound: boolean;
}

interface TotpRow {
  secret: string;
  secret_envelope: string | null;
  enabled: number;
}


// ---------------------------------------------------------------------------------------------
// Async variants (v21 full cutover), on app.store (Postgres by default).
// The sync versions were deleted. The replay guard in
// consumeTotpStepAsync runs its read-then-write inside one SERIALIZABLE
// store transaction, so two concurrent logins with the same code serialize
// and the second is refused with TOTP_REUSED. Envelope AAD is owner-bound
// (v22, D4): storeTotpSecretAsync seals with the user's id, and
// loadTotpSecretAsync verifies the owner-bound AAD first, falling back to
// the legacy constant AAD only for pre-v22 envelopes (reported via
// ownerBound: false so the UI can prompt re-enrollment).
// ---------------------------------------------------------------------------------------------

/**
 * Async mirror of consumeTotpStep: verify the code AND, in the same
 * transaction, refuse any step at or below the last accepted step, then
 * record the new step. Returns the accepted step.
 */
export async function consumeTotpStepAsync(app: AppContext, userId: string, secret: string, code: string, nowMs: number): Promise<number> {
  const step = verifyTotp(secret, code, nowMs);
  if (step === null) throw new AppError(401, "TOTP_INVALID", "The authenticator code is incorrect or expired.");
  return await app.store.transaction(async (tx) => {
    const row = await tx.get<{ last_totp_step: number | null }>("SELECT last_totp_step FROM user_totp WHERE user_id = ?", userId);
    if (!row) throw new AppError(400, "TOTP_NOT_ENROLLED", "TOTP is not enrolled for this account.");
    if (row.last_totp_step !== null && step <= row.last_totp_step) {
      throw new AppError(401, "TOTP_REUSED", "This authenticator code has already been used. Wait for a new code.");
    }
    await tx.run("UPDATE user_totp SET last_totp_step = ? WHERE user_id = ?", step, userId);
    return step;
  });
}

async function readRowAsync(app: Pick<AppContext, "store">, userId: string): Promise<TotpRow | undefined> {
  // secret_envelope exists from migration 006; older test databases built
  // before it fall back to the plaintext column only.
  try {
    return await app.store.get<TotpRow>("SELECT secret, secret_envelope, enabled FROM user_totp WHERE user_id = ?", userId);
  } catch {
    return await app.store.get<TotpRow>("SELECT secret, NULL AS secret_envelope, enabled FROM user_totp WHERE user_id = ?", userId);
  }
}

/** Async mirror of loadTotpSecret: load and decrypt a user's TOTP secret. Null when not enrolled. */
export async function loadTotpSecretAsync(app: AppContext, userId: string): Promise<StoredTotp | null> {
  const row = await readRowAsync(app, userId);
  if (!row) return null;
  if (row.secret_envelope !== null && row.secret_envelope !== "") {
    const kek = totpKekFor(app);
    let envelope: unknown;
    try {
      envelope = JSON.parse(row.secret_envelope) as unknown;
    } catch {
      throw new AppError(503, "TOTP_UNAVAILABLE", "This account's authenticator secret is stored in a form this server cannot read.");
    }
    let secret: string;
    let ownerBound: boolean;
    try {
      // Owner-bound first (v22); legacy constant-AAD envelopes (pre-v22)
      // still decrypt via the fallback inside decryptSecretDetailed.
      ({ secret, ownerBound } = decryptSecretDetailed(envelope as Parameters<typeof decryptSecretDetailed>[0], kek, userId));
    } catch {
      throw new AppError(503, "TOTP_UNAVAILABLE", "This account's authenticator secret could not be decrypted with the configured key.");
    }
    return { secret, enabled: Number(row.enabled) === 1, encrypted: true, legacy: false, ownerBound };
  }
  if (row.secret === "") {
    throw new AppError(503, "TOTP_UNAVAILABLE", "This account's authenticator secret is stored in a form this server cannot read.");
  }
  // F11 migration: a legacy plaintext row is rewritten envelope-wrapped
  // (owner-bound AAD) and its plaintext cleared, on first load. After this
  // call no plaintext copy remains anywhere.
  const kek = totpKekFor(app);
  const envelope = encryptSecret(row.secret, kek, userId);
  await app.store.run("UPDATE user_totp SET secret = '', secret_envelope = ? WHERE user_id = ?", JSON.stringify(envelope), userId);
  return { secret: row.secret, enabled: Number(row.enabled) === 1, encrypted: true, legacy: false, ownerBound: true };
}

/** F11 sweep: migrate every remaining plaintext TOTP row to an envelope. Returns the count migrated. */
export async function migrateLegacyTotpSecretsAsync(app: AppContext): Promise<number> {
  const rows = await app.store.all<{ user_id: string; secret: string }>("SELECT user_id, secret FROM user_totp WHERE (secret_envelope IS NULL OR secret_envelope = '') AND secret != ''");
  const kek = totpKekFor(app);
  for (const row of rows) {
    const envelope = encryptSecret(row.secret, kek, row.user_id);
    await app.store.run("UPDATE user_totp SET secret = '', secret_envelope = ? WHERE user_id = ?", JSON.stringify(envelope), row.user_id);
  }
  return rows.length;
}

/** Store a TOTP secret: ALWAYS envelope-wrapped (F11 — no plaintext path remains). */
export async function storeTotpSecretAsync(app: AppContext, userId: string, secret: string, nowIso: string): Promise<{ encrypted: boolean }> {
  const kek = totpKekFor(app);
  // v22 (D4): the envelope is bound to this user by AAD, so a copied
  // envelope cannot be decrypted under another user's load path.
  const envelope = encryptSecret(secret, kek, userId);
  await app.store.run(
    "INSERT INTO user_totp (user_id, secret, secret_envelope, enabled, created_at, verified_at) VALUES (?, '', ?, 0, ?, NULL) ON CONFLICT(user_id) DO UPDATE SET secret = '', secret_envelope = excluded.secret_envelope, enabled = 0, created_at = excluded.created_at, verified_at = NULL, last_totp_step = NULL",
    userId,
    JSON.stringify(envelope),
    nowIso,
  );
  return { encrypted: true };
}

/** Mark a verified enrolment enabled (TOTP verify route). */
export async function enableTotpAsync(app: Pick<AppContext, "store">, userId: string, nowIso: string): Promise<void> {
  await app.store.run("UPDATE user_totp SET enabled = 1, verified_at = ? WHERE user_id = ?", nowIso, userId);
}

/** Delete a user's TOTP enrolment entirely (TOTP disable route). */
export async function deleteTotpAsync(app: Pick<AppContext, "store">, userId: string): Promise<void> {
  await app.store.run("DELETE FROM user_totp WHERE user_id = ?", userId);
}

/** Enrolment state for the TOTP status route. */
export async function totpStatusAsync(app: Pick<AppContext, "store">, userId: string): Promise<{ enrolled: boolean; enabled: boolean }> {
  const row = await app.store.get<{ enabled: number }>("SELECT enabled FROM user_totp WHERE user_id = ?", userId);
  return { enrolled: !!row, enabled: !!row && Number(row.enabled) === 1 };
}
