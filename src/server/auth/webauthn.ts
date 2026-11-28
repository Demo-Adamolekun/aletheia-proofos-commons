// WebAuthn (passkeys) — registration + authentication skeleton using Node WebCrypto.
//
// What this implements, for real:
//   * Challenge generation (WebCrypto getRandomValues) stored server-side in
//     `webauthn_challenges` with a 5-minute expiry, consumed exactly once.
//   * Registration: parses clientDataJSON and the attestation object (minimal CBOR
//     decoder below), checks type/challenge/origin/rpIdHash/user-presence, extracts
//     the credential id and the COSE P-256 public key, and stores it.
//   * Authentication: parses the assertion, checks type/challenge/origin/rpIdHash/
//     user-presence, verifies the ES256 signature over
//     authenticatorData || SHA-256(clientDataJSON) with WebCrypto subtle, and
//     enforces strictly increasing signature counters (clone detection).
//
// What it does NOT implement (stated honestly, see evidence/v19/identity-limits.md):
//   * Full attestation verification. Only fmt "none" (no attestation statement)
//     and fmt "packed" with self-attestation (signature verified against the
//     credential's own key) are accepted. Attestation certificate chains
//     (fido-u2f, android-key, TPM, ...) are NOT verified, and no authenticator
//     metadata (MDS) is consulted. No real hardware authenticator was used in
//     development or tests; tests use a software P-256 keypair.
//   * Token binding, appid extensions, and resident-key / discoverable-credential
//     (usernameless) flows. Authentication requires the credential id, so the
//     server looks the credential up by id (allowCredentials-style).
//   * The origin check is skipped when ALETHEIA_WEBAUTHN_ORIGIN is unset; a
//     production deployment MUST set it to its exact public origin.

import { createHash, webcrypto } from "node:crypto";
import type { AppContext } from "../context.js";
import { AppError, badRequest, newId } from "../util.js";
import { nowIso } from "../context.js";
import { loadUserAsync, type PublicUser } from "./users.js";

export const WEBAUTHN_CHALLENGE_TTL_MS = 5 * 60_000;

export function b64urlEncode(data: Uint8Array | Buffer): string {
  return Buffer.from(data).toString("base64url");
}

export function b64urlDecode(input: string): Buffer {
  if (typeof input !== "string" || !/^[A-Za-z0-9_-]*$/.test(input)) throw new AppError(400, "WEBAUTHN_INVALID_ENCODING", "A WebAuthn field is not valid base64url.");
  return Buffer.from(input.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

// ---------------------------------------------------------------------------------------------
// Minimal CBOR (RFC 8949) — only what attestation objects and COSE keys need: unsigned/negative
// ints, byte/text strings, arrays, maps (integer or text keys), booleans, null. No floats, no
// tags, no indefinite lengths. Anything else is rejected rather than guessed at.
// ---------------------------------------------------------------------------------------------

export function decodeCbor(bytes: Uint8Array): unknown {
  let pos = 0;
  const readHeader = (): { major: number; value: number | bigint } => {
    if (pos >= bytes.length) throw new Error("cbor: truncated");
    const initial = bytes[pos] as number;
    pos += 1;
    const major = initial >> 5;
    const info = initial & 0x1f;
    let value: number | bigint;
    if (info < 24) value = info;
    else if (info === 24) {
      if (pos >= bytes.length) throw new Error("cbor: truncated");
      value = bytes[pos] as number;
      pos += 1;
    } else if (info === 25) {
      if (pos + 2 > bytes.length) throw new Error("cbor: truncated");
      value = ((bytes[pos] as number) << 8) | (bytes[pos + 1] as number);
      pos += 2;
    } else if (info === 26) {
      if (pos + 4 > bytes.length) throw new Error("cbor: truncated");
      value = Number(new DataView(bytes.buffer, bytes.byteOffset + pos, 4).getUint32(0, false));
      pos += 4;
    } else if (info === 27) {
      if (pos + 8 > bytes.length) throw new Error("cbor: truncated");
      value = new DataView(bytes.buffer, bytes.byteOffset + pos, 8).getBigUint64(0, false);
      pos += 8;
    } else throw new Error(`cbor: unsupported additional info ${info}`);
    return { major, value };
  };
  const read = (): unknown => {
    const { major, value } = readHeader();
    const n = typeof value === "bigint" ? Number(value) : value;
    switch (major) {
      case 0:
        return value;
      case 1:
        return typeof value === "bigint" ? -1n - value : -1 - value;
      case 2: {
        if (pos + n > bytes.length) throw new Error("cbor: truncated bytes");
        const out = Buffer.from(bytes.subarray(pos, pos + n));
        pos += n;
        return out;
      }
      case 3: {
        if (pos + n > bytes.length) throw new Error("cbor: truncated text");
        const out = Buffer.from(bytes.subarray(pos, pos + n)).toString("utf8");
        pos += n;
        return out;
      }
      case 4: {
        const arr: unknown[] = [];
        for (let i = 0; i < n; i += 1) arr.push(read());
        return arr;
      }
      case 5: {
        const map = new Map<unknown, unknown>();
        for (let i = 0; i < n; i += 1) {
          const k = read();
          map.set(k, read());
        }
        return map;
      }
      case 7: {
        if (value === 20) return false;
        if (value === 21) return true;
        if (value === 22) return null;
        throw new Error(`cbor: unsupported simple value ${String(value)}`);
      }
      default:
        throw new Error(`cbor: unsupported major type ${major}`);
    }
  };
  const out = read();
  if (pos !== bytes.length) throw new Error("cbor: trailing bytes");
  return out;
}

export function encodeCbor(value: unknown): Buffer {
  const parts: Buffer[] = [];
  const header = (major: number, n: number | bigint): void => {
    const mt = major << 5;
    if (typeof n === "bigint" || n >= 2 ** 32) {
      const b = Buffer.alloc(9);
      b[0] = mt | 27;
      b.writeBigUInt64BE(typeof n === "bigint" ? n : BigInt(n), 1);
      parts.push(b);
    } else if (n < 24) {
      parts.push(Buffer.from([mt | n]));
    } else if (n < 256) {
      parts.push(Buffer.from([mt | 24, n]));
    } else if (n < 65536) {
      const b = Buffer.alloc(3);
      b[0] = mt | 25;
      b.writeUInt16BE(n, 1);
      parts.push(b);
    } else {
      const b = Buffer.alloc(5);
      b[0] = mt | 26;
      b.writeUInt32BE(n, 1);
      parts.push(b);
    }
  };
  const write = (v: unknown): void => {
    if (typeof v === "number" && Number.isInteger(v)) {
      if (v >= 0) header(0, v);
      else header(1, -1 - v);
    } else if (typeof v === "bigint") {
      if (v >= 0n) header(0, v);
      else header(1, -1n - v);
    } else if (typeof v === "string") {
      const b = Buffer.from(v, "utf8");
      header(3, b.length);
      parts.push(b);
    } else if (Buffer.isBuffer(v) || v instanceof Uint8Array) {
      header(2, v.length);
      parts.push(Buffer.from(v));
    } else if (Array.isArray(v)) {
      header(4, v.length);
      for (const item of v) write(item);
    } else if (v instanceof Map) {
      header(5, v.size);
      for (const [k, val] of v) {
        write(k);
        write(val);
      }
    } else if (typeof v === "boolean") {
      parts.push(Buffer.from([0xe0 | (v ? 21 : 20)]));
    } else if (v === null || v === undefined) {
      parts.push(Buffer.from([0xf6]));
    } else throw new Error(`cbor: cannot encode ${typeof v}`);
  };
  write(value);
  return Buffer.concat(parts);
}

// ---------------------------------------------------------------------------------------------
// Authenticator data
// ---------------------------------------------------------------------------------------------

export interface ParsedAuthData {
  rpIdHash: Buffer;
  flags: number;
  signCount: number;
  aaguid: Buffer | null;
  credentialId: Buffer | null;
  coseKey: Map<unknown, unknown> | null;
}

export function parseAuthData(authData: Buffer): ParsedAuthData {
  if (authData.length < 37) throw new AppError(400, "WEBAUTHN_INVALID_AUTH_DATA", "Authenticator data is too short.");
  const rpIdHash = Buffer.from(authData.subarray(0, 32));
  const flags = authData[32] as number;
  const signCount = authData.readUInt32BE(33);
  let aaguid: Buffer | null = null;
  let credentialId: Buffer | null = null;
  let coseKey: Map<unknown, unknown> | null = null;
  if (flags & 0x40) {
    if (authData.length < 55) throw new AppError(400, "WEBAUTHN_INVALID_AUTH_DATA", "Attested credential data is truncated.");
    aaguid = Buffer.from(authData.subarray(37, 53));
    const credIdLen = authData.readUInt16BE(53);
    if (authData.length < 55 + credIdLen) throw new AppError(400, "WEBAUTHN_INVALID_AUTH_DATA", "Credential id is truncated.");
    credentialId = Buffer.from(authData.subarray(55, 55 + credIdLen));
    const key = decodeCbor(authData.subarray(55 + credIdLen));
    if (!(key instanceof Map)) throw new AppError(400, "WEBAUTHN_INVALID_AUTH_DATA", "COSE public key is not a map.");
    coseKey = key;
  }
  return { rpIdHash, flags, signCount, aaguid, credentialId, coseKey };
}

function coseEcKeyToJwk(coseKey: Map<unknown, unknown>): { kty: "EC"; crv: "P-256"; x: string; y: string } {
  if (coseKey.get(1) !== 2) throw new AppError(400, "WEBAUTHN_UNSUPPORTED_KEY", "Only COSE EC2 (P-256) keys are supported.");
  if (coseKey.get(3) !== -7) throw new AppError(400, "WEBAUTHN_UNSUPPORTED_KEY", "Only ES256 (alg -7) is supported.");
  if (coseKey.get(-1) !== 1) throw new AppError(400, "WEBAUTHN_UNSUPPORTED_KEY", "Only P-256 (crv 1) is supported.");
  const x = coseKey.get(-2);
  const y = coseKey.get(-3);
  if (!Buffer.isBuffer(x) || x.length !== 32 || !Buffer.isBuffer(y) || y.length !== 32) {
    throw new AppError(400, "WEBAUTHN_UNSUPPORTED_KEY", "The COSE key is missing 32-byte x/y coordinates.");
  }
  return { kty: "EC", crv: "P-256", x: b64urlEncode(x), y: b64urlEncode(y) };
}

function parseClientData(json: Buffer, expectedType: "webauthn.create" | "webauthn.get"): { challenge: string; origin: string } {
  let data: { type?: unknown; challenge?: unknown; origin?: unknown };
  try {
    data = JSON.parse(json.toString("utf8")) as typeof data;
  } catch {
    throw new AppError(400, "WEBAUTHN_INVALID_CLIENT_DATA", "clientDataJSON is not valid JSON.");
  }
  if (data.type !== expectedType) throw new AppError(400, "WEBAUTHN_INVALID_CLIENT_DATA", `clientData type must be ${expectedType}.`);
  if (typeof data.challenge !== "string" || typeof data.origin !== "string") {
    throw new AppError(400, "WEBAUTHN_INVALID_CLIENT_DATA", "clientData is missing challenge or origin.");
  }
  return { challenge: data.challenge, origin: data.origin };
}

function checkOrigin(app: AppContext, origin: string): void {
  if (app.config.webauthnOrigin && origin !== app.config.webauthnOrigin) {
    throw new AppError(400, "WEBAUTHN_ORIGIN_MISMATCH", "The WebAuthn origin does not match this deployment.");
  }
}

function checkRpIdHash(app: AppContext, rpIdHash: Buffer): void {
  const expected = createHash("sha256").update(app.config.webauthnRpId, "utf8").digest();
  if (!rpIdHash.equals(expected)) throw new AppError(400, "WEBAUTHN_RP_MISMATCH", "The authenticator data is for a different relying party.");
}

// ---------------------------------------------------------------------------------------------
// Challenges
// ---------------------------------------------------------------------------------------------

export type ChallengePurpose = "register" | "authenticate" | "step_up";


interface ChallengeRow {
  challenge: string;
  user_id: string | null;
  purpose: string;
  expires_at: string;
}


// ---------------------------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------------------------

export interface RegistrationInput {
  attestationObjectB64: string;
  clientDataJsonB64: string;
  transports?: string[];
}


// ---------------------------------------------------------------------------------------------
// Authentication
// ---------------------------------------------------------------------------------------------

async function verifyEs256(jwk: { kty: "EC"; crv: "P-256"; x: string; y: string }, data: Buffer, signature: Buffer): Promise<boolean> {
  if (signature.length !== 64) return false;
  try {
    // JsonWebKey is a DOM lib type not present in this tsconfig; the cast is
    // safe because the value is a plain {kty,crv,x,y} object.
    const key = await webcrypto.subtle.importKey("jwk", jwk as unknown as never, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    return await webcrypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, Uint8Array.from(signature), Uint8Array.from(data));
  } catch {
    return false;
  }
}

export interface AssertionInput {
  credentialIdB64: string;
  authenticatorDataB64: string;
  clientDataJsonB64: string;
  signatureB64: string;
}


// ---------------------------------------------------------------------------------------------
// Async variants (v21 full cutover), on app.store (Postgres by default). The sync
// challenge/registration/authentication functions were deleted. The CBOR codec,
// parseAuthData, verifyEs256 and the attestation checks are unchanged.
// ---------------------------------------------------------------------------------------------

/** Async mirror of createChallenge. */
export async function createChallengeAsync(app: AppContext, userId: string | null, purpose: ChallengePurpose): Promise<string> {
  const bytes = new Uint8Array(32);
  webcrypto.getRandomValues(bytes);
  const challenge = b64urlEncode(bytes);
  const now = app.clock.now();
  await app.store.run(
    "INSERT INTO webauthn_challenges (challenge, user_id, purpose, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
    challenge,
    userId,
    purpose,
    now.toISOString(),
    new Date(now.getTime() + WEBAUTHN_CHALLENGE_TTL_MS).toISOString(),
  );
  return challenge;
}

/** Async mirror of consumeChallenge: consume exactly once, then check expiry/owner. */
export async function consumeChallengeAsync(app: AppContext, challenge: string, purpose: ChallengePurpose, userId: string | null): Promise<ChallengeRow> {
  const row = await app.store.transaction(async (tx) => {
    const found = await tx.get<ChallengeRow>("SELECT * FROM webauthn_challenges WHERE challenge = ? AND purpose = ?", challenge, purpose);
    if (found) await tx.run("DELETE FROM webauthn_challenges WHERE challenge = ?", challenge);
    return found;
  });
  if (!row) throw new AppError(400, "WEBAUTHN_CHALLENGE_INVALID", "The WebAuthn challenge is unknown or was already used.");
  if (row.expires_at <= app.clock.now().toISOString()) throw new AppError(400, "WEBAUTHN_CHALLENGE_EXPIRED", "The WebAuthn challenge expired. Start again.");
  if (userId !== null && row.user_id !== userId) throw new AppError(400, "WEBAUTHN_CHALLENGE_INVALID", "The WebAuthn challenge belongs to a different user.");
  return row;
}

/** Async mirror of finishRegistration. */
export async function finishRegistrationAsync(app: AppContext, user: PublicUser, input: RegistrationInput): Promise<{ credentialId: string }> {
  const clientDataJson = b64urlDecode(input.clientDataJsonB64);
  const clientData = parseClientData(clientDataJson, "webauthn.create");
  checkOrigin(app, clientData.origin);
  await consumeChallengeAsync(app, clientData.challenge, "register", user.id);
  let attestation: unknown;
  try {
    attestation = decodeCbor(b64urlDecode(input.attestationObjectB64));
  } catch {
    throw new AppError(400, "WEBAUTHN_INVALID_ATTESTATION", "The attestation object is not valid CBOR.");
  }
  if (!(attestation instanceof Map)) throw new AppError(400, "WEBAUTHN_INVALID_ATTESTATION", "The attestation object is not a map.");
  const fmt = attestation.get("fmt");
  const attStmt = attestation.get("attStmt");
  const authDataRaw = attestation.get("authData");
  if (!Buffer.isBuffer(authDataRaw)) throw new AppError(400, "WEBAUTHN_INVALID_ATTESTATION", "The attestation object has no authenticator data.");
  if (!(attStmt instanceof Map)) throw new AppError(400, "WEBAUTHN_INVALID_ATTESTATION", "The attestation statement is not a map.");
  const authData = parseAuthData(authDataRaw);
  checkRpIdHash(app, authData.rpIdHash);
  if ((authData.flags & 0x01) === 0) throw new AppError(400, "WEBAUTHN_USER_NOT_PRESENT", "The authenticator reports the user was not present.");
  if (!authData.credentialId || !authData.coseKey || !authData.aaguid) {
    throw new AppError(400, "WEBAUTHN_INVALID_ATTESTATION", "The attestation has no attested credential data.");
  }
  const jwk = coseEcKeyToJwk(authData.coseKey);
  const clientDataHash = createHash("sha256").update(clientDataJson).digest();
  if (fmt === "none") {
    if (attStmt.size !== 0) throw new AppError(400, "WEBAUTHN_INVALID_ATTESTATION", "fmt 'none' must have an empty attestation statement.");
  } else if (fmt === "packed") {
    const alg = attStmt.get("alg");
    const sig = attStmt.get("sig");
    if (alg !== -7 || !Buffer.isBuffer(sig)) throw new AppError(400, "WEBAUTHN_UNSUPPORTED_ATTESTATION", "Only 'packed' self-attestation with ES256 is supported.");
    if (attStmt.has("x5c")) throw new AppError(400, "WEBAUTHN_UNSUPPORTED_ATTESTATION", "Attestation certificate chains are not verified by this server; use fmt 'none' or self-attestation.");
    const ok = await verifyEs256(jwk, Buffer.concat([authDataRaw, clientDataHash]), sig);
    if (!ok) throw new AppError(400, "WEBAUTHN_ATTESTATION_FAILED", "The attestation signature did not verify.");
  } else {
    throw new AppError(400, "WEBAUTHN_UNSUPPORTED_ATTESTATION", `Attestation format '${String(fmt)}' is not supported; use 'none' or 'packed' self-attestation.`);
  }
  const credentialId = b64urlEncode(authData.credentialId);
  const aaguid = authData.aaguid as Buffer;
  const now = nowIso(app);
  await app.store.transaction(async (tx) => {
    if (await tx.get("SELECT 1 FROM webauthn_credentials WHERE credential_id = ?", credentialId)) {
      throw new AppError(409, "WEBAUTHN_CREDENTIAL_EXISTS", "This credential is already registered.");
    }
    await tx.run(
      "INSERT INTO webauthn_credentials (id, user_id, credential_id, public_key_jwk, sign_count, transports, aaguid, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      newId("wbn"),
      user.id,
      credentialId,
      JSON.stringify(jwk),
      authData.signCount,
      JSON.stringify(input.transports ?? []),
      aaguid.toString("hex"),
      now,
    );
  });
  return { credentialId };
}

/** Async mirror of listCredentials. */
export async function listCredentialsAsync(app: AppContext, userId: string): Promise<{ credentialId: string; createdAt: string; lastUsedAt: string | null; signCount: number }[]> {
  return (
    await app.store.all<{ credential_id: string; created_at: string; last_used_at: string | null; sign_count: number }>(
      "SELECT credential_id, created_at, last_used_at, sign_count FROM webauthn_credentials WHERE user_id = ? ORDER BY created_at",
      userId,
    )
  ).map((r) => ({ credentialId: r.credential_id, createdAt: r.created_at, lastUsedAt: r.last_used_at, signCount: Number(r.sign_count) }));
}

/** Async mirror of finishAuthentication. */
export async function finishAuthenticationAsync(app: AppContext, input: AssertionInput): Promise<PublicUser> {
  const clientDataJson = b64urlDecode(input.clientDataJsonB64);
  const clientData = parseClientData(clientDataJson, "webauthn.get");
  checkOrigin(app, clientData.origin);
  const challengeRow = await consumeChallengeAsync(app, clientData.challenge, "authenticate", null);
  const credentialId = input.credentialIdB64;
  const row = await app.store.get<{ user_id: string; public_key_jwk: string; sign_count: number }>(
    "SELECT user_id, public_key_jwk, sign_count FROM webauthn_credentials WHERE credential_id = ?",
    credentialId,
  );
  if (!row) throw new AppError(401, "WEBAUTHN_UNKNOWN_CREDENTIAL", "This credential is not registered.");
  if (challengeRow.user_id !== null && challengeRow.user_id !== row.user_id) {
    throw new AppError(401, "WEBAUTHN_UNKNOWN_CREDENTIAL", "This credential does not belong to the account that started sign-in.");
  }
  const authData = parseAuthData(b64urlDecode(input.authenticatorDataB64));
  checkRpIdHash(app, authData.rpIdHash);
  if ((authData.flags & 0x01) === 0) throw new AppError(400, "WEBAUTHN_USER_NOT_PRESENT", "The authenticator reports the user was not present.");
  const jwk = JSON.parse(row.public_key_jwk) as { kty: "EC"; crv: "P-256"; x: string; y: string };
  const clientDataHash = createHash("sha256").update(clientDataJson).digest();
  const signed = Buffer.concat([b64urlDecode(input.authenticatorDataB64), clientDataHash]);
  const ok = await verifyEs256(jwk, signed, b64urlDecode(input.signatureB64));
  if (!ok) throw new AppError(401, "WEBAUTHN_SIGNATURE_INVALID", "The assertion signature did not verify.");
  const stored = Number(row.sign_count);
  if (stored > 0 && authData.signCount > 0 && authData.signCount <= stored) {
    throw new AppError(401, "WEBAUTHN_COUNTER_REPLAY", "The authenticator counter did not advance; the credential may be cloned.");
  }
  const now = nowIso(app);
  await app.store.run("UPDATE webauthn_credentials SET sign_count = ?, last_used_at = ? WHERE credential_id = ?", authData.signCount, now, credentialId);
  const user = await loadUserAsync(app, row.user_id);
  if (!user) throw new AppError(401, "WEBAUTHN_UNKNOWN_CREDENTIAL", "The credential's account no longer exists.");
  return user;
}
