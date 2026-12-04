/**
 * The signed evidence package — bound to the signed revocation list.
 *
 *   {
 *     "format": "proofspine-evidence/1",
 *     "manifest":       signed VerificationManifest  (entries + Merkle root + revocation-list binding)
 *     "receipt":        signed ExportReceipt         (binds the manifest, root and revocation list)
 *     "revocationList": signed RevocationList        (current at export)
 *     "entries": {
 *       "records/release-gate-evaluation.json":  signed ReleaseGateEvaluation
 *       "records/replay-verification.json":      signed ReplayVerification
 *       "records/matter-ledger-record.json":     signed MatterLedgerRecord
 *       "ledger/0001.json" …                     hash-chained matter events
 *       "supporting/…"                           policy, action, approvals, consents, reviews, revocations
 *       "documents/…"                            disclosed documents (absent in a hashes-only export)
 *     }
 *   }
 *
 * A withheld document is still bound: the action carries its salted
 * commitment, which is the hash of the full Document record.
 */
import { hashOf, type Hash } from './canonical.ts';
import type { KeyService } from './keys.ts';
import type { MatterEvent } from './ledger.ts';
import { auditPath, leafHash, merkleRoot } from './merkle.ts';
import {
  signRecord,
  type DocumentRecord,
  type ExportReceipt,
  type MatterLedgerRecord,
  type ReleaseGateEvaluation,
  type ReplayVerification,
  type RevocationList,
  type SignedRecord,
  type VerificationManifest,
} from './records.ts';

export const PACKAGE_FORMAT = 'proofspine-evidence/1';
export const INCLUSION_FORMAT = 'proofspine-inclusion/1';

export const PATHS = {
  gateEvaluation: 'records/release-gate-evaluation.json',
  replayVerification: 'records/replay-verification.json',
  matterLedgerRecord: 'records/matter-ledger-record.json',
} as const;

export interface EvidencePackage {
  readonly format: typeof PACKAGE_FORMAT;
  readonly manifest: SignedRecord<VerificationManifest>;
  readonly receipt: SignedRecord<ExportReceipt>;
  readonly revocationList: SignedRecord<RevocationList>;
  readonly entries: { readonly [path: string]: unknown };
}

export interface InclusionProof {
  readonly format: typeof INCLUSION_FORMAT;
  readonly receipt: SignedRecord<ExportReceipt>;
  readonly path: string;
  readonly record: unknown;
  readonly leafIndex: number;
  readonly auditPath: readonly Hash[];
}

export interface SupportingEntry {
  readonly path: string;
  readonly record: unknown;
}

export interface PackageContents {
  readonly packageId: string;
  readonly matterId: string;
  readonly actionId: string;
  readonly createdAt: string;
  readonly exportedBy: string;
  readonly recipient: string;
  readonly disclosure: 'full' | 'hashes-only';
  readonly gateEvaluation: SignedRecord<ReleaseGateEvaluation>;
  readonly replayVerification: SignedRecord<ReplayVerification>;
  readonly matterLedgerRecord: SignedRecord<MatterLedgerRecord>;
  readonly events: readonly MatterEvent[];
  readonly supporting: readonly SupportingEntry[];
  readonly documents: readonly DocumentRecord[];
  readonly revocationList: SignedRecord<RevocationList>;
}

export function buildEvidencePackage(keys: KeyService, c: PackageContents): EvidencePackage {
  const entries: Record<string, unknown> = {};
  const put = (path: string, value: unknown) => {
    if (Object.hasOwn(entries, path)) throw new Error(`duplicate package path ${path}`);
    entries[path] = value;
  };
  put(PATHS.gateEvaluation, c.gateEvaluation);
  put(PATHS.replayVerification, c.replayVerification);
  put(PATHS.matterLedgerRecord, c.matterLedgerRecord);
  for (const event of c.events) put(`ledger/${String(event.seq).padStart(4, '0')}.json`, event);
  for (const { path, record } of c.supporting) put(path, record);
  if (c.disclosure === 'full') for (const document of c.documents) put(`documents/${document.name}.json`, document);

  const manifestEntries = Object.keys(entries)
    .sort()
    .map((path) => ({ path, hash: hashOf(entries[path]) }));
  const root = merkleRoot(manifestEntries);
  const revocationListHash = hashOf(c.revocationList);

  const manifest = signRecord(keys, 'records', {
    type: 'VerificationManifest',
    version: 1,
    packageId: c.packageId,
    matterId: c.matterId,
    actionId: c.actionId,
    createdAt: c.createdAt,
    disclosure: c.disclosure,
    revocationList: { hash: revocationListHash, sequence: c.revocationList.body.sequence },
    entries: manifestEntries,
    merkleRoot: root,
  } satisfies VerificationManifest);

  const receipt = signRecord(keys, 'records', {
    type: 'ExportReceipt',
    version: 1,
    packageId: c.packageId,
    manifest: hashOf(manifest),
    merkleRoot: root,
    entryCount: manifestEntries.length,
    revocationList: revocationListHash,
    exportedBy: c.exportedBy,
    recipient: c.recipient,
    exportedAt: c.createdAt,
  } satisfies ExportReceipt);

  return { format: PACKAGE_FORMAT, manifest, receipt, revocationList: c.revocationList, entries };
}

/** A short proof that one record belongs to a package, checkable against the signed receipt alone. */
export function inclusionProof(pkg: EvidencePackage, path: string): InclusionProof {
  const entries = pkg.manifest.body.entries;
  const leafIndex = entries.findIndex((e) => e.path === path);
  if (leafIndex < 0) throw new Error(`${path} is not in the package`);
  return {
    format: INCLUSION_FORMAT,
    receipt: pkg.receipt,
    path,
    record: pkg.entries[path],
    leafIndex,
    auditPath: auditPath(leafIndex, entries.map(leafHash)).map((h): Hash => `sha256:${h.toString('hex')}`),
  };
}
