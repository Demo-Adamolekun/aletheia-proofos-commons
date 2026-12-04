import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hashOf } from '../src/server/proofspine/canonical.ts';
import { evaluateGate, failedChecks, GATE_CHECKS, type GateInput } from '../src/server/proofspine/gate.ts';
import type { Approval, Consent, Policy, ProtectedAction, RedactionReview, Revocation } from '../src/server/proofspine/records.ts';
import { RELEASE_POLICY } from '../src/scenario.ts';

const NOW = '2026-11-20T10:00:00.000Z';
const PROPOSER = 'user:caseworker';

interface Knobs {
  policy?: Policy;
  registeredPolicyHash?: string;
  kind?: string;
  matterStatus?: string;
  matterId?: string;
  approvers?: string[];
  staleApprovers?: string[];
  consent?: Partial<Consent> | null;
  review?: Partial<RedactionReview> | null;
  revoke?: (records: { approvals: Approval[]; consent: Consent | null; review: RedactionReview | null }) => string[];
  executionCount?: number;
}

/** A consistent gate input; each knob breaks exactly one thing. */
function input(knobs: Knobs = {}): GateInput {
  const policy = knobs.policy ?? RELEASE_POLICY;
  const action: ProtectedAction = {
    type: 'ProtectedAction',
    version: 1,
    actionId: 'act-1',
    matterId: 'M-1',
    kind: knobs.kind ?? 'release_documents',
    proposerId: PROPOSER,
    summary: 'Release the decision letter',
    recipient: 'the representative',
    documents: [{ name: 'letter.txt', commitment: hashOf('letter') }],
    adoptedFrom: null,
  };
  const actionHash = hashOf(action);
  const approval = (approverId: string, hash = actionHash): Approval => ({
    type: 'Approval', version: 1, approvalId: `apr-${approverId}-${hash.slice(7, 11)}`, actionId: 'act-1', actionHash: hash, approverId, approvedAt: NOW,
  });
  const approvals = [
    ...(knobs.approvers ?? ['user:b', 'user:c']).map((a) => approval(a)),
    ...(knobs.staleApprovers ?? []).map((a) => approval(a, hashOf('an earlier version'))),
  ];
  const consent: Consent | null = knobs.consent === null ? null : {
    type: 'Consent', version: 1, consentId: 'con-1', matterId: 'M-1', subjectId: 'person:1', purpose: 'release_documents',
    grantedAt: '2026-10-01T00:00:00.000Z', expiresAt: '2027-10-01T00:00:00.000Z', ...knobs.consent,
  };
  const review: RedactionReview | null = knobs.review === null ? null : {
    type: 'RedactionReview', version: 1, reviewId: 'rr-1', actionId: 'act-1', actionHash, reviewerId: 'user:privacy', outcome: 'approved', reviewedAt: NOW, ...knobs.review,
  };
  const revocations: Revocation[] = (knobs.revoke?.({ approvals, consent, review }) ?? []).map((targetHash, i) => ({
    type: 'Revocation', version: 1, revocationId: `rev-${i}`, targetHash: targetHash as `sha256:${string}`, reason: 'withdrawn', revokedBy: 'user:x', revokedAt: NOW,
  }));
  return {
    now: NOW,
    registeredPolicyHash: (knobs.registeredPolicyHash ?? hashOf(policy)) as `sha256:${string}`,
    policy,
    matter: { matterId: knobs.matterId ?? 'M-1', status: knobs.matterStatus ?? 'open' },
    action,
    approvals,
    consents: consent ? [consent] : [],
    redactionReviews: review ? [review] : [],
    revocations,
    executionCount: knobs.executionCount ?? 0,
  };
}

const reasons = (result: ReturnType<typeof evaluateGate>) => result.checks.filter((c) => !c.pass).map((c) => `${c.id}:${c.reason}`);

test('complete, valid inputs are PERMITted with every check passing', () => {
  const result = evaluateGate(input());
  assert.equal(result.decision, 'PERMIT');
  assert.deepEqual(result.checks.map((c) => c.id), ['inputs_well_formed', ...GATE_CHECKS]);
  assert.ok(result.checks.every((c) => c.pass && c.reason === 'ok'));
});

const retired: Policy = { ...RELEASE_POLICY, status: 'retired' };
const lenient: Policy = { ...RELEASE_POLICY, rules: [{ ...RELEASE_POLICY.rules[0]!, minApprovals: 1 }] };
const noConsentNeeded: Policy = { ...RELEASE_POLICY, rules: [{ ...RELEASE_POLICY.rules[0]!, requireConsent: false, requireRedactionReview: false }] };

const DENIALS: [string, Knobs, string[]][] = [
  ['policy edited after it was registered', { policy: lenient, registeredPolicyHash: hashOf(RELEASE_POLICY) }, ['policy_active_and_intact:policy_hash_mismatch']],
  ['policy not active', { policy: retired }, ['policy_active_and_intact:policy_not_active']],
  ['no rule permits this kind of action', { kind: 'publish_report', consent: { purpose: 'publish_report' } }, [
    'rule_permits_action_kind:no_rule_for_action_kind',
    'distinct_approvals_sufficient:no_rule_for_action_kind',
    'consent_in_order:no_rule_for_action_kind',
    'redaction_review_in_order:no_rule_for_action_kind',
  ]],
  ['matter closed', { matterStatus: 'closed' }, ['matter_open:matter_not_open']],
  ['matter does not match the action', { matterId: 'M-2' }, ['matter_open:matter_mismatch']],
  ['an approval is of an earlier version', { staleApprovers: ['user:d'] }, ['action_unchanged_since_approval:approved_version_differs']],
  ['the action has already run', { executionCount: 1 }, ['action_not_already_run:already_executed']],
  ['only one approval', { approvers: ['user:b'] }, ['distinct_approvals_sufficient:insufficient_distinct_approvals']],
  ['the same person approved twice', { approvers: ['user:b', 'user:b'] }, ['distinct_approvals_sufficient:insufficient_distinct_approvals']],
  ['the proposer approved their own action', { approvers: ['user:b', 'user:c', PROPOSER] }, ['proposer_not_approver:proposer_approved_own_action']],
  ['a revoked approval does not count', { revoke: ({ approvals }) => [hashOf(approvals[1])] }, ['distinct_approvals_sufficient:insufficient_distinct_approvals']],
  ['no consent', { consent: null }, ['consent_in_order:consent_missing']],
  ['consent for a different purpose', { consent: { purpose: 'publish_report' } }, ['consent_in_order:consent_missing']],
  ['consent withdrawn', { revoke: ({ consent }) => [hashOf(consent)] }, ['consent_in_order:consent_revoked']],
  ['consent expired', { consent: { expiresAt: '2026-11-01T00:00:00.000Z' } }, ['consent_in_order:consent_not_current']],
  ['consent not yet in force', { consent: { grantedAt: '2026-12-01T00:00:00.000Z' } }, ['consent_in_order:consent_not_current']],
  ['no redaction review', { review: null }, ['redaction_review_in_order:redaction_review_missing']],
  ['redaction review of an earlier version', { review: { actionHash: hashOf('an earlier version') } }, ['redaction_review_in_order:redaction_review_stale']],
  ['redaction review asked for changes', { review: { outcome: 'changes_required' } }, ['redaction_review_in_order:redaction_review_not_approved']],
  ['redaction review withdrawn', { revoke: ({ review }) => [hashOf(review)] }, ['redaction_review_in_order:redaction_review_missing']],
];

for (const [name, knobs, expected] of DENIALS) {
  test(`DENY, naming the failed check: ${name}`, () => {
    const result = evaluateGate(input(knobs));
    assert.equal(result.decision, 'DENY');
    assert.deepEqual(reasons(result), expected);
  });
}

test('rules that do not require consent or a redaction review say so', () => {
  const result = evaluateGate(input({ policy: noConsentNeeded, consent: null, review: null }));
  assert.equal(result.decision, 'PERMIT');
  assert.deepEqual(result.checks.filter((c) => c.reason === 'not_required').map((c) => c.id), ['consent_in_order', 'redaction_review_in_order']);
});

test('malformed inputs are a DENY: a wrong type, an unknown field, a policy that needs no approvals', () => {
  const base = input();
  const cases: unknown[] = [
    { ...base, action: { ...base.action, summary: 42 } },
    { ...base, approvals: [{ ...base.approvals[0], note: 'extra field' }] },
    { ...base, policy: { ...base.policy, rules: [{ ...base.policy.rules[0], minApprovals: 0 }] } },
    { ...base, now: 'yesterday' },
    { ...base, executionCount: -1 },
    null,
  ];
  for (const malformed of cases) {
    const result = evaluateGate(malformed as GateInput);
    assert.equal(result.decision, 'DENY');
    assert.deepEqual(result.checks, [{ id: 'inputs_well_formed', pass: false, reason: 'malformed_inputs' }]);
  }
});

test('an internal error is a DENY that names the check it happened in', () => {
  const base = input();
  let reads = 0;
  const policy = { ...base.policy };
  Object.defineProperty(policy, 'status', {
    enumerable: true,
    get: () => {
      reads += 1;
      if (reads > 1) throw new Error('database connection lost');
      return 'active';
    },
  });
  const result = evaluateGate({ ...base, policy });
  assert.equal(result.decision, 'DENY');
  assert.deepEqual(failedChecks(result), ['policy_active_and_intact']);
  assert.equal(result.checks[1]!.reason, 'internal_error');
});

test('same inputs, same decision: repeated, reordered, and without a clock or randomness', () => {
  const shuffle = <T>(items: readonly T[]) => [...items].reverse();
  const knobs: Knobs = { approvers: ['user:b', 'user:c', 'user:d'], staleApprovers: ['user:e'], revoke: ({ approvals }) => [hashOf(approvals[0])] };
  const original = input(knobs);
  const reordered = { ...original, approvals: shuffle(original.approvals), revocations: shuffle(original.revocations) };
  const now = Date.now;
  const random = Math.random;
  Date.now = () => {
    throw new Error('the gate must not read the clock');
  };
  Math.random = () => {
    throw new Error('the gate must not use randomness');
  };
  try {
    const first = evaluateGate(original);
    assert.deepEqual(evaluateGate(original), first);
    assert.deepEqual(evaluateGate(reordered), first);
    assert.deepEqual(evaluateGate(structuredClone(original)), first);
  } finally {
    Date.now = now;
    Math.random = random;
  }
});
