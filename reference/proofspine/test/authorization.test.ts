import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AUTHORIZED_STATES,
  Authorization,
  EXECUTION_STATES,
  IllegalTransitionError,
  STATES,
  TERMINAL_STATES,
  TRANSITIONS,
  consumeGrant,
  type AuthorizationState,
  type ExecutionGrant,
} from '../src/server/proofspine/authorization.ts';
import { hashOf } from '../src/server/proofspine/canonical.ts';
import { GENESIS } from '../src/server/proofspine/ledger.ts';
import { stepClock } from '../src/scenario.ts';

const edges = () => STATES.flatMap((from) => TRANSITIONS[from].map((to) => `${from} → ${to}`)).sort();
const clock = stepClock();
const by = (actorId: string, extra: object = {}) => ({ actorId, at: clock(), ...extra });
const fakeHash = (label: string) => hashOf(label);

test('there are exactly the eleven states of the diagram', () => {
  assert.equal(STATES.length, 11);
  assert.deepEqual([...STATES].sort(), [
    'authorized', 'denied', 'draft', 'evaluation_pending', 'evidence_pending', 'executed',
    'executing', 'failed', 'released', 'revoked', 'verified',
  ]);
});

test('the edges are exactly the arrows of the diagram', () => {
  assert.deepEqual(edges(), [
    'authorized → executing',
    'authorized → revoked',
    'draft → evidence_pending',
    'evaluation_pending → authorized',
    'evaluation_pending → denied',
    'evaluation_pending → revoked',
    'evidence_pending → evaluation_pending',
    'executed → released',
    'executing → executed',
    'executing → failed',
    'released → verified',
  ]);
});

test('denied, failed, revoked and verified are terminal, and nothing else is', () => {
  assert.deepEqual([...TERMINAL_STATES].sort(), ['denied', 'failed', 'revoked', 'verified']);
  for (const state of STATES) assert.equal(TRANSITIONS[state].length === 0, TERMINAL_STATES.has(state), state);
});

test('no edge leads from an unauthorized state to executing or beyond', () => {
  for (const from of STATES) {
    for (const to of TRANSITIONS[from]) {
      if (EXECUTION_STATES.has(to)) assert.ok(AUTHORIZED_STATES.has(from), `${from} → ${to} enters execution without authorization`);
      if (AUTHORIZED_STATES.has(to) && !AUTHORIZED_STATES.has(from)) {
        assert.equal(`${from} → ${to}`, 'evaluation_pending → authorized', 'the gate is the only way into the authorized region');
      }
    }
  }
});

test('every state is reachable from draft', () => {
  const seen = new Set<AuthorizationState>(['draft']);
  const queue: AuthorizationState[] = ['draft'];
  while (queue.length > 0) for (const next of TRANSITIONS[queue.shift()!]) if (!seen.has(next)) (seen.add(next), queue.push(next));
  assert.equal(seen.size, STATES.length);
});

test('illegal transitions are refused and terminal states stay terminal', () => {
  const auth = new Authorization('M-1', 'act-1', by('user:a'));
  for (const to of ['executing', 'authorized', 'released', 'verified'] as const) {
    assert.throws(() => auth.transition(to, by('user:a')), IllegalTransitionError);
  }
  auth.transition('evidence_pending', by('user:a'));
  auth.transition('evaluation_pending', by('user:a'));
  auth.transition('denied', by('system:release-gate', { gateDecision: 'DENY' }));
  assert.equal(auth.isTerminal, true);
  for (const to of STATES) assert.throws(() => auth.transition(to, by('user:a')), /denied is terminal/);
});

test('only a PERMIT from the gate authorizes, and only a DENY denies', () => {
  const auth = new Authorization('M-1', 'act-2', by('user:a'));
  auth.transition('evidence_pending', by('user:a'));
  auth.transition('evaluation_pending', by('user:a'));
  assert.throws(() => auth.transition('authorized', by('user:a')), /only a PERMIT/);
  assert.throws(() => auth.transition('authorized', by('user:a', { gateDecision: 'DENY' })), /only a PERMIT/);
  assert.throws(() => auth.transition('denied', by('user:a', { gateDecision: 'PERMIT' })), /only a DENY/);
  auth.transition('authorized', by('system:release-gate', { gateDecision: 'PERMIT' }));
  assert.equal(auth.state, 'authorized');
});

test('the authorization is consumed on execution: the grant is single-use and cannot be forged', () => {
  const auth = new Authorization('M-1', 'act-3', by('user:a'));
  auth.transition('evidence_pending', by('user:a'));
  auth.transition('evaluation_pending', by('user:a'));
  auth.transition('authorized', by('system:release-gate', { gateDecision: 'PERMIT' }));
  const grant = auth.beginExecution(by('user:a'), { actionHash: fakeHash('action'), evaluationHash: fakeHash('evaluation') });
  assert.equal(auth.state, 'executing');
  assert.throws(() => auth.beginExecution(by('user:a'), { actionHash: fakeHash('action'), evaluationHash: fakeHash('evaluation') }), IllegalTransitionError);

  const forged: ExecutionGrant = { actionId: 'act-3', actionHash: fakeHash('action'), evaluationHash: fakeHash('evaluation') };
  assert.throws(() => consumeGrant(forged), /not a live execution grant/);
  consumeGrant(grant);
  assert.throws(() => consumeGrant(grant), /not a live execution grant/);
});

test('every transition is appended to a hash chain', () => {
  const auth = new Authorization('M-1', 'act-4', by('user:a'));
  auth.transition('evidence_pending', by('user:a'));
  auth.transition('evaluation_pending', by('user:a'));
  const events = auth.ledger.events;
  assert.deepEqual(events.map((e) => [e.seq, e.from, e.to]), [
    [1, null, 'draft'],
    [2, 'draft', 'evidence_pending'],
    [3, 'evidence_pending', 'evaluation_pending'],
  ]);
  assert.equal(events[0]!.prevHash, GENESIS);
  for (let i = 1; i < events.length; i++) assert.equal(events[i]!.prevHash, hashOf(events[i - 1]));
  assert.equal(auth.ledger.head, hashOf(events.at(-1)));
});
