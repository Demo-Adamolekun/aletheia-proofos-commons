// WebAuthn (passkeys) — registration + authentication (WebAuthn Level 3).
//
// Implemented per the W3C Web Authentication Level 3 specification (read
// 2026-12-01, https://www.w3.org/TR/webauthn-3/):
//   * Challenge generation (WebCrypto getRandomValues) stored server-side in
//     `webauthn_challenges` with a 5-minute expiry, consumed exactly once
//     (§7.1/§7.2 registration and authentication verification steps).
//   * Registration: parses clientDataJSON and the attestation object (minimal
//     CBOR decoder below), checks type/challenge/origin/rpIdHash/user-presence,
//     extracts the credential id and the COSE P-256 public key, and stores it
//     with its attestation format and type. Credential registration is a
//     logged system-chain event (`webauthn.credential_registered`).
//   * Attestation verification (§8) for the supported formats:
//       - "none" (§8.7): attStmt MUST be empty.
//       - "packed" (§8.2): self-attestation (signature by the credential key,
//         alg must match the credential key) AND x5c attestation (signature
//         by the attestation certificate key; certificate chain linkage
//         verified; attestnCert must meet §8.2.1: version 3, subject
//         C/O/OU="Authenticator Attestation"/CN, BasicConstraints CA=false,
//         and the id-fido-gen-ce-aaguid extension 1.3.6.1.4.1.45724.1.1.4,
//         when present, must match the authenticator-data AAGUID).
//       - "fido-u2f" (§8.6): signature over
//         0x00 || rpIdHash || clientDataHash || credentialId || 0x04||x||y
//         with the single x5c certificate's P-256 key.
//       - "apple" (§8.8): x5c chain linkage; the leaf's nonce extension
//         (OID 1.2.840.113635.100.8.2) must equal
//         SHA-256(authenticatorData || clientDataHash); the leaf public key
//         must be the credential public key.
//       - "android-key" (§8.4): signature by the leaf certificate key over
//         authenticatorData || clientDataHash; the leaf public key must be
//         the credential public key; the key attestation extension
//         (OID 1.3.6.1.4.1.11129.2.1.17) must carry clientDataHash as the
//         attestation challenge.
//   * Authentication / approval assertions: checks type/challenge/origin/
//     rpIdHash/user-presence, verifies the ES256 signature over
//     authenticatorData || SHA-256(clientDataJSON), and enforces strictly
//     increasing signature counters (clone detection).
//
// What it does NOT implement (stated honestly):
//   * "tpm" (§8.3) and "android-safetynet" (§8.5, deprecated in Level 3)
//     attestation: rejected as unsupported rather than half-verified.
//   * No authenticator metadata service (MDS) is consulted and attestation
//     chains are not anchored to FIDO root certificates: chain LINKAGE is
//     verified, and the trust path is recorded, but the root's identity is
//     not independently trusted. No real hardware authenticator was used in
//     development or tests; tests use software P-256 keys (see ADR 047).
//   * Token binding, appid extensions, and resident-key / discoverable-
//     credential (usernameless) flows. Authentication requires the
//     credential id (allowCredentials-style).
//   * The origin check is skipped when ALETHEIA_WEBAUTHN_ORIGIN is unset; a
//     production deployment MUST set it to its exact public origin.

import { createHash, verify as cryptoVerify, webcrypto, X509Certificate, type KeyObject } from "node:crypto";
import type { AppContext } from "../context.js";
import { AppError, badRequest, newId } from "../util.js";
import { nowIso } from "../context.js";
import { appendEventStore } from "../db/store.js";
import { SYSTEM_SCOPE } from "../events.js";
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
// Attestation helpers (WebAuthn Level 3 §8): X.509 chain linkage, certificate
// requirements, and per-format signature checks.
// ---------------------------------------------------------------------------------------------

/** DER-encode an ECDSA signature from its raw R||S (IEEE P1363) form. */
function rawEcdsaToDer(raw: Buffer): Buffer {
  const part = (b: Buffer): Buffer => {
    let start = 0;
    while (start < b.length - 1 && b[start] === 0) start += 1;
    let v = b.subarray(start);
    if (v[0]! & 0x80) v = Buffer.concat([Buffer.from([0]), v]);
    return Buffer.concat([Buffer.from([0x02, v.length]), v]);
  };
  const body = Buffer.concat([part(raw.subarray(0, 32)), part(raw.subarray(32, 64))]);
  return Buffer.concat([Buffer.from([0x30, body.length]), body]);
}

/** Verify a signature with an X.509 certificate's public key, per COSE alg. */
function verifyWithCertKey(publicKey: KeyObject, alg: number, data: Buffer, sig: Buffer): boolean {
  try {
    if (alg === -7) {
      // ES256: authenticators emit raw R||S; some stacks emit DER. Accept the
      // form presented (a DER SEQUENCE cannot be a valid 64-byte raw sig).
      const der = sig.length === 64 ? rawEcdsaToDer(sig) : sig;
      return cryptoVerify("sha256", data, { key: publicKey, dsaEncoding: "der" }, der);
    }
    if (alg === -257) return cryptoVerify("sha256", data, { key: publicKey, padding: 1 }, sig); // RS256, PKCS#1 v1.5
    if (alg === -37) return cryptoVerify("sha256", data, { key: publicKey, padding: 6, saltLength: 32 }, sig); // PS256
    return false;
  } catch {
    return false;
  }
}

function parseCerts(x5c: unknown): X509Certificate[] {
  if (!Array.isArray(x5c) || x5c.length === 0) throw new AppError(400, "WEBAUTHN_INVALID_ATTESTATION", "The attestation statement has no certificate chain (x5c).");
  return x5c.map((der) => {
    if (!Buffer.isBuffer(der)) throw new AppError(400, "WEBAUTHN_INVALID_ATTESTATION", "An x5c entry is not a byte string.");
    try {
      return new X509Certificate(der);
    } catch {
      throw new AppError(400, "WEBAUTHN_INVALID_ATTESTATION", "An x5c entry is not a valid X.509 certificate.");
    }
  });
}

/** Chain linkage: every certificate is signed by the next; validity windows cover `now`. */
function verifyChainLinkage(certs: X509Certificate[], now: Date): void {
  for (const cert of certs) {
    if (now < new Date(cert.validFrom) || now > new Date(cert.validTo)) {
      throw new AppError(400, "WEBAUTHN_ATTESTATION_FAILED", "An attestation certificate is expired or not yet valid.");
    }
  }
  for (let i = 0; i + 1 < certs.length; i += 1) {
    let ok = false;
    try {
      ok = certs[i]!.verify(certs[i + 1]!.publicKey);
    } catch {
      ok = false;
    }
    if (!ok) throw new AppError(400, "WEBAUTHN_ATTESTATION_FAILED", "The attestation certificate chain does not link (a certificate is not signed by the next).");
  }
}

/** Offset just past the DER tag+length header starting at `pos`. */
function skipDerHeader(raw: Buffer, pos: number): number {
  let p = pos + 1;
  const lenByte = raw[p]!;
  p += 1;
  if (lenByte & 0x80) p += lenByte & 0x7f;
  return p;
}

/** Minimal DER walk: Certificate SEQUENCE { TBSCertificate SEQUENCE { [0] EXPLICIT { INTEGER 2 } ... } } — value 2 = v3. */
function certVersionIs3(cert: X509Certificate): boolean {
  const raw = cert.raw;
  try {
    if (raw[0] !== 0x30) return false;
    let pos = skipDerHeader(raw, 0);
    if (raw[pos] !== 0x30) return false;
    pos = skipDerHeader(raw, pos);
    if (raw[pos] !== 0xa0) return false;
    const inner = skipDerHeader(raw, pos);
    return raw[inner] === 0x02 && raw[inner + 1] === 1 && raw[inner + 2] === 2;
  } catch {
    return false;
  }
}

/** Find an extension's raw value bytes in a certificate by OID (DER scan). */
function findExtensionValue(cert: X509Certificate, oidDer: number[]): Buffer | null {
  const raw = cert.raw;
  const needle = Buffer.from(oidDer);
  const idx = raw.indexOf(needle);
  if (idx < 0) return null;
  let pos = idx + needle.length;
  // Optional critical BOOLEAN (0x01 0x01 0xff), then the OCTET STRING value.
  if (raw[pos] === 0x01 && raw[pos + 1] === 0x01) pos += 3;
  if (raw[pos] !== 0x04) return null;
  pos += 1;
  let len = raw[pos]!;
  pos += 1;
  if (len & 0x80) {
    const n = len & 0x7f;
    len = 0;
    for (let i = 0; i < n; i += 1) len = len * 256 + raw[pos + i]!;
    pos += n;
  }
  return Buffer.from(raw.subarray(pos, pos + len));
}

const OID_FIDO_AAGUID = [0x06, 0x0b, 0x2b, 0x06, 0x01, 0x04, 0x01, 0x82, 0xe5, 0x1c, 0x01, 0x01, 0x04];
const OID_APPLE_NONCE = [0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x63, 0x64, 0x08, 0x02];
const OID_ANDROID_KEY = [0x06, 0x0a, 0x2b, 0x06, 0x01, 0x04, 0x01, 0xdd, 0x79, 0x02, 0x01, 0x11];

function certKeyMatchesJwk(cert: X509Certificate, jwk: { x: string; y: string }): boolean {
  try {
    const exported = cert.publicKey.export({ format: "jwk" }) as { x?: string; y?: string };
    return exported.x === jwk.x && exported.y === jwk.y;
  } catch {
    return false;
  }
}

/** §8.2.1 certificate requirements for packed attestation statements. */
function checkPackedCertRequirements(cert: X509Certificate, aaguid: Buffer): void {
  if (!certVersionIs3(cert)) throw new AppError(400, "WEBAUTHN_ATTESTATION_FAILED", "The attestation certificate is not version 3 (§8.2.1).");
  if (cert.ca) throw new AppError(400, "WEBAUTHN_ATTESTATION_FAILED", "The attestation certificate has BasicConstraints CA=true (§8.2.1 requires CA=false).");
  const subject = cert.subject;
  if (!/(^|\n)OU=Authenticator Attestation/.test(subject)) {
    throw new AppError(400, "WEBAUTHN_ATTESTATION_FAILED", "The attestation certificate subject lacks OU=Authenticator Attestation (§8.2.1).");
  }
  if (!/(^|\n)C=[A-Z]{2}/.test(subject) || !/(^|\n)O=.+/.test(subject) || !/(^|\n)CN=.+/.test(subject)) {
    throw new AppError(400, "WEBAUTHN_ATTESTATION_FAILED", "The attestation certificate subject lacks C, O or CN (§8.2.1).");
  }
  const ext = findExtensionValue(cert, OID_FIDO_AAGUID);
  if (ext) {
    // The value wraps the 16-byte AAGUID in two OCTET STRINGs.
    if (!ext.includes(aaguid)) throw new AppError(400, "WEBAUTHN_ATTESTATION_FAILED", "The attestation certificate's AAGUID extension does not match the authenticator data (§8.2).");
  }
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
  const signedBytes = Buffer.concat([authDataRaw, clientDataHash]);
  // Attestation verification per WebAuthn Level 3 §8 (see the file header
  // for the section-by-section mapping and the stated limits).
  let attestationType: string;
  if (fmt === "none") {
    if (attStmt.size !== 0) throw new AppError(400, "WEBAUTHN_INVALID_ATTESTATION", "fmt 'none' must have an empty attestation statement.");
    attestationType = "none";
  } else if (fmt === "packed") {
    const alg = attStmt.get("alg");
    const sig = attStmt.get("sig");
    if (typeof alg !== "number" || !Buffer.isBuffer(sig)) throw new AppError(400, "WEBAUTHN_INVALID_ATTESTATION", "The packed attestation statement lacks alg or sig.");
    if (attStmt.has("x5c")) {
      // §8.2 x5c branch: signature by the attestation certificate key,
      // chain linkage, and the §8.2.1 certificate requirements.
      const certs = parseCerts(attStmt.get("x5c"));
      verifyChainLinkage(certs, app.clock.now());
      checkPackedCertRequirements(certs[0]!, authData.aaguid as Buffer);
      if (!verifyWithCertKey(certs[0]!.publicKey, alg, signedBytes, sig)) {
        throw new AppError(400, "WEBAUTHN_ATTESTATION_FAILED", "The packed attestation signature did not verify against the attestation certificate.");
      }
      attestationType = "basic-or-attca";
    } else {
      // §8.2 self attestation: alg must match the credential key (ES256).
      if (alg !== -7) throw new AppError(400, "WEBAUTHN_UNSUPPORTED_ATTESTATION", "Only 'packed' self-attestation with ES256 is supported.");
      const ok = await verifyEs256(jwk, signedBytes, sig);
      if (!ok) throw new AppError(400, "WEBAUTHN_ATTESTATION_FAILED", "The attestation signature did not verify.");
      attestationType = "self";
    }
  } else if (fmt === "fido-u2f") {
    // §8.6: sig over 0x00 || rpIdHash || clientDataHash || credentialId || publicKeyU2F.
    const certs = parseCerts(attStmt.get("x5c"));
    if (certs.length !== 1) throw new AppError(400, "WEBAUTHN_INVALID_ATTESTATION", "fido-u2f attestation carries exactly one certificate.");
    verifyChainLinkage(certs, app.clock.now());
    const sig = attStmt.get("sig");
    if (!Buffer.isBuffer(sig)) throw new AppError(400, "WEBAUTHN_INVALID_ATTESTATION", "The fido-u2f attestation statement lacks sig.");
    const x = b64urlDecode(jwk.x);
    const y = b64urlDecode(jwk.y);
    const verificationData = Buffer.concat([Buffer.from([0x00]), authData.rpIdHash, clientDataHash, authData.credentialId, Buffer.from([0x04]), x, y]);
    if (!verifyWithCertKey(certs[0]!.publicKey, -7, verificationData, sig)) {
      throw new AppError(400, "WEBAUTHN_ATTESTATION_FAILED", "The fido-u2f attestation signature did not verify.");
    }
    attestationType = "basic-or-attca";
  } else if (fmt === "apple") {
    // §8.8: chain linkage; leaf nonce extension == SHA-256(authData || clientDataHash);
    // leaf public key is the credential public key.
    const certs = parseCerts(attStmt.get("x5c"));
    verifyChainLinkage(certs, app.clock.now());
    const nonce = createHash("sha256").update(signedBytes).digest();
    const ext = findExtensionValue(certs[0]!, OID_APPLE_NONCE);
    if (!ext || !ext.includes(nonce)) throw new AppError(400, "WEBAUTHN_ATTESTATION_FAILED", "The apple attestation nonce extension does not match SHA-256(authenticatorData || clientDataHash).");
    if (!certKeyMatchesJwk(certs[0]!, jwk)) throw new AppError(400, "WEBAUTHN_ATTESTATION_FAILED", "The apple attestation leaf key is not the credential public key.");
    attestationType = "basic";
  } else if (fmt === "android-key") {
    // §8.4: sig by the leaf key over authData || clientDataHash; leaf key is
    // the credential key; the key-attestation extension carries the challenge.
    const alg = attStmt.get("alg");
    const sig = attStmt.get("sig");
    if (typeof alg !== "number" || !Buffer.isBuffer(sig)) throw new AppError(400, "WEBAUTHN_INVALID_ATTESTATION", "The android-key attestation statement lacks alg or sig.");
    const certs = parseCerts(attStmt.get("x5c"));
    verifyChainLinkage(certs, app.clock.now());
    if (!certKeyMatchesJwk(certs[0]!, jwk)) throw new AppError(400, "WEBAUTHN_ATTESTATION_FAILED", "The android-key leaf key is not the credential public key.");
    if (!verifyWithCertKey(certs[0]!.publicKey, alg, signedBytes, sig)) {
      throw new AppError(400, "WEBAUTHN_ATTESTATION_FAILED", "The android-key attestation signature did not verify.");
    }
    const ext = findExtensionValue(certs[0]!, OID_ANDROID_KEY);
    if (!ext || !ext.includes(clientDataHash)) throw new AppError(400, "WEBAUTHN_ATTESTATION_FAILED", "The android-key attestation extension does not carry the clientDataHash as its challenge.");
    attestationType = "basic";
  } else {
    throw new AppError(400, "WEBAUTHN_UNSUPPORTED_ATTESTATION", `Attestation format '${String(fmt)}' is not supported; supported formats are 'none', 'packed', 'fido-u2f', 'apple' and 'android-key' ('tpm' and 'android-safetynet' are not verified by this server).`);
  }
  const credentialId = b64urlEncode(authData.credentialId);
  const aaguid = authData.aaguid as Buffer;
  const now = nowIso(app);
  await app.store.transaction(async (tx) => {
    if (await tx.get("SELECT 1 FROM webauthn_credentials WHERE credential_id = ?", credentialId)) {
      throw new AppError(409, "WEBAUTHN_CREDENTIAL_EXISTS", "This credential is already registered.");
    }
    await tx.run(
      "INSERT INTO webauthn_credentials (id, user_id, credential_id, public_key_jwk, sign_count, transports, aaguid, created_at, attestation_fmt, attestation_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      newId("wbn"),
      user.id,
      credentialId,
      JSON.stringify(jwk),
      authData.signCount,
      JSON.stringify(input.transports ?? []),
      aaguid.toString("hex"),
      now,
      String(fmt),
      attestationType,
    );
    // F12: registering a credential is a logged event on the signed system
    // chain (anchored with the chain's checkpoints, Phase 2).
    await appendEventStore(tx, app.store.eventKeys, {
      scope: SYSTEM_SCOPE,
      type: "webauthn.credential_registered",
      actor: { kind: "user", userId: user.id },
      occurredAt: now,
      payload: { userId: user.id, credentialId, publicKeyJwk: jwk, attestationFormat: String(fmt), attestationType, aaguid: aaguid.toString("hex") },
    });
  });
  return { credentialId };
}

/**
 * Verify an assertion for a KNOWN user (step-up and approval assertions):
 * the credential must belong to that user, the clientData type must be
 * webauthn.get, the challenge must match (a stored single-use challenge for
 * `purpose`, or `expectedChallenge` for deterministic decision-digest
 * challenges — see approval-assertion.ts), origin/rpIdHash/user-presence
 * must check out, the ES256 signature must verify, and the signature
 * counter must strictly advance. Returns the credential id used.
 */
export async function verifyAssertionForUserAsync(
  app: AppContext,
  userId: string,
  input: AssertionInput,
  purpose: ChallengePurpose | { expectedChallenge: string },
): Promise<{ credentialId: string }> {
  const clientDataJson = b64urlDecode(input.clientDataJsonB64);
  const clientData = parseClientData(clientDataJson, "webauthn.get");
  checkOrigin(app, clientData.origin);
  if (typeof purpose === "string") {
    await consumeChallengeAsync(app, clientData.challenge, purpose, userId);
  } else if (clientData.challenge !== purpose.expectedChallenge) {
    throw new AppError(400, "WEBAUTHN_CHALLENGE_INVALID", "The assertion is not bound to this decision (challenge mismatch).");
  }
  const row = await app.store.get<{ user_id: string; public_key_jwk: string; sign_count: number }>(
    "SELECT user_id, public_key_jwk, sign_count FROM webauthn_credentials WHERE credential_id = ?",
    input.credentialIdB64,
  );
  if (!row || row.user_id !== userId) throw new AppError(401, "WEBAUTHN_UNKNOWN_CREDENTIAL", "This credential is not registered to this account.");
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
  await app.store.run("UPDATE webauthn_credentials SET sign_count = ?, last_used_at = ? WHERE credential_id = ?", authData.signCount, nowIso(app), input.credentialIdB64);
  return { credentialId: input.credentialIdB64 };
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
