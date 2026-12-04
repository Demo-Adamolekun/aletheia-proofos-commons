/**
 * The advisory layer: "Advisor (template or AI) recommends only (advisoryOnly)".
 *
 * An advisor reads a matter and recommends. It cannot approve, release, sign
 * or change any record that matters, and that is architectural, not a policy
 * promise: no module in src/server/advisory may import the gate, the executor,
 * the key service, the state machine or the records, and
 * test/advisory-boundary.test.ts fails if one does. That covers any future AI
 * advisor placed here too.
 *
 * A recommendation affects the record only when a person adopts it
 * (ProofSpine.adoptRecommendation). It then starts as a draft protected action
 * proposed by that person, on the same approval path as any other proposal.
 */

/** What an advisor may see about a matter. */
export interface MatterFacts {
  readonly matterId: string;
  readonly title: string;
  readonly kind: string;
  readonly recipient: string;
  readonly documents: readonly string[];
  readonly consentOnFile: boolean;
}

export interface Recommendation {
  readonly recommendationId: string;
  readonly advisor: string;
  readonly advisoryOnly: true;
  readonly matterId: string;
  readonly suggestedAction: {
    readonly kind: string;
    readonly summary: string;
    readonly recipient: string;
    readonly documents: readonly string[];
  };
  readonly rationale: readonly string[];
}

export interface Advisor {
  readonly name: string;
  recommend(matter: MatterFacts): readonly Recommendation[];
}
