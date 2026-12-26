// Hash-chained, append-only event log.
//
// One chain per scope ("system" or "matter:<id>"). Each event commits to the previous event's hash,
// so altering or removing any event changes every later hash. The database enforces contiguous
// sequence numbers and correct previous-hash links (migrations/001_initial.sql); this module
// computes the hashes. What a hash chain does NOT do on its own: stop someone with write access to
// the database from rebuilding the whole chain. That is why chain heads are also covered by signed
// records (ledger records, manifests) — see docs/CRYPTOGRAPHY.md §3.

import { canonicalize } from "../../core/canonical.js";
import type { Store, TxStore } from "./db/store.js";
import { sha256Hex } from "./crypto/hash.js";
import { newId, ServiceUnavailableError } from "./util.js";
import { signPayload, signPayloadAsync, verifyEnvelope, type Envelope } from "./crypto/signing.js";
import { type KeyStore, type KeyMetadata } from "./crypto/keystore.js";
import { signerFromEnv } from "./crypto/signer.js";
import { KeyServiceSigner } from "./crypto/key-service.js";
import { verifyMigrationCheckpoint, type SignedMigrationCheckpoint } from "./proofspine/migration-checkpoint.js";
import { SPAN_CHAIN_APPEND, SPAN_VERIFY, withSpan } from "./telemetry.js";

export interface Actor {
  kind: "user" | "system";
  userId: string | null;
}

export interface ChainEvent {
  scope: string;
  seq: number;
  eventId: string;
  type: string;
  occurredAt: string;
  actor: Actor;
  payload: Record<string, unknown>;
  payloadHash: string;
  subjectHash: string | null;
  prevHash: string | null;
  eventHash: string;
}

export const SYSTEM_SCOPE = "system";
export const matterScope = (matterId: string): string => `matter:${matterId}`;

export function computeEventHash(e: Omit<ChainEvent, "eventHash" | "payload">): string {
  return sha256Hex(
    canonicalize({
      scope: e.scope,
      seq: e.seq,
      eventId: e.eventId,
      type: e.type,
      occurredAt: e.occurredAt,
      actor: e.actor,
      payloadHash: e.payloadHash,
      subjectHash: e.subjectHash,
      prevHash: e.prevHash,
    }),
  );
}

interface EventRow {
  scope: string;
  seq: number;
  event_id: string;
  event_type: string;
  occurred_at: string;
  actor_json: string;
  payload_json: string;
  payload_hash: string;
  subject_hash: string | null;
  prev_hash: string | null;
  event_hash: string;
}

function fromRow(r: EventRow): ChainEvent {
  return {
    scope: r.scope,
    seq: Number(r.seq),
    eventId: r.event_id,
    type: r.event_type,
    occurredAt: r.occurred_at,
    actor: JSON.parse(r.actor_json) as Actor,
    payload: JSON.parse(r.payload_json) as Record<string, unknown>,
    payloadHash: r.payload_hash,
    subjectHash: r.subject_hash,
    prevHash: r.prev_hash,
    eventHash: r.event_hash,
  };
}


/** Async mirror of listEvents on the v21 store (Postgres by default). */
export async function listEventsAsync(db: Store | TxStore, scope: string, opts: { limit?: number; afterSeq?: number } = {}): Promise<ChainEvent[]> {
  const rows = await db.all<EventRow>(
    "SELECT * FROM events WHERE scope = ? AND seq > ? ORDER BY seq ASC LIMIT ?",
    scope,
    opts.afterSeq ?? 0,
    opts.limit ?? 1_000_000,
  );
  return rows.map(fromRow);
}


/** Recompute every hash and link in a chain. */
export function verifyChain(events: readonly ChainEvent[]): { valid: boolean; errors: string[]; head: { seq: number; eventHash: string | null } } {
  // Manual span: the verify domain boundary (chain / package verification).
  return withSpan(SPAN_VERIFY, { "aletheia.event_count": events.length }, (span) => {
    const result = verifyChainInner(events);
    span.setAttribute("aletheia.verified", result.valid);
    return result;
  }) as ReturnType<typeof verifyChainInner>;
}

function verifyChainInner(events: readonly ChainEvent[]): { valid: boolean; errors: string[]; head: { seq: number; eventHash: string | null } } {
  const errors: string[] = [];
  let prev: string | null = null;
  events.forEach((e, i) => {
    if (e.seq !== i + 1) errors.push(`event ${e.eventId}: expected seq ${i + 1}, found ${e.seq}`);
    if (e.prevHash !== prev) errors.push(`event seq ${e.seq}: previous hash does not link`);
    if (sha256Hex(canonicalize(e.payload)) !== e.payloadHash) errors.push(`event seq ${e.seq}: payload hash mismatch`);
    if (computeEventHash(e) !== e.eventHash) errors.push(`event seq ${e.seq}: event hash mismatch`);
    prev = e.eventHash;
  });
  const last = events[events.length - 1];
  return { valid: errors.length === 0, errors, head: { seq: last ? last.seq : 0, eventHash: last ? last.eventHash : null } };
}


/** Async mirror of listScopes on the v21 store (Postgres by default). */
export async function listScopesAsync(db: Store | TxStore): Promise<string[]> {
  return (await db.all<{ scope: string }>("SELECT DISTINCT scope FROM events ORDER BY scope")).map((r) => r.scope);
}

/** The detached statement signed while a new matter event is written. */
export interface MatterEventAttestation {
  schema: "aletheia.matter-event-attestation/v1";
  scope: string;
  seq: number;
  eventId: string;
  eventHash: string;
}

/** The detached statement signed while a new system event is written (v19). Same fields, distinct schema. */
export interface SystemEventAttestation {
  schema: "aletheia.system-event-attestation/v1";
  scope: string;
  seq: number;
  eventId: string;
  eventHash: string;
}

export type EventAttestation = MatterEventAttestation | SystemEventAttestation;

export function attestationSchemaForScope(scope: string): EventAttestation["schema"] {
  return scope === SYSTEM_SCOPE ? "aletheia.system-event-attestation/v1" : "aletheia.matter-event-attestation/v1";
}


// ---------------------------------------------------------------------------------------------
// Async event append + chain verification on the v21 store (A3 key-service
// runtime cutover, ADR 009). The attestation is signed BEFORE the
// transaction opens — with signPayloadAsync against the separate key
// service when KEY_SERVICE_URL is set (signerFromEnv), or with the file
// event keystore (sync signPayload) otherwise — because no synchronous
// HTTP sign can run inside a database transaction, and an async sign
// inside the transaction would hold the write lock across a network call.
// The event (seq + hash) is computed from a head read taken before the
// transaction; the insert re-checks the head inside the transaction and
// the whole append retries (re-read + re-sign, bounded) when another
// writer committed first, so a lost race never commits a wrong seq: the
// chain triggers reject a non-contiguous insert either way.
// The synchronous appendEvent was deleted in the v21 full cutover; this
// async append is the only event-append path.
// ---------------------------------------------------------------------------------------------

/** A remote signer: KeyServiceSigner or CloudKmsSigner (signAsync only; sign() throws by design). */
export interface AsyncSigner {
  signAsync(message: Uint8Array): Promise<{ keyId: string; signature: Buffer }>;
  readonly activeKeyId: string;
  list(): KeyMetadata[];
}

/** Anything that can supply the public metadata a chain verification trusts. KeyStore and AsyncSigner both qualify. */
export type EventKeyList = { list(): KeyMetadata[] };

/** Error raised when the pre-signed seq no longer follows the chain head (a lost append race). Retried by appendEventAsync. */
export class EventChainRaceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EventChainRaceError";
  }
}

function isChainRace(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return (
    error instanceof EventChainRaceError ||
    message.includes("event sequence must be contiguous") ||
    message.includes("previous hash does not match chain head") ||
    message.includes("first event in a scope must have no previous hash")
  );
}

/** Initialized key-service signers, cached per service URL + keyId + token (token stored only as a hash, never in full). */
const asyncEventSignerCache = new Map<string, KeyServiceSigner>();

/** Test/support hook: drop every cached key-service signer (fresh services per test listen on new ports, so keys differ anyway). */
export function clearAsyncEventSignerCache(): void {
  asyncEventSignerCache.clear();
}

/**
 * Resolve the async event signer for this process. When KEY_SERVICE_URL is
 * set, the key service wins (signerFromEnv; initialize() fetches and
 * derives-and-compares the public key, ADR 015) and the result is cached;
 * an unreachable service or a failed initialize fails closed. Returns null
 * when no key service is configured — the caller then uses the file event
 * keystore. Throws when KEY_SERVICE_URL is set but its token/keyId are
 * missing (signerFromEnv).
 */
export async function resolveAsyncEventSigner(env: NodeJS.ProcessEnv = process.env): Promise<KeyServiceSigner | null> {
  const found = signerFromEnv(env);
  if (found.backend !== "key-service") return null;
  const url = env["KEY_SERVICE_URL"] as string;
  const keyId = env["KEY_SERVICE_KEY_ID"] as string;
  const tokenHash = sha256Hex(env["KEY_SERVICE_TOKEN"] as string).slice(0, 16);
  const cacheKey = `${url}|${keyId}|${tokenHash}`;
  const cached = asyncEventSignerCache.get(cacheKey);
  if (cached) return cached;
  const signer = found.signer;
  let initialized: boolean;
  try {
    initialized = await signer.initialize();
  } catch {
    // initialize() fetches the key metadata; an unreachable service throws
    // (fetch) instead of returning false. Fail closed either way.
    throw new ServiceUnavailableError("EVENT_SIGNING_UNAVAILABLE", "Event signing is unavailable: the key service did not initialize. No action was taken.");
  }
  if (!initialized) {
    throw new ServiceUnavailableError("EVENT_SIGNING_UNAVAILABLE", "Event signing is unavailable: the key service did not initialize. No action was taken.");
  }
  asyncEventSignerCache.set(cacheKey, signer);
  return signer;
}

async function signAttestation(
  event: ChainEvent,
  opts: { eventKeys?: KeyStore | null; asyncSigner?: AsyncSigner | null },
  db: Store | TxStore,
  env: NodeJS.ProcessEnv = process.env,
): Promise<Envelope<EventAttestation>> {
  const payload = {
    schema: attestationSchemaForScope(event.scope),
    scope: event.scope,
    seq: event.seq,
    eventId: event.eventId,
    eventHash: event.eventHash,
  } as EventAttestation;
  const asyncSigner = opts.asyncSigner ?? (await resolveAsyncEventSigner(env));
  if (asyncSigner) return signPayloadAsync(asyncSigner, payload, event.occurredAt);
  // A TxStore carries no eventKeys of its own; callers inside a transaction pass them explicitly.
  const eventKeys = opts.eventKeys ?? ("eventKeys" in db ? db.eventKeys : null);
  if (!eventKeys) throw new ServiceUnavailableError("EVENT_SIGNING_UNAVAILABLE", "Event signing is unavailable. No action was taken.");
  return signPayload(eventKeys, payload, event.occurredAt);
}

async function readHead(db: Store | TxStore, scope: string): Promise<{ seq: number; event_hash: string } | undefined> {
  return db.get<{ seq: number; event_hash: string }>("SELECT seq, event_hash FROM events WHERE scope = ? ORDER BY seq DESC LIMIT 1", scope);
}

function computeEvent(
  input: { scope: string; type: string; actor: Actor; payload: Record<string, unknown>; subjectHash?: string | null; occurredAt: string },
  head: { seq: number; event_hash: string } | undefined,
): ChainEvent {
  const payloadJson = canonicalize(input.payload);
  const base = {
    scope: input.scope,
    seq: head ? Number(head.seq) + 1 : 1,
    eventId: newId("evt"),
    type: input.type,
    occurredAt: input.occurredAt,
    actor: input.actor,
    payloadHash: sha256Hex(payloadJson),
    subjectHash: input.subjectHash ?? null,
    prevHash: head ? head.event_hash : null,
  };
  return { ...base, payload: input.payload, eventHash: computeEventHash(base) };
}

async function insertEvent(db: Store | TxStore, event: ChainEvent, attestation: Envelope<EventAttestation> | null): Promise<void> {
  await db.run(
    `INSERT INTO events (scope, seq, event_id, event_type, occurred_at, actor_json, payload_json, payload_hash, subject_hash, prev_hash, event_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    event.scope,
    event.seq,
    event.eventId,
    event.type,
    event.occurredAt,
    canonicalize(event.actor),
    canonicalize(event.payload),
    event.payloadHash,
    event.subjectHash,
    event.prevHash,
    event.eventHash,
  );
  if (attestation) {
    await db.run(
      "INSERT INTO event_attestations (scope, seq, event_hash, envelope_json) VALUES (?, ?, ?, ?)",
      event.scope,
      event.seq,
      event.eventHash,
      canonicalize(attestation),
    );
  }
}

/**
 * Append a hash-chained event through the async store, signing the
 * attestation BEFORE the transaction opens (see the section header). When
 * `db` is already a transaction (TxStore) the signing still happens before
 * the event INSERT, inside the caller's transaction. Retries a lost head
 * race (bounded, re-read + re-sign); any other failure, including a
 * signing failure, commits nothing. Non-matter/system scopes carry no
 * attestation, exactly as in the sync path.
 */
export async function appendEventAsync(
  db: Store | TxStore,
  input: { scope: string; type: string; actor: Actor; payload: Record<string, unknown>; subjectHash?: string | null; occurredAt: string },
  opts: { eventKeys?: KeyStore | null; asyncSigner?: AsyncSigner | null; maxAttempts?: number; env?: NodeJS.ProcessEnv } = {},
): Promise<ChainEvent> {
  // Manual span: the chain-append domain boundary. Attributes are the
  // event type code and whether the scope is the system scope — never the
  // payload, the actor, or a matter identifier.
  return withSpan(
    SPAN_CHAIN_APPEND,
    { "aletheia.event_type": input.type, "aletheia.system_scope": input.scope === SYSTEM_SCOPE },
    async (span) => {
      const event = await appendEventAsyncInner(db, input, opts);
      span.setAttribute("aletheia.event_seq", event.seq);
      return event;
    },
  ) as Promise<ChainEvent>;
}

async function appendEventAsyncInner(
  db: Store | TxStore,
  input: { scope: string; type: string; actor: Actor; payload: Record<string, unknown>; subjectHash?: string | null; occurredAt: string },
  opts: { eventKeys?: KeyStore | null; asyncSigner?: AsyncSigner | null; maxAttempts?: number; env?: NodeJS.ProcessEnv } = {},
): Promise<ChainEvent> {
  const maxAttempts = opts.maxAttempts ?? 5;
  const env = opts.env ?? process.env;
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      // Already inside a transaction: sign, then insert (no new transaction to open).
      if (db.inTransaction) {
        const head = await readHead(db, input.scope);
        const event = computeEvent(input, head);
        const attestation =
          event.scope.startsWith("matter:") || event.scope === SYSTEM_SCOPE
            ? await signAttestation(event, opts, db, env)
            : null;
        await insertEvent(db, event, attestation);
        return event;
      }
      // Standalone: read the head and sign BEFORE opening the transaction.
      const head = await readHead(db, input.scope);
      const event = computeEvent(input, head);
      const attestation =
        event.scope.startsWith("matter:") || event.scope === SYSTEM_SCOPE
          ? await signAttestation(event, opts, db, env)
          : null;
      return await db.transaction(async (tx) => {
        const headNow = await readHead(tx, input.scope);
        if (Number(headNow?.seq ?? 0) !== event.seq - 1 || (headNow?.event_hash ?? null) !== event.prevHash) {
          throw new EventChainRaceError(`event chain head moved before append (scope ${input.scope}, expected seq ${event.seq})`);
        }
        await insertEvent(tx, event, attestation);
        return event;
      });
    } catch (error) {
      if (isChainRace(error) && attempt < maxAttempts) {
        lastError = error;
        continue;
      }
      throw error;
    }
  }
  throw lastError;
}

/** Async mirror of chainHead on the v21 store. */
export async function chainHeadAsync(db: Store | TxStore, scope: string): Promise<{ scope: string; seq: number; eventHash: string | null }> {
  const head = await readHead(db, scope);
  return { scope, seq: head ? Number(head.seq) : 0, eventHash: head ? head.event_hash : null };
}

/** Async mirror of hasAttestation on the v21 store. */
export async function hasAttestationAsync(db: Store | TxStore, scope: string, type: string, subjectHash: string): Promise<boolean> {
  return !!(await db.get("SELECT 1 AS ok FROM events WHERE scope = ? AND event_type = ? AND subject_hash = ? LIMIT 1", scope, type, subjectHash));
}

/**
 * Pure, fail-closed verification of EVERY event in a chain (v22, D2).
 * `verifyChain` alone only recomputes unkeyed hashes — a chain rebuilt by
 * someone with database write access passes it. This function additionally
 * requires a valid attestation for every non-legacy event: the attestation
 * envelope's payload must match the event exactly (schema for the scope,
 * scope, seq, eventId, eventHash, exact field set) and its signature must
 * verify against `trustedKeys`, with `signedAt === occurredAt`. A verified
 * migration checkpoint covers a legacy prefix. No I/O: the caller supplies
 * the events and the attestations (seq -> envelope). Returns per-event
 * errors with kinds so callers can map them to their own error codes.
 * This is the single rule set; requireAuthenticatedChainAsync (the release
 * path) loads its inputs from the store and delegates to it.
 */
export type AuthenticatedChainErrorKind = "chain" | "checkpoint" | "unsigned" | "bad-signature";

export interface AuthenticatedChainError {
  kind: AuthenticatedChainErrorKind;
  message: string;
}

export function verifyAuthenticatedChain(
  events: readonly ChainEvent[],
  attestations: ReadonlyMap<number, Envelope<EventAttestation>>,
  trustedKeys: readonly KeyMetadata[],
  scope: string,
  checkpoint?: SignedMigrationCheckpoint | null,
): {
  valid: boolean;
  errors: AuthenticatedChainError[];
  head: { seq: number; eventHash: string | null };
  attestedCount: number;
  legacyCount: number;
} {
  const errors: AuthenticatedChainError[] = [];
  const checked = verifyChain(events);
  if (!checked.valid) {
    for (const m of checked.errors) errors.push({ kind: "chain", message: m });
    return { valid: false, errors, head: checked.head, attestedCount: 0, legacyCount: 0 };
  }
  let legacyCount = 0;
  if (checkpoint) {
    const prefix = events.slice(0, checkpoint.payload.legacyEventCount);
    const result = verifyMigrationCheckpoint(checkpoint, trustedKeys, prefix);
    if (!result.valid) {
      errors.push({ kind: "checkpoint", message: `migration checkpoint does not verify (${result.reason})` });
      return { valid: false, errors, head: checked.head, attestedCount: 0, legacyCount: 0 };
    }
    if (checkpoint.payload.scope !== scope) {
      errors.push({ kind: "checkpoint", message: "migration checkpoint is for a different scope" });
      return { valid: false, errors, head: checked.head, attestedCount: 0, legacyCount: 0 };
    }
    legacyCount = checkpoint.payload.legacyEventCount;
  }
  const isSystem = scope === SYSTEM_SCOPE;
  const expectedSchema = attestationSchemaForScope(scope);
  let attestedCount = 0;
  for (const e of events) {
    if (e.seq <= legacyCount) continue;
    const envelope = attestations.get(e.seq);
    if (!envelope) {
      errors.push({ kind: "unsigned", message: `event seq ${e.seq} (${e.eventId}): no attestation` });
      continue;
    }
    const p = envelope?.payload;
    if (
      p?.schema !== expectedSchema || p.scope !== e.scope || p.seq !== e.seq ||
      p.eventId !== e.eventId || p.eventHash !== e.eventHash || envelope.signature?.signedAt !== e.occurredAt ||
      Object.keys(p).sort().join(",") !== "eventHash,eventId,schema,scope,seq"
    ) {
      errors.push({ kind: "bad-signature", message: `event seq ${e.seq} (${e.eventId}): attestation does not match its event` });
      continue;
    }
    try {
      // Verify the attestation as of the event's own occurredAt: the
      // signature is over signedAt === occurredAt, so judging it against
      // the wall clock would reject legitimate attestations whenever the
      // application's clock runs ahead of wall clock (e.g. a test harness
      // manual clock advanced past an event). The signedAt === occurredAt
      // field check above already pins the time; the future-dated check
      // adds nothing for attestations.
      if (!verifyEnvelope(envelope, trustedKeys, { nowIso: e.occurredAt }).valid) throw new Error("invalid signature");
    } catch {
      errors.push({ kind: "bad-signature", message: `event seq ${e.seq} (${e.eventId}): attestation signature is invalid` });
      continue;
    }
    attestedCount += 1;
  }
  return { valid: errors.length === 0, errors, head: checked.head, attestedCount, legacyCount };
}

/**
 * Fail-closed verification of EVERY event in a chain — the async mirror of
 * requireAuthenticatedChain on the v21 store. Same rules (hash chain must
 * verify; every non-legacy event must carry a valid attestation matching
 * its event exactly; a verified checkpoint covers a legacy prefix).
 * `keys` supplies the trusted public metadata (file KeyStore list, or the
 * key-service signer's list()). Delegates to verifyAuthenticatedChain.
 */
export async function requireAuthenticatedChainAsync(
  db: Store | TxStore,
  keys: EventKeyList,
  scope: string,
  checkpoint?: SignedMigrationCheckpoint | null,
): Promise<void> {
  const events = await listEventsAsync(db, scope);
  const total = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM events WHERE scope = ?", scope);
  if (events.length !== Number(total?.n ?? 0)) {
    throw new ServiceUnavailableError("CHAIN_TOO_LARGE", "Unable to authenticate the complete history. Release denied.");
  }
  const checked = verifyChain(events);
  if (!checked.valid) throw new ServiceUnavailableError("CHAIN_INVALID", "The history failed integrity verification. Release denied.");
  const isSystem = scope === SYSTEM_SCOPE;
  const unsignedCode = isSystem ? "SYSTEM_EVENT_UNSIGNED" : "MATTER_EVENT_UNSIGNED";
  const badSigCode = isSystem ? "SYSTEM_EVENT_BAD_SIGNATURE" : "MATTER_EVENT_BAD_SIGNATURE";
  const trusted = keys.list();
  const attestations = new Map<number, Envelope<EventAttestation>>();
  for (const e of events) {
    const row = await db.get<{ event_hash: string; envelope_json: string }>(
      "SELECT event_hash, envelope_json FROM event_attestations WHERE scope = ? AND seq = ?",
      e.scope,
      e.seq,
    );
    if (!row || row.event_hash !== e.eventHash) continue; // no attestation for this event: the pure check reports it
    try {
      attestations.set(e.seq, JSON.parse(row.envelope_json) as Envelope<EventAttestation>);
    } catch {
      // Unparseable envelope: the pure check reports it as a bad signature.
      attestations.set(e.seq, { payload: {} as EventAttestation, signature: { alg: "Ed25519", keyId: "", signedAt: "", value: "" } });
    }
  }
  const authenticated = verifyAuthenticatedChain(events, attestations, trusted, scope, checkpoint ?? null);
  if (!authenticated.valid) {
    const first = authenticated.errors[0]!;
    if (first.kind === "checkpoint") throw new ServiceUnavailableError("CHECKPOINT_INVALID", `Migration checkpoint does not verify (${first.message}). Release denied.`);
    if (first.kind === "unsigned") throw new ServiceUnavailableError(unsignedCode, "An event has no valid cryptographic attestation. Release denied.");
    throw new ServiceUnavailableError(badSigCode, "An event attestation does not match its event. Release denied.");
  }
}

/** Async mirror of requireAuthenticatedMatterChain on the v21 store. */
export async function requireAuthenticatedMatterChainAsync(db: Store | TxStore, keys: EventKeyList, scope: string): Promise<void> {
  if (!scope.startsWith("matter:")) throw new Error("expected a matter scope");
  await requireAuthenticatedChainAsync(db, keys, scope);
}

/** Async mirror of requireAuthenticatedSystemChain on the v21 store. */
export async function requireAuthenticatedSystemChainAsync(db: Store | TxStore, keys: EventKeyList): Promise<void> {
  await requireAuthenticatedChainAsync(db, keys, SYSTEM_SCOPE);
}

/** Async gate entry point: both the matter chain and the system chain must authenticate. */
export async function requireAuthenticatedChainsAsync(
  db: Store | TxStore,
  keys: EventKeyList,
  matterScopeValue: string,
  checkpoint?: SignedMigrationCheckpoint | null,
): Promise<void> {
  await requireAuthenticatedChainAsync(db, keys, matterScopeValue, checkpoint);
  await requireAuthenticatedChainAsync(db, keys, SYSTEM_SCOPE);
}
