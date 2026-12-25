import { type AppContext, nowIso } from "../context.js";
import { SYSTEM_SCOPE, type Actor } from "../events.js";
import { appendEventStore, type Store, type TxStore } from "../db/store.js";
import type { KeyStore } from "../crypto/keystore.js";
import { hashPassword, verifyPasswordAsync, dummyHash } from "../crypto/passwords.js";
import { loadTotpSecretAsync, consumeTotpStepAsync } from "./totp-store.js";
import { sha256Hex } from "../crypto/hash.js";
import { AppError, badRequest, conflict, forbidden, newId, notFound, randomToken } from "../util.js";
import { isRole, type Role } from "./permissions.js";
import { securityLogAsync } from "./security-log.js";

export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  status: "active" | "disabled";
  roles: Role[];
  createdAt: string;
  /** Someone other than the user chose the current password; the user must choose their own first. */
  passwordChangeRequired: boolean;
  /** A second factor is mandatory for this account (pilot-provisioned reviewers, PRV-1):
   *  sign-in completes only into MFA enrolment until a factor is enrolled. */
  mfaRequired: boolean;
  /** 'local' = email/password; 'oidc' = single sign-on only, password sign-in is refused. */
  authSource: "local" | "oidc";
}

interface UserRow {
  id: string;
  email: string;
  display_name: string;
  password_hash: string;
  status: "active" | "disabled";
  failed_logins: number;
  locked_until: string | null;
  password_change_required: number;
  mfa_required: number;
  auth_source: "local" | "oidc";
  created_at: string;
}


const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Separation of duties: the admin role is never combined with another role (also enforced by a trigger). */
export function checkRoleCombination(roles: readonly Role[], authSource: "local" | "oidc"): void {
  // OIDC just-in-time provisioning creates an account with NO roles (least privilege);
  // an administrator grants roles afterwards through the two-person flow.
  if (roles.length === 0 && authSource === "oidc") return;
  if (roles.length === 0) throw badRequest("ROLES_REQUIRED", "A user needs at least one role.");
  if (roles.includes("admin") && roles.some((r) => r !== "admin")) {
    throw badRequest("ADMIN_ROLE_EXCLUSIVE", "Administrators manage people, policy and keys only. Give the person a separate account for case work or review.");
  }
}


// ---------------------------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------------------------

export interface SessionUser extends PublicUser {
  sessionId: string;
  csrfToken: string;
  /** PRV-1: this session belongs to an MFA-required account with no second factor
   *  enrolled yet. The dispatcher refuses every route except MFA enrolment (and
   *  the password-change set) while this is true; it is recomputed on every
   *  session resolution, so enrolling a factor lifts it on the next request. */
  mfaEnrolmentRequired: boolean;
  /** ISO time of the last full authentication (sign-in / step-up / OIDC / WebAuthn). */
  lastAuthAt: string | null;
  /** Authentication methods used for this session, e.g. ["password"], ["oidc"], ["password","totp"]. */
  authMethods: string[];
  /** How the account authenticates: local email/password, or OIDC-only. */
  authSource: "local" | "oidc";
}

function sessionAuthColumns(row: { last_auth_at?: string | null; auth_methods?: string }): { lastAuthAt: string | null; authMethods: string[] } {
  let methods: string[] = [];
  try {
    const parsed: unknown = JSON.parse(row.auth_methods ?? "[]");
    if (Array.isArray(parsed)) methods = parsed.filter((m): m is string => typeof m === "string");
  } catch {
    methods = [];
  }
  return { lastAuthAt: row.last_auth_at ?? null, authMethods: methods };
}

let cachedDummy: string | null = null;
const GENERIC_LOGIN_FAILURE = "Email or password is incorrect, or the account is temporarily locked.";

/**
 * Failed sign-ins per client address, per running server process. Account lockout protects known
 * accounts; this also limits guessing against unknown e-mail addresses and spreads of accounts.
 * Behind a reverse proxy, set ALETHEIA_TRUST_PROXY=true so the client's own address is used;
 * otherwise every client shares the proxy's address and one attacker can block sign-in for everyone.
 */
export const ADDRESS_FAILURE_LIMIT = 30;
export const ADDRESS_FAILURE_WINDOW_MS = 10 * 60_000;


interface SessionRow {
  id: string;
  user_id: string;
  csrf_token: string;
  expires_at: string;
  last_seen_at: string;
  revoked_at: string | null;
  last_auth_at: string | null;
  auth_methods: string;
}


// ---------------------------------------------------------------------------------------------
// Async variants (v21 full cutover). The system-of-record path: every
// read/write goes through app.store (Postgres by default, SERIALIZABLE
// transactions with retry on 40001/40P01/23505 via the store) and never
// through app.db. The sync legacy functions that used to sit above this
// section (SQLite via app.db) were deleted in the v21 full cutover; only
// the Async variants remain. There is no dual-write: on a Postgres-configured
// app the store is Postgres; the SQLite store is the test-only SqliteStore.
// ---------------------------------------------------------------------------------------------

export async function getRolesAsync(db: Store | TxStore, userId: string): Promise<Role[]> {
  return (await db.all<{ role: string }>("SELECT role FROM user_roles WHERE user_id = ? ORDER BY role", userId))
    .map((r) => r.role)
    .filter(isRole);
}

async function toPublicAsync(db: Store | TxStore, row: UserRow): Promise<PublicUser> {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    status: row.status,
    roles: await getRolesAsync(db, row.id),
    createdAt: row.created_at,
    passwordChangeRequired: Number(row.password_change_required) === 1,
    mfaRequired: Number(row.mfa_required ?? 0) === 1,
    authSource: row.auth_source ?? "local",
  };
}

/**
 * PRV-1: has this account enrolled at least one second factor — an ENABLED
 * TOTP secret or at least one registered passkey (WebAuthn) credential?
 * Plain row checks only: an enabled TOTP row counts as enrolled even when
 * its envelope cannot be decrypted in this process (verification itself
 * fails closed separately, in the TOTP store). This is the enrolment fact
 * the sign-in gate tests; it never mints or verifies a credential.
 */
export async function hasEnrolledSecondFactorAsync(db: Store | TxStore, userId: string): Promise<boolean> {
  const totp = await db.get<{ enabled: number }>("SELECT enabled FROM user_totp WHERE user_id = ?", userId);
  if (totp && Number(totp.enabled) === 1) return true;
  const credential = await db.get<{ credential_id: string }>("SELECT credential_id FROM webauthn_credentials WHERE user_id = ?", userId);
  return credential !== null && credential !== undefined;
}

/** PRV-1 gate predicate for one account row: MFA is required and not yet enrolled. */
export async function mfaEnrolmentOutstandingAsync(db: Store | TxStore, user: { id: string; mfaRequired: boolean }): Promise<boolean> {
  if (!user.mfaRequired) return false;
  return !(await hasEnrolledSecondFactorAsync(db, user.id));
}

async function loadUserTx(db: Store | TxStore, id: string): Promise<PublicUser | null> {
  const row = await db.get<UserRow>("SELECT * FROM users WHERE id = ?", id);
  return row ? toPublicAsync(db, row) : null;
}

/** Async mirror of loadUser. */
export async function loadUserAsync(app: Pick<AppContext, "store">, id: string): Promise<PublicUser | null> {
  return loadUserTx(app.store, id);
}

/** Load a user by email (lowercased). Null when no such user. */
export async function loadUserByEmailAsync(app: Pick<AppContext, "store">, email: string): Promise<PublicUser | null> {
  const row = await app.store.get<{ id: string }>("SELECT id FROM users WHERE email = ?", email.trim().toLowerCase());
  return row ? loadUserAsync(app, row.id) : null;
}

/** Async mirror of listUsers. */
export async function listUsersAsync(app: Pick<AppContext, "store">): Promise<PublicUser[]> {
  const rows = await app.store.all<UserRow>("SELECT * FROM users ORDER BY created_at, rowid");
  return Promise.all(rows.map((r) => toPublicAsync(app.store, r)));
}

/** Async mirror of createUser: insert + roles + system event in one SERIALIZABLE transaction. */
export async function createUserAsync(
  app: AppContext,
  input: { email: string; displayName: string; roles: Role[]; password: string; passwordChangeRequired?: boolean; mfaRequired?: boolean; authSource?: "local" | "oidc"; passwordHash?: string },
  actor: Actor,
): Promise<PublicUser> {
  const email = input.email.trim().toLowerCase();
  if (!EMAIL.test(email)) throw badRequest("INVALID_EMAIL", "Enter a valid email address.");
  const authSource = input.authSource ?? "local";
  checkRoleCombination(input.roles, authSource);
  const mustChange = input.passwordChangeRequired ?? actor.kind === "user";
  let passwordHash: string = input.passwordHash ?? "";
  if (!passwordHash) {
    try {
      passwordHash = hashPassword(input.password, app.config.passwordHash);
    } catch (error) {
      throw badRequest("WEAK_PASSWORD", error instanceof Error ? error.message : "Password rejected.");
    }
  }
  const id = newId("usr");
  const now = nowIso(app);
  await app.store.transaction(async (tx) => {
    if (await tx.get("SELECT 1 FROM users WHERE email = ?", email)) throw conflict("EMAIL_IN_USE", "A user with that email already exists.");
    await tx.run(
      "INSERT INTO users (id, email, display_name, password_hash, status, failed_logins, password_change_required, mfa_required, auth_source, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', 0, ?, ?, ?, ?, ?)",
      id,
      email,
      input.displayName.trim(),
      passwordHash,
      mustChange ? 1 : 0,
      input.mfaRequired ? 1 : 0,
      authSource,
      now,
      now,
    );
    for (const role of [...new Set(input.roles)].sort()) {
      await tx.run("INSERT INTO user_roles (user_id, role, granted_by, granted_at) VALUES (?, ?, ?, ?)", id, role, actor.userId, now);
    }
    await appendEventStore(tx, app.store.eventKeys, {
      scope: SYSTEM_SCOPE,
      type: "user.created",
      actor,
      occurredAt: now,
      payload: { userId: id, email, displayName: input.displayName.trim(), roles: [...new Set(input.roles)].sort(), authSource, mfaRequired: input.mfaRequired === true },
    });
  });
  return (await loadUserAsync(app, id)) as PublicUser;
}

/** Async mirror of updateUser. */
export async function updateUserAsync(
  app: AppContext,
  userId: string,
  changes: { roles?: Role[]; status?: "active" | "disabled"; displayName?: string },
  actor: Actor,
): Promise<PublicUser> {
  const now = nowIso(app);
  await app.store.transaction(async (tx) => {
    const before = await loadUserTx(tx, userId);
    if (!before) throw notFound("User");
    if (actor.userId === userId) {
      if (changes.status === "disabled") throw forbidden("You cannot disable your own account.");
      if (changes.roles) throw forbidden("Another administrator must change your roles.");
    }
    if (changes.roles) {
      checkRoleCombination(changes.roles, before.authSource ?? "local");
      const next = [...new Set(changes.roles)].sort();
      await tx.run("DELETE FROM user_roles WHERE user_id = ?", userId);
      for (const role of next) await tx.run("INSERT INTO user_roles (user_id, role, granted_by, granted_at) VALUES (?, ?, ?, ?)", userId, role, actor.userId, now);
      await appendEventStore(tx, app.store.eventKeys, { scope: SYSTEM_SCOPE, type: "user.roles_changed", actor, occurredAt: now, payload: { userId, from: before.roles, to: next } });
    }
    if (changes.status && changes.status !== before.status) {
      await tx.run("UPDATE users SET status = ?, updated_at = ? WHERE id = ?", changes.status, now, userId);
      if (changes.status === "disabled") await tx.run("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL", now, userId);
      await appendEventStore(tx, app.store.eventKeys, { scope: SYSTEM_SCOPE, type: "user.status_changed", actor, occurredAt: now, payload: { userId, from: before.status, to: changes.status } });
    }
    if (changes.displayName !== undefined && changes.displayName.trim() !== before.displayName) {
      await tx.run("UPDATE users SET display_name = ?, updated_at = ? WHERE id = ?", changes.displayName.trim(), now, userId);
      await appendEventStore(tx, app.store.eventKeys, { scope: SYSTEM_SCOPE, type: "user.renamed", actor, occurredAt: now, payload: { userId, displayName: changes.displayName.trim() } });
    }
  });
  return (await loadUserAsync(app, userId)) as PublicUser;
}

/**
 * Apply an already-computed scrypt hash inside a caller-owned transaction:
 * set the hash, clear lockout, require a self-chosen password unless the
 * actor is the owner, revoke every session, and record the system event.
 * Used by setPasswordAsync / setPasswordHashAsync and by the password-reset
 * consume step, which must mark the token used in the SAME transaction.
 */
export async function setPasswordHashTx(tx: TxStore, eventKeys: KeyStore | null, userId: string, passwordHash: string, actor: Actor, now: string): Promise<void> {
  const byOwner = actor.kind === "user" && actor.userId === userId;
  await tx.run(
    "UPDATE users SET password_hash = ?, failed_logins = 0, locked_until = NULL, password_change_required = ?, updated_at = ? WHERE id = ?",
    passwordHash,
    byOwner ? 0 : 1,
    now,
    userId,
  );
  await tx.run("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL", now, userId);
  await appendEventStore(tx, eventKeys, { scope: SYSTEM_SCOPE, type: byOwner ? "user.password_changed" : "user.password_set", actor, occurredAt: now, payload: { userId } });
}

/** Async mirror of setPassword. */
export async function setPasswordAsync(app: AppContext, userId: string, password: string, actor: Actor): Promise<void> {
  if (actor.kind === "user" && actor.userId !== userId && (await app.store.get("SELECT 1 FROM user_roles WHERE user_id = ? AND role = 'admin'", actor.userId)) === undefined) {
    throw forbidden("Only administrators can set another person's password.");
  }
  let passwordHash: string;
  try {
    passwordHash = hashPassword(password, app.config.passwordHash);
  } catch (error) {
    throw badRequest("WEAK_PASSWORD", error instanceof Error ? error.message : "Password rejected.");
  }
  const now = nowIso(app);
  await app.store.transaction(async (tx) => {
    if (!(await tx.get("SELECT 1 FROM users WHERE id = ?", userId))) throw notFound("User");
    await setPasswordHashTx(tx, app.store.eventKeys, userId, passwordHash, actor, now);
  });
}

/** Async mirror of setPasswordHash (two-person pending-change apply step). */
export async function setPasswordHashAsync(app: AppContext, userId: string, passwordHash: string, actor: Actor): Promise<void> {
  const now = nowIso(app);
  await app.store.transaction(async (tx) => {
    if (!(await tx.get("SELECT 1 FROM users WHERE id = ?", userId))) throw notFound("User");
    await setPasswordHashTx(tx, app.store.eventKeys, userId, passwordHash, actor, now);
  });
}

// --- Async sessions ---

const failuresByAppAsync = new WeakMap<object, Map<string, { count: number; resetAt: number }>>();

function addressFailuresAsync(app: AppContext): Map<string, { count: number; resetAt: number }> {
  let map = failuresByAppAsync.get(app.store);
  if (!map) failuresByAppAsync.set(app.store, (map = new Map()));
  return map;
}

function noteAddressFailureAsync(app: AppContext, ip: string, nowMs: number): void {
  const map = addressFailuresAsync(app);
  const entry = map.get(ip);
  if (!entry || entry.resetAt <= nowMs) map.set(ip, { count: 1, resetAt: nowMs + ADDRESS_FAILURE_WINDOW_MS });
  else entry.count += 1;
  if (map.size > 10_000) {
    for (const [key, value] of map) if (value.resetAt <= nowMs) map.delete(key);
  }
}

/** Async mirror of login: password + TOTP second factor, on app.store. */
export async function loginAsync(
  app: AppContext,
  emailInput: string,
  password: string,
  meta: { ip: string; totpCode?: string },
): Promise<{ user: SessionUser; token: string; expiresAt: string }> {
  const email = emailInput.trim().toLowerCase();
  const started = app.clock.now();
  const throttle = addressFailuresAsync(app).get(meta.ip);
  if (throttle && throttle.resetAt > started.getTime() && throttle.count >= ADDRESS_FAILURE_LIMIT) {
    await securityLogAsync(app, "login.throttled", null, meta.ip, {});
    throw new AppError(429, "TOO_MANY_SIGN_IN_ATTEMPTS", "Too many failed sign-in attempts from your network. Try again later.");
  }
  const found = await app.store.get<UserRow>("SELECT * FROM users WHERE email = ?", email);
  if (!found) {
    cachedDummy ??= dummyHash(app.config.passwordHash);
    await verifyPasswordAsync(password, cachedDummy);
    noteAddressFailureAsync(app, meta.ip, started.getTime());
    await securityLogAsync(app, "login.failed", null, meta.ip, { reason: "unknown_email" });
    throw new AppError(401, "INVALID_CREDENTIALS", GENERIC_LOGIN_FAILURE);
  }
  if (found.auth_source === "oidc") {
    cachedDummy ??= dummyHash(app.config.passwordHash);
    await verifyPasswordAsync(password, cachedDummy);
    noteAddressFailureAsync(app, meta.ip, started.getTime());
    await securityLogAsync(app, "login.failed", found.id, meta.ip, { reason: "oidc_only" });
    throw new AppError(401, "INVALID_CREDENTIALS", GENERIC_LOGIN_FAILURE);
  }
  if (found.locked_until && found.locked_until > started.toISOString()) {
    noteAddressFailureAsync(app, meta.ip, started.getTime());
    await securityLogAsync(app, "login.locked", found.id, meta.ip, {});
    throw new AppError(401, "INVALID_CREDENTIALS", GENERIC_LOGIN_FAILURE);
  }
  const ok = await verifyPasswordAsync(password, found.password_hash);
  // Re-read after the asynchronous check: the account may have changed in the meantime.
  const row = await app.store.get<UserRow>("SELECT * FROM users WHERE id = ?", found.id);
  if (!row) throw new AppError(401, "INVALID_CREDENTIALS", GENERIC_LOGIN_FAILURE);
  const now = app.clock.now();
  const recordAccountFailure = async (target: UserRow): Promise<void> => {
    const failures = Number(target.failed_logins) + 1;
    if (failures >= app.config.loginMaxFailures) {
      const until = new Date(now.getTime() + app.config.loginLockMinutes * 60_000).toISOString();
      await app.store.run("UPDATE users SET failed_logins = 0, locked_until = ? WHERE id = ?", until, target.id);
      await securityLogAsync(app, "login.lockout", target.id, meta.ip, { until });
    } else {
      await app.store.run("UPDATE users SET failed_logins = ? WHERE id = ?", failures, target.id);
    }
  };
  if (!ok || row.status !== "active" || row.password_hash !== found.password_hash) {
    noteAddressFailureAsync(app, meta.ip, now.getTime());
    await recordAccountFailure(row);
    await securityLogAsync(app, "login.failed", row.id, meta.ip, { reason: ok ? "disabled" : "bad_password" });
    throw new AppError(401, "INVALID_CREDENTIALS", GENERIC_LOGIN_FAILURE);
  }
  const methods = ["password"];
  const totp = await loadTotpSecretAsync(app, row.id);
  if (totp && totp.enabled) {
    if (!meta.totpCode) {
      await securityLogAsync(app, "login.mfa_required", row.id, meta.ip, {});
      throw new AppError(401, "MFA_REQUIRED", "This account uses an authenticator app. Sign in again with your current code.");
    }
    try {
      // Single-use: the same code cannot log in twice in one time-step (F3).
      await consumeTotpStepAsync(app, row.id, totp.secret, meta.totpCode, now.getTime());
    } catch (error) {
      noteAddressFailureAsync(app, meta.ip, now.getTime());
      await recordAccountFailure(row);
      await securityLogAsync(app, "login.mfa_failed", row.id, meta.ip, {});
      throw error;
    }
    methods.push("totp");
  }
  const session = await createSessionAsync(app, row.id, methods);
  await securityLogAsync(app, "login.succeeded", row.id, meta.ip, { methods });
  if (session.user.mfaEnrolmentRequired) {
    // PRV-1: the password was correct, but this MFA-required account has no
    // second factor enrolled. The session just created is restricted to the
    // enrolment routes by the dispatcher gate; sign-in is not complete until
    // a factor exists. Recorded so the enrolment state is auditable (the
    // runbook's Phase 7 evidence reads this trail from the security log).
    await securityLogAsync(app, "login.mfa_enrolment_required", row.id, meta.ip, {});
  }
  return session;
}

/** Async mirror of createSession. */
export async function createSessionAsync(
  app: AppContext,
  userId: string,
  methods: string[],
): Promise<{ user: SessionUser; token: string; expiresAt: string }> {
  const row = await app.store.get<UserRow>("SELECT * FROM users WHERE id = ?", userId);
  if (!row || row.status !== "active") throw new AppError(401, "INVALID_CREDENTIALS", GENERIC_LOGIN_FAILURE);
  const now = app.clock.now();
  const token = randomToken(32);
  const csrfToken = randomToken(24);
  const sessionId = newId("ses");
  const expiresAt = new Date(now.getTime() + app.config.sessionTtlMinutes * 60_000).toISOString();
  await app.store.transaction(async (tx) => {
    await tx.run("UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?", row.id);
    // v22 (D6): a fresh sign-in revokes every prior session for this user.
    // A stolen session does not survive a legitimate re-login. This runs in
    // the same transaction as the new session insert, so there is no window
    // in which both the old and the new session are live.
    await tx.run("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL AND id != ?", now.toISOString(), row.id, sessionId);
    await tx.run(
      "INSERT INTO sessions (id, token_hash, user_id, csrf_token, created_at, expires_at, last_seen_at, last_auth_at, auth_methods) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      sessionId,
      sha256Hex(token),
      row.id,
      csrfToken,
      now.toISOString(),
      expiresAt,
      now.toISOString(),
      now.toISOString(),
      JSON.stringify([...new Set(methods)]),
    );
  });
  const user = (await loadUserAsync(app, row.id)) as PublicUser;
  const mfaEnrolmentRequired = await mfaEnrolmentOutstandingAsync(app.store, user);
  return { user: { ...user, sessionId, csrfToken, mfaEnrolmentRequired, lastAuthAt: now.toISOString(), authMethods: [...new Set(methods)] }, token, expiresAt };
}

/** Async mirror of resolveSession: revocation, absolute expiry, idle timeout, account status. */
export async function resolveSessionAsync(app: AppContext, token: string): Promise<SessionUser | null> {
  if (!token || token.length > 200) return null;
  const session = await app.store.get<SessionRow>("SELECT * FROM sessions WHERE token_hash = ?", sha256Hex(token));
  if (!session || session.revoked_at) return null;
  const now = app.clock.now();
  if (session.expires_at <= now.toISOString()) return null;
  const idleLimit = new Date(new Date(session.last_seen_at).getTime() + app.config.sessionIdleMinutes * 60_000);
  if (idleLimit <= now) return null;
  const user = await loadUserAsync(app, session.user_id);
  if (!user || user.status !== "active") return null;
  if (now.getTime() - new Date(session.last_seen_at).getTime() > 60_000) {
    await app.store.run("UPDATE sessions SET last_seen_at = ? WHERE id = ?", now.toISOString(), session.id);
  }
  const auth = sessionAuthColumns(session);
  const mfaEnrolmentRequired = await mfaEnrolmentOutstandingAsync(app.store, user);
  return { ...user, sessionId: session.id, csrfToken: session.csrf_token, mfaEnrolmentRequired, lastAuthAt: auth.lastAuthAt, authMethods: auth.authMethods };
}

/** Async mirror of logout. */
export async function logoutAsync(app: AppContext, sessionId: string): Promise<void> {
  await app.store.run("UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL", nowIso(app), sessionId);
}

/** Async mirror of changeOwnPassword. */
export async function changeOwnPasswordAsync(app: AppContext, user: SessionUser, current: string, next: string): Promise<void> {
  const row = await app.store.get<UserRow>("SELECT * FROM users WHERE id = ?", user.id);
  if (!row || !(await verifyPasswordAsync(current, row.password_hash))) throw new AppError(400, "CURRENT_PASSWORD_INCORRECT", "The current password is incorrect.");
  if (current === next) throw badRequest("PASSWORD_UNCHANGED", "Choose a password different from the current one.");
  await setPasswordAsync(app, user.id, next, { kind: "user", userId: user.id });
}
