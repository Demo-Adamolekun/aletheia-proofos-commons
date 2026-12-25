// Attach the PostgreSQL production gate to a running app (v20 cutover,
// V20-OPS-001; v21 full cutover: the gate is the only execution path and
// the app's system of record is Postgres — there is no SQLite gate any more).
//
// What attach does:
//   1. connect to ALETHEIA_POSTGRES_URL and apply migrations/pg/*
//      (migratePostgres refuses to start on a checksum mismatch), unless
//      opts.skipMigrate (openAppAsync already migrated through the store);
//   2. build PgGateDeps from the app's own keystores — the release-signature
//      keystore and the matter-event attestation signer — so gate evaluations
//      and chain events are signed by the same keys, and the app clock, so a
//      ManualClock test app and its Postgres gate agree on "now";
//   3. wire onPermit to wakeDispatcher(), exactly as the SQLite gate did.
//
// The matter-event signer is either the file event keystore bound to the
// store (openAppAsync without KEY_SERVICE_URL) or an async signer
// (opts.asyncEventSigner, a KeyServiceSigner initialised by openAppAsync
// when KEY_SERVICE_URL is set). With an async signer the gate's event
// attestations are signed with signPayloadAsync inside the gate
// transaction (events-pg.ts): the gate's event seq is only known inside
// the tx, so pre-transaction signing is not possible there. A signing
// failure rolls the transaction back. When an async signer is supplied
// its key list is fetched once here (listAsync) so chain verification
// (which only calls list()) sees the service keys.
// Attaching twice, or attaching without a Postgres URL or any event
// signer, throws.

import { join } from "node:path";
import { loadContentKek } from "../crypto/envelope.js";
import type { AppContext } from "../context.js";
import type { KeyServiceSigner } from "../crypto/key-service.js";
import {
  eventKeyHistoryPath,
  mergeKeyMetadataForTrust,
  persistEventKeyHistory,
  readEventKeyHistory,
  type KeyMetadata,
} from "../crypto/keystore.js";
import type { EventKeyList } from "../events.js";
import type { PgGateDeps } from "../proofspine/execution-pg.js";
import { PostgresDatabase, migratePostgres } from "./postgres.js";

/** Connect Postgres, migrate it, and arm the production gate on `app`. */
export async function attachPostgresGate(
  app: AppContext,
  migrationsDir: string,
  opts: { url?: string; skipMigrate?: boolean; asyncEventSigner?: KeyServiceSigner | null } = {},
): Promise<PgGateDeps> {
  if (app.pgGate) throw new Error("Postgres gate is already attached to this app.");
  const url = opts.url ?? app.config.postgresUrl;
  if (!url) {
    throw new Error("ALETHEIA_POSTGRES_URL is not set. Set it to a Postgres connection string to attach the production gate; there is no SQLite gate any more.");
  }
  // The file event keystore lives on the store when one was bound
  // (openAppAsync without KEY_SERVICE_URL); with the key service there is
  // no file event key and the async signer is the only event signer.
  const fileEventKeys = app.store.eventKeys;
  const asyncEventSigner = opts.asyncEventSigner ?? null;
  const eventKeys = asyncEventSigner ?? fileEventKeys;
  if (!eventKeys) throw new Error("Postgres gate cannot attach: no matter-event signer is bound to this app (bind a file event keystore to the store, or pass the key-service signer via opts.asyncEventSigner).");
  if (asyncEventSigner) {
    // KeyServiceSigner.list() returns a cache that starts empty; populate
    // it now so chain verification in the gate sees the service keys.
    // A fetch failure here fails closed at attach, not at first execution.
    await asyncEventSigner.listAsync();
  }
  // Event-key history (live-demo defects N1/N2, 2026-12-24): the key
  // service rebuilds its key list from the token at every start, so a
  // reprovisioned token makes the previous key's public metadata vanish —
  // and because chain authentication covers the WHOLE system chain, every
  // event that key signed then fails every gate evaluation and every
  // exported package's verification. Persist the live event keys' public
  // metadata into <keyDir>/event-key-history.json (public keys only) and
  // verify chains against the union of the live keys and that history.
  // Signing is unaffected: only the live signer signs. A malformed history
  // file throws here and fails the attach (deploy-time, fail closed); a
  // failed history WRITE only warns — the in-memory union still covers
  // this process, and the warning is the operator's signal that the next
  // token replacement would orphan the current key again.
  const historyPath = eventKeyHistoryPath(app.config.keyDir);
  let historyKeys: KeyMetadata[] = readEventKeyHistory(historyPath);
  try {
    historyKeys = persistEventKeyHistory(historyPath, eventKeys.list(), app.config.institutionName, app.clock.now().toISOString());
  } catch (error) {
    app.log.warn(`event-key history could not be persisted to ${historyPath}: ${error instanceof Error ? error.message : String(error)}`);
  }
  const eventTrust: EventKeyList = {
    // The trust merge, not first-source-wins: the live list restamps
    // the service key's validFrom at every start, and that restamp must
    // not shadow the window recorded in history (mergeKeyMetadataForTrust
    // keeps the recorded window and the restrictive status).
    list: (): KeyMetadata[] => mergeKeyMetadataForTrust(eventKeys.list(), historyKeys),
  };
  const pg = new PostgresDatabase({ connectionString: url, max: 10 });
  await pg.connect();
  try {
    // openAppAsync migrates through the store before calling here with
    // skipMigrate (the app role has no DDL grant, so a second migrate as
    // the app user would fail on a fresh database); direct callers migrate
    // here as before.
    if (!opts.skipMigrate) await migratePostgres(pg, migrationsDir, app.clock.now().toISOString());
  } catch (error) {
    await pg.close();
    throw error;
  }
  const contentKek = loadContentKek({ kekBase64: app.config.contentKekBase64, kekFile: app.config.contentKekFile });
  if (!contentKek) {
    app.log.warn("postgres gate attached without a content KEK; envelope-only content cannot be released (fail closed)");
  }
  const deps: PgGateDeps = {
    pg,
    keys: { releaseSigner: app.releaseSigner, eventKeys, eventTrust },
    contentKek,
    now: () => app.clock.now(),
    onPermit: () => app.wakeDispatcher(),
  };
  app.pgGate = deps;
  return deps;
}

/** Close the Postgres pool and disarm the production gate. */
export async function detachPostgresGate(app: AppContext): Promise<void> {
  const deps = app.pgGate;
  if (!deps) return;
  delete app.pgGate;
  await deps.pg.close();
}
