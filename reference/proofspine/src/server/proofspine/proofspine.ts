/**
 * The "How it works" process, wired end to end — one method per box or arrow:
 *
 *   Advisor recommends only ─▶ Protected action      adoptRecommendation / proposeAction   (→ draft)
 *   draft ─▶ evidence_pending                          submitForEvidence (freezes the action)
 *     evidence: consent, redaction review              recordConsent / recordRedactionReview
 *   evidence_pending ─▶ evaluation_pending             requestEvaluation, then approve
 *   evaluation_pending ─▶ Release gate ─PERMIT▶ authorized / ─DENY▶ denied     evaluate
 *   evaluation_pending | authorized ─▶ revoked         revokeAuthorization, or revoke() of a relied-on record
 *   authorized ─▶ executing ─▶ executed | failed       execute (consumes the single-use authorization)
 *   executed ─▶ released ─▶ signed evidence package    release (replays the gate first), export
 *   released ─▶ verified                               recordVerification (a passing offline verification)
 *
 * The in-memory store stands in for PostgreSQL, the system of record. The
 * gate does not trust it: it re-derives every hash it relies on.
 */
import { randomBytes } from 'node:crypto';
import type { Recommendation } from '../advisory/advisor.ts';
import { Authorization, type AuthorizationState } from './authorization.ts';
import { hashOf, type Hash } from './canonical.ts';
import { buildEvidencePackage, inclusionProof, type EvidencePackage, type InclusionProof, type SupportingEntry } from './evidence.ts';
import type { Executor } from './executor.ts';
import { DECISION_FUNCTION, evaluateGate, sameResult, type GateInput } from './gate.ts';
import type { KeyPurpose, KeyService, TrustFile } from './keys.ts';
import type { MatterEvent } from './ledger.ts';
import {
  documentRecord,
  signRecord,
  type Adoption,
  type Approval,
  type Consent,
  type DocumentRecord,
  type GateInputRefs,
  type MatterLedgerRecord,
  type Policy,
  type ProtectedAction,
  type RedactionReview,
  type ReleaseGateEvaluation,
  type ReplayVerification,
  type Revocation,
  type RevocationList,
  type SignedRecord,
} from './records.ts';
import { RevocationRegistry } from './revocation.ts';

export interface Matter {
  readonly matterId: string;
  readonly title: string;
  readonly status: 'open' | 'closed';
}

export interface DraftDocument {
  readonly name: string;
  readonly content: string;
}

export interface ProposedAction {
  readonly matterId: string;
  readonly kind: string;
  readonly summary: string;
  readonly recipient: string;
}

export interface ExportOptions {
  readonly by: string;
  readonly recipient: string;
  readonly disclosure?: 'full' | 'hashes-only';
}

export type ExecutionOutcome =
  | { readonly state: 'executed'; readonly outcome: string }
  | { readonly state: 'failed'; readonly error: string };

/** The part of an offline verifier's report the service relies on (both verifiers produce it). */
export interface VerificationReport {
  readonly status: 'pass' | 'gaps' | 'fail';
  readonly subject: { readonly manifestHash: string | null } | null;
}

/** Stands in for PostgreSQL. Tests tamper with it to show that the gate does not trust it. */
export class InMemoryStore {
  readonly matters = new Map<string, Matter>();
  readonly actions = new Map<string, ProtectedAction>();
  readonly documents = new Map<string, readonly DocumentRecord[]>();
  readonly authorizations = new Map<string, Authorization>();
  readonly approvals: Approval[] = [];
  readonly consents: Consent[] = [];
  readonly redactionReviews: RedactionReview[] = [];
  readonly evaluations = new Map<string, SignedRecord<ReleaseGateEvaluation>>();
  readonly replays = new Map<string, SignedRecord<ReplayVerification>>();
  readonly executionCounts = new Map<string, number>();
  readonly packages = new Map<string, EvidencePackage>();
  /** Content-addressed copies of every record the gate has seen, by hash. */
  readonly content = new Map<Hash, unknown>();
  policy: Policy;
  /** The policy hash recorded when the policy was activated. */
  registeredPolicyHash: Hash;

  constructor(policy: Policy) {
    this.policy = policy;
    this.registeredPolicyHash = hashOf(policy);
  }
}

export interface ProofSpineOptions {
  readonly keys: KeyService;
  /** Current time as a UTC timestamp. Injected so that runs are reproducible. */
  readonly clock: () => string;
  readonly policy: Policy;
  /** Salt for a document's commitment; 32 random bytes by default. */
  readonly salt?: (documentName: string) => string;
}

export class ProofSpine {
  readonly store: InMemoryStore;
  readonly revocations = new RevocationRegistry();
  #keys: KeyService;
  #clock: () => string;
  #salt: (documentName: string) => string;
  #counters = new Map<string, number>();

  constructor(options: ProofSpineOptions) {
    this.#keys = options.keys;
    this.#clock = options.clock;
    this.#salt = options.salt ?? (() => randomBytes(32).toString('hex'));
    this.store = new InMemoryStore(options.policy);
  }

  // ── Matters ───────────────────────────────────────────────────────────────

  openMatter(matterId: string, title: string): Matter {
    const matter: Matter = Object.freeze({ matterId, title, status: 'open' });
    this.store.matters.set(matterId, matter);
    return matter;
  }

  closeMatter(matterId: string): void {
    const matter = this.store.matters.get(matterId);
    if (matter === undefined) throw new Error(`unknown matter ${matterId}`);
    this.store.matters.set(matterId, Object.freeze({ ...matter, status: 'closed' }));
  }

  // ── Advisor → Protected action → draft ────────────────────────────────────

  /** A person adopts an advisor's recommendation. It becomes their draft; the advisor gains nothing. */
  adoptRecommendation(recommendation: Recommendation, adoptedBy: string, documents: readonly DraftDocument[]): ProtectedAction {
    if (recommendation.advisoryOnly !== true) throw new Error('only advisory recommendations can be adopted');
    const { kind, summary, recipient } = recommendation.suggestedAction;
    const adoption: Adoption = { recommendationId: recommendation.recommendationId, advisor: recommendation.advisor, advisoryOnly: true };
    return this.#propose({ matterId: recommendation.matterId, kind, summary, recipient }, adoptedBy, documents, adoption);
  }

  proposeAction(action: ProposedAction, proposerId: string, documents: readonly DraftDocument[]): ProtectedAction {
    return this.#propose(action, proposerId, documents, null);
  }

  /** In draft the proposer may still change the action; submitting freezes it. */
  editDraft(actionId: string, changes: { readonly summary?: string; readonly recipient?: string }, by: string): ProtectedAction {
    this.#expect(actionId, 'draft');
    const action = this.#action(actionId);
    if (by !== action.proposerId) throw new Error('only the proposer can edit a draft');
    const edited: ProtectedAction = Object.freeze({ ...action, ...changes });
    this.store.actions.set(actionId, edited);
    return edited;
  }

  // ── draft → evidence_pending → evaluation_pending ─────────────────────────

  submitForEvidence(actionId: string, by: string): MatterEvent {
    const authorization = this.#expect(actionId, 'draft');
    const action = this.#action(actionId);
    if (by !== action.proposerId) throw new Error('only the proposer can submit an action');
    return authorization.transition('evidence_pending', { actorId: by, at: this.#now(), refs: [this.#remember(action)] });
  }

  recordConsent(consent: Omit<Consent, 'type' | 'version' | 'consentId'>): Consent {
    const record: Consent = Object.freeze({ type: 'Consent', version: 1, consentId: this.#id('con'), ...consent });
    this.store.consents.push(record);
    return record;
  }

  recordRedactionReview(actionId: string, reviewerId: string, outcome: RedactionReview['outcome']): RedactionReview {
    this.#expectOneOf(actionId, ['evidence_pending', 'evaluation_pending']);
    const record: RedactionReview = Object.freeze({
      type: 'RedactionReview',
      version: 1,
      reviewId: this.#id('rr'),
      actionId,
      actionHash: hashOf(this.#action(actionId)),
      reviewerId,
      outcome,
      reviewedAt: this.#now(),
    });
    this.store.redactionReviews.push(record);
    return record;
  }

  requestEvaluation(actionId: string, by: string): MatterEvent {
    return this.#expect(actionId, 'evidence_pending').transition('evaluation_pending', { actorId: by, at: this.#now() });
  }

  /** A person approves the exact version of the action as it stands. Whether that is enough is the gate's call. */
  approve(actionId: string, approverId: string): Approval {
    this.#expect(actionId, 'evaluation_pending');
    const record: Approval = Object.freeze({
      type: 'Approval',
      version: 1,
      approvalId: this.#id('apr'),
      actionId,
      actionHash: hashOf(this.#action(actionId)),
      approverId,
      approvedAt: this.#now(),
    });
    this.store.approvals.push(record);
    return record;
  }

  // ── Release gate: evaluation_pending → authorized | denied ────────────────

  evaluate(actionId: string): SignedRecord<ReleaseGateEvaluation> {
    const authorization = this.#expect(actionId, 'evaluation_pending');
    const input = this.gateInput(actionId);
    const result = evaluateGate(input);
    const evaluation = signRecord(this.#keys, 'records', {
      type: 'ReleaseGateEvaluation',
      version: 1,
      evaluationId: this.#id('gate'),
      decisionFunction: DECISION_FUNCTION,
      matterId: authorization.matterId,
      actionId,
      inputs: this.#storeInputs(input),
      decision: result.decision,
      checks: result.checks,
    } satisfies ReleaseGateEvaluation);
    this.store.evaluations.set(actionId, evaluation);
    authorization.transition(result.decision === 'PERMIT' ? 'authorized' : 'denied', {
      actorId: 'system:release-gate',
      at: input.now,
      refs: [hashOf(evaluation)],
      gateDecision: result.decision,
    });
    return evaluation;
  }

  /** The gate's inputs, gathered from the store, which the gate does not trust. */
  gateInput(actionId: string, now: string = this.#now()): GateInput {
    const action = this.#action(actionId);
    const approvals = this.store.approvals.filter((a) => a.actionId === actionId);
    const consents = this.store.consents.filter((c) => c.matterId === action.matterId);
    const redactionReviews = this.store.redactionReviews.filter((r) => r.actionId === actionId);
    const relevant = new Set([...approvals, ...consents, ...redactionReviews].map((record) => hashOf(record)));
    return {
      now,
      registeredPolicyHash: this.store.registeredPolicyHash,
      policy: this.store.policy,
      matter: { matterId: action.matterId, status: this.store.matters.get(action.matterId)?.status ?? 'unknown' },
      action,
      approvals,
      consents,
      redactionReviews,
      revocations: this.revocations.records.filter((r) => relevant.has(r.targetHash)),
      executionCount: this.store.executionCounts.get(actionId) ?? 0,
    };
  }

  // ── Revocation: evaluation_pending | authorized → revoked ─────────────────

  /** Withdraw a supporting record. An authorized action that relied on it is revoked before it can run. */
  revoke(targetHash: Hash, reason: string, by: string): Revocation {
    const revocation = this.#revocation(targetHash, reason, by);
    for (const [actionId, authorization] of this.store.authorizations) {
      if (authorization.state !== 'authorized') continue;
      const inputs = this.#evaluation(actionId).body.inputs;
      if (reliedOn(inputs).includes(targetHash) && !this.#accounted(inputs).has(targetHash)) {
        authorization.transition('revoked', { actorId: 'system:revocation', at: revocation.revokedAt, refs: [hashOf(revocation)] });
      }
    }
    return revocation;
  }

  revokeAuthorization(actionId: string, reason: string, by: string): Revocation {
    const authorization = this.#expectOneOf(actionId, ['evaluation_pending', 'authorized']);
    const evaluation = this.store.evaluations.get(actionId);
    const revocation = this.#revocation(hashOf(evaluation ?? this.#action(actionId)), reason, by);
    authorization.transition('revoked', { actorId: by, at: revocation.revokedAt, refs: [hashOf(revocation)] });
    return revocation;
  }

  /** Revoke a signing key: verifiers given a revocation list that names it reject everything it signed. */
  revokeKey(purpose: KeyPurpose, reason: string): void {
    this.revocations.revokeKey(this.#keys.keyIdFor(purpose), this.#now(), reason);
  }

  currentRevocationList(): SignedRecord<RevocationList> {
    return this.revocations.signedList(this.#keys, this.#now());
  }

  trustFile(): TrustFile {
    return this.#keys.trustFile();
  }

  // ── authorized → executing → executed | failed ───────────────────────────

  async execute(actionId: string, executor: Executor, by: string): Promise<ExecutionOutcome> {
    const authorization = this.#expect(actionId, 'authorized');
    const evaluation = this.#evaluation(actionId);
    const evaluationHash = hashOf(evaluation);
    const grant = authorization.beginExecution(
      { actorId: by, at: this.#now(), refs: [evaluationHash] },
      { actionHash: evaluation.body.inputs.action, evaluationHash },
    );
    this.store.executionCounts.set(actionId, (this.store.executionCounts.get(actionId) ?? 0) + 1);
    try {
      const { outcome } = await executor.run(grant, this.#action(actionId));
      authorization.transition('executed', { actorId: 'system:executor', at: this.#now(), refs: [evaluation.body.inputs.action] });
      return { state: 'executed', outcome };
    } catch (error) {
      authorization.transition('failed', { actorId: 'system:executor', at: this.#now() });
      return { state: 'failed', error: error instanceof Error ? error.message : String(error) };
    }
  }

  // ── executed → released: the signed evidence package ─────────────────────

  release(actionId: string, options: ExportOptions): EvidencePackage {
    const authorization = this.#expect(actionId, 'executed');
    const evaluation = this.#evaluation(actionId);
    const replay = this.#replay(evaluation);
    this.#refuseIfRevokedSinceDecision(evaluation);
    authorization.transition('released', { actorId: options.by, at: this.#now(), refs: [hashOf(replay)] });
    this.store.replays.set(actionId, replay);
    return this.#export(actionId, options);
  }

  /** Further exports of a released action, e.g. a hashes-only copy for an auditor. */
  export(actionId: string, options: ExportOptions): EvidencePackage {
    this.#expectOneOf(actionId, ['released', 'verified']);
    this.#refuseIfRevokedSinceDecision(this.#evaluation(actionId));
    return this.#export(actionId, options);
  }

  inclusionProof(pkg: EvidencePackage, path: string): InclusionProof {
    return inclusionProof(pkg, path);
  }

  // ── released → verified ───────────────────────────────────────────────────

  recordVerification(actionId: string, report: VerificationReport, by: string): MatterEvent {
    const authorization = this.#expect(actionId, 'released');
    if (report.status !== 'pass') throw new Error(`verification did not pass (status: ${report.status})`);
    const manifestHash = report.subject?.manifestHash ?? null;
    const released = [...this.store.packages.values()].find(
      (p) => p.manifest.body.actionId === actionId && hashOf(p.manifest) === manifestHash,
    );
    if (released === undefined) throw new Error('the verification report is not about a package released for this action');
    return authorization.transition('verified', { actorId: by, at: this.#now(), refs: [hashOf(released.manifest)] });
  }

  // ── Reading ───────────────────────────────────────────────────────────────

  state(actionId: string): AuthorizationState {
    return this.#authorization(actionId).state;
  }

  events(actionId: string): readonly MatterEvent[] {
    return this.#authorization(actionId).ledger.events;
  }

  /** The supporting records a gate evaluation rests on, with their paths in an evidence package. */
  supportingEntries(inputs: GateInputRefs): SupportingEntry[] {
    const record = (hash: Hash) => this.#content(hash) as Record<string, unknown>;
    const named = (directory: string, idField: string) => (hash: Hash): SupportingEntry => {
      const r = record(hash);
      return { path: `supporting/${directory}/${String(r[idField])}.json`, record: r };
    };
    return [
      { path: 'supporting/policy.json', record: record(inputs.policy) },
      { path: 'supporting/action.json', record: record(inputs.action) },
      ...inputs.approvals.map(named('approvals', 'approvalId')),
      ...inputs.consents.map(named('consents', 'consentId')),
      ...inputs.redactionReviews.map(named('redaction-reviews', 'reviewId')),
      ...inputs.revocations.map(named('revocations', 'revocationId')),
    ];
  }

  // ── Internals ─────────────────────────────────────────────────────────────

  #propose(fields: ProposedAction, proposerId: string, documents: readonly DraftDocument[], adoptedFrom: Adoption | null): ProtectedAction {
    if (!this.store.matters.has(fields.matterId)) throw new Error(`unknown matter ${fields.matterId}`);
    if (new Set(documents.map((d) => d.name)).size !== documents.length) throw new Error('document names must be unique');
    const actionId = this.#id('act');
    const records = documents.map((d) => documentRecord(d.name, d.content, this.#salt(d.name)));
    const action: ProtectedAction = Object.freeze({
      type: 'ProtectedAction',
      version: 1,
      actionId,
      matterId: fields.matterId,
      kind: fields.kind,
      proposerId,
      summary: fields.summary,
      recipient: fields.recipient,
      documents: records.map((d) => ({ name: d.name, commitment: hashOf(d) })),
      adoptedFrom,
    });
    this.store.actions.set(actionId, action);
    this.store.documents.set(actionId, records);
    this.store.authorizations.set(actionId, new Authorization(fields.matterId, actionId, { actorId: proposerId, at: this.#now() }));
    return action;
  }

  #storeInputs(input: GateInput): GateInputRefs {
    const refs = (records: readonly object[]) => records.map((record) => this.#remember(record));
    return {
      now: input.now,
      registeredPolicyHash: input.registeredPolicyHash,
      policy: this.#remember(input.policy),
      matter: { matterId: input.matter.matterId, status: input.matter.status },
      action: this.#remember(input.action),
      approvals: refs(input.approvals),
      consents: refs(input.consents),
      redactionReviews: refs(input.redactionReviews),
      revocations: refs(input.revocations),
      executionCount: input.executionCount,
    };
  }

  #resolveInputs(refs: GateInputRefs): GateInput {
    const get = <T>(hash: Hash) => this.#content(hash) as T;
    return {
      now: refs.now,
      registeredPolicyHash: refs.registeredPolicyHash,
      policy: get<Policy>(refs.policy),
      matter: refs.matter,
      action: get<ProtectedAction>(refs.action),
      approvals: refs.approvals.map((h) => get<Approval>(h)),
      consents: refs.consents.map((h) => get<Consent>(h)),
      redactionReviews: refs.redactionReviews.map((h) => get<RedactionReview>(h)),
      revocations: refs.revocations.map((h) => get<Revocation>(h)),
      executionCount: refs.executionCount,
    };
  }

  /** Re-run the decision function on the recorded inputs; refuse to go on unless it reproduces the record. */
  #replay(evaluation: SignedRecord<ReleaseGateEvaluation>): SignedRecord<ReplayVerification> {
    const replayed = evaluateGate(this.#resolveInputs(evaluation.body.inputs));
    if (!sameResult(replayed, evaluation.body)) {
      throw new Error('refusing to release: the gate does not reproduce the recorded decision on its recorded inputs');
    }
    return signRecord(this.#keys, 'records', {
      type: 'ReplayVerification',
      version: 1,
      evaluation: hashOf(evaluation),
      decisionFunction: DECISION_FUNCTION,
      replayedAt: this.#now(),
      reproduced: true,
      decision: replayed.decision,
    } satisfies ReplayVerification);
  }

  #export(actionId: string, { by, recipient, disclosure = 'full' }: ExportOptions): EvidencePackage {
    const authorization = this.#authorization(actionId);
    const evaluation = this.#evaluation(actionId);
    const replay = this.store.replays.get(actionId);
    if (replay === undefined) throw new Error(`${actionId} has no replay verification`);
    if (this.revocations.isKeyRevoked(this.#keys.keyIdFor('records'))) {
      throw new Error('refusing to export: the records signing key has been revoked');
    }
    const at = this.#now();
    const matterLedgerRecord = signRecord(this.#keys, 'records', {
      type: 'MatterLedgerRecord',
      version: 1,
      matterId: authorization.matterId,
      actionId,
      head: authorization.ledger.head,
      eventCount: authorization.ledger.events.length,
      state: authorization.state,
      recordedAt: at,
    } satisfies MatterLedgerRecord);
    const pkg = buildEvidencePackage(this.#keys, {
      packageId: this.#id('pkg'),
      matterId: authorization.matterId,
      actionId,
      createdAt: at,
      exportedBy: by,
      recipient,
      disclosure,
      gateEvaluation: evaluation,
      replayVerification: replay,
      matterLedgerRecord,
      events: authorization.ledger.events,
      supporting: this.supportingEntries(evaluation.body.inputs),
      documents: this.store.documents.get(actionId) ?? [],
      revocationList: this.revocations.signedList(this.#keys, at),
    });
    this.store.packages.set(pkg.manifest.body.packageId, pkg);
    return pkg;
  }

  #refuseIfRevokedSinceDecision(evaluation: SignedRecord<ReleaseGateEvaluation>): void {
    const inputs = evaluation.body.inputs;
    const accounted = this.#accounted(inputs);
    const withdrawn = [hashOf(evaluation), ...reliedOn(inputs)].filter((h) => this.revocations.isRevoked(h) && !accounted.has(h));
    if (withdrawn.length > 0) throw new Error(`refusing to export: revoked after the decision: ${withdrawn.join(', ')}`);
  }

  /** Records the gate already knew were revoked when it decided. */
  #accounted(inputs: GateInputRefs): Set<Hash> {
    return new Set(inputs.revocations.map((h) => (this.#content(h) as Revocation).targetHash));
  }

  #revocation(targetHash: Hash, reason: string, by: string): Revocation {
    const revocation: Revocation = Object.freeze({
      type: 'Revocation',
      version: 1,
      revocationId: this.#id('rev'),
      targetHash,
      reason,
      revokedBy: by,
      revokedAt: this.#now(),
    });
    this.revocations.add(revocation);
    return revocation;
  }

  #remember(record: unknown): Hash {
    const hash = hashOf(record);
    this.store.content.set(hash, record);
    return hash;
  }

  #content(hash: Hash): unknown {
    if (!this.store.content.has(hash)) throw new Error(`record ${hash} is not in the store`);
    return this.store.content.get(hash);
  }

  #authorization(actionId: string): Authorization {
    const authorization = this.store.authorizations.get(actionId);
    if (authorization === undefined) throw new Error(`unknown action ${actionId}`);
    return authorization;
  }

  #action(actionId: string): ProtectedAction {
    const action = this.store.actions.get(actionId);
    if (action === undefined) throw new Error(`unknown action ${actionId}`);
    return action;
  }

  #evaluation(actionId: string): SignedRecord<ReleaseGateEvaluation> {
    const evaluation = this.store.evaluations.get(actionId);
    if (evaluation === undefined) throw new Error(`${actionId} has not been through the release gate`);
    return evaluation;
  }

  #expect(actionId: string, state: AuthorizationState): Authorization {
    return this.#expectOneOf(actionId, [state]);
  }

  #expectOneOf(actionId: string, states: readonly AuthorizationState[]): Authorization {
    const authorization = this.#authorization(actionId);
    if (!states.includes(authorization.state)) {
      throw new Error(`${actionId} is ${authorization.state}; this step needs ${states.join(' or ')}`);
    }
    return authorization;
  }

  #id(prefix: string): string {
    const n = (this.#counters.get(prefix) ?? 0) + 1;
    this.#counters.set(prefix, n);
    return `${prefix}-${String(n).padStart(4, '0')}`;
  }

  #now(): string {
    return this.#clock();
  }
}

/** The records a decision relied on. */
function reliedOn(inputs: GateInputRefs): Hash[] {
  return [inputs.policy, inputs.action, ...inputs.approvals, ...inputs.consents, ...inputs.redactionReviews];
}
