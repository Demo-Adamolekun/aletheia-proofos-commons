// Aletheia ProofOS v21 — separate key service (V18-EVID-003).
//
// The application process must never hold a signing private key in memory.
// This module is the seam that makes that true for matter-event signing:
//
//   * The SERVICE (startKeyService) is a small HTTP server bound to
//     127.0.0.1 by default. It holds a Pkcs11Signer over a real PKCS#11 token
//     (SoftHSM2 via src/server/crypto/pkcs11-cli-provider.ts) and performs
//     sign/verify/rotate/revoke operations on the operator's behalf. The
//     private key lives on the token — it is generated on the token, it is
//     marked never-extractable, and no endpoint returns it: /export
//     answers 403 KEY_EXPORT_REFUSED for every key, always.
//   * The CLIENT (KeyServiceSigner) runs in the application process. It
//     holds only the service URL, a per-instance bearer token and the
//     public key metadata. It signs by POSTing the message bytes to the
//     service. Its sign() is deliberately asynchronous (like
//     CloudKmsSigner.signAsync): there is no synchronous HTTP in Node, and
//     a synchronous sign would have to shell out — which the security lint
//     forbids in shipped code outside the PKCS#11 provider.
//
// Authentication: one per-instance bearer token, generated with
// crypto.randomBytes at startup when the operator does not supply one
// (the operator-supplied value comes from the environment, never from a
// file in the repo). The token is compared in constant time and is never
// logged. The service binds 127.0.0.1 by default; it must never be exposed
// on a public interface — on a multi-host deployment it belongs on the same
// host (or a private network) behind the same controls as the database.
// KeyServiceOptions.host may widen the bind to 0.0.0.0 only where a
// container on the same host must reach it via the bridge gateway (CI /
// demo on a disposable host); the bearer token is still required for
// every non-health endpoint.
//
// Rotation and revocation (see src/server/crypto/revocation.ts):
//   * rotate() generates a fresh key pair ON THE TOKEN under a new label,
//     retires the old key (validUntil = now, private key stays on the
//     token but the service refuses to sign with it), and re-signs the
//     revocation list with the new active key. Records the old key signed
//     remain verifiable from its public metadata.
//   * revoke(keyId, reason) marks a key revoked. Revocation applies to
//     every signature the key ever made (signedAt is asserted by the
//     signer). If the key being revoked is the active key, the service
//     rotates first so the revocation list itself can still be signed by
//     a live key. The signed revocation list is served at
//     GET /revocation-list and verified with verifyRevocationListSignature.
//   * GET /keys lists public metadata only (keyId, public key, status,
//     validity window). No endpoint returns private key material.
//
// Wiring (what this file does and does not do): signerFromConfig() in
// ./signer.js accepts backend "key-service" and signerFromEnv() reads
// KEY_SERVICE_URL / KEY_SERVICE_TOKEN / KEY_SERVICE_KEY_ID, and refuses a
// file keystore in production (NODE_ENV=production). The runtime call
// site that binds the matter-event signer (src/server/app.ts openAppAsync,
// src/server/db/database.ts bindMatterEventSigner) is OUTSIDE this
// slice's files and still binds a file KeyStore today; and appendEvent()
// signs synchronously inside a SQLite transaction, which cannot await an
// HTTP call. The full cutover therefore needs an async-sign refactor of
// src/server/events.ts (sign the attestation before opening the
// transaction, or an async transaction) — recorded as the follow-up in
// docs/DECISIONS.md (ADR 009). What is proven here, end to end against a
// real SoftHSM2 token, is the service itself: sign/verify, tamper
// rejection, export refusal, rotation, and revocation-list enforcement
// (tests/unit/key-service.test.ts).

import { context, propagation } from "@opentelemetry/api";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

import { SPAN_KEY_SIGN, withSpan } from "../telemetry.js";
import { createHash, randomBytes, timingSafeEqual, verify as edVerify, createPublicKey } from "node:crypto";
import type { Pkcs11Signer } from "./signer.js";
import { keyIdFor, type KeyMetadata } from "./keystore.js";
import { isKeyRevoked, signRevocationList, verifyRevocationListSignature, type RevocationEntry, type RevocationList } from "./revocation.js";

export const KEY_SERVICE_FORMAT = "aletheia.key-service/v1";

/** A key the service knows about: public metadata plus its token label/id. Never private material. */
export interface KeyServiceKeyEntry {
  metadata: KeyMetadata;
  label: string;
  id: string;
}

export interface KeyServiceOptions {
  /** Path to the PKCS#11 library, e.g. /usr/lib/softhsm/libsofthsm2.so. */
  libraryPath: string;
  /** Slot id of the token (number, as softhsm2-util --show-slots reports it). */
  slot: number | string;
  /** User PIN for the token. Never logged, never stored in this module beyond the live signer. */
  pin: string;
  /** Label of the (initial) active key on the token. */
  keyLabel: string;
  /** Path to the pkcs11-cli-provider module (compiled dist path). */
  providerModulePath: string;
  /** Per-instance bearer token. Generated randomly when omitted; the caller must keep it. */
  authToken?: string;
  /** Issuer string recorded in the signed revocation list. */
  issuer?: string;
  /**
   * Local address to bind. Default "127.0.0.1" (loopback only). Pass
   * "0.0.0.0" only when a container on the same host must reach the
   * service through the bridge gateway (CI / demo): a socket bound to
   * 127.0.0.1 refuses connections addressed to any other local address,
   * so host.docker.internal (the gateway IP) can never reach it — the
   * app container's key-service fetch is refused and event signing
   * fails closed. The bearer token is still required for every
   * non-health endpoint, and the port stays ephemeral; never bind
   * 0.0.0.0 on a public or multi-tenant interface.
   */
  host?: string;
}

export interface KeyServiceHandle {
  url: string;
  keyId: string;
  /** The bearer token clients must present. Returned once at startup; never logged. */
  authToken: string;
  backend: "pkcs11-softhsm";
  close(): Promise<void>;
}

interface ProviderModule {
  openSession(libraryPath: string, slot: number | string, pin?: string): unknown;
  findKey(session: unknown, label: string): { keyId: string; publicKeyRaw: Buffer; id: string; label: string };
  sign(session: unknown, keyHandle: unknown, message: Uint8Array): Buffer;
  closeSession(session: unknown): void;
  generateKeyPair(session: unknown, label: string, id: string): { id: string; label: string };
}

function sha256Hex(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

function metaForPublicKey(raw: Buffer, validFrom: string, status: KeyMetadata["status"] = "active"): KeyMetadata {
  return {
    keyId: keyIdFor(raw),
    alg: "Ed25519",
    publicKey: raw.toString("base64url"),
    fingerprint: sha256Hex(raw),
    status,
    validFrom,
    validUntil: null,
    revokedAt: null,
    revocationReason: null,
  };
}

function bearerOk(req: IncomingMessage, tokenHash: Buffer): boolean {
  const header = req.headers.authorization ?? "";
  if (!header.startsWith("Bearer ")) return false;
  const presented = createHash("sha256").update(Buffer.from(header.slice("Bearer ".length), "utf8")).digest();
  return timingSafeEqual(presented, tokenHash);
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

function readBody(req: IncomingMessage, limitBytes = 1024 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > limitBytes) {
        reject(new Error("request body too large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

/**
 * Start the key service. The signing key lives on the PKCS#11 token and
 * never enters this process's memory beyond the public key: signing goes
 * through Pkcs11Signer (which shells out to pkcs11-tool per operation).
 * Binds 127.0.0.1 by default (opts.host overrides; see KeyServiceOptions.host).
 * Throws when the token, slot, PIN or key label is wrong — the service
 * refuses to start without a live signing key.
 */
export async function startKeyService(opts: KeyServiceOptions): Promise<KeyServiceHandle> {
  // Telemetry (Phase 6): the key service is its own process, so it must
  // initialize the SDK itself to emit the sign span. Off-safe: with no
  // OTEL endpoint configured this is a no-op, and initTelemetry never
  // throws. Dynamic import keeps the SDK out of this module's static
  // graph, mirroring the signer import below.
  await import("../instrumentation.js")
    .then((m) => m.initTelemetry())
    .catch(() => undefined);
  const authToken = opts.authToken ?? randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(Buffer.from(authToken, "utf8")).digest();
  const issuer = opts.issuer ?? "aletheia-key-service";
  // Dynamic import (this function is async): a static import would make
  // signer.ts <-> key-service.ts circular, since signer.ts imports the
  // KeyServiceSigner client for signerFromConfig(). The type-only import
  // above is erased at runtime, so there is no cycle.
  const { Pkcs11Signer: Pkcs11SignerCtor } = await import("./signer.js");
  const providerModule = (await import(opts.providerModulePath)) as { default?: ProviderModule } & ProviderModule;
  const provider: ProviderModule = providerModule.default ?? providerModule;
  if (typeof provider.openSession !== "function" || typeof provider.generateKeyPair !== "function") {
    throw new Error("key service: PKCS#11 provider does not export openSession/generateKeyPair");
  }
  const session = provider.openSession(opts.libraryPath, opts.slot, opts.pin);

  const signer0 = new Pkcs11SignerCtor({ libraryPath: opts.libraryPath, slot: opts.slot, keyLabel: opts.keyLabel, pin: opts.pin });
  const initialized = await signer0.initialize(opts.providerModulePath);
  if (!initialized) throw new Error("key service: Pkcs11Signer failed to initialize (token, slot, PIN or key label wrong)");
  // `let`: rotation swaps the live signer for one bound to the new key.
  // The old signer holds no key material (session + handle only), so
  // dropping it is safe.
  let signer = signer0;
  const nowIso = new Date().toISOString();
  const entries = new Map<string, KeyServiceKeyEntry>();
  const first = provider.findKey(session, opts.keyLabel);
  entries.set(first.keyId, {
    metadata: metaForPublicKey(Buffer.from(first.publicKeyRaw), nowIso),
    label: opts.keyLabel,
    id: first.id,
  });
  let activeKeyId = first.keyId;
  let rotationCount = 0;
  let revokedEntries: RevocationEntry[] = [];
  let revocationList: RevocationList | null = null;

  const signList = (): RevocationList => {
    // The list is signed by the CURRENT active key (never by a revoked one).
    const list = signRevocationList(
      signer as unknown as Parameters<typeof signRevocationList>[0],
      { issuer, issuedAt: new Date().toISOString(), entries: revokedEntries },
    );
    revocationList = list;
    return list;
  };
  // Publish the initial (empty) list so verifiers always have a signed statement.
  signList();

  const rotateInternal = async (): Promise<{ newKeyId: string; retiredKeyId: string }> => {
    rotationCount += 1;
    const newLabel = `${opts.keyLabel}-rot-${rotationCount}`;
    // Random id: the rotation counter ("01", "02", ...) can collide with an
    // operator-created key's CKA_ID (the v21 test creates the initial key
    // with id "01"), and id collisions made sign() ambiguous before the
    // label+id fix in the provider. A random 32-bit hex id makes a repeat
    // collision negligible; uniqueness is still enforced by the label.
    const newId = randomBytes(4).toString("hex");
    provider.generateKeyPair(session, newLabel, newId);
    const found = provider.findKey(session, newLabel);
    const retired = entries.get(activeKeyId);
    if (!retired) throw new Error("key service: active key entry missing during rotation");
    const retiredAt = new Date().toISOString();
    retired.metadata = { ...retired.metadata, status: "retired", validUntil: retiredAt };
    const next = new Pkcs11SignerCtor({ libraryPath: opts.libraryPath, slot: opts.slot, keyLabel: newLabel, pin: opts.pin });
    const ok = await next.initialize(opts.providerModulePath);
    if (!ok) throw new Error("key service: rotated key failed to initialize");
    entries.set(found.keyId, { metadata: metaForPublicKey(Buffer.from(found.publicKeyRaw), retiredAt), label: newLabel, id: found.id });
    signer.close();
    signer = next;
    activeKeyId = found.keyId;
    signList();
    return { newKeyId: found.keyId, retiredKeyId: retired.metadata.keyId };
  };

  const server: Server = createServer((req, res) => {
    void (async () => {
      try {
        const url = new URL(req.url ?? "/", "http://127.0.0.1");
        if (req.method === "GET" && url.pathname === "/health") {
          return send(res, 200, { ok: true, format: KEY_SERVICE_FORMAT, backend: "pkcs11-softhsm", keyId: activeKeyId });
        }
        // Every other endpoint requires the per-instance bearer token.
        if (!bearerOk(req, tokenHash)) return send(res, 401, { error: "UNAUTHORIZED", detail: "missing or wrong Bearer token" });
        if (url.pathname === "/export" || url.pathname.startsWith("/export/")) {
          // There is no export operation, by design: private keys are
          // never extractable from the token and the service refuses to
          // pretend otherwise.
          return send(res, 403, { error: "KEY_EXPORT_REFUSED", detail: "the key service never exports private key material" });
        }
        if (req.method === "GET" && url.pathname === "/keys") {
          return send(res, 200, { keys: [...entries.values()].map((e) => e.metadata) });
        }
        const keyMatch = /^\/keys\/([^/]+)$/.exec(url.pathname);
        if (req.method === "GET" && keyMatch) {
          const entry = entries.get(decodeURIComponent(keyMatch[1]!));
          if (!entry) return send(res, 404, { error: "UNKNOWN_KEY" });
          return send(res, 200, { ...entry.metadata });
        }
        if (req.method === "GET" && url.pathname === "/revocation-list") {
          if (!revocationList) return send(res, 503, { error: "NO_REVOCATION_LIST" });
          return send(res, 200, revocationList);
        }
        if (req.method === "POST" && url.pathname === "/sign") {
          const body = JSON.parse(await readBody(req)) as { keyId?: unknown; messageB64u?: unknown };
          if (typeof body.keyId !== "string" || typeof body.messageB64u !== "string") {
            return send(res, 400, { error: "BAD_REQUEST", detail: "expected { keyId, messageB64u }" });
          }
          const entry = entries.get(body.keyId);
          if (!entry) return send(res, 404, { error: "UNKNOWN_KEY" });
          if (entry.metadata.status === "revoked") return send(res, 403, { error: "KEY_REVOKED", detail: `key ${body.keyId} is revoked` });
          if (entry.metadata.status !== "active") return send(res, 403, { error: "KEY_NOT_ACTIVE", detail: `key ${body.keyId} is ${entry.metadata.status}` });
          if (body.keyId !== activeKeyId) return send(res, 403, { error: "KEY_NOT_ACTIVE", detail: "only the active key signs" });
          const message = Buffer.from(body.messageB64u, "base64url");
          // Telemetry (Phase 6): a sign span, continuing the caller's
          // trace when the app propagated W3C context. Attributes carry
          // the operation code only — never the message, the signature,
          // or key material (telemetry-policy.ts enforces this again at
          // export). withSpan is a no-op when no SDK is registered.
          const parent = propagation.extract(context.active(), req.headers);
          const { signature } = context.with(parent, () =>
            withSpan(SPAN_KEY_SIGN, { "aletheia.key_operation": "sign" }, () => signer.sign(message)),
          ) as { keyId: string; signature: Buffer };
          return send(res, 200, { keyId: body.keyId, signatureB64u: signature.toString("base64url") });
        }
        if (req.method === "POST" && url.pathname === "/rotate") {
          const out = await rotateInternal();
          return send(res, 200, out);
        }
        if (req.method === "POST" && url.pathname === "/revoke") {
          const body = JSON.parse(await readBody(req)) as { keyId?: unknown; reason?: unknown };
          if (typeof body.keyId !== "string" || typeof body.reason !== "string") {
            return send(res, 400, { error: "BAD_REQUEST", detail: "expected { keyId, reason }" });
          }
          const entry = entries.get(body.keyId);
          if (!entry) return send(res, 404, { error: "UNKNOWN_KEY" });
          if (entry.metadata.status === "revoked") return send(res, 409, { error: "ALREADY_REVOKED" });
          if (body.keyId === activeKeyId) {
            // The revocation list must be signed by a live key: rotate
            // first, then revoke the old active key.
            await rotateInternal();
          }
          const now = new Date().toISOString();
          entry.metadata = { ...entry.metadata, status: "revoked", revokedAt: now, revocationReason: body.reason, validUntil: now };
          revokedEntries = [...revokedEntries, { keyId: body.keyId, revokedAt: now, reason: body.reason }];
          const list = signList();
          return send(res, 200, { revokedKeyId: body.keyId, activeKeyId, revocationList: list });
        }
        return send(res, 404, { error: "NOT_FOUND" });
      } catch (e) {
        return send(res, 500, { error: "KEY_SERVICE_ERROR", detail: e instanceof Error ? e.message : String(e) });
      }
    })();
  });
  await new Promise<void>((ok) => server.listen(0, opts.host ?? "127.0.0.1", () => ok()));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("key service failed to bind");
  return {
    url: `http://127.0.0.1:${address.port}`,
    keyId: activeKeyId,
    authToken,
    backend: "pkcs11-softhsm",
    close: () =>
      new Promise<void>((ok) => {
        try {
          signer.close();
        } catch {
          // Best effort on shutdown.
        }
        server.close(() => ok());
      }),
  };
}

// -------------------------------------------------------------------------------- client

export interface KeyServiceClientConfig {
  url: string;
  authToken: string;
  keyId: string;
  timeoutMs?: number;
}

/**
 * Client-side signer for the separate key service. Holds no private key
 * material: only the service URL, the bearer token and public metadata.
 * Asynchronous by design (see module header): sign() throws and callers
 * must use signAsync() — the same contract as CloudKmsSigner.
 */
export class KeyServiceSigner {
  readonly backend = "key-service";
  private meta: KeyMetadata | null = null;
  private keysCache: KeyMetadata[] = [];

  constructor(private readonly config: KeyServiceClientConfig) {}

  get available(): boolean {
    return this.meta !== null;
  }

  get activeKeyId(): string {
    if (!this.meta) throw new Error("key service signer not initialized: call initialize() first");
    return this.meta.keyId;
  }

  private headers(): Record<string, string> {
    return { authorization: `Bearer ${this.config.authToken}` };
  }

  private timeout(): number {
    return this.config.timeoutMs ?? 5000;
  }

  /** Fetch the active key's public metadata from the service. Returns false when unreachable/unknown. */
  async initialize(): Promise<boolean> {
    const res = await fetch(`${this.config.url.replace(/\/$/, "")}/keys/${encodeURIComponent(this.config.keyId)}`, {
      headers: this.headers(),
      signal: AbortSignal.timeout(this.timeout()),
    });
    if (!res.ok) return false;
    const body = (await res.json()) as KeyMetadata;
    if (typeof body.publicKey !== "string" || body.keyId !== this.config.keyId) return false;
    // Do not trust the server-provided keyId on its own: derive it from
    // the returned public key and refuse on mismatch (ADR 015). A
    // compromised/MITM'd key service could otherwise make the client
    // adopt a keyId that does not match the signing key. Matches the
    // CloudKmsSigner behaviour, which derives and rejects on mismatch.
    if (keyIdFor(Buffer.from(body.publicKey, "base64url")) !== body.keyId) return false;
    this.meta = body;
    return true;
  }

  async signAsync(message: Uint8Array): Promise<{ keyId: string; signature: Buffer }> {
    if (!this.meta) throw new Error("key service signer not initialized");
    // W3C trace-context propagation (Phase 6): when a trace is active,
    // inject traceparent so the key service's sign span joins the same
    // trace. No-op when telemetry is off (no active span => no header).
    const carrier: Record<string, string> = {};
    propagation.inject(context.active(), carrier);
    const res = await fetch(`${this.config.url.replace(/\/$/, "")}/sign`, {
      method: "POST",
      headers: { ...this.headers(), "content-type": "application/json", ...carrier },
      body: JSON.stringify({ keyId: this.config.keyId, messageB64u: Buffer.from(message).toString("base64url") }),
      signal: AbortSignal.timeout(this.timeout()),
    });
    if (!res.ok) {
      const detail = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(`key service sign failed: HTTP ${res.status} ${detail.error ?? ""}`.trim());
    }
    const body = (await res.json()) as { signatureB64u: string };
    if (typeof body.signatureB64u !== "string") throw new Error("key service sign response missing signatureB64u");
    return { keyId: this.config.keyId, signature: Buffer.from(body.signatureB64u, "base64url") };
  }

  /** Synchronous Signer interface is not available for a remote key service; use signAsync(). */
  sign(_message: Uint8Array): { keyId: string; signature: Buffer } {
    throw new Error("KeyServiceSigner is asynchronous: use signAsync(). A synchronous sign() would block the event loop on a network call.");
  }

  /** Verify a signature locally against the active key's public key (no service call). */
  verify(message: Uint8Array, signature: Buffer): boolean {
    if (!this.meta) throw new Error("key service signer not initialized");
    return edVerify(null, message, createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: this.meta.publicKey }, format: "jwk" }), signature);
  }

  activeKeyMetadata(): KeyMetadata {
    if (!this.meta) throw new Error("key service signer not initialized");
    return { ...this.meta };
  }

  async listAsync(): Promise<KeyMetadata[]> {
    const res = await fetch(`${this.config.url.replace(/\/$/, "")}/keys`, {
      headers: this.headers(),
      signal: AbortSignal.timeout(this.timeout()),
    });
    if (!res.ok) throw new Error(`key service list failed: HTTP ${res.status}`);
    const body = (await res.json()) as { keys: KeyMetadata[] };
    this.keysCache = body.keys;
    return body.keys.map((k) => ({ ...k }));
  }

  list(): KeyMetadata[] {
    return this.keysCache.map((k) => ({ ...k }));
  }

  async rotate(): Promise<{ newKeyId: string; retiredKeyId: string }> {
    const res = await fetch(`${this.config.url.replace(/\/$/, "")}/rotate`, {
      method: "POST",
      headers: this.headers(),
      signal: AbortSignal.timeout(this.timeout()),
    });
    if (!res.ok) throw new Error(`key service rotate failed: HTTP ${res.status}`);
    const body = (await res.json()) as { newKeyId: string; retiredKeyId: string };
    // The client keeps pointing at the key it was configured with; after a
    // rotation the caller must re-initialize with the new keyId. Refresh
    // the local cache so list() reflects the new state.
    await this.listAsync().catch(() => undefined);
    return body;
  }

  async revoke(keyId: string, reason: string): Promise<RevocationList> {
    const res = await fetch(`${this.config.url.replace(/\/$/, "")}/revoke`, {
      method: "POST",
      headers: { ...this.headers(), "content-type": "application/json" },
      body: JSON.stringify({ keyId, reason }),
      signal: AbortSignal.timeout(this.timeout()),
    });
    if (!res.ok) {
      const detail = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(`key service revoke failed: HTTP ${res.status} ${detail.error ?? ""}`.trim());
    }
    const body = (await res.json()) as { revocationList: RevocationList };
    return body.revocationList;
  }

  async revocationList(): Promise<RevocationList> {
    const res = await fetch(`${this.config.url.replace(/\/$/, "")}/revocation-list`, {
      headers: this.headers(),
      signal: AbortSignal.timeout(this.timeout()),
    });
    if (!res.ok) throw new Error(`key service revocation-list failed: HTTP ${res.status}`);
    return (await res.json()) as RevocationList;
  }

  /** Verify the service's current revocation list against trusted keys. */
  async verifyRevocationList(keys: readonly KeyMetadata[]): Promise<{ valid: boolean; reason: string; list: RevocationList }> {
    const list = await this.revocationList();
    const checked = verifyRevocationListSignature(list, keys);
    return { ...checked, list };
  }
}

/** Convenience: is this key revoked according to a (signature-verified) list? Re-exported for callers. */
export { isKeyRevoked };
