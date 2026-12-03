// TOTP secret storage (v20): envelope-encrypted at rest when a KEK is
// configured, plaintext legacy otherwise.
//
//   * New enrollments with ALETHEIA_TOTP_KEK_BASE64 / ALETHEIA_TOTP_KEK_FILE
//     set store the AES-256-GCM envelope (envelope.ts encryptSecret) in
//     `user_totp.secret_envelope` and leave `secret` empty. A database
//     reader without the KEK cannot mint codes.
//   * Rows enrolled before the KEK was configured (or on deployments
//     without one) keep the plaintext base32 secret in `secret` with
//     `secret_envelope` NULL. loadTotpSecretAsync reads those as legacy
//     plaintext and reports encrypted: false, so the UI can prompt the
//     user to re-enroll. Legacy rows are never silently rewritten.
//   * When an envelope is present but no KEK is configured (operator
//     removed the KEK), verification fails closed with TOTP_UNAVAILABLE:
//     no session is created and no code is accepted.
//
// All readers (login, step-up, TOTP verify/disable routes) go through
// loadTotpSecretAsync; nothing reads user_totp.secret directly any more.

import { AppError } from "../util.js";
import type { AppContext } from "../context.js";
import { decryptSecretDetailed, encryptSecret, loadContentKek, type ContentKek } from "../crypto/envelope.js";
import { verifyTotp } from "./totp.js";


export function totpKekFor(app: Pick<AppContext, "config">): ContentKek | null {
  return loadContentKek({ kekBase64: app.config.totpKekBase64, kekFile: app.config.totpKekFile });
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

/** Async mirror of loadTotpSecret: load and (when wrapped) decrypt a user's TOTP secret. Null when not enrolled. */
export async function loadTotpSecretAsync(app: AppContext, userId: string): Promise<StoredTotp | null> {
  const row = await readRowAsync(app, userId);
  if (!row) return null;
  if (row.secret_envelope !== null && row.secret_envelope !== "") {
    const kek = totpKekFor(app);
    if (!kek) {
      throw new AppError(503, "TOTP_UNAVAILABLE", "This account's authenticator secret is encrypted and the decryption key is not configured on this deployment. Ask an administrator to restore it.");
    }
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
  return { secret: row.secret, enabled: Number(row.enabled) === 1, encrypted: false, legacy: true, ownerBound: false };
}

/** Async mirror of storeTotpSecret: envelope-wrapped when a KEK is configured, plaintext otherwise. */
export async function storeTotpSecretAsync(app: AppContext, userId: string, secret: string, nowIso: string): Promise<{ encrypted: boolean }> {
  const kek = totpKekFor(app);
  if (kek) {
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
  await app.store.run(
    "INSERT INTO user_totp (user_id, secret, secret_envelope, enabled, created_at, verified_at) VALUES (?, ?, NULL, 0, ?, NULL) ON CONFLICT(user_id) DO UPDATE SET secret = excluded.secret, secret_envelope = NULL, enabled = 0, created_at = excluded.created_at, verified_at = NULL, last_totp_step = NULL",
    userId,
    secret,
    nowIso,
  );
  return { encrypted: false };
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
