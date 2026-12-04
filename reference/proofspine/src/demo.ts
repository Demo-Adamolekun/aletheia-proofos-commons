/**
 * The "How it works" process, end to end, on synthetic data: an advisory
 * recommendation becomes a protected action, passes the release gate, runs
 * once, and is released with a signed evidence package that is then verified
 * offline. The files are written to out/ so that you can check them yourself
 * with either verifier.
 *
 *   node src/demo.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { hashOf } from './server/proofspine/canonical.ts';
import { PEOPLE, runOtherPaths, runScenario } from './scenario.ts';
import { formatReport, loadTrust, verifyFile } from '../verifiers/js/proofspine-verify.mjs';

const OUT = new URL('../out/', import.meta.url);
const pretty = (value: unknown) => Buffer.from(`${JSON.stringify(value, null, 2)}\n`, 'utf8');
const say = (line = '') => process.stdout.write(`${line}\n`);
const short = (hash: string) => `${hash.slice(0, 19)}…`;
const failing = (checks: readonly { id: string; pass: boolean; reason: string }[]) =>
  checks.filter((c) => !c.pass).map((c) => `${c.id} (${c.reason})`).join(', ');

const s = await runScenario();
const { spine, action, evaluation, evidence } = s;
const id = action.actionId;

say('ProofSpine: the "How it works" process, end to end. Every person, matter and document is fictional.');
say();
say(`1. The advisor recommends; it cannot act (${s.recommendation.advisor}, advisoryOnly: ${s.recommendation.advisoryOnly})`);
say(`   ${s.recommendation.recommendationId}: ${s.recommendation.suggestedAction.summary}`);
for (const line of s.recommendation.rationale) say(`   · ${line}`);
say();
say(`2. ${PEOPLE.caseworker} adopts it as protected action ${id}, then gathers the evidence`);
for (const doc of action.documents) say(`   document ${doc.name}, salted commitment ${short(doc.commitment)}`);
for (const consent of spine.store.consents) say(`   consent ${consent.consentId} from ${consent.subjectId} for ${consent.purpose}, until ${consent.expiresAt.slice(0, 10)}`);
for (const review of spine.store.redactionReviews) say(`   redaction review ${review.reviewId} by ${review.reviewerId}: ${review.outcome}`);
for (const approval of spine.store.approvals) {
  const withdrawn = spine.revocations.isRevoked(hashOf(approval)) ? '  (withdrawn before the decision; does not count)' : '';
  say(`   approval ${approval.approvalId} by ${approval.approverId}${withdrawn}`);
}
say();
say(`3. Release gate (${evaluation.body.decisionFunction}): ${evaluation.body.decision}`);
for (const c of evaluation.body.checks) say(`   ${c.pass ? 'pass' : 'FAIL'}  ${c.id.padEnd(33)} ${c.reason}`);
say();
say(`4. Executed once, with a single-use authorization: ${s.execution.state === 'executed' ? s.execution.outcome : s.execution.error}`);
say();
const manifest = evidence.manifest.body;
say(`5. Released, with signed evidence package ${manifest.packageId}`);
say(`   ${manifest.entries.length} entries under Merkle root ${short(manifest.merkleRoot)}, bound to revocation list #${manifest.revocationList.sequence}`);
say('   signed records: ReleaseGateEvaluation, ReplayVerification, MatterLedgerRecord, VerificationManifest, ExportReceipt');
say(`   also exported hashes-only for an auditor: ${s.hashesOnly.manifest.body.entries.length} entries, no document content`);
say();

const report = verifyFile(pretty(evidence), loadTrust(pretty(s.trust)), { revocations: pretty(s.revocationList) });
say('6. Offline verification with the JavaScript verifier (no server, no database, no private key):');
say(formatReport('out/evidence-package.json', report).replace(/^/gm, '   '));
spine.recordVerification(id, report, PEOPLE.auditor);
say();
say(`7. The matter ledger for ${id}, hash-chained from genesis:`);
say(`   ${spine.events(id).map((e) => e.to).join(' → ')}`);
say(`   head ${short(spine.store.authorizations.get(id)!.ledger.head)}`);
say();

const other = await runOtherPaths(spine);
say('8. The other ways out:');
say(`   ${other.denied}  denied    the gate names the failed check: ${failing(other.deniedEvaluation.body.checks)}`);
say(`   ${other.revoked}  revoked   its redaction review was withdrawn after authorization, before it ran`);
say(`   ${other.failed}  failed    ${other.failure.state === 'failed' ? other.failure.error : ''}`);
say();

const files: [string, unknown][] = [
  ['evidence-package.json', evidence],
  ['evidence-package.hashes-only.json', s.hashesOnly],
  ['inclusion-proof.json', spine.inclusionProof(evidence, 'supporting/approvals/apr-0002.json')],
  ['revocation-list.json', spine.currentRevocationList()],
  ['trust.json', s.trust],
];
mkdirSync(OUT, { recursive: true });
for (const [name, value] of files) writeFileSync(new URL(name, OUT), pretty(value));
say(`Wrote ${files.map(([name]) => `out/${name}`).join(', ')}.`);
say();
say('Verify them yourself, from this directory, with either verifier:');
say('  node verifiers/js/proofspine-verify.mjs out/evidence-package.json --trust out/trust.json --revocations out/revocation-list.json');
say('  python3 verifiers/python/proofspine_verify.py out/evidence-package.json --trust out/trust.json --revocations out/revocation-list.json');
say('Add out/evidence-package.hashes-only.json (a gap: documents withheld; add --fail-closed to fail it) or out/inclusion-proof.json.');
say('Then try the tamper lab: node src/lab.ts');
