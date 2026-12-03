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
import { TsaClient, cmsTimestampTokenRecord, timestampWithAllTsas, type CmsTimestampToken, type TimestampToken } from "../crypto/tsa.js";
import type { Signer } from "../crypto/signer.js";
import { leafBytesForRecord, inclusionProofHex } from "./transparency-log-pg.js";
import { signCheckpointNote, DEFAULT_CHECKPOINT_ORIGIN } from "./checkpoint.js";
import { merkleRoot, toHex } from "../../../core/merkle-log.js";
import { sha256Bytes } from "./transparency-log.js";
import { listEventsAsync, SYSTEM_SCOPE, type ChainEvent } from "../events.js";
import { buildEvidencePackageAsync, type EvidencePackage } from "./export.js";
import { TransparencyLog, type SignedTreeHead } from "./transparency-log.js";
import { resolveRevocationList, revocationListDigest, type RevocationList } from "../crypto/revocation.js";
import type { SignedMigrationCheckpoint } from "./migration-checkpoint.js";
import type { SaltedCommitment } from "../crypto/commitments.js";
import type { Envelope } from "../crypto/signing.js";

/** F6 anchoring block: per-record inclusion proofs to a C2SP checkpoint. */
export interface AnchoringBlock {
  checkpointNote: string;
  checkpointTimestamps: (TimestampToken | CmsTimestampToken)[];
  recordInclusions: { recordKind: string; recordId: string; recordHash: string; leafIndex: number; inclusionProof: string[] }[];
  publishedCheckpoint: { note: string; consistencyProof: { first: number; second: number; firstRootHash: string; nodes: { start: number; size: number; hash: string }[] } } | null;
}

/** Caller-supplied log state for building the anchoring block. */
export interface CheckpointInput {
  signer: Signer;
  origin?: string;
  leaves: Uint8Array[];
  appendLeaf: (leaf: Uint8Array) => number;
  tsaClients?: TsaClient[];
  publishedCheckpoint?: AnchoringBlock["publishedCheckpoint"];
}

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
  anchoring: AnchoringBlock | null;
  /** F13: per-hash "shown as purged" markers (present only when non-empty). */
  purgedContents?: Record<string, unknown>;
}

export interface UpgradeOptions {
  /** WP2: release signer for the v2 manifest — key service in production, never a file keystore. */
  releaseSigner: AsyncSigner;
  transparencyLog?: TransparencyLog | null;
  tsaClient?: TsaClient | null;
  revocationList?: RevocationList | null;
  systemEvents?: ChainEvent[] | null;
  systemAttestations?: Record<string, Envelope<Record<string, unknown>>> | null;
  migrationCheckpoint?: SignedMigrationCheckpoint | null;
  saltedCommitments?: SaltedCommitment[];
  /** F6: build the per-record anchoring block (checkpoint + inclusions). */
  checkpoint?: CheckpointInput | null;
  /** F6: production mode — timestamps are MANDATORY; fail closed. */
  production?: boolean;
  tsaClients?: TsaClient[];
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
  const manifestTsaClients = opts.tsaClients ?? (opts.tsaClient ? [opts.tsaClient] : []);
  if (manifestTsaClients.length > 0) {
    const dual = await timestampWithAllTsas(manifestTsaClients, manifestEnvelopeHash);
    if (dual.verified && dual.tokens[0]) timestamp = dual.tokens[0];
    else timestampUnavailableReason = dual.reason;
  } else {
    timestampUnavailableReason = "NO_TSA_CONFIGURED";
  }

  // F6: production fails closed — no silent NO_TSA_CONFIGURED degradation.
  if (opts.production && !timestamp) {
    throw new Error(`production export blocked: no verified RFC 3161 timestamp for the manifest (${timestampUnavailableReason ?? "no TSA configured"}). Configure the two approved TSAs with pinned roots (ADR 041).`);
  }

  // F6: per-record inclusion proofs to a signed C2SP checkpoint.
  let anchoring: AnchoringBlock | null = null;
  if (opts.checkpoint) {
    const cp = opts.checkpoint;
    const recordArrays: [string, Record<string, unknown>[], string][] = [
      ["gate_evaluation", (pkg.records["evaluations"] ?? []) as Record<string, unknown>[], "evaluationId"],
      ["receipt", (pkg.records["exportReceipts"] ?? []) as Record<string, unknown>[], "receiptId"],
      ["replay_verification", (pkg.records["replayVerifications"] ?? []) as Record<string, unknown>[], "replayId"],
      ["ledger_record", (pkg.records["ledgerRecords"] ?? []) as Record<string, unknown>[], "ledgerRecordId"],
    ];
    const appended: AnchoringBlock["recordInclusions"] = [];
    for (const [kind, arr, idField] of recordArrays) {
      for (const env of arr) {
        const payload = (env as { payload?: Record<string, unknown> }).payload ?? {};
        const recordId = String(payload[idField] ?? "");
        const recordHash = envelopeHash(env as unknown as Envelope<unknown>);
        const leafIndex = cp.appendLeaf(leafBytesForRecord({ recordKind: kind, recordId, recordHash }));
        appended.push({ recordKind: kind, recordId, recordHash, leafIndex, inclusionProof: [] });
      }
    }
    const treeSize = cp.leaves.length;
    for (const inc of appended) inc.inclusionProof = inclusionProofHex(cp.leaves, inc.leafIndex, treeSize);
    const rootHashHex = toHex(merkleRoot(cp.leaves, sha256Bytes));
    const note = signCheckpointNote(cp.signer, { origin: cp.origin ?? DEFAULT_CHECKPOINT_ORIGIN, treeSize, rootHashHex, nowIso: opts.nowIso });
    let checkpointTimestamps: (TimestampToken | CmsTimestampToken)[] = [];
    const cpTsaClients = cp.tsaClients ?? manifestTsaClients;
    if (cpTsaClients.length > 0) {
      const dual = await timestampWithAllTsas(cpTsaClients, rootHashHex);
      if (dual.verified) checkpointTimestamps = dual.tokens;
      else if (opts.production) throw new Error(`production export blocked: checkpoint timestamp failed (${dual.reason})`);
    } else if (opts.production) {
      throw new Error("production export blocked: no TSA configured for the checkpoint timestamp");
    }
    anchoring = { checkpointNote: note, checkpointTimestamps, recordInclusions: appended, publishedCheckpoint: cp.publishedCheckpoint ?? null };
  } else if (opts.production) {
    throw new Error("production export blocked: no checkpoint input supplied — every production package must carry per-record inclusion proofs to a signed checkpoint (F6)");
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
    anchoring,
    ...(pkg.purgedContents && Object.keys(pkg.purgedContents).length > 0 ? { purgedContents: pkg.purgedContents } : {}),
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
    checkpoint?: CheckpointInput | null;
    tsaClients?: TsaClient[];
    production?: boolean;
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
    checkpoint: opts.checkpoint ?? null,
    tsaClients: opts.tsaClients,
    production: opts.production ?? process.env["NODE_ENV"] === "production",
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
