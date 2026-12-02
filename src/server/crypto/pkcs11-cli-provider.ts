// PKCS#11 provider that talks to a real PKCS#11 library. This is the
// provider the Pkcs11Signer loads with initialize(providerModulePath); it
// satisfies the provider contract documented in src/server/crypto/signer.ts:
//
//   openSession(libraryPath, slot, pin) -> session
//   findKey(session, label) -> { keyId, publicKeyRaw: Buffer }
//   sign(session, keyHandle, message: Uint8Array) -> Buffer
//   closeSession(session) -> void
//
// How it works, honestly:
//   * Session probing, key lookup and key-pair generation shell out to
//     `pkcs11-tool --module <libraryPath>` (OpenSC). The "session" is a
//     plain object (library path, slot, PIN, token label); pkcs11-tool
//     opens a fresh session per invocation and the PIN is passed on the
//     command line of a child process owned by this server (it is never
//     logged; it is visible in the child process's argv to the same UID
//     while the call runs — the same exposure any CLI-based HSM
//     integration has, and a reason a native PKCS#11 binding is preferable
//     in a production deployment).
//   * SIGNING does NOT use pkcs11-tool. `pkcs11-tool --sign` feeds its
//     input to the token in chunks via C_SignUpdate, and Ed25519 is a
//     single-shot mechanism: against SoftHSM2 any input over the tool's
//     1024-byte chunk fails with CKR_OPERATION_NOT_INITIALIZED (measured:
//     1024 bytes succeeds, 1025 bytes fails), which made production-sized
//     payloads (gate evaluations, evidence manifests) unsignable. sign()
//     therefore runs scripts/pkcs11-sign-helper.py — a short-lived
//     python3 subprocess, standard library only (ctypes), that performs
//     one single-shot C_Sign with CKM_EDDSA — once per signature, so a
//     crash in the native library cannot take down this process, and
//     there is no in-process FFI in Node. If python3 or the helper is
//     unavailable, sign() throws (fails closed): there is deliberately
//     NO fallback to the chunking CLI path, which cannot sign these
//     payloads. The PIN reaches the helper on its argv, with the same
//     same-UID exposure described above.
//   * Ed25519 only: keys are EC Edwards (edwards25519) objects; signing
//     uses mechanism EDDSA and returns a 64-byte raw signature. The public
//     key is read from the token's public-key object (EC_POINT, DER OCTET
//     STRING 04 20 <32 raw bytes>) and the keyId is derived exactly as the
//     file keystore does (ed25519: + first 32 hex of SHA-256(raw key)).
//   * SoftHSM2 2.6.1 was exercised end-to-end in v20 (see
//     evidence/v20/crypto-softhsm-sign.log): token init, EC:edwards25519
//     keypair generation, EDDSA sign, Node Ed25519 verification of the
//     signature, and rejection of a tampered message. `pkcs11-tool` and
//     `softhsm2-util` come from the Ubuntu softhsm2/opensc packages.
//
// What it is NOT: a native PKCS#11 binding (no FFI dependency is bundled),
// and not a cloud KMS. File keystores remain the dev fallback; this
// provider plus a real SoftHSM2 token is the deployed signing backend for
// v20 test deployments.

import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

export interface CliSession {
  libraryPath: string;
  slot: number | string;
  pin?: string;
}

export interface CliKeyHandle {
  id: string;
  label: string;
}

function runPkcs11(session: CliSession, args: string[], opts: { input?: Buffer } = {}): string {
  const full = ["--module", session.libraryPath, "--slot", String(session.slot), ...(session.pin !== undefined ? ["--login", "--pin", session.pin] : []), ...args];
  try {
    return execFileSync("pkcs11-tool", full, { encoding: "utf8", timeout: 30000, input: opts.input, maxBuffer: 4 * 1024 * 1024 }) as string;
  } catch (e) {
    const err = e as { stderr?: unknown; message?: string };
    const detail = typeof err.stderr === "string" && err.stderr.trim() ? err.stderr.trim().split("\n").slice(-2).join(" ") : (err.message ?? String(e));
    throw new Error(`pkcs11-tool failed (${args.join(" ")}): ${detail}`);
  }
}

interface ListedObject {
  kind: string;
  label: string;
  id: string;
  ecPointHex: string | null;
}

/** Parse `pkcs11-tool --list-objects` output into objects (label + id + EC_POINT). */
export function parseListObjects(output: string): ListedObject[] {
  const objects: ListedObject[] = [];
  let current: ListedObject | null = null;
  for (const rawLine of output.split("\n")) {
    const line = rawLine.trim();
    const header = /^([A-Za-z ]+Object);/.exec(line);
    if (header) {
      current = { kind: header[1]!.trim(), label: "", id: "", ecPointHex: null };
      objects.push(current);
      continue;
    }
    if (!current) continue;
    const label = /^label:\s+(.+)$/.exec(line);
    if (label) current.label = label[1]!.trim();
    const id = /^ID:\s+([0-9a-fA-F]+)$/.exec(line);
    if (id) current.id = id[1]!.toLowerCase();
    const point = /^EC_POINT:\s+([0-9a-fA-F]+)$/.exec(line);
    if (point) current.ecPointHex = point[1]!.toLowerCase();
  }
  return objects.filter((o) => o.label !== "" && o.id !== "");
}

/** Raw 32-byte Ed25519 public key from an EC_POINT hex string (DER OCTET STRING 04 20 <32 bytes>). */
export function rawPublicKeyFromEcPoint(ecPointHex: string): Buffer {
  const bytes = Buffer.from(ecPointHex, "hex");
  if (bytes.length === 34 && bytes[0] === 0x04 && bytes[1] === 0x20) return Buffer.from(bytes.subarray(2));
  if (bytes.length === 32) return bytes;
  throw new Error(`Unexpected EC_POINT encoding (${bytes.length} bytes, head ${bytes.subarray(0, 2).toString("hex")}); expected DER OCTET STRING 04 20 <32 bytes>.`);
}

export function keyIdForRawPublicKey(raw: Buffer): string {
  return `ed25519:${createHash("sha256").update(raw).digest("hex").slice(0, 32)}`;
}

function openSession(libraryPath: string, slot: number | string, pin?: string): CliSession {
  if (!existsSync(libraryPath)) throw new Error(`PKCS#11 library not found: ${libraryPath}`);
  const session: CliSession = { libraryPath, slot, pin };
  // Probe the token: list slots/objects fails fast when the library, slot or PIN is wrong.
  runPkcs11(session, ["--list-objects"]);
  return session;
}

function findKey(session: CliSession, label: string): { keyId: string; publicKeyRaw: Buffer; id: string; label: string } {
  const priv = parseListObjects(runPkcs11(session, ["--list-objects", "--type", "privkey"])).find((o) => o.label === label);
  if (!priv) throw new Error(`PKCS#11 key label not found (CKR_KEY_HANDLE_INVALID): ${label}`);
  const pub = parseListObjects(runPkcs11(session, ["--list-objects", "--type", "pubkey"])).find((o) => o.label === label && o.id === priv.id);
  if (!pub || !pub.ecPointHex) throw new Error(`PKCS#11 public key object not found for label ${label}`);
  const raw = rawPublicKeyFromEcPoint(pub.ecPointHex);
  // The returned object doubles as the key handle for sign(): Pkcs11Signer
  // passes findKey's return value straight through to sign().
  return { keyId: keyIdForRawPublicKey(raw), publicKeyRaw: raw, id: priv.id, label };
}

/**
 * Absolute path of scripts/pkcs11-sign-helper.py, found by walking up
 * from this module to the package root (the directory holding
 * package.json) — the same locate-the-package-root pattern as
 * packageRoot() in src/server/app.ts and the findRoot() helpers in the
 * tests. Works from both src/ (source) and dist/src/server/crypto/
 * (compiled) layouts. Throws when the helper cannot be found: signing
 * must fail closed, never fall back to a path that cannot sign.
 */
function signHelperPath(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) {
    const candidate = join(dir, "scripts", "pkcs11-sign-helper.py");
    if (existsSync(join(dir, "package.json")) && existsSync(candidate)) return candidate;
    dir = dirname(dir);
  }
  throw new Error(
    "PKCS#11 provider: scripts/pkcs11-sign-helper.py not found above this module; signing is unavailable (fail closed — no fallback to pkcs11-tool --sign, which cannot sign inputs over 1024 bytes).",
  );
}

function sign(session: CliSession, keyHandle: unknown, message: Uint8Array): Buffer {
  const handle = keyHandle as CliKeyHandle;
  if (!handle || typeof handle.id !== "string" || handle.id.length === 0) {
    throw new Error("PKCS#11 CLI provider: sign() needs a key handle { id, label } from findKey().");
  }
  if (session.pin === undefined) {
    throw new Error("PKCS#11 provider: sign() needs the token PIN (the sign helper logs in with CKU_USER).");
  }
  const helper = signHelperPath();
  const dir = mkdtempSync(join(tmpdir(), "aletheia-pkcs11-"));
  try {
    const msgPath = join(dir, "message.bin");
    const sigPath = join(dir, "signature.bin");
    writeFileSync(msgPath, Buffer.from(message));
    // Select by label AND id: CKA_ID alone is not unique — a rotated key
    // can share its id with an operator-created key (the v21 key-service
    // test creates the initial key with id "01" and the first rotation
    // also used "01"), and signing with whichever matching object is
    // found first produces signatures that fail verification under the
    // claimed keyId (flaky BAD_SIGNATURE). The label is unique per key,
    // so label+id is unambiguous. The helper receives both.
    try {
      execFileSync(
        "python3",
        [helper, "--module", session.libraryPath, "--slot", String(session.slot), "--pin", session.pin, "--label", handle.label, "--id", handle.id, "--input-file", msgPath, "--output-file", sigPath],
        { encoding: "utf8", timeout: 30000, maxBuffer: 4 * 1024 * 1024 },
      );
    } catch (e) {
      const err = e as { code?: unknown; stderr?: unknown; message?: string };
      if (err.code === "ENOENT") {
        throw new Error(
          "PKCS#11 provider: python3 is not available on PATH, so the PKCS#11 sign helper cannot run; signing is unavailable (fail closed — no fallback to pkcs11-tool --sign, which cannot sign inputs over 1024 bytes).",
        );
      }
      const detail = typeof err.stderr === "string" && err.stderr.trim() ? err.stderr.trim().split("\n").slice(-2).join(" ") : (err.message ?? String(e));
      throw new Error(`PKCS#11 sign helper failed: ${detail}`);
    }
    const sig = readFileSync(sigPath);
    if (sig.length !== 64) throw new Error(`PKCS#11 EDDSA signature has unexpected length ${sig.length} (expected 64).`);
    return sig;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function closeSession(_session: CliSession): void {
  // pkcs11-tool opens a fresh session per invocation; there is nothing to close.
}

/**
 * Generate a fresh Ed25519 (EC:edwards25519) key pair on the token.
 * The private key never leaves the token: pkcs11-tool generates it on
 * board and only the public key object is readable afterwards. `id` must
 * be a unique hex string for the token (two hex digits are enough for the
 * handful of keys this service holds). Returns the new key's label/id;
 * call findKey() afterwards to read its public key and derive its keyId.
 */
function generateKeyPair(session: CliSession, label: string, id: string): { id: string; label: string } {
  if (!/^[0-9a-fA-F]+$/.test(id)) throw new Error("PKCS#11 CLI provider: generateKeyPair needs a hex id");
  runPkcs11(session, ["--keypairgen", "--key-type", "EC:edwards25519", "--usage-sign", "--label", label, "--id", id]);
  return { id: id.toLowerCase(), label };
}

const provider = { openSession, findKey, sign, closeSession, generateKeyPair };
export default provider;
