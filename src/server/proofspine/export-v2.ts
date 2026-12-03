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
// WP2 (finish F4): the v2 manifest and the default transparency log's
// tree heads are signed through app.releaseSigner — the key service in
// production, the file async adapter outside it. Production startup
// refuses a file-backed release signer (app.ts), so a production
// deployment with no key service fails closed at startup, not here.
// This module upgrades an already-built v1 package; the v1 builder
// (./export.ts) is untouched. The upgrade is async because timestamping is a
// network call. buildEvidencePackageV2() is the server entry point: it builds
// the v1 package inside its transaction, then upgrades outside it.

import { canonicalize } from "../../../core/canonical.js";
import type { AppContext } from "../context.js";
import { envelopeHash, signPayloadForPurposeAsync } from "../crypto/signing.js";
import type { AsyncSigner } from "../crypto/signer.js";
import { TsaClient, cmsTimestampTokenRecord, type CmsTimestampToken, type TimestampToken } from "../crypto/tsa.js";
import { listEventsAsync, SYSTEM_SCOPE, type ChainEvent } from "../events.js";
import { eventCorrelation } from "../correlation.js";
import { buildEvidencePackageAsync, type EvidencePackage } from "./export.js";
import { TransparencyLog, type SignedTreeHead } from "./transparency-log.js";
import { resolveRevocationList, revocationListDigest, type RevocationList } from "../crypto/revocation.js";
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
  /** WP2: release signer for the v2 manifest — key service in production, never a file keystore. */
  releaseSigner: AsyncSigner;
  transparencyLog?: TransparencyLog | null;
  tsaClient?: TsaClient | null;
  revocationList?: RevocationList | null;
  /** RFC-063: the committed Source Manifest hash this upgrade cites in the
   * re-signed v2 manifest, stamped exactly like revocationListHash below.
   * Supplied by the caller (the live export path reads the committed
   * manifest itself); absent when the producing build carries none. */
  sourceManifestHash?: string | null;
  systemEvents?: ChainEvent[] | null;
  systemAttestations?: Record<string, Envelope<Record<string, unknown>>> | null;
  migrationCheckpoint?: SignedMigrationCheckpoint | null;
  saltedCommitments?: SaltedCommitment[];
  nowIso: string;
}

/** Upgrade a v1 package to v2. Pure except for the TSA call and the log append. */
export async function upgradeToV2(pkg: EvidencePackage, opts: UpgradeOptions): Promise<EvidencePackageV2> {
  const v1Manifest = pkg.manifest.payload as unknown as Record<string, unknown>;
  // RFC-066: the v1 manifest's correlationIds span the matter chain only,
  // but the v2 package also includes the system chain (below), whose events
  // can carry correlation identifiers of their own (e.g. an edge-origin ID
  // on a user.password_changed event that no matter event shares). The
  // verifier's contract is that the manifest lists every correlation
  // identifier its contents span, so the v2 manifest — re-signed here in
  // any case — extends the list with every identifier the included system
  // events carry. Listed-but-not-carried identifiers are explicitly not an
  // error, so the union is safe for packages whose system chain adds none.
  const correlationIds = [
    ...new Set([
      ...(Array.isArray(v1Manifest["correlationIds"]) ? (v1Manifest["correlationIds"] as string[]) : []),
      ...(opts.systemEvents ?? [])
        .map((e) => eventCorrelation(e)?.correlationId)
        .filter((x): x is string => typeof x === "string"),
    ]),
  ].sort();
  const manifestV2Payload: Record<string, unknown> = {
    ...v1Manifest,
    schema: MANIFEST_SCHEMA_V2,
    formatVersion: 2,
    correlationIds,
    // v22 (D1): the manifest commits to the embedded revocation list, so
    // a stale or tampered list cannot be swapped into this export without
    // breaking the manifest signature. Absent when no list is embedded.
    ...(opts.revocationList ? { revocationListHash: revocationListDigest(opts.revocationList) } : {}),
    // RFC-063: a re-export produced by a build that carries a committed
    // Source Manifest cites it, so the upgraded package names the source
    // tree that produced it — the same citation the live export path adds.
    ...(opts.sourceManifestHash ? { sourceManifestHash: opts.sourceManifestHash } : {}),
  };
  const signedManifest = (await signPayloadForPurposeAsync(
    opts.releaseSigner,
    manifestV2Payload as unknown as { schema: string },
    opts.nowIso,
    "release",
  )) as Envelope<Record<string, unknown>>;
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
 * Default transparency log for an export (see the WP2 note at the top
 * of this module). In a key-service deployment the keystore is still
 * read for public-key material (the embedded keyset) — tree-head
 * signing goes to the key service via app.releaseSigner, whose private
 * key never enters this process.
 */
async function defaultTransparencyLog(app: AppContext): Promise<TransparencyLog> {
  // WP2 (Build 4): tree heads are signed through the app's release
  // signer (the key service in production). A dedicated checkpoint key
  // (KEY_SERVICE_CHECKPOINT_KEY_ID) is NOT used: provisioning one would
  // require key-service bootstrap changes beyond config, so purpose
  // separation for tree heads is NOT claimed — see ADR 039 and the
  // THREAT_MODEL.md note drafted with WP2. STH signatures still verify
  // with the published keys (the release signer's key is published).
  const logPath = `${app.config.dataDir}/transparency-log.json`;
  return new TransparencyLog(logPath, app.releaseSigner);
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
    releaseSigner: app.releaseSigner,
    transparencyLog: log,
    tsaClient: opts.tsaClient ?? null,
    // WP2 (Build 5): when the caller does not supply a list, resolve the
    // current one — from the key service in production (never
    // file-signed), from the file keystore outside production.
    revocationList: opts.revocationList ?? (await resolveRevocationList(app)),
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
