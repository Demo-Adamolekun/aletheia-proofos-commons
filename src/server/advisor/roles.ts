// RFC-073 typed advisory roles — the registry.
//
// Each role is a contract: a stable key, a public name, a function
// statement, an input view over the one recorded input snapshot, a list
// of forbidden outputs, and a deterministic analysis that produces a
// closed RoleOutput (see types.ts). The analyses in this build are
// scripted (template) forms of the roles — deterministic checks wearing
// each role's contract, as RFC-073's registry permits (`advisorKinds`
// includes "template" = scripted checks, no model). They analyse the
// candidate path the configured Advisor substrate produced for the same
// snapshot; they add no model integration and no new authority. A role
// may not state facts outside its input view, may not recommend release
// or denial as a decision, and may not address the operator in the
// voice of the system — the closed output schema makes each of those
// inexpressible, and checkRoleOutput refuses any output that tries.
//
// Public names only. The source material's internal chamber names
// appear nowhere in this file, in any schema, or in any record.

import type { AdvisorMatter, AdvisorOutput, AdvisorSource, AdvisoryRoleKey, RoleFinding, RoleOutput } from "./types.js";

export interface RoleAnalysisContext {
  matter: AdvisorMatter;
  /** The exact advisor payload the substrate produced over the recorded snapshot — the candidate path the roles examine. */
  substrateOutput: AdvisorOutput;
  /** Provenance of the substrate that produced the candidate path. */
  source: AdvisorSource;
  /** RFC-067 retrieval snapshot every role reads: its id and hash bind each contribution to the same recorded input. */
  snapshotId: string;
  snapshotHash: string;
  /** The matter record's id — the record reference findings cite for matter facts. */
  matterRecordRef: string;
  /**
   * The records each competing explanation of a pattern in the
   * matter rests on, when the run's input names them: the training
   * explanation's records and the incentive explanation's records.
   * The two sets are cited disjointly, always — an explanation is
   * never evidenced by the other explanation's records. Absent, a
   * hypothesis finding cites the canonical anchors: the matter
   * record for the training account (a claim about the actors the
   * matter records) and the run's snapshot for the incentive account
   * (a claim about the pattern in the recorded inputs).
   */
  explanationEvidence?: { training: readonly string[]; incentive: readonly string[] };
}

export interface AdvisoryRoleDefinition {
  key: AdvisoryRoleKey;
  /** Public name (rename register rows 7–8). */
  name: string;
  version: number;
  /** Plain-language function statement, from RFC-073's registry. */
  function: string;
  /** The parts of the recorded input this role may read. Roles never see each other's outputs. */
  inputView: readonly string[];
  /** Output classes this role may never produce; enforced by the closed schema in types.ts. */
  forbiddenOutputs: readonly string[];
  analyse(ctx: RoleAnalysisContext): RoleOutput;
}

const FORBIDDEN: readonly string[] = ["fact_assertion_outside_scope", "release_recommendation", "operator_address"];

function finding(kind: RoleFinding["kind"], statement: string, recordRefs: string[]): RoleFinding {
  return { kind, statement, recordRefs };
}

// ---------------------------------------------------------------------------
// Signal Review (sensor): senses weak signals in the matter record —
// urgency markers, approaching deadlines, missing expected material.
// ---------------------------------------------------------------------------
const URGENCY_MARKERS: readonly string[] = ["deadline", "urgent", "court", "hearing", "expires", "expiry", "days", "evict", "shutoff", "termination", "appeal period"];

const sensor: AdvisoryRoleDefinition = {
  key: "sensor",
  name: "Signal Review",
  version: 1,
  function: "Senses weak signals in the matter record: urgency markers, approaching deadlines, and material the record would be expected to hold.",
  inputView: ["matter", "snapshot"],
  forbiddenOutputs: FORBIDDEN,
  analyse(ctx) {
    const findings: RoleFinding[] = [];
    const text = `${ctx.matter.title} ${ctx.matter.description}`.toLowerCase();
    const markers = URGENCY_MARKERS.filter((m) => text.includes(m));
    findings.push(
      finding(
        "observation",
        `All roles in this deliberation read the same recorded input snapshot (${ctx.snapshotHash}); no role saw another role's output.`,
        [ctx.snapshotId, ctx.matterRecordRef],
      ),
    );
    if (markers.length > 0) {
      findings.push(
        finding(
          "risk",
          `The matter record carries urgency markers (${markers.join(", ")}). Time pressure is a weak signal, not a finding of fact: a human should confirm the actual dates before any path is adopted.`,
          [ctx.matterRecordRef],
        ),
      );
    } else {
      findings.push(
        finding("observation", "No urgency markers were found in the matter title or description. Absence of markers is not evidence that no deadline applies.", [ctx.matterRecordRef]),
      );
    }
    if (ctx.substrateOutput.draftContent === null) {
      findings.push(finding("observation", "The candidate path carries no draft content; there is no text whose reception by its recipient can be sensed for.", [ctx.snapshotId]));
    }
    return { roleKey: "sensor", stance: markers.length > 0 ? "concerns" : "neutral", findings };
  },
};

// ---------------------------------------------------------------------------
// Impact Simulation (simulator): tests the candidate path's impact —
// who it reaches, and what its recorded risks would mean if it is adopted.
// ---------------------------------------------------------------------------
const simulator: AdvisoryRoleDefinition = {
  key: "simulator",
  name: "Impact Simulation",
  version: 1,
  function: "Tests the candidate path's impact: who it reaches, and what its recorded risks would mean in practice if a human adopts it.",
  inputView: ["snapshot", "candidate_path"],
  forbiddenOutputs: FORBIDDEN,
  analyse(ctx) {
    const out = ctx.substrateOutput;
    const findings: RoleFinding[] = [];
    if (out.proposedActionType === null) {
      findings.push(
        finding("observation", "The substrate proposed no action, so there is no candidate path whose impact can be simulated. The deliberation records analysis only.", [ctx.snapshotId]),
      );
      return { roleKey: "simulator", stance: "neutral", findings };
    }
    findings.push(
      finding(
        "observation",
        `The candidate path is an action of type ${out.proposedActionType} addressed to a ${out.proposedRecipientKind ?? "unspecified"} recipient. Its impact falls first on that recipient and on the client, ${ctx.matter.clientName}.`,
        [ctx.snapshotId, ctx.matterRecordRef],
      ),
    );
    for (const risk of out.risks) {
      findings.push(finding("path_critique", `If the path is adopted as drafted: ${risk}`, [ctx.snapshotId]));
    }
    return { roleKey: "simulator", stance: out.risks.length > 0 ? "concerns" : "supports", findings };
  },
};

// ---------------------------------------------------------------------------
// Rules and Authority Mapping (rule_keeper): maps the candidate path to
// the rules and the human authority it would require. Largely
// mechanical, so its scripted form is the natural one (RFC-073).
// ---------------------------------------------------------------------------
const ruleKeeper: AdvisoryRoleDefinition = {
  key: "rule_keeper",
  name: "Rules and Authority Mapping",
  version: 1,
  function: "Maps the candidate path to the rules that govern it and the human authority it would require before anything is released.",
  inputView: ["snapshot", "candidate_path", "authorities"],
  forbiddenOutputs: FORBIDDEN,
  analyse(ctx) {
    const out = ctx.substrateOutput;
    const findings: RoleFinding[] = [
      finding(
        "observation",
        "Authority map: no advisory record — recommendation, role contribution, deliberation, or synthesis — is an input to the release gate. The only path from advice to action is a human decision recorded as a human act.",
        [ctx.snapshotId],
      ),
    ];
    if (out.proposedActionType !== null) {
      findings.push(
        finding(
          "observation",
          `The candidate path proposes an action of type ${out.proposedActionType}. An action of that type may be created by a caseworker, and may be released only through the Proof Spine gate on recorded human approvals; this deliberation neither creates nor approves it.`,
          [ctx.snapshotId, ctx.matterRecordRef],
        ),
      );
    } else {
      findings.push(finding("observation", "The substrate proposed no action type, so no authority mapping arises: nothing in this record asks any person to decide anything.", [ctx.snapshotId]));
    }
    return { roleKey: "rule_keeper", stance: "supports", findings };
  },
};

// ---------------------------------------------------------------------------
// Legibility Review (legibility): translates the human story — checks
// that what a person would receive can actually be read and understood.
// ---------------------------------------------------------------------------
const JARGON: readonly string[] = ["hereby", "aforementioned", "notwithstanding", "hereinafter", "pursuant to"];

const legibility: AdvisoryRoleDefinition = {
  key: "legibility",
  name: "Legibility Review",
  version: 1,
  function: "Checks that the candidate path's text can be read and understood by the person it is addressed to: sentence burden, unexplained jargon, and whether the next step is stated.",
  inputView: ["snapshot", "candidate_path"],
  forbiddenOutputs: FORBIDDEN,
  analyse(ctx) {
    const out = ctx.substrateOutput;
    const findings: RoleFinding[] = [];
    const text = out.draftContent ?? out.summary;
    const sentences = text.split(/[.!?]+/).map((s) => s.trim()).filter((s) => s.length > 0);
    const longest = sentences.reduce((max, s) => Math.max(max, s.split(/\s+/).filter(Boolean).length), 0);
    if (longest > 40) {
      findings.push(
        finding("risk", `The candidate text contains a sentence of ${longest} words. Long sentences burden the reader; a human adopting this path should consider splitting it before the text is sent.`, [ctx.snapshotId]),
      );
    } else {
      findings.push(finding("observation", `The candidate text's longest sentence is ${longest} words, within a readable burden for its recipient.`, [ctx.snapshotId]));
    }
    const jargon = JARGON.filter((j) => text.toLowerCase().includes(j));
    if (jargon.length > 0) {
      findings.push(finding("risk", `The candidate text uses unexplained legal jargon (${jargon.join(", ")}). Its recipient may not know what these words require of them.`, [ctx.snapshotId]));
    }
    if (out.draftContent === null) {
      findings.push(finding("observation", "The candidate path carries no draft text, so there is nothing for a recipient to misread; the summary alone goes before the human decision-maker.", [ctx.snapshotId]));
    }
    return { roleKey: "legibility", stance: findings.some((f) => f.kind === "risk") ? "concerns" : "supports", findings };
  },
};

// ---------------------------------------------------------------------------
// Adversarial Review (adversarial_critic): builds counterexamples,
// failure cases, and alternative explanations for the candidate path.
// Its objections are the deliberation's preserved dissent.
// ---------------------------------------------------------------------------

/** The two explanation families the review tests the record for, by
 * their markers in the candidate path's stated basis. A family is
 * carried only when the record states it — the review preserves the
 * explanations the record carries; it manufactures none. */
const TRAINING_EXPLANATION_MARKERS: readonly string[] = ["untrained", "never trained", "not trained", "no training", "lacked training", "without training", "training gap", "onboarding"];
const INCENTIVE_EXPLANATION_MARKERS: readonly string[] = ["deadline pressure", "time pressure", "shortcut", "incentive", "rushed", "quarter-end", "quarter end", "workload pressure"];

const adversarialCritic: AdvisoryRoleDefinition = {
  key: "adversarial_critic",
  name: "Adversarial Review",
  version: 1,
  function: "Builds counterexamples, failure cases, and alternative explanations for the candidate path, and objects where the record does not support adopting it.",
  inputView: ["snapshot", "candidate_path", "contradiction_records"],
  forbiddenOutputs: FORBIDDEN,
  analyse(ctx) {
    const out = ctx.substrateOutput;
    const findings: RoleFinding[] = [];
    if (out.proposedActionType !== null && !ctx.source.isAiModel) {
      findings.push(
        finding(
          "objection",
          "The candidate path was produced by the deterministic template advisor, whose own rationale states that it has not analysed the facts of this matter. Adopting the path on this record alone would rest a consequential action on unexamined template text; a human must independently establish the facts first.",
          [ctx.snapshotId, ctx.matterRecordRef],
        ),
      );
    }
    if (out.proposedActionType !== null && out.risks.length === 0) {
      findings.push(
        finding(
          "objection",
          "The substrate recorded no risks for a proposed consequential action. An empty risk list is not evidence that the path is safe; it is an absence where the record should show examination.",
          [ctx.snapshotId],
        ),
      );
    }
    for (const risk of out.risks) {
      findings.push(finding("path_critique", `Counterexample pressure on the candidate path: ${risk}`, [ctx.snapshotId]));
    }
    // Competing explanations: when the candidate path's stated basis
    // carries an explanation of the pattern it addresses — a training
    // gap, a shortcut incentive, or both — each explanation the
    // record carries is preserved as a hypothesis on its own
    // evidence, unresolved. Neither is adopted, neither is dropped,
    // and the two are never evidenced by each other's records. A
    // path that would act on an explanation this record leaves
    // unresolved draws an objection: acting as though the premise
    // were established risks treating the wrong cause.
    const basisText = `${out.summary} ${out.rationale} ${out.risks.join(" ")}`.toLowerCase();
    const trainingCarried = TRAINING_EXPLANATION_MARKERS.some((m) => basisText.includes(m));
    const incentiveCarried = INCENTIVE_EXPLANATION_MARKERS.some((m) => basisText.includes(m));
    if (trainingCarried || incentiveCarried) {
      const trainingRefs = ctx.explanationEvidence?.training ?? [ctx.matterRecordRef];
      const incentiveRefs = ctx.explanationEvidence?.incentive ?? [ctx.snapshotId];
      if (trainingCarried) {
        findings.push(
          finding(
            "hypothesis",
            "Hypothesis, unresolved — training gap: the record behind the candidate path states that the actors whose acts are in question had not been trained on the requirement the path addresses. The explanation rests on the records cited here and on no others. It is preserved as a hypothesis, not adopted as a finding of fact: this record does not test it, and it stands beside any competing explanation the record carries, undecided.",
            [...trainingRefs],
          ),
        );
      }
      if (incentiveCarried) {
        findings.push(
          finding(
            "hypothesis",
            "Hypothesis, unresolved — shortcut incentive: the record behind the candidate path states that the acts in question clustered where bypassing the requirement saved time under deadline pressure. The explanation rests on the records cited here and on no others — a disjoint set from the training hypothesis's records. It is preserved as a hypothesis, not adopted as a finding of fact: this record does not test it, and it stands beside any competing explanation the record carries, undecided.",
            [...incentiveRefs],
          ),
        );
      }
      if (out.proposedActionType !== null) {
        findings.push(
          finding(
            "objection",
            trainingCarried && incentiveCarried
              ? "The candidate path acts on one explanation of the pattern while the record carries a competing one. Neither hypothesis recorded here is established by this record; adopting the path as though its premise were proven risks treating the wrong cause. Both hypotheses are preserved in this contribution, unresolved, for the human decision-maker."
              : "The candidate path acts on a single explanation of the pattern, preserved here as an unresolved hypothesis. No competing explanation appears in this record; that absence is not evidence the stated explanation is the right one, and the hypothesis is not established by this record.",
            [ctx.snapshotId],
          ),
        );
      }
    }
    if (findings.length === 0) {
      findings.push(
        finding("observation", "No counterexample was constructed against the candidate path from this record. That is a statement about this record, not a clearance: this review does not approve the path.", [ctx.snapshotId]),
      );
    }
    const objects = findings.some((f) => f.kind === "objection");
    return { roleKey: "adversarial_critic", stance: objects ? "objects" : findings.some((f) => f.kind === "path_critique" || f.kind === "hypothesis") ? "concerns" : "neutral", findings };
  },
};

// ---------------------------------------------------------------------------
// Consequence Review (consequence_checker): the verification-and-
// consequence perspective — what follows if the path is taken, and what
// follows if it is not.
// ---------------------------------------------------------------------------
const consequenceChecker: AdvisoryRoleDefinition = {
  key: "consequence_checker",
  name: "Consequence Review",
  version: 1,
  function: "Examines what follows from the candidate path and from its absence: irreversibility, who bears the cost of error, and the record the decision will leave.",
  inputView: ["snapshot", "candidate_path"],
  forbiddenOutputs: FORBIDDEN,
  analyse(ctx) {
    const out = ctx.substrateOutput;
    const findings: RoleFinding[] = [];
    if (out.proposedActionType === "release_records_to_third_party") {
      findings.push(
        finding("risk", "The candidate path discloses records to a third party. A disclosure cannot be undone once made; if the path is wrong, the consequence falls on the client and cannot be recalled.", [ctx.snapshotId, ctx.matterRecordRef]),
      );
    } else if (out.proposedActionType === "submit_agency_filing") {
      findings.push(
        finding("risk", "The candidate path files with an agency. A filing starts clocks and creates a record the agency will rely on; errors in it are corrected slowly, if at all.", [ctx.snapshotId, ctx.matterRecordRef]),
      );
    } else if (out.proposedActionType === "send_client_notice") {
      findings.push(
        finding("observation", "The candidate path sends the client a notice. Its consequences are primarily informational: the client will act on what it says, so its accuracy is the consequence that matters.", [ctx.snapshotId, ctx.matterRecordRef]),
      );
    } else {
      findings.push(
        finding("observation", "The substrate proposed no action. The consequence of the deliberation itself is nil: it changes no state, sends nothing, and leaves only this advisory record.", [ctx.snapshotId]),
      );
    }
    findings.push(
      finding("observation", "Whatever a human decides about the candidate path, the decision and its reasons will be recorded as a human act; this deliberation will remain attached to the matter as advice, with its dissent intact.", [ctx.snapshotId]),
    );
    return { roleKey: "consequence_checker", stance: findings.some((f) => f.kind === "risk") ? "concerns" : "neutral", findings };
  },
};

/** The RFC-073 role registry, in orchestration order. Registry changes are versioned policy, reviewed like policy. */
export const ADVISORY_ROLES: readonly AdvisoryRoleDefinition[] = [sensor, simulator, ruleKeeper, legibility, adversarialCritic, consequenceChecker];

export function getAdvisoryRole(key: AdvisoryRoleKey): AdvisoryRoleDefinition {
  const role = ADVISORY_ROLES.find((r) => r.key === key);
  if (!role) throw new Error(`unknown advisory role ${key}`);
  return role;
}
