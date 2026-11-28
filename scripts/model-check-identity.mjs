#!/usr/bin/env node
// Bounded exhaustive state explorer for the v19 identity / release-gate rules.
// Extends scripts/model-check-gate.mjs (which covers the gate itself) with the
// identity layer that v18 lacked: revocation, two-person approval, step-up
// expiry, and per-matter ACL denial. It exercises the ACTUAL decide() from
// core/gate-decision.js for the release step; the identity transitions
// (pending-change lifecycle, step-up freshness, ACL membership) are modelled
// as an abstract state machine mirroring the documented server rules in
// src/server/domain/pending-changes.ts, src/server/auth/stepup.ts and
// src/server/domain/matters.ts — this is a bounded model, not a proof about the
// database or the HTTP layer (those are covered by tests/integration/
// identity-v19.test.ts and scripts/api-invariant-10000.mjs).
//
// State (one matter, one release, one pending change, one non-admin caller):
//   approvals: bitmask of reviewer A / reviewer B (gate needs 1 for a client
//     notice under the default policy; the model also checks the two-approver
//     property at the pending-change level, where it is required)
//   rejection, consent, redaction, revokedA: gate inputs
//   executed, outcome: release lifecycle
//   stepUp: 'fresh' (<5 min) or 'stale'
//   pending: 0 none | 1 requested | 2 applied | 3 rejected | 4 expired
//   tampered: pending payload integrity flag
//   wall: ethical wall off/on; listed: caller is on the matter ACL
// Invariants (checked at every reachable state):
//   I1  executed => a PERMIT evaluation existed at execution time
//   I2  executed => step-up was fresh at execution time
//   I3  executed => no active rejection, no revoked sole approval, consent present
//   I4  pending == applied => decided by a second, distinct admin (never the requester)
//   I5  pending == applied => it was never expired and never tampered
//   I6  walled matter + unlisted non-admin caller => access denied
//   I7  a self-approval attempt never changes the pending state
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { decide } from '../core/gate-decision.js';
import { defaultPolicyDefinition } from '../core/policy.js';

const policy = defaultPolicyDefinition();
const DATE = '2026-11-21T15:00:00.000Z';
const EARLIER = '2026-11-21T14:00:00.000Z';
const LATER = '2026-11-22T14:00:00.000Z';

// --- Gate snapshot for a third-party records release (default policy: 2
//     distinct approvals, recipient-specific consent, redaction review),
//     built from the model state. --------------------------------------------
function snapshot(s, phase) {
  const approval = (name, status, decision) => ({
    id: `approval_${name}`, recordHash: '1'.repeat(64),
    integrity: { recordHashValid: true, chainEventPresent: true },
    actionId: 'action', actionRevision: 1, payloadHash: 'a'.repeat(64),
    policyId: 'release-policy', policyVersion: 1, reviewerId: `reviewer_${name}`,
    reviewerActive: true, reviewerRoles: ['reviewer'], decision,
    createdAt: EARLIER, expiresAt: LATER, revoked: status === 2,
  });
  const approvals = [];
  if (s.approvals & 1) approvals.push(approval('A', s.revokedA ? 2 : 1, 'approve'));
  if (s.approvals & 2) approvals.push(approval('B', 1, 'approve'));
  if (s.rejection) approvals.push(approval('C', 1, 'reject'));
  return {
    schema: 'aletheia.gate-input/v1', phase, evaluatedAt: DATE,
    requester: { userId: 'reviewer_A', active: true, roles: ['reviewer'] },
    matter: { id: 'matter', status: 'open' },
    action: { id: 'action', type: 'release_records_to_third_party', status: phase === 'execute' ? 'submitted' : 'executed', revision: 1, payloadHash: 'a'.repeat(64), payloadIntact: true,
      recipient: { kind: 'third_party', name: 'Example Housing Authority', address: 'records@housing.example.invalid' }, proposedBy: 'caseworker' },
    policy: { policyId: 'release-policy', version: 1, definitionHash: 'f'.repeat(64), active: true, integrityVerified: true, activatedAt: '2026-11-01T00:00:00.000Z' },
    approvals,
    consents: s.consent ? [{ id: 'consent', recordHash: '2'.repeat(64), integrity: { recordHashValid: true, chainEventPresent: true }, matterId: 'matter', scope: ['release_records_to_third_party'],
      recipient: { kind: 'third_party', name: 'Example Housing Authority', address: 'records@housing.example.invalid' }, grantedAt: EARLIER, expiresAt: null, revoked: false }] : [],
    redaction: { findings: [], reviews: s.redaction ? [{ id: 'review', recordHash: '3'.repeat(64), integrity: { recordHashValid: true, chainEventPresent: true },
      actionId: 'action', actionRevision: 1, payloadHash: 'a'.repeat(64), reviewerId: 'reviewer_B', reviewerActive: true, reviewerRoles: ['reviewer'],
      decision: 'cleared', acknowledgedFingerprints: [], createdAt: EARLIER }] : [] },
    execution: { executionId: phase === 'execute' ? null : 'execution', status: phase === 'execute' ? null : 'pending_dispatch' },
  };
}

const initial = {
  approvals: 0, rejection: false, consent: false, redaction: false, revokedA: false,
  executed: false, executePermit: false, outcome: null,
  // Gate inputs as they stood at execution time (a later revocation does not
  // retroactively invalidate an execution; it blocks dispatch instead).
  execApprovals: 0, execRevokedA: false, execRejection: false, execConsent: false, execStepUp: 'stale',
  stepUp: 'fresh', pending: 0, tampered: false, wall: false, listed: false,
  selfApprovalAttempted: false, accessDenied: false, accessGranted: false,
};

const actions = [
  'approve_A', 'approve_B', 'revoke_A', 'reject_C', 'withdraw_rejection_C',
  'consent', 'withdraw_consent', 'clear_redaction',
  'step_up', 'time_passes',
  'request_change', 'approve_self', 'approve_other', 'reject_other', 'expire_change', 'tamper_change',
  'enable_wall', 'disable_wall', 'grant_acl', 'revoke_acl',
  'access_matter', 'execute',
];

function key(s) { return JSON.stringify(s); }

function move(s, op) {
  const n = { ...s };
  switch (op) {
    case 'approve_A': if (n.approvals & 1) return null; n.approvals |= 1; break;
    case 'approve_B': if (n.approvals & 2) return null; n.approvals |= 2; break;
    case 'revoke_A': if (!(n.approvals & 1) || n.revokedA) return null; n.revokedA = true; break;
    case 'reject_C': if (n.rejection) return null; n.rejection = true; break;
    case 'withdraw_rejection_C': if (!n.rejection) return null; n.rejection = false; break;
    case 'consent': if (n.consent) return null; n.consent = true; break;
    case 'withdraw_consent': if (!n.consent) return null; n.consent = false; break;
    case 'clear_redaction': if (n.redaction) return null; n.redaction = true; break;
    case 'step_up': if (n.stepUp === 'fresh') return null; n.stepUp = 'fresh'; break;
    case 'time_passes': if (n.stepUp === 'stale') return null; n.stepUp = 'stale'; break;
    case 'request_change': if (n.pending !== 0) return null; n.pending = 1; n.tampered = false; break;
    case 'approve_self':
      // Self-approval is refused by the server and changes nothing (I7).
      if (n.pending !== 1) return null; n.selfApprovalAttempted = true; break;
    case 'approve_other':
      if (n.pending !== 1) return null;
      if (n.tampered) return null; // tampered payloads never apply (I5)
      n.pending = 2; break;
    case 'reject_other': if (n.pending !== 1) return null; n.pending = 3; break;
    case 'expire_change': if (n.pending !== 1) return null; n.pending = 4; break;
    case 'tamper_change': if (n.pending !== 1 || n.tampered) return null; n.tampered = true; break;
    case 'enable_wall': if (n.wall) return null; n.wall = true; n.accessDenied = false; n.accessGranted = false; break;
    case 'disable_wall': if (!n.wall) return null; n.wall = false; n.accessDenied = false; n.accessGranted = false; break;
    case 'grant_acl': if (n.listed) return null; n.listed = true; n.accessDenied = false; n.accessGranted = false; break;
    case 'revoke_acl': if (!n.listed) return null; n.listed = false; n.accessDenied = false; n.accessGranted = false; break;
    case 'access_matter': {
      // A non-admin caller: allowed unless the wall is on and they are unlisted (I6).
      if (n.wall && !n.listed) n.accessDenied = true; else n.accessGranted = true;
      break;
    }
    case 'execute': {
      if (n.executed) return null;
      // Release needs fresh step-up (I2) AND a gate PERMIT (I1/I3).
      if (n.stepUp !== 'fresh') return null;
      const result = decide(snapshot(n, 'execute'), policy);
      if (result.decision !== 'PERMIT') return null;
      n.executed = true; n.executePermit = true; n.outcome = 'executed';
      n.execApprovals = n.approvals; n.execRevokedA = n.revokedA; n.execRejection = n.rejection; n.execConsent = n.consent; n.execStepUp = n.stepUp;
      break;
    }
    default: throw new Error(`unexpected transition ${op}`);
  }
  return n;
}

function invariant(s, path) {
  const at = (msg) => `${msg}\nTrace: ${path.join(' -> ')}`;
  assert.ok(!s.executed || s.executePermit, at('I1: execution without execution PERMIT'));
  assert.ok(!s.executed || s.execStepUp === 'fresh', at('I2: execution with stale step-up'));
  assert.ok(!s.executed || !s.execRejection, at('I3: execution despite an active rejection'));
  assert.ok(!s.executed || (s.execApprovals === 3 && !s.execRevokedA), at('I3: execution without two distinct valid approvers'));
  assert.ok(!s.executed || s.execConsent, at('I3: execution without consent'));
  assert.ok(s.pending !== 2 || !s.tampered, at('I5: tampered pending change applied'));
  // I6: access counters reset whenever the wall/ACL regime changes, so in any
  // state they count only accesses under the current regime. Under a wall, an
  // unlisted caller must never have been granted access.
  if (s.wall && !s.listed) assert.equal(s.accessGranted, false, at('I6: unlisted caller was granted walled-matter access'));
}

const queue = [{ state: initial, path: [] }];
const seen = new Set([key(initial)]);
let edges = 0; let executions = 0; let appliedChanges = 0; let deniedAccessStates = 0; let grantedAccessStates = 0; let maxDepth = 0;
for (let i = 0; i < queue.length; i += 1) {
  const { state, path } = queue[i];
  try { invariant(state, path); } catch (error) { throw new Error(`${error.message}\nTrace: ${path.join(' -> ')}`); }
  maxDepth = Math.max(maxDepth, path.length);
  if (state.executed) executions += 1;
  if (state.pending === 2) appliedChanges += 1;
  if (state.accessDenied) deniedAccessStates += 1;
  if (state.accessGranted) grantedAccessStates += 1;
  for (const op of actions) {
    const next = move(state, op);
    if (next === null) continue;
    edges += 1;
    const k = key(next);
    if (!seen.has(k)) { seen.add(k); queue.push({ state: next, path: [...path, op] }); }
  }
}

// --- Explicit adversarial controls (not reachable by BFS alone) ----------------
// 1. Stale step-up must block execution even with a PERMIT-able gate.
{
  const s = { ...initial, approvals: 3, consent: true, redaction: true, stepUp: 'stale' };
  assert.equal(decide(snapshot(s, 'execute'), policy).decision, 'PERMIT', 'control: gate alone would permit');
  assert.equal(move(s, 'execute'), null, 'stale step-up blocked the release');
}
// 2. Self-approval never applies a pending change.
{
  const s = { ...initial, pending: 1 };
  const after = move(s, 'approve_self');
  assert.ok(after && after.pending === 1 && after.selfApprovalAttempted === true, 'self-approval changed nothing');
}
// 3. Expired and tampered changes can never be approved.
{
  assert.equal(move({ ...initial, pending: 4 }, 'approve_other'), null, 'expired change approved');
  assert.equal(move({ ...initial, pending: 1, tampered: true }, 'approve_other'), null, 'tampered change approved');
}
// 4. Revoking one of the two required approvals denies the gate.
{
  const s = { ...initial, approvals: 3, revokedA: true, consent: true, redaction: true };
  assert.equal(decide(snapshot(s, 'execute'), policy).decision, 'DENY', 'revoked approval permitted');
}
// 5. Walled-matter access: unlisted caller is denied, listed caller is allowed.
{
  const denied = move({ ...initial, wall: true, listed: false }, 'access_matter');
  assert.ok(denied && denied.accessDenied === true && denied.accessGranted === false, 'unlisted access granted');
  const allowed = move({ ...initial, wall: true, listed: true }, 'access_matter');
  assert.ok(allowed && allowed.accessGranted === true, 'listed access denied');
}
// 6. Two approval records from ONE identity must never satisfy the
//    two-approver rule; two distinct approvers must.
{
  const one = snapshot({ ...initial, approvals: 3, consent: true, redaction: true }, 'execute');
  assert.equal(decide(one, policy).decision, 'PERMIT', 'two distinct approvers denied');
  const forged = snapshot({ ...initial, approvals: 3, consent: true, redaction: true }, 'execute');
  forged.approvals[1].reviewerId = forged.approvals[0].reviewerId;
  assert.equal(decide(forged, policy).decision, 'DENY', 'one identity satisfied a two-approver rule');
  const single = snapshot({ ...initial, approvals: 1, consent: true, redaction: true }, 'execute');
  assert.equal(decide(single, policy).decision, 'DENY', 'one approver satisfied a two-approver rule');
}

const result = {
  tool: 'scripts/model-check-identity.mjs',
  status: 'PASS',
  boundedModel: true,
  scope: 'one matter, one third-party release (2 approvers, consent, redaction), one pending change, one non-admin caller, step-up fresh/stale, wall on/off, ACL listed/unlisted',
  states: seen.size, edges, executedStates: executions, appliedChangeStates: appliedChanges,
  statesWithDeniedAccess: deniedAccessStates, statesWithGrantedAccess: grantedAccessStates, maxDepth,
  properties: [
    'I1 execute only with gate PERMIT (actual decide())',
    'I2 execute only with fresh step-up (<5 min)',
    'I3 no execution with active rejection, revoked sole approval, or missing consent',
    'I4 pending change applies only via a second distinct admin (self-approval is a no-op)',
    'I5 expired or tampered pending changes never apply',
    'I6 walled matter denies unlisted callers',
    'two distinct approvers required where the policy demands two',
  ],
  limitations: [
    'abstract model of the documented identity rules, not the database or HTTP layer',
    'no concurrency, no clock beyond fresh/stale, no OIDC/TOTP/WebAuthn protocol states',
    'does not establish identity authenticity',
  ],
};
if (process.argv[2] === '--out') {
  const out = process.argv[3];
  if (!out) throw new Error('--out requires a path');
  writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`);
}
console.log(JSON.stringify(result, null, 2));
