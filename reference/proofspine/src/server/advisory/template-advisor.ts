/**
 * The deterministic template advisor. The proof path works with no AI at all:
 * this advisor runs end to end with the same gate, records and exports, and
 * the same matter facts always produce the same recommendation.
 */
import { hashOf } from '../proofspine/canonical.ts';
import type { Advisor, MatterFacts, Recommendation } from './advisor.ts';

interface Template {
  readonly actionKind: string;
  readonly summary: (matter: MatterFacts) => string;
  readonly rationale: readonly string[];
}

const TEMPLATES: { readonly [matterKind: string]: Template } = {
  benefits_review: {
    actionKind: 'release_documents',
    summary: (m) => `Release the redacted review file for ${m.title} to ${m.recipient}`,
    rationale: [
      'A benefits review closes with the decision file going to the representative of record.',
      'Release is a protected action: it must pass the release gate (approvals, consent, redaction review, policy).',
    ],
  },
  licensing_decision: {
    actionKind: 'release_documents',
    summary: (m) => `Release the licensing decision for ${m.title} to ${m.recipient}`,
    rationale: [
      'A licensing decision is communicated to the applicant once it is final.',
      'Release is a protected action: it must pass the release gate (approvals, consent, redaction review, policy).',
    ],
  },
};

export class TemplateAdvisor implements Advisor {
  readonly name = 'template-advisor/1';

  recommend(matter: MatterFacts): readonly Recommendation[] {
    const template = TEMPLATES[matter.kind];
    if (template === undefined) return [];
    const suggestion = {
      advisor: this.name,
      matterId: matter.matterId,
      suggestedAction: {
        kind: template.actionKind,
        summary: template.summary(matter),
        recipient: matter.recipient,
        documents: [...matter.documents],
      },
      rationale: [
        ...template.rationale,
        matter.consentOnFile
          ? 'Consent appears to be on file; the gate will check that it covers this release and is current.'
          : 'No consent is on file; the gate will deny release until consent is recorded.',
      ],
    };
    return [Object.freeze({ recommendationId: `rec-${hashOf(suggestion).slice(7, 19)}`, advisoryOnly: true, ...suggestion })];
  }
}
