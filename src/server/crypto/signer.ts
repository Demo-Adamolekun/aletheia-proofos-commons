// Aletheia ProofOS v19 — KeyStore abstraction: one signing seam, several backends.
//
// Backends:
//   * FileKeyStore  — the existing v17/v18 file keystore (KeyStore in
//     ./keystore.js), labelled DEV FALLBACK: private key material lives on the
//     application host. Kept because the v18 server and tests depend on it.
//   * Pkcs11Signer — PKCS#11 interface. Loads a PKCS#11 library with a dynamic
//     import of an optional provider module; with no library configured it
//     reports `available: false` and every sign fails closed — it never
//     silently falls back to a file key. See docs/CRYPTOGRAPHY.md §7.
//   * SoftHsmTestBackend — a LOCAL SOFTWARE signer that mimics PKCS#11
//     session/key-handle semantics (open session, login, find key handle,
//     sign, close session) using Node Ed25519 keys held in memory. It is NOT
//     SoftHSM2 and NOT a real HSM: keys are in process memory, there is no
//     token, no slot, no PKCS#11 C API. It exists so the PKCS#11-shaped code
//     path (session lifecycle, handle lookup, sign-via-handle) is exercised
//     in tests. Any report must say "SoftHSM2-style test backend", never
//     "SoftHSM2" or "HSM".
//   * CloudKmsSigner — signs via HTTPS POST to a KMS endpoint
//     (POST {keyId, messageB64u} -> {signatureB64u}); a mock KMS HTTP server
//     for tests lives in ./mock-kms-server.js (test-only, never production).
//
// All signers expose the same minimal interface so `signPayload` in
// ./signing.js can use any of them without knowing the backend.

import { createHash, createHmac, generateKeyPairSync, sign as edSign, verify as edVerify, createPublicKey, type KeyObject } from "node:crypto";
import { KeyStore, keyIdFor, publicKeyFromRaw, type KeyMetadata } from "./keystore.js";
import { KeyServiceSigner, type KeyServiceClientConfig } from "./key-service.js";

export interface Signer {
  /** Backend label, e.g. "file-dev-fallback", "pkcs11", "softhsm-test", "cloud-kms". */
  readonly backend: string;
  /** True only when this signer can actually sign right now. */
  readonly available: boolean;
  readonly activeKeyId: string;
  sign(message: Uint8Array): { keyId: string; signature: Buffer };
  /** Public metadata for the active key (for trusted-keys export / verification). */
  activeKeyMetadata(): KeyMetadata;
  list(): KeyMetadata[];
}

function sha256Hex(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

function metaForPublicKey(raw: Buffer, validFrom: string, status: KeyMetadata["status"] = "active"): KeyMetadata {
  const fingerprint = sha256Hex(raw);
  return {
    keyId: keyIdFor(raw),
    alg: "Ed25519",
    publicKey: raw.toString("base64url"),
    fingerprint,
    status,
    validFrom,
    validUntil: null,
    revokedAt: null,
    revocationReason: null,
  };
}

function rawFromKeyObject(publicKey: ReturnType<typeof createPublicKey>): Buffer {
  const jwk = publicKey.export({ format: "jwk" });
  if (typeof jwk.x !== "string") throw new Error("not an Ed25519 public key");
  return Buffer.from(jwk.x, "base64url");
}

/** Adapter over the existing file keystore. DEV FALLBACK — key material on host. */
export class FileKeyStoreSigner implements Signer {
  readonly backend = "file-dev-fallback";
  constructor(private readonly store: KeyStore) {}
  get available(): boolean {
    try {
      void this.store.activeKeyId;
      return true;
    } catch {
      return false;
    }
  }
  get activeKeyId(): string {
    return this.store.activeKeyId;
  }
  sign(message: Uint8Array): { keyId: string; signature: Buffer } {
    return this.store.sign(message);
  }
  activeKeyMetadata(): KeyMetadata {
    const meta = this.store.list().find((k) => k.keyId === this.store.activeKeyId);
    if (!meta) throw new Error("file keystore: no active key metadata");
    return meta;
  }
  list(): KeyMetadata[] {
    return this.store.list();
  }
  /** The wrapped v18 KeyStore, for code that still needs rotation/revocation. */
  get fileStore(): KeyStore {
    return this.store;
  }
}

// -------------------------------------------------------------------------------- async seam (WP2)

/**
 * WP2 (finish F4): the async signer seam for RELEASE records. Every
 * release-record signature (gate evaluations, receipts, manifests, ledger
 * records, replay records, transparency-log tree heads) is produced
 * through an AsyncSigner — never through a synchronous file-keystore
 * sign. KeyServiceSigner satisfies this interface directly; the file
 * keystore reaches it only through FileKeyStoreAsyncSigner below, which
 * production startup refuses (see app.ts: the releaseSigner actually
 * built is asserted non-file in production).
 */
export interface AsyncSigner {
  /** Backend label, e.g. "key-service", "file-dev-fallback". */
  readonly backend: string;
  readonly activeKeyId: string;
  signAsync(message: Uint8Array): Promise<{ keyId: string; signature: Buffer }>;
  /** Public metadata for the active key (for trusted-keys export / verification). */
  activeKeyMetadata(): KeyMetadata;
  list(): KeyMetadata[];
}

/**
 * AsyncSigner adapter over the file keystore, for NON-production use
 * (dev/test): signAsync delegates to the synchronous file sign. It is
 * file-backed (backend "file-dev-fallback"), so isFileBackedSigner()
 * catches it and production startup refuses it as a release signer.
 * It also exposes the synchronous sign() so it can drive a
 * TransparencyLog outside production.
 */
export class FileKeyStoreAsyncSigner implements AsyncSigner {
  readonly backend = "file-dev-fallback";
  private readonly inner: FileKeyStoreSigner;
  constructor(store: KeyStore) {
    this.inner = new FileKeyStoreSigner(store);
  }
  get activeKeyId(): string {
    return this.inner.activeKeyId;
  }
  sign(message: Uint8Array): { keyId: string; signature: Buffer } {
    return this.inner.sign(message);
  }
  async signAsync(message: Uint8Array): Promise<{ keyId: string; signature: Buffer }> {
    return this.inner.sign(message);
  }
  activeKeyMetadata(): KeyMetadata {
    return this.inner.activeKeyMetadata();
  }
  list(): KeyMetadata[] {
    return this.inner.list();
  }
  /** The wrapped v18 KeyStore, for code that still needs rotation/revocation. */
  get fileStore(): KeyStore {
    return this.inner.fileStore;
  }
}

// -------------------------------------------------------------------------------- PKCS#11

export interface Pkcs11Config {
  /** Path to the PKCS#11 library (e.g. /usr/lib/softhsm/libsofthsm2.so). Null = none configured. */
  libraryPath: string | null;
  /** Slot id / label to use. */
  slot?: number | string;
  /** Key label to find. */
  keyLabel: string;
  /** PIN, supplied by the operator (never logged, never stored in this module). */
  pin?: string;
}

/**
 * PKCS#11 signer. The real C API is reached through an optional provider
 * module (a small native/ffi binding) loaded by dynamic import — no such
 * provider is bundled in this repository, so in this environment the signer
 * always reports unavailable and sign() throws. That is the fail-closed
 * behaviour: an operator who configures `libraryPath` without a provider
 * gets an explicit error, not a silent file-key fallback.
 *
 * Provider contract (for a future native binding): the dynamically imported
 * module must default-export an object with
 *   openSession(libraryPath, slot, pin) -> session
 *   findKey(session, label) -> { keyId, publicKeyRaw: Buffer }
 *   sign(session, keyHandle, message: Uint8Array) -> Buffer
 *   closeSession(session) -> void
 */
export class Pkcs11Signer implements Signer {
  readonly backend = "pkcs11";
  private provider: {
    openSession(libraryPath: string, slot: number | string, pin?: string): unknown;
    findKey(session: unknown, label: string): { keyId: string; publicKeyRaw: Buffer };
    sign(session: unknown, keyHandle: unknown, message: Uint8Array): Buffer;
    closeSession(session: unknown): void;
  } | null = null;
  private providerError: string | null = null;
  private session: unknown = null;
  private keyHandle: unknown = null;
  private meta: KeyMetadata | null = null;

  constructor(private readonly config: Pkcs11Config) {}

  get available(): boolean {
    return this.provider !== null && this.session !== null && this.meta !== null;
  }
  get activeKeyId(): string {
    if (!this.meta) throw new Error(`PKCS#11 signer unavailable: ${this.providerError ?? "not initialized"}`);
    return this.meta.keyId;
  }
  /** Attempt to load the provider and open a session. Returns false (never throws for a missing lib) when unavailable. */
  async initialize(providerModulePath?: string): Promise<boolean> {
    if (!this.config.libraryPath) {
      this.providerError = "no PKCS#11 library configured (libraryPath is null)";
      return false;
    }
    try {
      const mod = await import(providerModulePath ?? this.config.libraryPath);
      const provider = mod.default ?? mod;
      if (typeof provider.openSession !== "function" || typeof provider.sign !== "function") {
        this.providerError = `PKCS#11 provider at ${this.config.libraryPath} does not export the required openSession/sign functions`;
        return false;
      }
      this.provider = provider;
      this.session = provider.openSession(this.config.libraryPath, this.config.slot ?? 0, this.config.pin);
      const found = provider.findKey(this.session, this.config.keyLabel);
      this.keyHandle = found;
      const raw = Buffer.from(found.publicKeyRaw);
      this.meta = metaForPublicKey(raw, new Date().toISOString());
      if (this.meta.keyId !== found.keyId) throw new Error("PKCS#11 key handle keyId does not match its public key");
      return true;
    } catch (e) {
      this.providerError = e instanceof Error ? e.message : String(e);
      this.provider = null;
      this.session = null;
      return false;
    }
  }
  sign(message: Uint8Array): { keyId: string; signature: Buffer } {
    if (!this.provider || !this.session || !this.meta) {
      throw new Error(`PKCS#11 signing unavailable: ${this.providerError ?? "signer not initialized"}. Refusing to fall back to a file key.`);
    }
    return { keyId: this.meta.keyId, signature: this.provider.sign(this.session, this.keyHandle, message) };
  }
  activeKeyMetadata(): KeyMetadata {
    if (!this.meta) throw new Error("PKCS#11 signer unavailable");
    return this.meta;
  }
  list(): KeyMetadata[] {
    return this.meta ? [this.meta] : [];
  }
  close(): void {
    if (this.provider && this.session) {
      try {
        this.provider.closeSession(this.session);
      } catch {
        // Best effort on shutdown.
      }
    }
    this.session = null;
  }
}

// ------------------------------------------------------- SoftHSM2-style TEST backend

/**
 * Local software signer mimicking PKCS#11 session/key-handle semantics.
 * NOT SoftHSM2, NOT an HSM: the private key is a Node KeyObject in process
 * memory. Test-only. Session lifecycle: openSession -> login(pin) ->
 * findKey(label) returns a numeric handle -> sign(handle, message) ->
 * closeSession. Wrong PIN, unknown handle, or a closed session all fail.
 */
export class SoftHsmTestBackend implements Signer {
  readonly backend = "softhsm-test";
  private sessionOpen = false;
  private loggedIn = false;
  private readonly handles = new Map<number, { keyId: string; privateKey: KeyObject; publicRaw: Buffer }>();
  private nextHandle = 1;
  private readonly meta: KeyMetadata;
  private readonly keyId: string;

  constructor(
    keyLabel = "aletheia-test-key",
    private readonly expectedPin = "test-pin-do-not-use-in-production",
    validFrom = new Date().toISOString(),
  ) {
    const pair = generateKeyPairSync("ed25519");
    const raw = rawFromKeyObject(pair.publicKey);
    this.meta = metaForPublicKey(raw, validFrom);
    this.keyId = this.meta.keyId;
    this.handles.set(this.nextHandle, { keyId: this.keyId, privateKey: pair.privateKey, publicRaw: raw });
    this.testHandle = this.nextHandle;
    this.testLabel = keyLabel;
  }
  readonly testHandle: number;
  readonly testLabel: string;

  get available(): boolean {
    return this.sessionOpen && this.loggedIn;
  }
  get activeKeyId(): string {
    return this.keyId;
  }
  openSession(): number {
    this.sessionOpen = true;
    this.loggedIn = false;
    return 1;
  }
  login(pin: string): void {
    if (!this.sessionOpen) throw new Error("SoftHSM2-style test backend: no open session");
    if (pin !== this.expectedPin) throw new Error("SoftHSM2-style test backend: wrong PIN (CKR_PIN_INCORRECT)");
    this.loggedIn = true;
  }
  /** PKCS#11-style find: returns the numeric key handle for a label. */
  findKey(label: string): number {
    if (!this.loggedIn) throw new Error("SoftHSM2-style test backend: not logged in (CKR_USER_NOT_LOGGED_IN)");
    if (label !== this.testLabel) throw new Error(`SoftHSM2-style test backend: key label not found (CKR_KEY_HANDLE_INVALID): ${label}`);
    return this.testHandle;
  }
  signWithHandle(handle: number, message: Uint8Array): Buffer {
    if (!this.sessionOpen || !this.loggedIn) throw new Error("SoftHSM2-style test backend: no logged-in session");
    const entry = this.handles.get(handle);
    if (!entry) throw new Error("SoftHSM2-style test backend: unknown key handle");
    return edSign(null, message, entry.privateKey);
  }
  /** Signer interface: opens a session, logs in with the test PIN, signs via handle. */
  sign(message: Uint8Array): { keyId: string; signature: Buffer } {
    if (!this.sessionOpen) this.openSession();
    if (!this.loggedIn) this.login(this.expectedPin);
    return { keyId: this.keyId, signature: this.signWithHandle(this.testHandle, message) };
  }
  verify(message: Uint8Array, signature: Buffer): boolean {
    return edVerify(null, message, publicKeyFromRaw(this.meta.publicKey), signature);
  }
  activeKeyMetadata(): KeyMetadata {
    return { ...this.meta };
  }
  list(): KeyMetadata[] {
    return [{ ...this.meta }];
  }
  closeSession(): void {
    this.sessionOpen = false;
    this.loggedIn = false;
  }
}

// -------------------------------------------------------------------------------- Cloud KMS

export interface CloudKmsConfig {
  /** e.g. http://127.0.0.1:PORT (tests) or https://kms.example.invalid (production). */
  endpoint: string;
  keyId: string;
  /** Bearer token / API key; passed as an Authorization header, never logged. */
  authToken?: string;
  timeoutMs?: number;
}

/** Signs via HTTP POST to a KMS endpoint. No key material ever touches this host. */
export class CloudKmsSigner implements Signer {
  readonly backend = "cloud-kms";
  private meta: KeyMetadata | null = null;
  constructor(private readonly config: CloudKmsConfig) {}
  get available(): boolean {
    return this.meta !== null;
  }
  get activeKeyId(): string {
    if (!this.meta) throw new Error("cloud KMS signer not initialized: call initialize() first");
    return this.meta.keyId;
  }
  /** Fetch the public key for the configured keyId (GET {endpoint}/keys/{keyId}). */
  async initialize(): Promise<boolean> {
    const res = await fetch(`${this.config.endpoint.replace(/\/$/, "")}/keys/${encodeURIComponent(this.config.keyId)}`, {
      headers: this.config.authToken ? { authorization: `Bearer ${this.config.authToken}` } : {},
      signal: AbortSignal.timeout(this.config.timeoutMs ?? 5000),
    });
    if (!res.ok) return false;
    const body = (await res.json()) as { publicKey: string; validFrom?: string };
    if (typeof body.publicKey !== "string") return false;
    this.meta = metaForPublicKey(Buffer.from(body.publicKey, "base64url"), body.validFrom ?? new Date().toISOString());
    if (this.meta.keyId !== this.config.keyId) return false;
    return true;
  }
  async signAsync(message: Uint8Array): Promise<{ keyId: string; signature: Buffer }> {
    if (!this.meta) throw new Error("cloud KMS signer not initialized");
    const res = await fetch(`${this.config.endpoint.replace(/\/$/, "")}/sign`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(this.config.authToken ? { authorization: `Bearer ${this.config.authToken}` } : {}),
      },
      body: JSON.stringify({ keyId: this.config.keyId, messageB64u: Buffer.from(message).toString("base64url") }),
      signal: AbortSignal.timeout(this.config.timeoutMs ?? 5000),
    });
    if (!res.ok) throw new Error(`cloud KMS sign failed: HTTP ${res.status}`);
    const body = (await res.json()) as { signatureB64u: string };
    if (typeof body.signatureB64u !== "string") throw new Error("cloud KMS sign response missing signatureB64u");
    return { keyId: this.config.keyId, signature: Buffer.from(body.signatureB64u, "base64url") };
  }
  /** Synchronous Signer interface is not available for a remote KMS; use signAsync. */
  sign(_message: Uint8Array): { keyId: string; signature: Buffer } {
    throw new Error("CloudKmsSigner is asynchronous: use signAsync(). A synchronous sign() would block the event loop on a network call.");
  }
  activeKeyMetadata(): KeyMetadata {
    if (!this.meta) throw new Error("cloud KMS signer not initialized");
    return { ...this.meta };
  }
  list(): KeyMetadata[] {
    return this.meta ? [{ ...this.meta }] : [];
  }
}

/** F4: true when a signer is backed by a file keystore on the app host. */
export function isFileBackedSigner(signer: { backend: string }): boolean { return signer.backend === "file" || signer.backend === "file-dev-fallback"; }
/** F4: production guard applied at EVERY signer construction site. */
export function assertSignerAllowedInProduction(signer: { backend: string }, env: NodeJS.ProcessEnv = process.env): void {
  if (env["NODE_ENV"] === "production" && isFileBackedSigner(signer)) throw new Error("refusing file keystore in production (NODE_ENV=production): configure KEY_SERVICE_URL (key-service backend), a PKCS#11 token, or cloud KMS — see docs/KEYS.md");
}
/** Route a file KeyStore through the signer seam (production-guarded). */
export function signerForKeyStore(store: KeyStore, env: NodeJS.ProcessEnv = process.env): FileKeyStoreSigner {
  const s = new FileKeyStoreSigner(store); assertSignerAllowedInProduction(s, env); return s;
}

// ---------------------------------------------------------------- AWS KMS (F4)
/** Real AWS KMS Ed25519 adapter behind the signer seam.
 * Uses the KMS Sign API: KeyId, MessageType RAW, SigningAlgorithm ED25519_SHA_512
 * (key spec ECC_NIST_EDWARDS25519). Credentials are read from the standard AWS
 * environment (AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY [/ AWS_SESSION_TOKEN])
 * at call time and are never stored or logged. Requests are SigV4-signed unless
 * the endpoint is a loopback test double, where SigV4 is skipped so a local stub
 * can be used in tests. Live AWS use requires the OWNER's AWS account; there are
 * no AWS credentials in this build environment. */
export interface AwsKmsConfig { keyId: string; region?: string; endpoint?: string; timeoutMs?: number; }
export class AwsKmsEd25519Signer {
  readonly backend = "aws-kms";
  private meta: KeyMetadata | null = null;
  constructor(private readonly config: AwsKmsConfig) {}
  get available(): boolean { return this.meta !== null; }
  get activeKeyId(): string { if (!this.meta) throw new Error("AWS KMS signer not initialized: call initialize() first"); return this.meta.keyId; }
  private endpoint(): string { const region = this.config.region ?? process.env["AWS_REGION"] ?? "us-east-1"; const def = "https://" + "kms." + region + ".amazonaws.com/"; return (this.config.endpoint ?? process.env["AWS_KMS_ENDPOINT"] ?? def).replace(/\/?$/, "/"); }
  private async request(target: string, bodyObj: Record<string, unknown>): Promise<any> {
    const body = JSON.stringify(bodyObj); const url = new URL(this.endpoint());
    const headers: Record<string, string> = { "content-type": "application/x-amz-json-1.1", "x-amz-target": target, host: url.host };
    const isLoopback = url.hostname === "127.0.0.1" || url.hostname === "localhost";
    const ak = process.env["AWS_ACCESS_KEY_ID"]; const sk = process.env["AWS_SECRET_ACCESS_KEY"];
    if (!isLoopback) {
      if (!ak || !sk) throw new Error("AWS KMS: AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY not set (live AWS test blocked on OWNER AWS account)");
      const now = new Date(); const amzDate = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, ""); const dateStamp = amzDate.slice(0, 8);
      const region = this.config.region ?? "us-east-1";
      if (process.env["AWS_SESSION_TOKEN"]) headers["x-amz-security-token"] = process.env["AWS_SESSION_TOKEN"];
      headers["x-amz-date"] = amzDate;
      const signedHeaders = Object.keys(headers).sort().join(";");
      const canonicalHeaders = Object.keys(headers).sort().map((k) => `${k}:${headers[k]}\n`).join("");
      const payloadHash = createHash("sha256").update(body).digest("hex");
      const canonical = ["POST", url.pathname || "/", "", canonicalHeaders, signedHeaders, payloadHash].join("\n");
      const scope = `${dateStamp}/${region}/kms/aws4_request`;
      const sts = ["AWS4-HMAC-SHA256", amzDate, scope, createHash("sha256").update(canonical).digest("hex")].join("\n");
      const h = (key: Buffer | string, data: string) => createHmac("sha256", key).update(data).digest();
      const kSigning = h(h(h(h(`AWS4${sk}`, dateStamp), region), "kms"), "aws4_request");
      const signature = createHmac("sha256", kSigning).update(sts).digest("hex");
      headers["authorization"] = `AWS4-HMAC-SHA256 Credential=${ak}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
    }
    const res = await fetch(url, { method: "POST", headers, body, signal: AbortSignal.timeout(this.config.timeoutMs ?? 5000) });
    if (!res.ok) throw new Error(`AWS KMS ${target} failed: HTTP ${res.status}`);
    return res.json();
  }
  async initialize(): Promise<boolean> {
    try { const out = await this.request("TrentService.GetPublicKey", { KeyId: this.config.keyId }); const der = Buffer.from(out.PublicKey ?? "", "base64"); if (!der.length) return false;
      // SPKI DER for Ed25519 ends with the 32 raw public-key bytes.
      const raw = der.subarray(der.length - 32); this.meta = metaForPublicKey(Buffer.from(raw), new Date().toISOString()); return true; } catch { return false; }
  }
  async signAsync(message: Uint8Array): Promise<{ keyId: string; signature: Buffer }> {
    if (!this.meta) throw new Error("AWS KMS signer not initialized");
    const out = await this.request("TrentService.Sign", { KeyId: this.config.keyId, Message: Buffer.from(message).toString("base64"), MessageType: "RAW", SigningAlgorithm: "ED25519_SHA_512" });
    if (typeof out.Signature !== "string") throw new Error("AWS KMS Sign response missing Signature");
    return { keyId: this.meta.keyId, signature: Buffer.from(out.Signature, "base64") };
  }
  sign(_m: Uint8Array): { keyId: string; signature: Buffer } { throw new Error("AwsKmsEd25519Signer is asynchronous: use signAsync()"); }
  activeKeyMetadata(): KeyMetadata { if (!this.meta) throw new Error("AWS KMS signer not initialized"); return { ...this.meta }; }
  list(): KeyMetadata[] { return this.meta ? [{ ...this.meta }] : []; }
}

/** Choose a signer from environment-style config. File fallback is explicit, never implicit. */
export function signerFromConfig(config: {
  backend: "file" | "pkcs11" | "cloud-kms" | "key-service";
  fileStore?: KeyStore;
  pkcs11?: Pkcs11Config;
  kms?: CloudKmsConfig;
  keyService?: KeyServiceClientConfig;
}): Signer | Pkcs11Signer | CloudKmsSigner | KeyServiceSigner {
  if (config.backend === "file") {
    // v21 (V18-EVID-003): a file keystore is a DEV FALLBACK. The server
    // must refuse to start in production mode with one — the application
    // process would hold the private key in memory. Production deployments
    // use the key service (backend "key-service"), PKCS#11, or cloud KMS.
    if (process.env["NODE_ENV"] === "production") {
      throw new Error(
        "refusing file keystore in production (NODE_ENV=production): configure KEY_SERVICE_URL (key-service backend), a PKCS#11 token, or cloud KMS — see docs/CRYPTOGRAPHY.md §9",
      );
    }
    if (!config.fileStore) throw new Error("file backend requires a KeyStore");
    return new FileKeyStoreSigner(config.fileStore);
  }
  if (config.backend === "pkcs11") {
    if (!config.pkcs11) throw new Error("pkcs11 backend requires Pkcs11Config");
    return new Pkcs11Signer(config.pkcs11);
  }
  if (config.backend === "key-service") {
    if (!config.keyService) throw new Error("key-service backend requires KeyServiceClientConfig (KEY_SERVICE_URL, KEY_SERVICE_TOKEN, KEY_SERVICE_KEY_ID)");
    // Asynchronous by design: the caller must call initialize() and use
    // signAsync(). See src/server/crypto/key-service.ts.
    return new KeyServiceSigner(config.keyService);
  }
  if (!config.kms) throw new Error("cloud-kms backend requires CloudKmsConfig");
  return new CloudKmsSigner(config.kms);
}

/**
 * Choose a signer from the process environment (v21, V18-EVID-003).
 *
 *   ALETHEIA_SIGNING_BACKEND   "key-service" | "pkcs11" | "cloud-kms" | "file" (default "file")
 *   KEY_SERVICE_URL            key-service base URL, e.g. http://127.0.0.1:PORT
 *   KEY_SERVICE_TOKEN          per-instance bearer token for the key service
 *   KEY_SERVICE_KEY_ID         keyId of the active key on the key service
 *
 * When KEY_SERVICE_URL is set, the key service wins over the file
 * keystore even if ALETHEIA_SIGNING_BACKEND is unset: the application
 * process then never loads a file key. Returns null when no backend is
 * configured (the caller falls back to its existing file-keystore path,
 * which signerFromConfig() refuses in production).
 */
export function signerFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): { backend: "key-service"; signer: KeyServiceSigner } | { backend: "file"; signer: null } {
  const url = env["KEY_SERVICE_URL"];
  if (url && url !== "") {
    const token = env["KEY_SERVICE_TOKEN"];
    const keyId = env["KEY_SERVICE_KEY_ID"];
    if (!token || !keyId) {
      throw new Error("KEY_SERVICE_URL is set but KEY_SERVICE_TOKEN or KEY_SERVICE_KEY_ID is missing");
    }
    return { backend: "key-service", signer: new KeyServiceSigner({ url, authToken: token, keyId }) };
  }
  return { backend: "file", signer: null };
}
