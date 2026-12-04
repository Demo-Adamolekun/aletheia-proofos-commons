/**
 * The code that carries out protected actions. It runs an action only with a
 * live, single-use ExecutionGrant, which exists only after the release gate
 * PERMITted the action and the authorization was consumed (authorized →
 * executing). It also refuses if the action is not the exact version that was
 * authorized. The advisory layer has no path to this module.
 */
import { consumeGrant, type ExecutionGrant } from './authorization.ts';
import { hashOf } from './canonical.ts';
import type { ProtectedAction } from './records.ts';

export type ActionHandler = (action: ProtectedAction) => Promise<{ outcome: string }> | { outcome: string };

export class Executor {
  #handlers = new Map<string, ActionHandler>();

  /** Register the real-world effect for one kind of action. */
  handle(kind: string, handler: ActionHandler): this {
    this.#handlers.set(kind, handler);
    return this;
  }

  async run(grant: ExecutionGrant, action: ProtectedAction): Promise<{ outcome: string }> {
    consumeGrant(grant); // single use: a second attempt with the same grant throws
    if (grant.actionId !== action.actionId || hashOf(action) !== grant.actionHash) {
      throw new Error('execution refused: the action differs from the version that was authorized');
    }
    const handler = this.#handlers.get(action.kind);
    if (handler === undefined) throw new Error(`execution refused: no handler for ${action.kind}`);
    return handler(action);
  }
}
