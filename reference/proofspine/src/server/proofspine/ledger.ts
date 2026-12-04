/**
 * The matter ledger: every state transition of a protected action, as a
 * hash chain. Each event carries the hash of the event before it, so removing,
 * reordering or editing any event breaks the chain. The signed
 * MatterLedgerRecord commits to the head of the chain and the event count.
 */
import { hashOf, type Hash } from './canonical.ts';
import type { AuthorizationState, TransitionContext } from './authorization.ts';

export const GENESIS: Hash = `sha256:${'0'.repeat(64)}`;

export interface MatterEvent {
  readonly type: 'MatterEvent';
  readonly version: 1;
  readonly matterId: string;
  readonly actionId: string;
  readonly seq: number;
  readonly from: AuthorizationState | null;
  readonly to: AuthorizationState;
  readonly actorId: string;
  readonly at: string;
  readonly refs: readonly Hash[];
  readonly prevHash: Hash;
}

export class Ledger {
  readonly matterId: string;
  readonly actionId: string;
  #events: MatterEvent[] = [];

  constructor(matterId: string, actionId: string) {
    this.matterId = matterId;
    this.actionId = actionId;
  }

  get events(): readonly MatterEvent[] {
    return this.#events;
  }

  get head(): Hash {
    const last = this.#events.at(-1);
    return last ? hashOf(last) : GENESIS;
  }

  append(from: AuthorizationState | null, to: AuthorizationState, ctx: TransitionContext): MatterEvent {
    const last = this.#events.at(-1);
    if (last && ctx.at < last.at) throw new Error(`ledger time cannot run backwards (${ctx.at} < ${last.at})`);
    const event: MatterEvent = Object.freeze({
      type: 'MatterEvent',
      version: 1,
      matterId: this.matterId,
      actionId: this.actionId,
      seq: this.#events.length + 1,
      from,
      to,
      actorId: ctx.actorId,
      at: ctx.at,
      refs: Object.freeze([...(ctx.refs ?? [])]),
      prevHash: this.head,
    });
    this.#events.push(event);
    return event;
  }
}
