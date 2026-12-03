// Hash-chained, append-only event log over a Postgres transaction client.
//
// Async mirror of src/server/events.ts (which is bound to the synchronous
// SQLite Database). The hash computation, attestation signing and chain
// verification are the SAME pure functions (computeEventHash, verifyChain,
// signPayload, verifyEnvelope); only the storage access is async and goes
// through the PgTxClient the caller passes in. Every function here must be
// called inside the caller's transaction — the head read and the insert are
// atomic only then, exactly as in the SQLite path.

import { canonicalize } from "../../../core/canonical.js";
import type { PgTxClient } from "../db/postgres.js";
import { sha256Hex } from "../crypto/hash.js";
import { currentCorrelation, stampCorrelation, type CorrelationScope } from "../correlation.js";
import { newId, ServiceUnavailableError } from "../util.js";
import { signPayload, signPayloadAsync, verifyEnvelope, type Envelope } from "../crypto/signing.js";
import { type KeyStore } from "../crypto/keystore.js";
import {
  attestationSchemaForScope,
  computeEventHash,
  SYSTEM_SCOPE,
  verifyChain,
  type Actor,
  type AsyncSigner,
  type ChainEvent,
  type EventAttestation,
  type EventKeyList,
} from "../events.js";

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

/** Append an event through a Postgres transaction client. Must run inside a transaction.
 * `signer` is the file event keystore, or an async signer (key service) when
 * KEY_SERVICE_URL is configured: the attestation is then signed with
 * signPayloadAsync inside the transaction — the gate's event seq is only
 * known inside the tx, so the pre-transaction signing appendEventAsync
 * does is not possible here. The service is localhost with a 5s sign
 * timeout (KeyServiceSigner); a signing failure rolls the transaction back
 * and commits nothing. */
export async function appendEventPg(
  client: PgTxClient,
  signer: KeyStore | AsyncSigner,
  input: { scope: string; type: string; actor: Actor; payload: Record<string, unknown>; subjectHash?: string | null; occurredAt: string; correlation?: CorrelationScope | null },
): Promise<ChainEvent> {
  const headRows = await client.query<{ seq: number; event_hash: string }>(
    "SELECT seq, event_hash FROM events WHERE scope = $1 ORDER BY seq DESC LIMIT 1",
    [input.scope],
  );
  const head = headRows.rows[0];
  // RFC-066: stamp the correlation scope into the payload before hashing,
  // exactly as the store paths do (events.ts computeEvent).
  const correlation = input.correlation ?? currentCorrelation();
  const payload = correlation ? stampCorrelation(input.payload, correlation) : input.payload;
  const payloadJson = canonicalize(payload);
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
  const event: ChainEvent = { ...base, payload, eventHash: computeEventHash(base) };
  // Matter and system events carry a detached Ed25519 attestation, exactly as
  // in the SQLite path. If signing fails, no event or protected effect commits.
  let attestation: Envelope<EventAttestation> | null = null;
  if (event.scope.startsWith("matter:") || event.scope === SYSTEM_SCOPE) {
    const payload = {
      schema: event.scope === SYSTEM_SCOPE ? "aletheia.system-event-attestation/v1" : "aletheia.matter-event-attestation/v1",
      scope: event.scope,
      seq: event.seq,
      eventId: event.eventId,
      eventHash: event.eventHash,
    } as EventAttestation;
    attestation =
      "signAsync" in signer
        ? await signPayloadAsync(signer, payload, event.occurredAt)
        : signPayload(signer, payload, event.occurredAt);
  }
  await client.query(
    `INSERT INTO events (scope, seq, event_id, event_type, occurred_at, actor_json, payload_json, payload_hash, subject_hash, prev_hash, event_hash)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      event.scope, event.seq, event.eventId, event.type, event.occurredAt,
      canonicalize(event.actor), payloadJson, event.payloadHash, event.subjectHash,
      event.prevHash, event.eventHash,
    ],
  );
  if (attestation) {
    await client.query(
      "INSERT INTO event_attestations (scope, seq, event_hash, envelope_json) VALUES ($1, $2, $3, $4)",
      [event.scope, event.seq, event.eventHash, canonicalize(attestation)],
    );
  }
  return event;
}

export async function listEventsPg(client: PgTxClient, scope: string): Promise<ChainEvent[]> {
  const rows = await client.query<EventRow>("SELECT * FROM events WHERE scope = $1 ORDER BY seq ASC", [scope]);
  return rows.rows.map(fromRow);
}

export async function hasAttestationPg(client: PgTxClient, scope: string, type: string, subjectHash: string): Promise<boolean> {
  const rows = await client.query(
    "SELECT 1 AS ok FROM events WHERE scope = $1 AND event_type = $2 AND subject_hash = $3 LIMIT 1",
    [scope, type, subjectHash],
  );
  return rows.rows.length > 0;
}

/**
 * Fail-closed verification of EVERY event in a chain before a release
 * evaluation — the async mirror of requireAuthenticatedChain in events.ts.
 * Same rules: hash chain must verify, every non-legacy event must carry a
 * valid Ed25519 attestation matching its event exactly. No checkpoint
 * support here: the Postgres gate never re-signs or covers legacy history;
 * a scope with unsigned events denies the release.
 */
export async function requireAuthenticatedChainPg(client: PgTxClient, keys: EventKeyList, scope: string): Promise<void> {
  const events = await listEventsPg(client, scope);
  const totalRows = await client.query<{ n: string }>("SELECT COUNT(*) AS n FROM events WHERE scope = $1", [scope]);
  if (events.length !== Number(totalRows.rows[0]?.n ?? 0)) {
    throw new ServiceUnavailableError("CHAIN_TOO_LARGE", "Unable to authenticate the complete history. Release denied.");
  }
  const checked = verifyChain(events);
  if (!checked.valid) throw new ServiceUnavailableError("CHAIN_INVALID", "The history failed integrity verification. Release denied.");
  const isSystem = scope === SYSTEM_SCOPE;
  const unsignedCode = isSystem ? "SYSTEM_EVENT_UNSIGNED" : "MATTER_EVENT_UNSIGNED";
  const badSigCode = isSystem ? "SYSTEM_EVENT_BAD_SIGNATURE" : "MATTER_EVENT_BAD_SIGNATURE";
  const trusted = keys.list();
  const expectedSchema = attestationSchemaForScope(scope);
  for (const e of events) {
    const row = (await client.query<{ event_hash: string; envelope_json: string }>(
      "SELECT event_hash, envelope_json FROM event_attestations WHERE scope = $1 AND seq = $2",
      [e.scope, e.seq],
    )).rows[0];
    if (!row || row.event_hash !== e.eventHash) {
      throw new ServiceUnavailableError(unsignedCode, "An event has no valid cryptographic attestation. Release denied.");
    }
    let envelope: Envelope<EventAttestation>;
    try {
      envelope = JSON.parse(row.envelope_json) as Envelope<EventAttestation>;
    } catch {
      throw new ServiceUnavailableError(badSigCode, "An event attestation cannot be parsed. Release denied.");
    }
    const p = envelope?.payload;
    if (
      p?.schema !== expectedSchema || p.scope !== e.scope || p.seq !== e.seq ||
      p.eventId !== e.eventId || p.eventHash !== e.eventHash || envelope.signature?.signedAt !== e.occurredAt ||
      Object.keys(p).sort().join(",") !== "eventHash,eventId,schema,scope,seq"
    ) {
      throw new ServiceUnavailableError(badSigCode, "An event attestation does not match its event. Release denied.");
    }
    try {
      // Verify the attestation as of the event's own occurredAt (same rule
      // as verifyAuthenticatedChain in events.ts): the signature is over
      // signedAt === occurredAt, so judging it against the wall clock
      // would reject legitimate attestations whenever the application's
      // clock runs ahead of wall clock (e.g. a test harness manual clock
      // advanced past an event). The signedAt === occurredAt field check
      // above already pins the time.
      if (!verifyEnvelope(envelope, trusted, { nowIso: e.occurredAt }).valid) throw new Error("invalid signature");
    } catch {
      throw new ServiceUnavailableError(badSigCode, "An event attestation signature is invalid. Release denied.");
    }
  }
}

/** Gate entry point: both the matter chain and the system chain must authenticate. */
export async function requireAuthenticatedChainsPg(client: PgTxClient, keys: EventKeyList, matterScopeValue: string): Promise<void> {
  await requireAuthenticatedChainPg(client, keys, matterScopeValue);
  await requireAuthenticatedChainPg(client, keys, SYSTEM_SCOPE);
}
