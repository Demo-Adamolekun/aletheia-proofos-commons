// Aletheia ProofOS v19 — evidence format v2 export (upgrade of a v1 package).
//
// v2 = v1 records, chain and signatures, PLUS:
//   * format "aletheia.evidence-package/v2", manifest schema
//     "aletheia.verification-manifest/v2" (re-signed; entries unchanged);
//   * transparencyLog: the manifest envelope hash appended as a leaf to the
//     signed Merkle log, with the STH and an inclusion proof for that leaf;
//   * timestamp: an RFC 3161 token over the manifest envelope hash (optional;
//     null when no TSA was reachable — the package is still valid, the
//     timestamp check is skipped, and the absence is explicit);
//   * revocationList: the current signed key revocation list (may be empty);
//   * systemChain: the "system" scope event chain with its signed
//     attestations, so a verifier can check administrative history too;
//   * migrationCheckpoint: present only for matters with a legacy prefix;
//   * saltedCommitments: per-item salted commitments for redacted/short-text
//     items (see src/server/crypto/commitments.ts).
//
// F4: the default transparency log's tree heads are signed by the
// deployment's configured signer — when KEY_SERVICE_URL is set, the key
// service (checkpoint purpose, via resolveAsyncEventSigner, the same
// resolved signer the event path uses); otherwise the file keystore
// through the guarded seam (signerForKeyStore), which refuses a
// file-backed signer in production, so a production deployment with no
// remote backend fails closed here exactly as it does at app startup.
// This module upgrades an already-built v1 package; the v1 builder
// (./export.ts) is untouched. The upgrade is async because timestamping is a
// network call. buildEvidencePackageV2() is the server entry point: it builds
// the v1 package inside its transaction, then upgrades outside it.

import { canonicalize } from "../../../core/canonical.js";
import type { AppContext } from "../context.js";
import { envelopeHash, signPayload } from "../crypto/signing.js";
import type { KeyStore } from "../crypto/keystore.js";
import { signerForKeyStore } from "../crypto/signer.js";
import { TsaClient, cmsTimestampTokenRecord, type CmsTimestampToken, type TimestampToken } from "../crypto/tsa.js";
import { listEventsAsync, resolveAsyncEventSigner, SYSTEM_SCOPE, type ChainEvent } from "../events.js";
import { buildEvidencePackageAsync, type EvidencePackage } from "./export.js";
import { TransparencyLog, type SignedTreeHead } from "./transparency-log.js";
import { revocationListDigest, type RevocationList } from "../crypto/revocation.js";
import type { SignedMigrationCheckpoint } from "./migration-checkpoint.js";
import type { SaltedCommitment } from "../crypto/commitments.js";
import type { Envelope } from "../crypto/signing.js";

export const PACKAGE_FORMAT_V2 = "aletheia.evidence-package/v2";
export const MANIFEST_SCHEMA_V2 = "aletheia.verification-manifest/v2";

export interface EvidencePackageV2 {
  format: typeof PACKAGE_FORMAT_V2;
  notice: string;
  manifest: Envelope<Record<string, unknown>>;
  records: Record<string, unknown[]>;
  contents: Record<string, string>;
  embeddedKeyset: unknown;
  transparencyLog: {
    leafIndex: number;
    leafHash: string;
    sth: SignedTreeHead;
    inclusionProof: string[];
  } | null;
  timestamp: TimestampToken | CmsTimestampToken | null;
  timestampUnavailableReason: string | null;
  revocationList: RevocationList | null;
  systemChain: { events: ChainEvent[]; attestations: Record<string, Envelope<Record<string, unknown>>> } | null;
  migrationCheckpoint: SignedMigrationCheckpoint | null;
  saltedCommitments: SaltedCommitment[];
}

export interface UpgradeOptions {
  keystore: KeyStore;
  transparencyLog?: TransparencyLog | null;
  tsaClient?: TsaClient | null;
  revocationList?: RevocationList | null;
  systemEvents?: ChainEvent[] | null;
  systemAttestations?: Record<string, Envelope<Record<string, unknown>>> | null;
  migrationCheckpoint?: SignedMigrationCheckpoint | null;
  saltedCommitments?: SaltedCommitment[];
  nowIso: string;
}

/** Upgrade a v1 package to v2. Pure except for the TSA call and the log append. */
export async function upgradeToV2(pkg: EvidencePackage, opts: UpgradeOptions): Promise<EvidencePackageV2> {
  const v1Manifest = pkg.manifest.payload as unknown as Record<string, unknown>;
  const manifestV2Payload: Record<string, unknown> = {
    ...v1Manifest,
    schema: MANIFEST_SCHEMA_V2,
    formatVersion: 2,
    // v22 (D1): the manifest commits to the embedded revocation list, so
    // a stale or tampered list cannot be swapped into this export without
    // breaking the manifest signature. Absent when no list is embedded.
    ...(opts.revocationList ? { revocationListHash: revocationListDigest(opts.revocationList) } : {}),
  };
  const signedManifest = signPayload(
    opts.keystore,
    manifestV2Payload as unknown as { schema: string },
    opts.nowIso,
  ) as Envelope<Record<string, unknown>>;
  const manifestEnvelopeHash = envelopeHash(signedManifest as Envelope<unknown>);

  let transparencyLog: EvidencePackageV2["transparencyLog"] = null;
  if (opts.transparencyLog) {
    const entry = await opts.transparencyLog.appendAsync(new TextEncoder().encode(manifestEnvelopeHash), opts.nowIso);
    transparencyLog = { leafIndex: entry.index, leafHash: entry.leafHash, sth: entry.sth, inclusionProof: entry.inclusionProof };
  }

  let timestamp: TimestampToken | CmsTimestampToken | null = null;
  let timestampUnavailableReason: string | null = null;
  if (opts.tsaClient) {
    const result = await opts.tsaClient.timestamp(manifestEnvelopeHash);
    if (result.verified && result.token) timestamp = result.token;
    else if (result.verified && result.cms) timestamp = cmsTimestampTokenRecord(result.cms);
    else timestampUnavailableReason = result.reason;
  } else {
    timestampUnavailableReason = "NO_TSA_CONFIGURED";
  }

  return {
    format: PACKAGE_FORMAT_V2,
    notice: pkg.notice,
    manifest: signedManifest,
    records: pkg.records,
    contents: pkg.contents,
    embeddedKeyset: pkg.embeddedKeyset,
    transparencyLog,
    timestamp,
    timestampUnavailableReason,
    revocationList: opts.revocationList ?? null,
    systemChain:
      opts.systemEvents !== undefined && opts.systemEvents !== null
        ? { events: opts.systemEvents, attestations: opts.systemAttestations ?? {} }
        : null,
    migrationCheckpoint: opts.migrationCheckpoint ?? null,
    saltedCommitments: opts.saltedCommitments ?? [],
  };
}

/**
 * Default transparency log for an export (see the F4 note at the top of
 * this module). In a key-service deployment the keystore is still read
 * for public-key material (the embedded keyset, the revocation list) —
 * tree-head signing goes to the key service, whose private key never
 * enters this process. resolveAsyncEventSigner fails closed when the
 * service is configured but does not answer.
 */
async function defaultTransparencyLog(app: AppContext): Promise<TransparencyLog> {
  const logPath = `${app.config.dataDir}/transparency-log.json`;
  const asyncSigner = await resolveAsyncEventSigner();
  if (asyncSigner) return new TransparencyLog(logPath, asyncSigner);
  return new TransparencyLog(logPath, signerForKeyStore(app.keystore));
}

/** Server entry point: build the v1 package, then upgrade it to v2. */
export async function buildEvidencePackageV2(
  app: AppContext,
  matterId: string,
  mode: "full" | "hashes-only",
  userId: string,
  opts: {
    transparencyLog?: TransparencyLog | null;
    tsaClient?: TsaClient | null;
    revocationList?: RevocationList | null;
    migrationCheckpoint?: SignedMigrationCheckpoint | null;
    saltedCommitments?: SaltedCommitment[];
  } = {},
): Promise<EvidencePackageV2> {
  const pkg = await buildEvidencePackageAsync(app, matterId, mode, userId);
  const nowIso = app.clock.now().toISOString();
  const systemEvents = await listEventsAsync(app.store, SYSTEM_SCOPE);
  const attestations: Record<string, Envelope<Record<string, unknown>>> = {};
  for (const e of systemEvents) {
    const row = await app.store.get<{ envelope_json: string }>("SELECT envelope_json FROM event_attestations WHERE scope = ? AND seq = ?", SYSTEM_SCOPE, e.seq);
    if (row) attestations[`${e.seq}`] = JSON.parse(row.envelope_json) as Envelope<Record<string, unknown>>;
  }
  const log = opts.transparencyLog ?? (await defaultTransparencyLog(app));
  const v2 = await upgradeToV2(pkg, {
    keystore: app.keystore,
    transparencyLog: log,
    tsaClient: opts.tsaClient ?? null,
    revocationList: opts.revocationList ?? null,
    systemEvents,
    systemAttestations: attestations,
    migrationCheckpoint: opts.migrationCheckpoint ?? null,
    saltedCommitments: opts.saltedCommitments ?? [],
    nowIso,
  });
  // System (and matter) event attestations are signed by the separate
  // matter-event key, not the release key. A verifier needs that key in its
  // trusted-keys file to check the system chain; include it in the embedded
  // keyset (convenience only — the embedded keyset is never a trust anchor,
  // docs/EVIDENCE_FORMAT.md §1).
  const eventKeys = app.store.eventKeys?.list() ?? [];
  const embedded = v2.embeddedKeyset as { keys: unknown[] };
  const known = new Set((embedded.keys as { keyId: string }[]).map((k) => k.keyId));
  for (const k of eventKeys) if (!known.has(k.keyId)) embedded.keys.push(k);
  return v2;
}
