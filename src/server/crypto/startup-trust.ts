// Startup trust hardening for the matter-event signer (Phase 1 durable
// fix, 2026-12-31).
//
// The defect class: an application instance can attach to a Postgres
// system of record while signing events with an EPHEMERAL/LOCAL file
// signer — when KEY_SERVICE_URL is absent it falls back to a file
// keystore in whatever key directory it finds, silently minting a new
// key there. Two live incidents proved the class: a workspace-shell
// seed run under NODE_ENV=development signed production system events
// with a freshly minted local key (45f0ca8d), and a vanished instance's
// key (a8cd7ab9) signed four production events whose public metadata
// never reached the production trust set — those events are
// unverifiable forever, because chain authentication trusts only the
// key-service list merged with <keyDir>/event-key-history.json
// (pg-gate.ts), and neither source ever learned that key.
//
// The Postgres gate already persists the live event keys into the
// history file, but only when the gate attaches. This module moves the
// recording to STARTUP, for the signer actually used, and adds the two
// behaviours the incidents showed were missing:
//
//   1. recordLocalEventSignerAtStartup — when a local (file) event
//      signer is bound at startup, its public metadata is persisted
//      into <keyDir>/event-key-history.json unconditionally (not only
//      at gate attach), and a key MINTED by this startup is announced
//      with a loud log line naming the key and the history it verifies
//      against. A persistence failure is a startup error in production
//      posture and a loud warning otherwise: a signer whose key is not
//      durably recorded would orphan every event it signs.
//   2. assertEventSignerTrusted — before serving traffic, the
//      effective signer's key ID must be present in the effective trust
//      set: the live key-service keys merged with the keyDir history
//      (mergeKeyMetadataForTrust — the same merge the release path
//      uses). For a file signer the only source in that merge is the
//      history file itself, deliberately: the signer's own keyset.json
//      is exactly the artefact that vanished in the a8cd7ab9 incident,
//      so presence in the durable recorded history is the property
//      being checked. A mismatch is a startup error in production
//      posture and a loud warning otherwise.
//
// Nothing here changes verification behaviour or the release path's
// trust merge; these are startup-time recording and validation only.
// Signing is unaffected: only the live signer ever signs.

import {
  eventKeyHistoryPath,
  mergeKeyMetadataForTrust,
  persistEventKeyHistory,
  readEventKeyHistory,
  type KeyMetadata,
} from "./keystore.js";

/** Minimal logger shape (context.ts Logger is structurally compatible). */
export interface StartupTrustLog {
  info(message: string, fields?: Record<string, unknown>): void;
  warn(message: string, fields?: Record<string, unknown>): void;
}

/**
 * The effective trust set the release path verifies event chains
 * against: live key-service keys merged with the recorded keyDir
 * history (mergeKeyMetadataForTrust, as pg-gate.ts builds it).
 */
function effectiveEventTrustSet(keyDir: string, liveServiceKeys: readonly KeyMetadata[] = []): KeyMetadata[] {
  return mergeKeyMetadataForTrust(liveServiceKeys, readEventKeyHistory(eventKeyHistoryPath(keyDir)));
}

/**
 * Validate that `keyId` is present in the effective trust set for
 * `keyDir`. `liveServiceKeys` are the key-service signer's keys when the
 * key service is the effective signer; pass none for a file signer, so
 * the check runs against the recorded history alone (see the module
 * note). Throws in production posture; warns loudly otherwise. A
 * malformed history file throws at any posture, matching gate attach.
 */
export function assertEventSignerTrusted(args: {
  keyDir: string;
  keyId: string;
  liveServiceKeys?: readonly KeyMetadata[];
  production: boolean;
  log: StartupTrustLog;
  signerKind: string;
}): void {
  const historyPath = eventKeyHistoryPath(args.keyDir);
  const trust = effectiveEventTrustSet(args.keyDir, args.liveServiceKeys ?? []);
  if (trust.some((k) => k.keyId === args.keyId)) return;
  const problem =
    `the ${args.signerKind} key ${args.keyId} is not in the trusted event-key set for key directory ${args.keyDir} ` +
    `(key-service keys merged with ${historyPath}); events signed with it would fail chain authentication in any deployment that does not separately trust this key`;
  if (args.production) {
    throw new Error(`refusing to start in production (NODE_ENV=production): ${problem} — see docs/KEYS.md`);
  }
  args.log.warn(`startup trust check: ${problem}`, { keyId: args.keyId });
}

export interface LocalEventSignerStartup {
  /** Key ID of the file event signer this process will sign with. */
  keyId: string;
  /** True when this startup minted the signer key (fresh keyset). */
  created: boolean;
  /** The event-key history the metadata was recorded into. */
  historyPath: string;
  /** True when the signer's public metadata is recorded in that history. */
  recorded: boolean;
}

/**
 * Record a local (file) matter-event signer at startup: announce a
 * newly minted key loudly, persist the signer's public metadata into
 * <keyDir>/event-key-history.json, then validate the signer against the
 * recorded trust set (assertEventSignerTrusted). Persistence failure is
 * a startup error in production posture; in other postures it warns and
 * the trust validation warns again, so a dev/test instance signing with
 * an unrecorded key is never silent about it.
 */
export function recordLocalEventSignerAtStartup(args: {
  keyDir: string;
  signer: { list(): KeyMetadata[]; readonly activeKeyId: string };
  created: boolean;
  issuer: string;
  nowIso: string;
  production: boolean;
  log: StartupTrustLog;
}): LocalEventSignerStartup {
  const historyPath = eventKeyHistoryPath(args.keyDir);
  const keyId = args.signer.activeKeyId;
  if (args.created) {
    args.log.warn(
      `NEW SIGNING KEY CREATED at startup: ${keyId}. Its public metadata is recorded in ${historyPath}; ` +
        `events signed with this key verify only against that event-key history — if this key directory is ephemeral, ` +
        `or is not the deployment's production key directory, those events become unverifiable when the directory is discarded.`,
      { keyId },
    );
  }
  let persistError: string | null = null;
  try {
    persistEventKeyHistory(historyPath, args.signer.list(), args.issuer, args.nowIso);
  } catch (error) {
    persistError = error instanceof Error ? error.message : String(error);
  }
  if (persistError !== null) {
    if (args.production) {
      throw new Error(
        `refusing to start in production (NODE_ENV=production): the event signer's public metadata could not be recorded in ${historyPath} (${persistError}); ` +
          `a signer whose key is not durably recorded would orphan every event it signs — see docs/KEYS.md`,
      );
    }
    args.log.warn(`event-key history could not be persisted to ${historyPath}: ${persistError}`, { keyId });
  }
  let recorded = false;
  try {
    recorded = readEventKeyHistory(historyPath).some((k) => k.keyId === keyId);
  } catch {
    recorded = false;
  }
  assertEventSignerTrusted({
    keyDir: args.keyDir,
    keyId,
    production: args.production,
    log: args.log,
    signerKind: "file matter-event keystore",
  });
  return { keyId, created: args.created, historyPath, recorded };
}
