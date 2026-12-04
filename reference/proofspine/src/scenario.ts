/**
 * A synthetic scenario that walks every box and arrow of the diagram.
 * Every person, matter, policy and document in it is invented.
 * Shared by the demo, the tamper lab and the tests.
 */
import { createHash } from 'node:crypto';
import { TemplateAdvisor } from './server/advisory/template-advisor.ts';
import { hashOf } from './server/proofspine/canonical.ts';
import { Executor } from './server/proofspine/executor.ts';
import { createDevKeyService, type KeyService } from './server/proofspine/keys.ts';
import { ProofSpine, type DraftDocument } from './server/proofspine/proofspine.ts';
import type { Policy } from './server/proofspine/records.ts';

export const RELEASE_POLICY: Policy = Object.freeze({
  type: 'Policy',
  version: 1,
  policyId: 'clinic-release-policy',
  revision: 3,
  status: 'active',
  rules: [{ actionKind: 'release_documents', minApprovals: 2, requireConsent: true, requireRedactionReview: true }],
});

export const PEOPLE = {
  caseworker: 'user:caseworker.morgan',
  reviewerA: 'user:reviewer.ito',
  reviewerB: 'user:reviewer.okafor',
  reviewerC: 'user:reviewer.patel',
  privacyOfficer: 'user:privacy-officer.chen',
  auditor: 'user:auditor.lee',
} as const;

const DOCUMENTS: readonly DraftDocument[] = [
  {
    name: 'decision-letter.txt',
    content:
      'Notice of decision (fictional)\nMatter M-2026-0042, benefits review\nApplicant: J. Doe (fictional)\n' +
      'Outcome: the original determination is revised and benefits are reinstated from 1 October 2026.\n' +
      'Case reference: [REDACTED]\n',
  },
  {
    name: 'evidence-summary.txt',
    content:
      'Evidence summary (fictional)\n1. Income statement, September 2026: reviewed.\n2. Housing cost declaration: reviewed.\n' +
      '3. Medical letter: summarized only, not released. [REDACTED]\n',
  },
];

/** A clock that moves one minute per reading, so every run produces identical records. */
export function stepClock(start = '2026-11-02T09:00:00.000Z', stepMs = 60_000): () => string {
  let t = Date.parse(start) - stepMs;
  return () => new Date((t += stepMs)).toISOString();
}

const demoSeed = (purpose: string) => createHash('sha256').update(`proofspine demo key, not for production: ${purpose}`).digest();

/** Fixed demo keys (dev key service). Never use these for anything real. */
export function demoKeys(): KeyService {
  return createDevKeyService({ seeds: { records: demoSeed('records'), revocations: demoSeed('revocations') } });
}

const demoSalt = (name: string) => createHash('sha256').update(`proofspine demo salt: ${name}`).digest('hex');

export function deliveryExecutor(): Executor {
  return new Executor().handle('release_documents', (action) => ({
    outcome: `delivered ${action.documents.length} documents to ${action.recipient} over the secure portal`,
  }));
}

export function newSpine(keys: KeyService = demoKeys()): ProofSpine {
  return new ProofSpine({ keys, clock: stepClock(), policy: RELEASE_POLICY, salt: demoSalt });
}

/** The happy path: advisor → protected action → … → released, plus a hashes-only export. */
export async function runScenario(keys: KeyService = demoKeys()) {
  const spine = newSpine(keys);
  const matter = spine.openMatter('M-2026-0042', 'the benefits review of J. Doe (fictional)');

  // Advisor (template or AI) recommends only (advisoryOnly)
  const [recommendation] = new TemplateAdvisor().recommend({
    matterId: matter.matterId,
    title: matter.title,
    kind: 'benefits_review',
    recipient: 'the representative of record (fictional)',
    documents: DOCUMENTS.map((d) => d.name),
    consentOnFile: true,
  });
  if (recommendation === undefined) throw new Error('the template advisor had no recommendation');

  // A person adopts it → Protected action → draft
  const action = spine.adoptRecommendation(recommendation, PEOPLE.caseworker, DOCUMENTS);
  const id = action.actionId;

  // draft → evidence_pending: consent and redaction review are gathered
  spine.submitForEvidence(id, PEOPLE.caseworker);
  spine.recordConsent({
    matterId: matter.matterId,
    subjectId: 'person:j-doe',
    purpose: 'release_documents',
    grantedAt: '2026-10-15T00:00:00.000Z',
    expiresAt: '2027-10-15T00:00:00.000Z',
  });
  spine.recordRedactionReview(id, PEOPLE.privacyOfficer, 'approved');

  // evidence_pending → evaluation_pending: reviewers approve the exact version
  spine.requestEvaluation(id, PEOPLE.caseworker);
  const mistaken = spine.approve(id, PEOPLE.reviewerA);
  spine.revoke(hashOf(mistaken), 'approval entered against the wrong matter', PEOPLE.reviewerA);
  spine.approve(id, PEOPLE.reviewerB);
  spine.approve(id, PEOPLE.reviewerC);

  // Release gate → PERMIT → authorized → executing → executed → released
  const evaluation = spine.evaluate(id);
  const execution = await spine.execute(id, deliveryExecutor(), PEOPLE.caseworker);
  const evidence = spine.release(id, { by: PEOPLE.caseworker, recipient: action.recipient });
  const hashesOnly = spine.export(id, { by: PEOPLE.auditor, recipient: 'an oversight auditor (fictional)', disclosure: 'hashes-only' });

  return {
    keys,
    spine,
    recommendation,
    action,
    evaluation,
    execution,
    evidence,
    hashesOnly,
    revocationList: spine.currentRevocationList(),
    trust: spine.trustFile(),
  };
}

/** The other ways out of evaluation: denied, revoked and failed. */
export async function runOtherPaths(spine: ProofSpine) {
  const matter = spine.openMatter('M-2026-0057', 'the licensing decision for Harbor Street Bakery (fictional)');
  spine.recordConsent({
    matterId: matter.matterId,
    subjectId: 'org:harbor-street-bakery',
    purpose: 'release_documents',
    grantedAt: '2026-10-20T00:00:00.000Z',
    expiresAt: '2027-10-20T00:00:00.000Z',
  });
  const prepare = (summary: string) => {
    const action = spine.proposeAction(
      { matterId: matter.matterId, kind: 'release_documents', summary, recipient: 'the applicant (fictional)' },
      PEOPLE.caseworker,
      [{ name: 'licence-decision.txt', content: 'Licence decision (fictional): approved with conditions.\n' }],
    );
    spine.submitForEvidence(action.actionId, PEOPLE.caseworker);
    const review = spine.recordRedactionReview(action.actionId, PEOPLE.privacyOfficer, 'approved');
    spine.requestEvaluation(action.actionId, PEOPLE.caseworker);
    return { actionId: action.actionId, review };
  };

  // DENY: the proposer approves their own action
  const denied = prepare('Release the licensing decision');
  spine.approve(denied.actionId, PEOPLE.caseworker);
  spine.approve(denied.actionId, PEOPLE.reviewerB);
  spine.approve(denied.actionId, PEOPLE.reviewerC);
  const deniedEvaluation = spine.evaluate(denied.actionId);

  // authorized → revoked: the redaction review is withdrawn before execution
  const revoked = prepare('Release the licensing decision (second attempt)');
  spine.approve(revoked.actionId, PEOPLE.reviewerB);
  spine.approve(revoked.actionId, PEOPLE.reviewerC);
  spine.evaluate(revoked.actionId);
  spine.revoke(hashOf(revoked.review), 'an unredacted licence number was found', PEOPLE.privacyOfficer);

  // executing → failed: the delivery channel is down
  const failed = prepare('Release the licensing decision (third attempt)');
  spine.approve(failed.actionId, PEOPLE.reviewerB);
  spine.approve(failed.actionId, PEOPLE.reviewerC);
  spine.evaluate(failed.actionId);
  const outage = new Executor().handle('release_documents', () => {
    throw new Error('secure portal unavailable');
  });
  const failure = await spine.execute(failed.actionId, outage, PEOPLE.caseworker);

  return { denied: denied.actionId, deniedEvaluation, revoked: revoked.actionId, failed: failed.actionId, failure };
}
