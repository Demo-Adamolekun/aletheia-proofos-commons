# Signed matter events: interim v18 protocol

**This is not evidence format v2 and is not included in exported v1 packages.** It is a server-side integrity check protecting releases from a database-only event forgery.

## On-write record

Within the same SQLite transaction as the new matter event, v18 creates a detached envelope with payload:

```json
{"schema":"aletheia.matter-event-attestation/v1","scope":"matter:<id>","seq":1,"eventId":"evt_<id>","eventHash":"<hex sha256>"}
```

The `signature` member uses the existing `aletheia-proofos/v1/signature\n` signature domain with the event's `occurredAt` as `signedAt`. The full v1 event hash remains unchanged. The new `event_attestations` table is keyed by `(scope,seq)`, linked to the original event table, and prevents updates and deletes through normal application SQL.

## Read-side validation

Every execution-time and dispatch-time release gate checks **all events** in its matter scope for exact contiguous sequence, correct previous links, valid payload and event hashes, a matching attestation tuple, correct schema and fields, exact signed timestamp, trusted key metadata, and Ed25519 signature verification. One missing, invalid or revoked event attestation blocks authorization with HTTP 503. The event signing key store is separate from the release-record signing key store and stored under `ALETHEIA_KEY_DIR/matter-events` (where `ALETHEIA_KEY_DIR` denotes the configured keystore directory).

## Trust limitation

A database writer alone cannot produce new valid attestations. A hostile application operator with access to the key files still can. The file store is not an HSM. There is no external log or TSA and no offline proof of the new attestation in the current v1 export. The scan is linear in the number of events and is not benchmarked for production scale. Old v17 events remain unsigned, so the gate refuses legacy matter releases. The system scope remains unsigned and its administrative identity history is not protected by this mechanism.

## Executable evidence

`tests/integration/attested-matter-events.test.ts` (three passing real HTTP/SQLite/Ed25519 tests), `migrations/002_signed_matter_events.sql`, `src/server/events.ts`, `src/server/proofspine/snapshot.ts`, and the recorded output `evidence/v18/signed-event-tests.log`.
