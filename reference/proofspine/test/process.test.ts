/**
 * The whole diagram, end to end: the service, the evidence package, and the
 * JavaScript verifier checking it offline.
 */
import assert from 'node:assert/strict';
import { createPublicKey, verify } from 'node:crypto';
import { test } from 'node:test';
import { canonicalize, hashOf } from '../src/server/proofspine/canonical.ts';
import { PATHS } from '../src/server/proofspine/evidence.ts';
import { Executor } from '../src/server/proofspine/executor.ts';
import { documentRecord, signRecord, type SignedRecord } from '../src/server/proofspine/records.ts';
import { deliveryExecutor, newSpine, PEOPLE, runOtherPaths, runScenario } from '../src/scenario.ts';
import { TAMPERS } from '../src/tampers.ts';
import { loadTrust, verifyFile } from '../verifiers/js/proofspine-verify.mjs';
import { bytes, failed } from './helpers.ts';

function check(pkg: unknown, trust: unknown, options: { revocations?: unknown; failClosed?: boolean } = {}) {
  return verifyFile(bytes(pkg), loadTrust(bytes(trust)), {
    revocations: options.revocations === undefined ? null : bytes(options.revocations),
    failClosed: options.failClosed ?? false,
  });
}

const gaps = (report: { checks: readonly { id: string; status: string }[] }) => report.checks.filter((c) => c.status === 'gap').map((c) => c.id);
const reasons = (body: { checks: readonly { id: string; pass: boolean; reason: string }[] }) =>
  body.checks.filter((c) => !c.pass).map((c) => `${c.id}:${c.reason}`);

/** A fresh action with consent, a redaction review and two approvals, waiting in evaluation_pending. */
function preparedAction() {
  const spine = newSpine();
  const matter = spine.openMatter('M-T-0001', 'a test matter (fictional)');
  spine.recordConsent({
    matterId: matter.matterId,
    subjectId: 'person:test',
    purpose: 'release_documents',
    grantedAt: '2026-10-01T00:00:00.000Z',
    expiresAt: '2027-10-01T00:00:00.000Z',
  });
  const action = spine.proposeAction(
    { matterId: matter.matterId, kind: 'release_documents', summary: 'Release the decision letter', recipient: 'the applicant (fictional)' },
    PEOPLE.caseworker,
    [{ name: 'letter.txt', content: 'Decision (fictional): approved.\n' }],
  );
  const id = action.actionId;
  spine.submitForEvidence(id, PEOPLE.caseworker);
  spine.recordRedactionReview(id, PEOPLE.privacyOfficer, 'approved');
  spine.requestEvaluation(id, PEOPLE.caseworker);
  const approvals = [spine.approve(id, PEOPLE.reviewerB), spine.approve(id, PEOPLE.reviewerC)];
  return { spine, id, action, approvals };
}

test('the happy path walks the diagram, from a recommendation to a verified release', async () => {
  const s = await runScenario();
  const id = s.action.actionId;
  assert.equal(s.recommendation.advisoryOnly, true);
  assert.equal(s.action.adoptedFrom?.recommendationId, s.recommendation.recommendationId);
  assert.equal(s.evaluation.body.decision, 'PERMIT');
  assert.equal(s.execution.state, 'executed');
  assert.deepEqual(
    s.spine.events(id).map((e) => e.to),
    ['draft', 'evidence_pending', 'evaluation_pending', 'authorized', 'executing', 'executed', 'released'],
  );

  const report = check(s.evidence, s.trust, { revocations: s.revocationList });
  assert.equal(report.status, 'pass', JSON.stringify(report.checks.filter((c) => c.status !== 'pass')));
  assert.equal(report.checks.length, 21);

  s.spine.recordVerification(id, report, PEOPLE.auditor);
  assert.equal(s.spine.state(id), 'verified');
  assert.deepEqual(s.spine.events(id).at(-1)!.refs, [hashOf(s.evidence.manifest)]);
});

test('only a passing report about a package released for this action marks it verified', async () => {
  const s = await runScenario();
  const id = s.action.actionId;
  const gapped = check(s.hashesOnly, s.trust, { revocations: s.revocationList });
  assert.equal(gapped.status, 'gaps');
  assert.throws(() => s.spine.recordVerification(id, gapped, PEOPLE.auditor), /did not pass/);
  const tampered = check(TAMPERS[0]!.apply(s.evidence), s.trust, { revocations: s.revocationList });
  assert.equal(tampered.status, 'fail');
  assert.throws(() => s.spine.recordVerification(id, tampered, PEOPLE.auditor), /did not pass/);
  const elsewhere = { status: 'pass' as const, subject: { manifestHash: hashOf('some other package') } };
  assert.throws(() => s.spine.recordVerification(id, elsewhere, PEOPLE.auditor), /not about a package released for this action/);
  assert.equal(s.spine.state(id), 'released');
});

test('the other ways out end in denied, revoked and failed, and go no further', async () => {
  const spine = newSpine();
  const other = await runOtherPaths(spine);
  assert.equal(spine.state(other.denied), 'denied');
  assert.deepEqual(reasons(other.deniedEvaluation.body), ['proposer_not_approver:proposer_approved_own_action']);
  assert.equal(spine.state(other.revoked), 'revoked');
  assert.equal(spine.events(other.revoked).at(-1)!.actorId, 'system:revocation');
  assert.equal(spine.state(other.failed), 'failed');
  assert.deepEqual(other.failure, { state: 'failed', error: 'secure portal unavailable' });

  await assert.rejects(spine.execute(other.denied, deliveryExecutor(), PEOPLE.caseworker), /is denied; this step needs authorized/);
  await assert.rejects(spine.execute(other.revoked, deliveryExecutor(), PEOPLE.caseworker), /is revoked; this step needs authorized/);
  assert.throws(() => spine.release(other.failed, { by: PEOPLE.caseworker, recipient: 'x' }), /is failed; this step needs executed/);
});

test('an authorized action runs exactly once, even when two runs race', async () => {
  const { spine, id } = preparedAction();
  spine.evaluate(id);
  let runs = 0;
  const executor = new Executor().handle('release_documents', () => {
    runs += 1;
    return { outcome: 'delivered' };
  });
  const results = await Promise.allSettled([spine.execute(id, executor, PEOPLE.caseworker), spine.execute(id, executor, PEOPLE.caseworker)]);
  assert.deepEqual(results.map((r) => r.status), ['fulfilled', 'rejected']);
  assert.equal(runs, 1);
  await assert.rejects(spine.execute(id, executor, PEOPLE.caseworker), /is executed; this step needs authorized/);
  assert.equal(spine.events(id).filter((e) => e.to === 'executing').length, 1);
});

test('an edit made directly in the database after approval is denied by the gate', () => {
  const { spine, id, action } = preparedAction();
  spine.store.actions.set(id, { ...action, recipient: 'someone else entirely' });
  const evaluation = spine.evaluate(id);
  assert.equal(evaluation.body.decision, 'DENY');
  // Nobody approved or reviewed the version now in the database.
  assert.deepEqual(reasons(evaluation.body), [
    'action_unchanged_since_approval:approved_version_differs',
    'distinct_approvals_sufficient:insufficient_distinct_approvals',
    'redaction_review_in_order:redaction_review_stale',
  ]);
  assert.equal(spine.state(id), 'denied');
});

test('an edit made directly in the database after authorization is refused by the executor', async () => {
  const { spine, id, action } = preparedAction();
  spine.evaluate(id);
  assert.equal(spine.state(id), 'authorized');
  spine.store.actions.set(id, { ...action, recipient: 'someone else entirely' });
  let ran = false;
  const executor = new Executor().handle('release_documents', () => {
    ran = true;
    return { outcome: 'delivered' };
  });
  const result = await spine.execute(id, executor, PEOPLE.caseworker);
  assert.equal(result.state, 'failed');
  assert.match(result.state === 'failed' ? result.error : '', /execution refused/);
  assert.equal(ran, false);
  assert.equal(spine.state(id), 'failed');
});

test('withdrawing a record the decision relied on revokes the authorization, or blocks the release', async () => {
  const before = preparedAction();
  before.spine.evaluate(before.id);
  before.spine.revoke(hashOf(before.approvals[0]), 'approval withdrawn', PEOPLE.reviewerB);
  assert.equal(before.spine.state(before.id), 'revoked');

  const after = preparedAction();
  after.spine.evaluate(after.id);
  await after.spine.execute(after.id, deliveryExecutor(), PEOPLE.caseworker);
  after.spine.revoke(hashOf(after.approvals[0]), 'approval withdrawn after delivery', PEOPLE.reviewerB);
  assert.throws(() => after.spine.release(after.id, { by: PEOPLE.caseworker, recipient: 'x' }), /revoked after the decision/);
  assert.equal(after.spine.state(after.id), 'executed');
});

test('an authorization can be revoked while pending or once granted', async () => {
  const pending = preparedAction();
  pending.spine.revokeAuthorization(pending.id, 'the matter was withdrawn', PEOPLE.reviewerB);
  assert.equal(pending.spine.state(pending.id), 'revoked');

  const granted = preparedAction();
  granted.spine.evaluate(granted.id);
  const revocation = granted.spine.revokeAuthorization(granted.id, 'the matter was withdrawn', PEOPLE.reviewerB);
  assert.equal(revocation.targetHash, hashOf(granted.spine.store.evaluations.get(granted.id)));
  assert.equal(granted.spine.state(granted.id), 'revoked');
  await assert.rejects(granted.spine.execute(granted.id, deliveryExecutor(), PEOPLE.caseworker), /is revoked; this step needs authorized/);
});

test('the package carries the five signed Proof Spine records, each signed by the records key', async () => {
  const s = await runScenario();
  const recordsKey = s.trust.keys.find((k) => k.purposes.includes('records'))!;
  const publicKey = createPublicKey({
    key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(recordsKey.publicKey, 'hex').toString('base64url') },
    format: 'jwk',
  });
  const signed = {
    ReleaseGateEvaluation: s.evidence.entries[PATHS.gateEvaluation],
    ExportReceipt: s.evidence.receipt,
    ReplayVerification: s.evidence.entries[PATHS.replayVerification],
    MatterLedgerRecord: s.evidence.entries[PATHS.matterLedgerRecord],
    VerificationManifest: s.evidence.manifest,
  } as Record<string, SignedRecord<{ type: string }>>;
  for (const [type, envelope] of Object.entries(signed)) {
    assert.equal(envelope.body.type, type);
    assert.equal(envelope.signature.keyId, recordsKey.keyId);
    const signature = Buffer.from(envelope.signature.value, 'hex');
    assert.ok(verify(null, Buffer.from(canonicalize(envelope.body), 'utf8'), publicKey, signature), `${type} signature`);
  }
  // Supporting records are canonical JSON, bound by hash in the signed manifest.
  const paths = Object.keys(s.evidence.entries);
  for (const path of ['supporting/policy.json', 'supporting/action.json', 'supporting/approvals/apr-0001.json', 'supporting/revocations/rev-0001.json']) {
    assert.ok(paths.includes(path), path);
    const entry = s.evidence.manifest.body.entries.find((e) => e.path === path);
    assert.equal(entry?.hash, hashOf(s.evidence.entries[path]));
  }
  // The matter ledger in the package is the service's ledger, event for event.
  const ledger = paths.filter((p) => p.startsWith('ledger/')).sort().map((p) => s.evidence.entries[p]);
  assert.deepEqual(ledger, s.spine.events(s.action.actionId));
});

test('every tampering in the lab is caught by the checks that should catch it', async () => {
  const s = await runScenario();
  assert.equal(check(s.evidence, s.trust, { revocations: s.revocationList }).status, 'pass');
  for (const tamper of TAMPERS) {
    const report = check(tamper.apply(s.evidence), s.trust, { revocations: s.revocationList });
    assert.equal(report.status, 'fail', tamper.name);
    for (const id of tamper.mustFail) assert.ok(failed(report).includes(id), `${tamper.name}: ${id} passed (failed: ${failed(report).join(', ')})`);
  }
});

test('revoking the records key invalidates everything it signed', async () => {
  const s = await runScenario();
  s.spine.revokeKey('records', 'the records key was exposed');
  const newer = s.spine.currentRevocationList();
  assert.equal(newer.body.sequence, s.revocationList.body.sequence + 1);
  const report = check(s.evidence, s.trust, { revocations: newer });
  assert.equal(report.status, 'fail');
  assert.deepEqual(failed(report), [
    'manifest.signature',
    'receipt.signature',
    'record.release_gate_evaluation.signature',
    'record.replay_verification.signature',
    'record.matter_ledger_record.signature',
  ]);
  assert.throws(() => s.spine.export(s.action.actionId, { by: PEOPLE.auditor, recipient: 'x' }), /records signing key has been revoked/);
});

test('a stale revocation list, or one signed with the wrong key, is not accepted', async () => {
  const s = await runScenario();
  const older = newSpine(s.keys).currentRevocationList();
  assert.equal(older.body.sequence, 0);
  assert.deepEqual(failed(check(s.evidence, s.trust, { revocations: older })), ['revocation_list.current']);

  const wrongPurpose = signRecord(s.keys, 'records', s.revocationList.body);
  assert.deepEqual(failed(check(s.evidence, s.trust, { revocations: wrongPurpose })), ['revocation_list.current']);
});

test('a hashes-only export withholds the documents, which is a gap, or a failure when fail-closed', async () => {
  const s = await runScenario();
  assert.equal(s.hashesOnly.manifest.body.disclosure, 'hashes-only');
  assert.deepEqual(Object.keys(s.hashesOnly.entries).filter((p) => p.startsWith('documents/')), []);
  const open = check(s.hashesOnly, s.trust, { revocations: s.revocationList });
  assert.equal(open.status, 'gaps');
  assert.deepEqual(gaps(open), ['documents.commitments']);
  const closed = check(s.hashesOnly, s.trust, { revocations: s.revocationList, failClosed: true });
  assert.equal(closed.status, 'fail');
  assert.deepEqual(failed(closed), ['documents.commitments']);

  const unchecked = check(s.evidence, s.trust);
  assert.equal(unchecked.status, 'gaps');
  assert.deepEqual(gaps(unchecked), ['revocation_list.current']);
});

test('a withheld document is bound by a salted commitment, which guessing its content does not reproduce', async () => {
  const s = await runScenario();
  const letter = s.spine.store.documents.get(s.action.actionId)!.find((d) => d.name === 'decision-letter.txt')!;
  const commitment = s.action.documents.find((d) => d.name === 'decision-letter.txt')!.commitment;
  assert.equal(commitment, hashOf(letter));
  assert.notEqual(hashOf(documentRecord(letter.name, letter.content, 'ab'.repeat(32))), commitment);
  assert.throws(() => documentRecord('x.txt', 'content', 'too short'));
});

test('an inclusion proof shows one record is in a package, from the signed receipt alone', async () => {
  const s = await runScenario();
  const options = { revocations: s.revocationList };
  const proof = s.spine.inclusionProof(s.evidence, 'supporting/approvals/apr-0002.json');
  assert.equal(check(proof, s.trust, options).status, 'pass');
  assert.deepEqual(failed(check({ ...proof, record: { ...(proof.record as object), approverId: PEOPLE.reviewerA } }, s.trust, options)), ['proof.inclusion']);
  assert.deepEqual(failed(check({ ...proof, path: 'supporting/approvals/apr-0003.json' }, s.trust, options)), ['proof.inclusion']);
  assert.deepEqual(failed(check({ ...proof, leafIndex: proof.leafIndex + 1 }, s.trust, options)), ['proof.inclusion']);
  // The approval that was withdrawn is in the package, and the proof says it was revoked.
  const withdrawn = s.spine.inclusionProof(s.evidence, 'supporting/approvals/apr-0001.json');
  assert.deepEqual(failed(check(withdrawn, s.trust, options)), ['revocation.records']);
});

test('the same inputs produce byte-identical evidence', async () => {
  const [a, b] = [await runScenario(), await runScenario()];
  assert.equal(JSON.stringify(a.evidence), JSON.stringify(b.evidence));
  assert.equal(JSON.stringify(a.hashesOnly), JSON.stringify(b.hashesOnly));
  assert.deepEqual(a.trust, b.trust);
});
