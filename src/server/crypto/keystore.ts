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
import { dirname, join } from "node:path";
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
  /** WP2 verify-only mode: public-key/list/verify duties only; sign() throws. Set by open(..., { verifyOnly: true }). */
  private verifyOnly = false;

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

  /**
   * Open an existing key directory. Fails if there is no usable active key.
   * WP2: with `{ verifyOnly: true }` the store is opened for public-key,
   * list and verification duties only — no private key material is loaded
   * and sign() throws. Production app startup opens the file keystore this
   * way: release signing belongs to the key service (app.releaseSigner),
   * never to this store.
   */
  static open(dir: string, passphrase: string | null, opts: { verifyOnly?: boolean } = {}): KeyStore {
    const store = new KeyStore(dir, passphrase);
    store.verifyOnly = opts.verifyOnly === true;
    if (!existsSync(store.keysetPath)) {
      throw new Error(`No keyset found in ${dir}. Run "aletheia init" first.`);
    }
    store.reload();
    if (store.verifyOnly) {
      if (!store.keyset.keys.some((k) => k.status === "active")) {
        throw new Error(`No active key in ${dir}: a verify-only keystore still needs the public keyset.`);
      }
    } else {
      store.requireActive();
    }
    return store;
  }

  /** True when this store was opened verify-only (production app startup). */
  get isVerifyOnly(): boolean {
    return this.verifyOnly;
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
    if (this.verifyOnly) return; // verify-only: never load private key material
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
    if (this.verifyOnly) {
      const active = this.keyset.keys.find((k) => k.status === "active");
      if (!active) {
        throw new ServiceUnavailableError(
          "SIGNING_KEY_UNAVAILABLE",
          "No usable signing key is available, so no evidence can be signed and no protected action can run.",
        );
      }
      return active.keyId;
    }
    return this.requireActive().keyId;
  }

  /** Sign raw bytes with the active key. Throws (fail closed) if no active key is usable. */
  sign(message: Uint8Array): { keyId: string; signature: Buffer } {
    if (this.verifyOnly) {
      throw new Error("keystore is verify-only: signing is disabled on this store (production opens the file keystore verify-only; release records are signed by the key service via releaseSigner)");
    }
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
    if (this.verifyOnly) throw new Error("keystore is verify-only: key administration requires KeyStore.openForAdministration");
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
    if (this.verifyOnly) throw new Error("keystore is verify-only: key administration requires KeyStore.openForAdministration");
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
  // WP2 (Build 8) finding — purposes are deliberately NOT stamped onto
  // the merged entries here. Both verifiers enforce one purpose per
  // keyId (verifyEnvelope: a key whose `purpose` differs from the
  // record's expected purpose fails KEY_PURPOSE_VIOLATION), and in a
  // key-service deployment the merged service key is multi-purpose in
  // fact: it signs release records (release), tree heads (checkpoint)
  // and the revocation list (keyset). Stamping any single purpose would
  // make the other two record classes fail verification against the
  // published set — a false claim that breaks true checks. Purposes ARE
  // attached where a purpose is certified by the root: the keyset
  // statement from `aletheia keys publish` (crypto/keyset.ts entryFor,
  // extended to key-service keys in cli.ts). Attaching purposes in this
  // trusted-keys file becomes truthful once dedicated checkpoint and
  // keyset keys exist (recorded follow-up, ADR 039).
  const set = release.trustedKeys(issuer, nowIso);
  if (!eventKeys) return set;
  for (const k of eventKeys.list()) if (!set.keys.some((x) => x.keyId === k.keyId)) set.keys.push(k);
  return set;
}

/**
 * Union of key-metadata lists, deduped by keyId; the FIRST source wins on
 * a collision. Callers pass live sources before recorded history, so a
 * key's current status (from the signer that owns it) is never shadowed
 * by a stale recorded entry — history only ADDS keys no live source
 * still knows. Adding a key here never weakens verification:
 * verifyEnvelope still enforces each key's own status, validity window
 * and purpose on every signature it judges.
 */
export function unionKeyMetadata(...sources: readonly (readonly KeyMetadata[] | null | undefined)[]): KeyMetadata[] {
  const seen = new Set<string>();
  const out: KeyMetadata[] = [];
  for (const source of sources) {
    if (!source) continue;
    for (const k of source) {
      if (seen.has(k.keyId)) continue;
      seen.add(k.keyId);
      out.push({ ...k });
    }
  }
  return out;
}

function statusRank(status: KeyMetadata["status"]): number {
  return status === "revoked" ? 2 : status === "retired" ? 1 : 0;
}

/** The earlier of two ISO timestamps; an unparseable value loses to a real one. */
function earlierIso(a: string, b: string): string {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (Number.isNaN(ta)) return b;
  if (Number.isNaN(tb)) return a;
  return ta <= tb ? a : b;
}

/** The earlier of two nullable ISO timestamps: a recorded end is never extended, and null (open-ended) yields to a recorded end. */
function earlierUntil(a: string | null, b: string | null): string | null {
  if (a && b) return earlierIso(a, b);
  return a ?? b;
}

/**
 * Combine two metadata entries for the SAME keyId, keeping `base`'s
 * identity fields (public material, status-side fields) but merging the
 * validity window field-wise: the surviving validFrom is the EARLIER of
 * the two and the surviving validUntil is the EARLIER recorded end.
 * A recorded window therefore never moves later and never extends, no
 * matter which source reported the key most recently (Defect 2
 * follow-up, 2026-12-24: the key service restamps the live key's
 * validFrom at every start, and that restamp must not invalidate
 * signatures the key made earlier under its recorded window).
 */
function mergeRecordedWindow<T extends KeyMetadata>(base: T, other: KeyMetadata): T {
  return {
    ...base,
    validFrom: earlierIso(base.validFrom, other.validFrom),
    validUntil: earlierUntil(base.validUntil, other.validUntil),
  };
}

/**
 * Merge key-metadata lists for VERIFICATION and PUBLICATION — the trust
 * set the gate authenticates against and the set published for
 * standalone verifiers. Unlike unionKeyMetadata (first source wins
 * wholesale), entries for the same keyId are COMBINED: the status is
 * the restrictive merge (a recorded revocation is never shadowed back
 * to active by a later live report), and the validity window is the
 * recorded window (mergeRecordedWindow) — so a live entry whose
 * validFrom was restamped at service start can never shadow the window
 * history recorded for that key. Public material is identical for a
 * given keyId by construction (the fingerprint is the keyId), so
 * combining fields across sources cannot manufacture a key.
 */
export function mergeKeyMetadataForTrust(...sources: readonly (readonly KeyMetadata[] | null | undefined)[]): KeyMetadata[] {
  const byId = new Map<string, KeyMetadata>();
  const order: string[] = [];
  for (const source of sources) {
    if (!source) continue;
    for (const k of source) {
      const existing = byId.get(k.keyId);
      if (!existing) {
        byId.set(k.keyId, { ...k });
        order.push(k.keyId);
        continue;
      }
      const winner = statusRank(k.status) > statusRank(existing.status) ? k : existing;
      byId.set(k.keyId, mergeRecordedWindow({ ...winner }, winner === k ? existing : k));
    }
  }
  return order.map((id) => byId.get(id) as KeyMetadata);
}

/**
 * The event-key sources a publication (GET /api/keys/trusted, the v2
 * embedded keyset, `aletheia keys export-trusted`) must draw from: the
 * union of every channel through which this process can learn event-key
 * public metadata — the file event keystore bound to the store, and the
 * Postgres gate's signer + verification trust set. In a key-service
 * deployment the store binds NO file event keystore (app.ts), so reading
 * `store.eventKeys` alone publishes a set that omits the very key that
 * signed the system chain — the downstream UNTRUSTED_OR_UNKNOWN_KEY
 * failure (live-demo defects N1/N2, 2026-12-24). Returns null when no
 * source knows any event key, preserving the release-keys-only export.
 */
export function eventKeysForPublication(app: {
  store: { eventKeys: { list(): KeyMetadata[] } | null };
  pgGate?: {
    keys: {
      eventKeys: { list(): KeyMetadata[] };
      eventTrust?: { list(): KeyMetadata[] };
    };
  } | null | undefined;
}): { list(): KeyMetadata[] } | null {
  const lists: KeyMetadata[][] = [];
  if (app.pgGate) {
    if (app.pgGate.keys.eventTrust) lists.push(app.pgGate.keys.eventTrust.list());
    lists.push(app.pgGate.keys.eventKeys.list());
  }
  if (app.store.eventKeys) lists.push(app.store.eventKeys.list());
  // The published set merges with the trust merge (recorded windows,
  // restrictive status), not first-source-wins: a standalone verifier
  // judging an export against this set must see the same validity
  // windows the gate itself verifies under, or it would fail the
  // same-day signatures the gate accepts (Defect 2 follow-up).
  const keys = mergeKeyMetadataForTrust(...lists);
  return keys.length > 0 ? { list: (): KeyMetadata[] => keys.map((k) => ({ ...k })) } : null;
}

// -----------------------------------------------------------------------------
// Event-key history — the persistence the key service lacks.
//
// A file KeyStore accumulates every key it ever held in keyset.json
// (rotation retires, never erases), so historical signatures stay
// verifiable forever. The key service instead rebuilds its key list from
// the SoftHSM token at every start (key-service.ts: entries are seeded
// from the token alone): reprovision the token — as a workspace sync did
// to the live demo on 2026-12-17 — and the previous key's PUBLIC metadata
// vanishes with it, orphaning every event it signed. The gate
// authenticates the whole system chain and exports carry it, so one lost
// key then fails every gate evaluation (MATTER_EVENT_BAD_SIGNATURE) and
// every package verification (UNTRUSTED_OR_UNKNOWN_KEY).
//
// The history file repairs that asymmetry: at Postgres-gate attach, the
// live event keys' public metadata is merged into
// <keyDir>/event-key-history.json (a TrustedKeySet document — public
// keys only, never private material), and chain verification trusts the
// union of the live signer keys and this history. Merging is RESTRICTIVE:
// an existing entry is replaced only by a strictly more restricted one
// (active < retired < revoked), so a recorded revocation can never be
// overwritten back to active by a later service start. The validity
// window merges field-wise alongside the status: once recorded, a
// key's validFrom never moves later and its validUntil never extends
// (Defect 2 follow-up, 2026-12-24) — the key service restamps the live
// key's validFrom at every start, and without the window rule that
// restamp shadowed the recorded window and failed the key's own
// earlier signatures with SIGNED_OUTSIDE_KEY_VALIDITY.
// -----------------------------------------------------------------------------

/** Path of the persisted event-key history inside the key directory. */
export function eventKeyHistoryPath(keyDir: string): string {
  return join(keyDir, "event-key-history.json");
}

/**
 * Read the persisted event-key history. A missing file is an empty
 * history; a malformed one throws — at gate attach that fails the attach
 * (fail closed at deploy time) rather than silently trusting less.
 */
export function readEventKeyHistory(path: string): KeyMetadata[] {
  if (!existsSync(path)) return [];
  const parsed = JSON.parse(readFileSync(path, "utf8")) as TrustedKeySet;
  if (parsed.format !== "aletheia.trusted-keys/v1" || !Array.isArray(parsed.keys)) {
    throw new Error(`event-key history at ${path} has an unknown format`);
  }
  return parsed.keys.map((k) => ({ ...k }));
}

/**
 * Merge `keys` (public metadata from a live signer) into the history
 * file and return the merged history. An entry's status is only ever
 * replaced by a strictly more restricted one (see the section note),
 * and its validity window is merged field-wise (mergeRecordedWindow):
 * a recorded validFrom never moves later and a recorded validUntil
 * never extends, even when the entry that wins on status carries a
 * restamped window. New keyIds are appended. The write is atomic
 * (tmp + rename).
 */
export function persistEventKeyHistory(path: string, keys: readonly KeyMetadata[], issuer: string, nowIso: string): KeyMetadata[] {
  const byId = new Map<string, KeyMetadata>();
  for (const k of readEventKeyHistory(path)) byId.set(k.keyId, k);
  for (const k of keys) {
    const existing = byId.get(k.keyId);
    if (!existing) {
      byId.set(k.keyId, { ...k });
      continue;
    }
    const winner = statusRank(k.status) > statusRank(existing.status) ? k : existing;
    byId.set(k.keyId, mergeRecordedWindow({ ...winner }, winner === k ? existing : k));
  }
  const merged = [...byId.values()];
  mkdirSync(dirname(path), { recursive: true });
  const doc: TrustedKeySet = { format: "aletheia.trusted-keys/v1", issuer, generatedAt: nowIso, keys: merged };
  writeAtomic(path, `${JSON.stringify(doc, null, 2)}\n`, 0o644);
  return merged.map((k) => ({ ...k }));
}
