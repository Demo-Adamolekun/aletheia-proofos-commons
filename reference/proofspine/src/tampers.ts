/**
 * The verification lab's tampering cases: one changed character, a swapped
 * signature, a removed event, an added revocation entry. Each returns a
 * tampered copy of an evidence package and the checks that must name it.
 */
import { PATHS, type EvidencePackage } from './server/proofspine/evidence.ts';

export interface Tamper {
  readonly name: string;
  readonly apply: (pkg: EvidencePackage) => unknown;
  /** Checks that must fail (others may fail too). */
  readonly mustFail: readonly string[];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const copy = (pkg: EvidencePackage): any => JSON.parse(JSON.stringify(pkg));

export const TAMPERS: readonly Tamper[] = [
  {
    name: 'one changed character in the released letter',
    apply: (pkg) => {
      const t = copy(pkg);
      const letter = t.entries['documents/decision-letter.txt.json'];
      letter.content = letter.content.replace('reinstated', 'reinstatod');
      return t;
    },
    mustFail: ['manifest.entries', 'documents.commitments'],
  },
  {
    name: 'a swapped signature',
    apply: (pkg) => {
      const t = copy(pkg);
      const gate = t.entries[PATHS.gateEvaluation];
      const replay = t.entries[PATHS.replayVerification];
      [gate.signature, replay.signature] = [replay.signature, gate.signature];
      return t;
    },
    mustFail: ['record.release_gate_evaluation.signature', 'record.replay_verification.signature'],
  },
  {
    name: 'a removed event',
    apply: (pkg) => {
      const t = copy(pkg);
      delete t.entries['ledger/0004.json'];
      return t;
    },
    mustFail: ['manifest.entries', 'ledger.chain'],
  },
  {
    name: 'an added revocation entry',
    apply: (pkg) => {
      const t = copy(pkg);
      const approval = t.manifest.body.entries.find((e: { path: string }) => e.path === 'supporting/approvals/apr-0002.json');
      t.revocationList.body.revokedRecords.push({ hash: approval.hash, revokedAt: '2026-11-30T12:00:00.000Z', reason: 'inserted after export' });
      return t;
    },
    mustFail: ['revocation_list.signature', 'manifest.revocation_binding', 'receipt.binding'],
  },
];
