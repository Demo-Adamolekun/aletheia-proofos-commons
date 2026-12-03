// SPDX-License-Identifier: MPL-2.0
// Single-use enrolment links (v23 Phase 5, F11).
//
// New accounts and administrator-requested password resets no longer carry
// an administrator-chosen password (or its hash) anywhere: the apply step
// creates the account with an unusable random password and issues an
// enrolment token instead. Only the token's SHA-256 is stored; the raw
// token is returned exactly once to the deciding administrator's response
// (never written to an event, a log, or the pending-change row), and the
// person follows the link to set their OWN password — or, once signed in,
// register a passkey. Tokens are single-use and expire: invites after
// 7 days, resets after 60 minutes.

import type { AppContext } from "../context.js";
import { SYSTEM_SCOPE } from "../events.js";
import { appendEventStore, type TxStore } from "../db/store.js";
import { sha256Hex } from "../crypto/hash.js";
import { hashPassword } from "../crypto/passwords.js";
import { AppError, badRequest, newId, randomToken } from "../util.js";
import { setPasswordHashTx } from "./users.js";

export type EnrolmentPurpose = "invite" | "reset";
export const ENROLMENT_TTL_MS: Record<EnrolmentPurpose, number> = {
  invite: 7 * 24 * 60 * 60_000,
  reset: 60 * 60_000,
};

/** Issue a token inside a caller-owned transaction (the pending-change apply step). */
export async function issueEnrolmentTokenTx(
  tx: TxStore,
  userId: string,
  purpose: EnrolmentPurpose,
  now: Date,
): Promise<{ token: string; expiresAt: string }> {
  const token = randomToken(32);
  const expiresAt = new Date(now.getTime() + ENROLMENT_TTL_MS[purpose]).toISOString();
  await tx.run("DELETE FROM enrolment_tokens WHERE user_id = ? AND purpose = ? AND used_at IS NULL", userId, purpose);
  await tx.run(
    "INSERT INTO enrolment_tokens (id, user_id, purpose, token_hash, created_at, expires_at, used_at) VALUES (?, ?, ?, ?, ?, ?, NULL)",
    newId("enr"),
    userId,
    purpose,
    sha256Hex(token),
    now.toISOString(),
    expiresAt,
  );
  return { token, expiresAt };
}

/**
 * Consume a token: the person sets their own password. The token is marked
 * used and the password installed in the SAME transaction, as the user
 * themselves (so passwordChangeRequired clears and sessions revoke, the
 * same contract as a self-service reset).
 */
export async function consumeEnrolmentAsync(
  app: AppContext,
  token: string,
  newPassword: string,
): Promise<{ userId: string; purpose: EnrolmentPurpose }> {
  if (!token || token.length > 200) throw badRequest("ENROLMENT_TOKEN_INVALID", "This enrolment link is not valid.");
  let passwordHash: string;
  try {
    passwordHash = hashPassword(newPassword, app.config.passwordHash);
  } catch (error) {
    throw badRequest("WEAK_PASSWORD", error instanceof Error ? error.message : "Password rejected.");
  }
  const now = app.clock.now();
  const nowIso = now.toISOString();
  return await app.store.transaction(async (tx) => {
    const row = await tx.get<{ id: string; user_id: string; purpose: string; expires_at: string; used_at: string | null }>(
      "SELECT id, user_id, purpose, expires_at, used_at FROM enrolment_tokens WHERE token_hash = ?",
      sha256Hex(token),
    );
    if (!row || row.used_at !== null) throw new AppError(400, "ENROLMENT_TOKEN_INVALID", "This enrolment link is not valid or has already been used.");
    if (row.expires_at <= nowIso) throw new AppError(400, "ENROLMENT_TOKEN_EXPIRED", "This enrolment link has expired. Ask an administrator to issue a new one.");
    await tx.run("UPDATE enrolment_tokens SET used_at = ? WHERE id = ?", nowIso, row.id);
    await setPasswordHashTx(tx, app.store.eventKeys, row.user_id, passwordHash, { kind: "user", userId: row.user_id }, nowIso);
    await appendEventStore(tx, app.store.eventKeys, {
      scope: SYSTEM_SCOPE,
      type: "user.enrolment_completed",
      actor: { kind: "user", userId: row.user_id },
      occurredAt: nowIso,
      payload: { userId: row.user_id, purpose: row.purpose },
    });
    return { userId: row.user_id, purpose: row.purpose as EnrolmentPurpose };
  });
}
