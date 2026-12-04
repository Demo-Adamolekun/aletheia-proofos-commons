/**
 * The release gate (decision function `release-gate/1`).
 *
 * People approve; this fixed rule decides whether their approvals are enough.
 * It is a pure function of its inputs: no clock reads (`now` is an input), no
 * randomness, no I/O, and nothing depends on the order of the input lists, so
 * the same inputs always produce the same decision. It fails closed: anything
 * that is not a clean pass — malformed inputs, a failed check, an internal
 * error — is a DENY that names the check.
 *
 * Every decision is stored with the exact inputs it saw (ReleaseGateEvaluation),
 * and both offline verifiers carry their own copy of this function, so a
 * recorded decision that the rule would not reproduce is caught on replay.
 *
 * Checks, in order (all are evaluated; PERMIT only if every one passes):
 *
 *   inputs_well_formed               malformed_inputs
 *   policy_active_and_intact         policy_hash_mismatch | policy_not_active
 *   rule_permits_action_kind         no_rule_for_action_kind
 *   matter_open                      matter_mismatch | matter_not_open
 *   action_unchanged_since_approval  approved_version_differs
 *   action_not_already_run           already_executed
 *   distinct_approvals_sufficient    insufficient_distinct_approvals
 *   proposer_not_approver            proposer_approved_own_action
 *   consent_in_order                 consent_missing | consent_revoked | consent_not_current
 *   redaction_review_in_order        redaction_review_missing | redaction_review_stale | redaction_review_not_approved
 *
 * Any check may also fail with `internal_error`.
 */
import { canonicalize, hashOf, type Hash } from './canonical.ts';
import { conformsTo } from './schema.ts';
import type {
  Approval,
  CheckResult,
  Consent,
  MatterSnapshot,
  Policy,
  ProtectedAction,
  RedactionReview,
  Revocation,
  Rule,
} from './records.ts';

export const DECISION_FUNCTION = 'release-gate/1';

export const GATE_CHECKS = [
  'policy_active_and_intact',
  'rule_permits_action_kind',
  'matter_open',
  'action_unchanged_since_approval',
  'action_not_already_run',
  'distinct_approvals_sufficient',
  'proposer_not_approver',
  'consent_in_order',
  'redaction_review_in_order',
] as const;

export type GateCheckId = (typeof GATE_CHECKS)[number];
export type Decision = 'PERMIT' | 'DENY';

export interface GateInput {
  readonly now: string;
  /** The policy hash recorded when the policy was activated. */
  readonly registeredPolicyHash: Hash;
  readonly policy: Policy;
  readonly matter: MatterSnapshot;
  readonly action: ProtectedAction;
  readonly approvals: readonly Approval[];
  readonly consents: readonly Consent[];
  readonly redactionReviews: readonly RedactionReview[];
  /** Revocations in effect: a record whose hash is a revocation's target does not count. */
  readonly revocations: readonly Revocation[];
  /** How many times this action has already run. */
  readonly executionCount: number;
}

export interface GateResult {
  readonly decision: Decision;
  readonly checks: readonly CheckResult[];
}

type Outcome = readonly [pass: boolean, reason: string];
const OK: Outcome = [true, 'ok'];
const NOT_REQUIRED: Outcome = [true, 'not_required'];
const fail = (reason: string): Outcome => [false, reason];

interface Context {
  readonly input: GateInput;
  readonly actionHash: Hash;
  readonly rule: Rule | null;
  /** Unrevoked approvals of this action (of any version). */
  readonly approvals: readonly Approval[];
  readonly isLive: (record: object) => boolean;
}

const CHECKS: { readonly [id in GateCheckId]: (c: Context) => Outcome } = {
  policy_active_and_intact: ({ input }) =>
    hashOf(input.policy) !== input.registeredPolicyHash
      ? fail('policy_hash_mismatch')
      : input.policy.status !== 'active'
        ? fail('policy_not_active')
        : OK,

  rule_permits_action_kind: ({ rule }) => (rule === null ? fail('no_rule_for_action_kind') : OK),

  matter_open: ({ input }) =>
    input.matter.matterId !== input.action.matterId
      ? fail('matter_mismatch')
      : input.matter.status !== 'open'
        ? fail('matter_not_open')
        : OK,

  action_unchanged_since_approval: ({ approvals, actionHash }) =>
    approvals.some((a) => a.actionHash !== actionHash) ? fail('approved_version_differs') : OK,

  action_not_already_run: ({ input }) => (input.executionCount !== 0 ? fail('already_executed') : OK),

  distinct_approvals_sufficient: ({ input, rule, approvals, actionHash }) => {
    if (rule === null) return fail('no_rule_for_action_kind');
    const approvers = new Set(
      approvals.filter((a) => a.actionHash === actionHash && a.approverId !== input.action.proposerId).map((a) => a.approverId),
    );
    return approvers.size >= rule.minApprovals ? OK : fail('insufficient_distinct_approvals');
  },

  proposer_not_approver: ({ input, approvals }) =>
    approvals.some((a) => a.approverId === input.action.proposerId) ? fail('proposer_approved_own_action') : OK,

  consent_in_order: ({ input, rule, isLive }) => {
    if (rule === null) return fail('no_rule_for_action_kind');
    if (!rule.requireConsent) return NOT_REQUIRED;
    const { action, now } = input;
    const candidates = input.consents.filter((c) => c.matterId === action.matterId && c.purpose === action.kind);
    if (candidates.length === 0) return fail('consent_missing');
    const live = candidates.filter(isLive);
    if (live.length === 0) return fail('consent_revoked');
    return live.some((c) => c.grantedAt <= now && now < c.expiresAt) ? OK : fail('consent_not_current');
  },

  redaction_review_in_order: ({ input, rule, isLive, actionHash }) => {
    if (rule === null) return fail('no_rule_for_action_kind');
    if (!rule.requireRedactionReview) return NOT_REQUIRED;
    const reviews = input.redactionReviews.filter((r) => r.actionId === input.action.actionId && isLive(r));
    if (reviews.length === 0) return fail('redaction_review_missing');
    const current = reviews.filter((r) => r.actionHash === actionHash);
    if (current.length === 0) return fail('redaction_review_stale');
    return current.every((r) => r.outcome === 'approved') ? OK : fail('redaction_review_not_approved');
  },
};

export function evaluateGate(input: GateInput): GateResult {
  const checks: CheckResult[] = [];
  const record = (id: string, [pass, reason]: Outcome) => checks.push({ id, pass, reason });
  const deny = (): GateResult => ({ decision: 'DENY', checks });

  record('inputs_well_formed', attempt(() => (conformsTo(input, 'GateInput') ? OK : fail('malformed_inputs'))));
  if (!checks[0]!.pass) return deny();

  let context: Context;
  try {
    const revoked = new Set(input.revocations.map((r) => r.targetHash));
    const isLive = (rec: object) => !revoked.has(hashOf(rec));
    context = {
      input,
      actionHash: hashOf(input.action),
      rule: input.policy.rules.find((r) => r.actionKind === input.action.kind) ?? null,
      approvals: input.approvals.filter((a) => a.actionId === input.action.actionId && isLive(a)),
      isLive,
    };
  } catch {
    record('internal_error', fail('internal_error'));
    return deny();
  }

  for (const id of GATE_CHECKS) record(id, attempt(() => CHECKS[id](context)));
  return { decision: checks.every((c) => c.pass) ? 'PERMIT' : 'DENY', checks };
}

function attempt(check: () => Outcome): Outcome {
  try {
    return check();
  } catch {
    return fail('internal_error');
  }
}

/** The checks that failed, by id. */
export function failedChecks(result: { readonly checks: readonly CheckResult[] }): string[] {
  return result.checks.filter((c) => !c.pass).map((c) => c.id);
}

/** True when a replayed result is identical to a recorded one: same decision, same checks, same reasons. */
export function sameResult(a: { decision: string; checks: readonly CheckResult[] }, b: { decision: string; checks: readonly CheckResult[] }): boolean {
  return canonicalize({ decision: a.decision, checks: a.checks }) === canonicalize({ decision: b.decision, checks: b.checks });
}
