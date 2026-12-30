// OII — Organizational Integrity Index, research-layer computation
// (directive §15; Stage 4 research programme reinstated 2026-12-24
// under guardrails). Pure layer: input validation, evidence
// coverage, abstention, the weighted score with its decomposition,
// and the uncertainty that must accompany any score.
//
// The guardrails are enforced in this module, not in commentary:
//  - the subject must declare itself a synthetic organization —
//    any other subject kind is refused, and a person is refused
//    outright; no shape in this module scores a person;
//  - a result has no score-only form: score, uncertainty, and
//    evidence coverage are sibling fields of one result object,
//    and below the coverage threshold the computation abstains
//    and returns no score;
//  - validationStatus and claimScope are constants of the method
//    ("unvalidated" / "research_only"), never caller-supplied, so
//    no output of this module can present itself as validated or
//    as establishing creditworthiness;
//  - the M0-quarantined constructs are absent: nothing here
//    computes, names, or exports one.
//
// All arithmetic is integer arithmetic over recorded inputs, so a
// result re-derives from its own record with no rounding drift.

export const OII_METHOD_VERSION = "oii-research/1";

/** Minimum overall evidence coverage (permille) for a score. */
export const OII_MIN_COVERAGE_PERMILLE = 500;

export type OiiDimensionKey =
  | "governanceAccountability"
  | "compliancePerformance"
  | "controlEffectiveness"
  | "evidenceReliability"
  | "incentiveAlignment"
  | "remediationEffectiveness"
  | "organizationalAdaptability";

/**
 * Experimental weights, programme v1 (sum 100). Directive §15
 * names the dimensions as potential dimensions and directs that
 * initial weights be treated as experimental; it states no numeric
 * weights. These are set by the programme specification
 * (docs/research/oii/OII_PROGRAMME.md §1) and are recorded in
 * every result so a score is never separated from the weights
 * that produced it.
 */
export const OII_DIMENSION_WEIGHTS: Readonly<Record<OiiDimensionKey, number>> = {
  governanceAccountability: 18,
  compliancePerformance: 18,
  controlEffectiveness: 16,
  evidenceReliability: 16,
  incentiveAlignment: 10,
  remediationEffectiveness: 12,
  organizationalAdaptability: 10,
};

const DIMENSION_KEYS = Object.keys(OII_DIMENSION_WEIGHTS) as OiiDimensionKey[];

export interface OiiDimensionInput {
  /** Human-supplied recorded value for the dimension, integer 0–100. */
  value: number;
  /** Evidence items observed for the dimension, integer ≥ 0. */
  evidenceObserved: number;
  /** Evidence items expected for the dimension, integer ≥ 1. */
  evidenceExpected: number;
}

export interface OiiAssessmentInput {
  subjectKind: string;
  subjectId: string;
  subjectLabel: string;
  dimensions: Partial<Record<OiiDimensionKey, OiiDimensionInput>>;
}

export interface OiiDimensionResult {
  dimension: OiiDimensionKey;
  value: number;
  weight: number;
  evidenceObserved: number;
  evidenceExpected: number;
  /** Coverage in permille (floor), capped at 1000. */
  coveragePermille: number;
  /** Weighted contribution to the score numerator (value × weight). */
  contribution: number;
}

export interface OiiResult {
  methodVersion: string;
  subjectKind: "synthetic_organization";
  subjectId: string;
  outcome: "scored" | "abstained_evidence_inadequate";
  /** Null exactly when the assessment abstained. Never present
   *  without the coverage and uncertainty fields beside it. */
  score: number | null;
  uncertainty: { halfWidth: number; interval: [number, number] | null };
  evidenceCoverage: { overallPermille: number; perDimension: OiiDimensionResult[] };
  weights: Readonly<Record<OiiDimensionKey, number>>;
  validationStatus: "unvalidated";
  claimScope: "research_only";
}

export class OiiError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = "OiiError";
  }
}

const INPUT_FIELDS = new Set(["subjectKind", "subjectId", "subjectLabel", "dimensions"]);
const DIMENSION_FIELDS = new Set(["value", "evidenceObserved", "evidenceExpected"]);

function isInt(n: unknown): n is number {
  return typeof n === "number" && Number.isSafeInteger(n);
}

export function validateOiiInput(input: OiiAssessmentInput): void {
  if (typeof input !== "object" || input === null) {
    throw new OiiError("OII_INPUT_INVALID", "OII assessment input must be an object.");
  }
  for (const key of Object.keys(input)) {
    if (!INPUT_FIELDS.has(key)) {
      throw new OiiError("OII_FIELD_UNKNOWN", `Unknown OII assessment field: ${key}`);
    }
  }
  if (input.subjectKind === "person" || input.subjectKind === "individual") {
    throw new OiiError(
      "OII_SUBJECT_FORBIDDEN",
      "OII never scores a person. The subject of an OII assessment is a synthetic organization.",
    );
  }
  if (input.subjectKind !== "synthetic_organization") {
    throw new OiiError(
      "OII_SUBJECT_NOT_SYNTHETIC",
      "OII assessments run on synthetic organizations only (subjectKind must be \"synthetic_organization\").",
    );
  }
  if (typeof input.subjectId !== "string" || input.subjectId.length === 0) {
    throw new OiiError("OII_SUBJECT_ID_INVALID", "subjectId must be a non-empty string.");
  }
  if (typeof input.dimensions !== "object" || input.dimensions === null) {
    throw new OiiError("OII_DIMENSIONS_INVALID", "dimensions must be an object.");
  }
  for (const key of Object.keys(input.dimensions)) {
    if (!DIMENSION_KEYS.includes(key as OiiDimensionKey)) {
      throw new OiiError("OII_DIMENSION_UNKNOWN", `Unknown OII dimension: ${key}`);
    }
    const d = (input.dimensions as Record<string, unknown>)[key] as Record<string, unknown>;
    for (const field of Object.keys(d)) {
      if (!DIMENSION_FIELDS.has(field)) {
        throw new OiiError("OII_FIELD_UNKNOWN", `Unknown OII dimension field: ${key}.${field}`);
      }
    }
    if (!isInt(d.value) || (d.value as number) < 0 || (d.value as number) > 100) {
      throw new OiiError("OII_VALUE_INVALID", `Dimension ${key}: value must be an integer 0–100.`);
    }
    if (!isInt(d.evidenceExpected) || (d.evidenceExpected as number) < 1) {
      throw new OiiError("OII_EVIDENCE_INVALID", `Dimension ${key}: evidenceExpected must be an integer ≥ 1.`);
    }
    if (
      !isInt(d.evidenceObserved) ||
      (d.evidenceObserved as number) < 0 ||
      (d.evidenceObserved as number) > (d.evidenceExpected as number)
    ) {
      throw new OiiError(
        "OII_EVIDENCE_INVALID",
        `Dimension ${key}: evidenceObserved must be an integer between 0 and evidenceExpected.`,
      );
    }
  }
}

export function computeOiiAssessment(input: OiiAssessmentInput): OiiResult {
  validateOiiInput(input);
  const perDimension: OiiDimensionResult[] = [];
  let totalObserved = 0;
  let totalExpected = 0;
  for (const key of DIMENSION_KEYS) {
    const d = input.dimensions[key];
    if (!d) continue;
    totalObserved += d.evidenceObserved;
    totalExpected += d.evidenceExpected;
    perDimension.push({
      dimension: key,
      value: d.value,
      weight: OII_DIMENSION_WEIGHTS[key],
      evidenceObserved: d.evidenceObserved,
      evidenceExpected: d.evidenceExpected,
      coveragePermille: Math.min(1000, Math.floor((1000 * d.evidenceObserved) / d.evidenceExpected)),
      contribution: d.value * OII_DIMENSION_WEIGHTS[key],
    });
  }
  const overallPermille =
    totalExpected === 0 ? 0 : Math.floor((1000 * totalObserved) / totalExpected);
  // Uncertainty heuristic (experimental; programme spec §3): a base
  // half-width of 5 for measurement error, widening as coverage
  // falls, capped at 45. It expresses measurement incompleteness;
  // it is not a statistical confidence interval.
  const halfWidth = Math.min(45, 5 + Math.round(((1000 - overallPermille) * 35) / 1000));
  const base = {
    methodVersion: OII_METHOD_VERSION,
    subjectKind: "synthetic_organization" as const,
    subjectId: input.subjectId,
    evidenceCoverage: { overallPermille, perDimension },
    weights: OII_DIMENSION_WEIGHTS,
    validationStatus: "unvalidated" as const,
    claimScope: "research_only" as const,
  };
  if (overallPermille < OII_MIN_COVERAGE_PERMILLE) {
    return {
      ...base,
      outcome: "abstained_evidence_inadequate",
      score: null,
      uncertainty: { halfWidth, interval: null },
    };
  }
  let numerator = 0;
  let weightSum = 0;
  for (const row of perDimension) {
    if (row.coveragePermille === 0) continue;
    numerator += row.contribution;
    weightSum += row.weight;
  }
  const score = weightSum === 0 ? null : Math.round(numerator / weightSum);
  if (score === null) {
    return {
      ...base,
      outcome: "abstained_evidence_inadequate",
      score: null,
      uncertainty: { halfWidth, interval: null },
    };
  }
  return {
    ...base,
    outcome: "scored",
    score,
    uncertainty: {
      halfWidth,
      interval: [Math.max(0, score - halfWidth), Math.min(100, score + halfWidth)],
    },
  };
}

/**
 * Shared research-claim guard for both Stage 4 programmes. Refuses
 * text that asserts what the guardrails forbid claiming: the
 * creditworthiness of an organization, the moral or psychological
 * worth of a person or institution, or the investment superiority
 * of a research result. This is a wording guard for programme
 * outputs, not a general content filter.
 */
const FORBIDDEN_CLAIM_PATTERNS: ReadonlyArray<{ pattern: RegExp; reason: string }> = [
  { pattern: /credit[\s-]?worth/i, reason: "creditworthiness claims require validation neither programme has" },
  { pattern: /moral worth|psychological worth|worth of (a|the|any) (person|institution|organi[sz]ation)/i, reason: "no programme assigns moral or psychological worth" },
  { pattern: /(investment|portfolio|strategy|model)\s+superior/i, reason: "superiority claims require demonstrated research value" },
  { pattern: /superior (returns|performance|results)/i, reason: "superiority claims require demonstrated research value" },
];

export function validateResearchClaimText(text: string): void {
  for (const { pattern, reason } of FORBIDDEN_CLAIM_PATTERNS) {
    if (pattern.test(text)) {
      throw new OiiError("RESEARCH_CLAIM_FORBIDDEN", `Forbidden research claim (${reason}): ${pattern}`);
    }
  }
}
