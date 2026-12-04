/**
 * The authorization state machine: the spine of the "How it works" diagram.
 *
 *   happy path   draft → evidence_pending → evaluation_pending → authorized → executing → executed → released → verified
 *   gate DENY    evaluation_pending → denied           (evaluation_pending → authorized needs a gate PERMIT)
 *   revocation   evaluation_pending → revoked,  authorized → revoked
 *   failure      executing → failed
 *
 * Eleven states. denied, failed, revoked and verified are terminal. There is no
 * edge from any unauthorized state to executing or beyond: the only way into
 * execution is authorized → executing, and taking that edge consumes the
 * authorization (a single-use grant), so an action can run at most once.
 * Every transition is appended to a hash-chained ledger.
 */
import type { Hash } from './canonical.ts';
import { Ledger, type MatterEvent } from './ledger.ts';

export const STATES = [
  'draft',
  'evidence_pending',
  'evaluation_pending',
  'authorized',
  'executing',
  'executed',
  'released',
  'verified',
  'denied',
  'failed',
  'revoked',
] as const;

export type AuthorizationState = (typeof STATES)[number];

/** Every edge of the diagram, and nothing else. */
export const TRANSITIONS: { readonly [S in AuthorizationState]: readonly AuthorizationState[] } = {
  draft: ['evidence_pending'],
  evidence_pending: ['evaluation_pending'],
  evaluation_pending: ['authorized', 'denied', 'revoked'],
  authorized: ['executing', 'revoked'],
  executing: ['executed', 'failed'],
  executed: ['released'],
  released: ['verified'],
  verified: [],
  denied: [],
  failed: [],
  revoked: [],
};

export const TERMINAL_STATES: ReadonlySet<AuthorizationState> = new Set(['denied', 'failed', 'revoked', 'verified']);

/** States that hold an authorization: reachable only through a PERMIT from the release gate. */
export const AUTHORIZED_STATES: ReadonlySet<AuthorizationState> = new Set([
  'authorized',
  'executing',
  'executed',
  'released',
  'verified',
]);

/** "Executing or beyond". */
export const EXECUTION_STATES: ReadonlySet<AuthorizationState> = new Set(['executing', 'executed', 'released', 'verified']);

export function canTransition(from: AuthorizationState, to: AuthorizationState): boolean {
  return TRANSITIONS[from].includes(to);
}

export class IllegalTransitionError extends Error {
  constructor(from: AuthorizationState, to: AuthorizationState, why: string) {
    super(`illegal transition ${from} → ${to}: ${why}`);
    this.name = 'IllegalTransitionError';
  }
}

export interface TransitionContext {
  readonly actorId: string;
  readonly at: string;
  /** Hashes of the records this transition rests on; written into the ledger event. */
  readonly refs?: readonly Hash[];
  /** The decision of the signed gate evaluation that moves an action out of evaluation. */
  readonly gateDecision?: 'PERMIT' | 'DENY';
}

/** Edges that need more than legality: only the release gate moves an action out of evaluation. */
const GUARDS: { readonly [edge: string]: (ctx: TransitionContext) => string | null } = {
  'evaluation_pending→authorized': (ctx) =>
    ctx.gateDecision === 'PERMIT' ? null : 'only a PERMIT from the release gate authorizes an action',
  'evaluation_pending→denied': (ctx) =>
    ctx.gateDecision === 'DENY' ? null : 'only a DENY from the release gate denies an action',
};

/**
 * A single-use capability to run one authorized action, issued only by
 * Authorization.beginExecution. The executor refuses anything else.
 */
export interface ExecutionGrant {
  readonly actionId: string;
  /** The exact version of the action that was authorized. */
  readonly actionHash: Hash;
  /** The signed gate evaluation that authorized it. */
  readonly evaluationHash: Hash;
}

const liveGrants = new WeakSet<ExecutionGrant>();

/** Consume a grant. Throws if it was not issued here or has already been used. */
export function consumeGrant(grant: ExecutionGrant): void {
  if (!liveGrants.has(grant)) {
    throw new Error('execution refused: not a live execution grant (forged, or already used)');
  }
  liveGrants.delete(grant);
}

/** The lifecycle of one protected action. */
export class Authorization {
  readonly matterId: string;
  readonly actionId: string;
  readonly ledger: Ledger;
  #state: AuthorizationState;

  constructor(matterId: string, actionId: string, created: TransitionContext) {
    this.matterId = matterId;
    this.actionId = actionId;
    this.ledger = new Ledger(matterId, actionId);
    this.ledger.append(null, 'draft', created);
    this.#state = 'draft';
  }

  get state(): AuthorizationState {
    return this.#state;
  }

  get isTerminal(): boolean {
    return TERMINAL_STATES.has(this.#state);
  }

  transition(to: AuthorizationState, ctx: TransitionContext): MatterEvent {
    const from = this.#state;
    if (!canTransition(from, to)) {
      const why = TERMINAL_STATES.has(from) ? `${from} is terminal` : `from ${from} the only edges are to ${TRANSITIONS[from].join(', ')}`;
      throw new IllegalTransitionError(from, to, why);
    }
    const refusal = GUARDS[`${from}→${to}`]?.(ctx) ?? null;
    if (refusal !== null) throw new IllegalTransitionError(from, to, refusal);
    const event = this.ledger.append(from, to, ctx);
    this.#state = to;
    return event;
  }

  /**
   * authorized → executing. Consumes the authorization (there is no edge back)
   * and issues the one grant the executor will accept.
   */
  beginExecution(ctx: TransitionContext, authorized: { readonly actionHash: Hash; readonly evaluationHash: Hash }): ExecutionGrant {
    this.transition('executing', ctx);
    const grant: ExecutionGrant = Object.freeze({ actionId: this.actionId, actionHash: authorized.actionHash, evaluationHash: authorized.evaluationHash });
    liveGrants.add(grant);
    return grant;
  }
}
