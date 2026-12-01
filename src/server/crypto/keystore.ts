// Ed25519 signing keys.
//
// Layout of the key directory (created with mode 0700):
//   keyset.json                 public metadata for every key ever used (never contains private keys)
//   private/<key-id>.pem        PKCS#8 private key, mode 0600, encrypted when a passphrase is configured
//
// Properties:
//   * Key IDs are derived from the public key: "ed25519:" + first 32 hex chars of SHA-256(raw public key).
//   * Exactly one key is "active" at a time. Rotation retires the old key (records signed before
//     rotation remain verifiable) and DELETES its private key file so it cannot be used to backdate.
//   * Revocation marks a key as untrusted for all signatures; verifiers reject them.
//   * The server re-reads keyset.json whenever it changes on disk, so a revocation performed with
//     the CLI takes effect on the next signature without a restart. If no usable active key exists,
//     signing fails and every protected execution fails closed.
//
// For production, a KMS or HSM is preferable to keys on disk; see docs/CRYPTOGRAPHY.md §5.

import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign as edSign,
  type KeyObject,
} from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ServiceUnavailableError } from "../util.js";
import { sha256Hex } from "./hash.js";

export type KeyStatus = "active" | "retired" | "revoked";

export interface KeyMetadata {
  keyId: string;
  alg: "Ed25519";
  publicKey: string; // base64url, raw 32-byte Ed25519 public key
  fingerprint: string; // hex SHA-256 of the raw public key
  status: KeyStatus;
  validFrom: string;
  validUntil: string | null;
  revokedAt: string | null;
  revocationReason: string | null;
  /** F5: certified purpose when this metadata comes from a root-signed keyset. */
  purpose?: string;
}

interface KeysetFile {
  format: "aletheia.keystore/v1";
  keys: KeyMetadata[];
}

export interface TrustedKeySet {
  format: "aletheia.trusted-keys/v1";
  issuer: string;
  generatedAt: string;
  keys: KeyMetadata[];
}

function rawPublicKey(publicKey: KeyObject): Buffer {
  const jwk = publicKey.export({ format: "jwk" });
  if (typeof jwk.x !== "string") throw new Error("not an Ed25519 public key");
  return Buffer.from(jwk.x, "base64url");
}

export function keyIdFor(raw: Uint8Array): string {
  return `ed25519:${sha256Hex(raw).slice(0, 32)}`;
}

export function publicKeyFromRaw(base64urlRaw: string): KeyObject {
  return createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: base64urlRaw }, format: "jwk" });
}

function writeAtomic(path: string, data: string, mode: number): void {
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, data, { mode });
  renameSync(tmp, path);
  chmodSync(path, mode);
}

export class KeyStore {
  private readonly dir: string;
  private readonly passphrase: string | null;
  private keyset: KeysetFile = { format: "aletheia.keystore/v1", keys: [] };
  private loadedMtimeMs = -1;
  private activePrivate: { keyId: string; key: KeyObject } | null = null;

  private constructor(dir: string, passphrase: string | null) {
    this.dir = dir;
    this.passphrase = passphrase;
  }

  private get keysetPath(): string {
    return join(this.dir, "keyset.json");
  }

  private privatePath(keyId: string): string {
    return join(this.dir, "private", `${keyId.replace(":", "_")}.pem`);
  }

  /** Create the directory and the first key if they do not exist. */
  static initialize(dir: string, passphrase: string | null, nowIso: string): { store: KeyStore; created: boolean } {
    mkdirSync(join(dir, "private"), { recursive: true, mode: 0o700 });
    chmodSync(dir, 0o700);
    chmodSync(join(dir, "private"), 0o700);
    const store = new KeyStore(dir, passphrase);
    if (existsSync(store.keysetPath)) {
      store.reload();
      return { store, created: false };
    }
    store.keyset = { format: "aletheia.keystore/v1", keys: [] };
    store.generate(nowIso);
    store.reload();
    return { store, created: true };
  }

  /** Open an existing key directory. Fails if there is no usable active key. */
  static open(dir: string, passphrase: string | null): KeyStore {
    const store = new KeyStore(dir, passphrase);
    if (!existsSync(store.keysetPath)) {
      throw new Error(`No keyset found in ${dir}. Run "aletheia init" first.`);
    }
    store.reload();
    store.requireActive();
    return store;
  }

  /**
   * Open for key administration only (rotate, revoke, export). Unlike open(), this does not require a
   * usable active key — otherwise an operator could never recover from revoking the last one.
   */
  static openForAdministration(dir: string, passphrase: string | null): KeyStore {
    const store = new KeyStore(dir, passphrase);
    if (!existsSync(store.keysetPath)) {
      throw new Error(`No keyset found in ${dir}. Run "aletheia init" first.`);
    }
    store.reload();
    return store;
  }

  private generate(nowIso: string): KeyMetadata {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    const raw = rawPublicKey(publicKey);
    const meta: KeyMetadata = {
      keyId: keyIdFor(raw),
      alg: "Ed25519",
      publicKey: raw.toString("base64url"),
      fingerprint: sha256Hex(raw),
      status: "active",
      validFrom: nowIso,
      validUntil: null,
      revokedAt: null,
      revocationReason: null,
    };
    const pem = this.passphrase
      ? privateKey.export({ type: "pkcs8", format: "pem", cipher: "aes-256-cbc", passphrase: this.passphrase })
      : privateKey.export({ type: "pkcs8", format: "pem" });
    writeAtomic(this.privatePath(meta.keyId), String(pem), 0o600);
    this.keyset.keys.push(meta);
    this.persist();
    return meta;
  }

  private persist(): void {
    writeAtomic(this.keysetPath, `${JSON.stringify(this.keyset, null, 2)}\n`, 0o644);
  }

  /** Re-read keyset.json and the active private key. */
  reload(): void {
    const stat = statSync(this.keysetPath);
    const parsed = JSON.parse(readFileSync(this.keysetPath, "utf8")) as KeysetFile;
    if (parsed.format !== "aletheia.keystore/v1" || !Array.isArray(parsed.keys)) throw new Error("keyset.json has an unknown format");
    this.keyset = parsed;
    this.loadedMtimeMs = stat.mtimeMs;
    const active = parsed.keys.filter((k) => k.status === "active");
    this.activePrivate = null;
    if (active.length === 1) {
      const meta = active[0] as KeyMetadata;
      const path = this.privatePath(meta.keyId);
      if (existsSync(path)) {
        const pem = readFileSync(path, "utf8");
        const key = this.passphrase
          ? createPrivateKey({ key: pem, format: "pem", passphrase: this.passphrase })
          : createPrivateKey({ key: pem, format: "pem" });
        if (keyIdFor(rawPublicKey(createPublicKey(key))) !== meta.keyId) throw new Error("private key does not match keyset entry");
        this.activePrivate = { keyId: meta.keyId, key };
      }
    }
  }

  private refreshIfChanged(): void {
    let mtime: number;
    try {
      mtime = statSync(this.keysetPath).mtimeMs;
    } catch {
      this.activePrivate = null;
      return;
    }
    if (mtime !== this.loadedMtimeMs) {
      try {
        this.reload();
      } catch {
        this.activePrivate = null;
      }
    }
  }

  private requireActive(): { keyId: string; key: KeyObject } {
    if (!this.activePrivate) {
      throw new ServiceUnavailableError(
        "SIGNING_KEY_UNAVAILABLE",
        "No usable signing key is available, so no evidence can be signed and no protected action can run.",
      );
    }
    return this.activePrivate;
  }

  get activeKeyId(): string {
    this.refreshIfChanged();
    return this.requireActive().keyId;
  }

  /** Sign raw bytes with the active key. Throws (fail closed) if no active key is usable. */
  sign(message: Uint8Array): { keyId: string; signature: Buffer } {
    this.refreshIfChanged();
    const active = this.requireActive();
    return { keyId: active.keyId, signature: edSign(null, message, active.key) };
  }

  list(): KeyMetadata[] {
    this.refreshIfChanged();
    return this.keyset.keys.map((k) => ({ ...k }));
  }

  /** Generate a new active key, retire the current one and destroy its private key. */
  rotate(nowIso: string): { newKeyId: string; retiredKeyId: string | null } {
    this.reload();
    const current = this.keyset.keys.find((k) => k.status === "active") ?? null;
    if (current) {
      current.status = "retired";
      current.validUntil = nowIso;
    }
    const created = this.generate(nowIso);
    if (current) rmSync(this.privatePath(current.keyId), { force: true });
    this.reload();
    return { newKeyId: created.keyId, retiredKeyId: current?.keyId ?? null };
  }

  /** Mark a key as compromised. Verifiers reject every signature made with a revoked key. */
  revoke(keyId: string, reason: string, nowIso: string): KeyMetadata {
    this.reload();
    const meta = this.keyset.keys.find((k) => k.keyId === keyId);
    if (!meta) throw new Error(`Unknown key ${keyId}`);
    meta.status = "revoked";
    meta.revokedAt = nowIso;
    meta.revocationReason = reason;
    if (meta.validUntil === null) meta.validUntil = nowIso;
    this.persist();
    rmSync(this.privatePath(keyId), { force: true });
    this.reload();
    return { ...meta };
  }

  /** The public trust file an institution publishes for verifiers. */
  trustedKeys(issuer: string, nowIso: string): TrustedKeySet {
    return { format: "aletheia.trusted-keys/v1", issuer, generatedAt: nowIso, keys: this.list() };
  }
}

/**
 * The PUBLISHED trusted-keys set: the release keystore's keys plus the
 * matter-event keystore's keys, deduped by keyId (release keys first,
 * event keys appended if absent — the convention of
 * tests/integration/system-events.test.ts). V2 evidence packages carry the
 * system/matter-event chain, whose attestations are signed by the separate
 * EVENT keystore; a published set without those keys makes every v2 export
 * fail downstream verification with UNTRUSTED_OR_UNKNOWN_KEY. Both
 * publishers (GET /api/keys/trusted in routes.ts and `aletheia keys
 * export-trusted` in cli.ts) must use this helper — see each call site.
 * `eventKeys` is anything with list() (a KeyStore, or a key-service
 * AsyncSigner whose list() returns its cached keys — callers must
 * populate that cache with listAsync() first, as pg-gate.ts and the CLI
 * export do); null/undefined (no separate event keys reachable) exports
 * the release keys only, as before.
 */
export function publishedTrustedKeys(
  release: KeyStore,
  eventKeys: { list(): KeyMetadata[] } | null | undefined,
  issuer: string,
  nowIso: string,
): TrustedKeySet {
  const set = release.trustedKeys(issuer, nowIso);
  if (!eventKeys) return set;
  for (const k of eventKeys.list()) if (!set.keys.some((x) => x.keyId === k.keyId)) set.keys.push(k);
  return set;
}
