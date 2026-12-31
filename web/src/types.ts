// Shared shapes for the AgentCounselor web client. These mirror the server's
// public JSON views (src/server/domain/*, src/server/routes.ts); the client
// never invents records — every field here is one the server sends.

export interface User {
  id: string;
  email: string;
  displayName: string;
  roles: string[];
  permissions: string[];
  passwordChangeRequired: boolean;
  /** Server-set (PRV-1): a second factor is mandatory for this account. */
  mfaRequired: boolean;
  /** Server-computed per session (PRV-1): MFA is required and no factor is
   *  enrolled yet — sign-in lands on the forced enrolment screen. */
  mfaEnrolmentRequired?: boolean;
  status?: string;
}

export interface Advisor {
  id: string;
  label: string;
  isAiModel: boolean;
}

export interface Meta {
  version: string;
  institution: string;
  /** The release-signing backend this instance is actually using, and its active key. */
  signing: { backend: string; activeKeyId: string };
  advisors: Advisor[];
  authMethods?: string[];
  oidcConfigured?: boolean;
  stepUpMaxAgeSeconds?: number;
  transport: { kind: string; target: string };
  actionTypes: string[];
  recipientKinds: string[];
  matterCategories: string[];
  consentMethods: string[];
  roles: string[];
}

export interface NoticeDetails {
  errors?: string[];
}

export interface NoticeData {
  kind: "ok" | "error";
  text: string;
  /** Stable server error code (e.g. STEP_UP_REQUIRED), so the notice can link to the fix. */
  code?: string;
  details?: NoticeDetails | null;
}

export interface Recipient {
  kind: string;
  name: string;
  address: string;
}

export type MatterStatus = "open" | "closed";

export interface MatterView {
  id: string;
  reference: string;
  title: string;
  category: string;
  clientName: string;
  description: string;
  status: MatterStatus;
  isSynthetic: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  rowVersion: number;
}

export interface MatterSummary extends MatterView {
  openActions: number;
  deliveredActions: number;
}

export type ActionStatus = "draft" | "submitted" | "executed" | "delivered" | "halted" | "failed" | "cancelled";

export interface ActionView {
  id: string;
  matterId: string;
  type: string;
  title: string;
  status: ActionStatus;
  revision: number;
  payloadHash: string;
  recipient: Recipient;
  recommendationId: string | null;
  proposedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdvisorSource {
  kind: string;
  isAiModel: boolean;
  model: string | null;
}

export interface Recommendation {
  id: string;
  matterId: string;
  source: AdvisorSource;
  summary: string;
  rationale: string;
  proposedActionType: string | null;
  proposedRecipientKind: string | null;
  draftContent: string | null;
  risks: string[];
  requestedBy: string;
  createdAt: string;
}

/** RFC-073 typed advisory roles: one role's sealed contribution to a deliberation. */
export interface AdvisoryContribution {
  id: string;
  matterId: string;
  deliberationId: string;
  roleKey: string;
  roleName: string;
  roleVersion: number;
  advisoryOnly: true;
  source: { kind: string; name: string; version: string; isAiModel: boolean; model: string | null; providerRequestId: string | null };
  snapshotId: string;
  snapshotHash: string;
  stance: "supports" | "concerns" | "objects" | "neutral";
  findings: { kind: "observation" | "risk" | "objection" | "path_critique"; statement: string; recordRefs: string[] }[];
  dissent: boolean;
  recordHash: string;
  integrityVerified: boolean;
  createdAt: string;
}

/** RFC-073: a sealed deliberation — the synthesis plus every contribution it cites. */
export interface Deliberation {
  id: string;
  matterId: string;
  advisoryOnly: true;
  source: { kind: string; name: string; version: string; isAiModel: boolean; model: string | null; providerRequestId: string | null };
  snapshotId: string;
  snapshotHash: string;
  contributionIds: string[];
  contributionHashes: string[];
  synthesis: {
    agreementSummary: string;
    disagreementRegister: { topic: string; positions: { roleKey: string; roleName: string; stance: string; statement: string }[] }[];
    dissent: { present: boolean; roleKeys: string[]; roleNames: string[]; statements: string[] };
    provenanceNote: string;
  };
  dissentPresent: boolean;
  recordHash: string;
  integrityVerified: boolean;
  contributions: AdvisoryContribution[];
  requestedBy: string;
  createdAt: string;
}

export interface Consent {
  id: string;
  subjectName: string;
  scope: string[];
  recipient: Recipient | null;
  method: string;
  evidenceReference: string;
  grantedAt: string;
  expiresAt: string | null;
  status: string;
  revocation: { reason: string } | null;
}

/** RFC-077: a minimum sufficient action proposal — advisory only, never an authorization. */
export interface ActionProposal {
  proposalId: string;
  tenantId: string;
  matterId: string;
  proposedAction: string;
  purpose: string;
  requiredArtifacts: string[];
  requiredApprovals: string[];
  consentBasis: string;
  evidenceBasis: string[];
  blockedUntil: string[];
  expectedBenefit: string;
  risksReduced: string[];
  risksIntroduced: string[];
  actionType: string | null;
  supportLabel: "supported" | "unsupported";
  status: "proposed" | "accepted" | "rejected" | "superseded";
  createdBy: string;
  createdAt: string;
  decidedBy: string | null;
  decisionRef: string | null;
}

/** RFC-080: one refused action record — a denied consequential action, written by the refusing subsystem (append-only). */
export interface RefusedActionRecord {
  refusalId: string;
  tenantId: string;
  matterId: string | null;
  actorRef: string;
  actorClass: "human" | "advisor" | "system" | "external_reviewer";
  attemptedAction: string;
  refusingPolicy: string;
  reasons: string[];
  severity: "informational" | "policy" | "authority";
  sourceRef: string | null;
  occurredAt: string;
}

/** RFC-098: a framework mapping reference on a control — a pointer for reviewers, never a certification. */
export interface ControlFrameworkRef {
  framework: string;
  reference: string;
}

/** RFC-098: one control definition in the library (append-only). */
export interface ControlDefinition {
  controlId: string;
  tenantId: string;
  controlKey: string;
  name: string;
  description: string;
  evidenceObjectTypes: string[];
  frameworkRefs: ControlFrameworkRef[];
  origin: "standard" | "institution";
  recordHash: string;
  createdBy: string;
  createdAt: string;
}

/** RFC-014: one version of an Integrity Graph node. Versions are append-only; a change is a new version with a lineage parent. */
export interface GraphNode {
  id: string;
  tenantId: string;
  nodeKey: string;
  kind: string;
  version: number;
  lineageParentId: string | null;
  matterId: string | null;
  title: string;
  summary: string | null;
  attributes: Record<string, unknown>;
  sensitivity: string;
  sourceRef: string | null;
  recordHash: string;
  createdBy: string;
  createdAt: string;
}

/** RFC-014: a first-class graph edge; its evidence list cites proof nodes in the same tenant. */
export interface GraphEdge {
  id: string;
  tenantId: string;
  edgeType: string;
  fromNodeKey: string;
  fromVersion: number;
  toNodeKey: string;
  toVersion: number;
  evidence: string[];
  inferred: boolean;
  confidence: number | null;
  recordHash: string;
  createdBy: string;
  createdAt: string;
}

/** RFC-014: the bounded trace walked outward from one node. */
export interface GraphTrace {
  rootNodeKey: string;
  tenantId: string;
  at: string | null;
  depth: number;
  nodes: GraphNode[];
  edges: GraphEdge[];
}

/** AOCA (Slice 2): the outcome of one detection pass over the graph. */
export interface AocaRun {
  tenantId: string;
  scannedPolicies: number;
  scannedExecutions: number;
  detections: { node: GraphNode; created: boolean; policyNodeKey: string; executionNodeKey: string }[];
  skipped: { policyNodeKey: string; reason: string }[];
  detectedBy: string;
  detectedAt: string;
}

/** Resolution Book (RFC-001, Slice 3): one recorded approval on a resolution. Approvals are append-only. */
export interface ResolutionApproval {
  recordedBy: string;
  role: string;
  recordedAt: string;
}

/** Resolution Book (RFC-001, Slice 3): one recorded dissent entry; an entry may answer an earlier entry by index. */
export interface ResolutionDissent {
  statement: string;
  recordedBy: string;
  role: string | null;
  recordedAt: string;
  answersIndex: number | null;
}

/** Resolution Book (RFC-001, Slice 3): what one version of a resolution did. */
export interface ResolutionOperation {
  kind: "opened" | "amended" | "approval" | "dissent" | "closed" | "withdrawn";
  note: string | null;
  decidedBy: string;
  decidedAt: string;
  outcome?: string;
  findingVersionAtClose?: number | null;
  findingRecordHashAtClose?: string | null;
  findingDisposition?: "disposed" | "already_disposed" | "not_applicable";
}

/** Resolution Book (RFC-001, Slice 3): one version of a resolution. Versions are append-only; a change is a new version with a lineage parent. */
export interface ResolutionPath {
  schema: "aletheia.resolution-path/v1";
  id: string;
  tenantId: string;
  resolutionKey: string;
  version: number;
  lineageParentId: string | null;
  matterId: string | null;
  title: string;
  decisionStatement: string;
  rationale: string;
  authority: string;
  state: "open" | "closed" | "closed_with_exceptions" | "withdrawn";
  contradictionNodeKey: string | null;
  contradictionVersion: number | null;
  contradictionRecordHash: string | null;
  proofNodeKeys: string[];
  expectedOutcome: string | null;
  approvals: ResolutionApproval[];
  dissents: ResolutionDissent[];
  operation: ResolutionOperation;
  recordHash: string;
  createdBy: string;
  createdAt: string;
}

/** AODA (directive §12, Slice 4): a candidate intervention as recorded in an evaluation. Interventions only — never a person or an organization. */
export interface AodaCandidate {
  candidateKey: string;
  subjectKind: "intervention";
  title: string;
  summary: string | null;
  permitted: boolean;
  constraint: string | null;
  values: Record<string, number> | null;
  evidenceRefs: string[];
}

export interface AodaCandidateResult {
  candidateKey: string;
  status: "scored" | "excluded_constraint" | "excluded_evidence";
  exclusionReason: string | null;
  utility: number | null;
  contributions: Record<string, number> | null;
  paretoOptimal: boolean;
  dominatedBy: string[];
  rank: number | null;
}

export interface AodaSensitivityEntry {
  criterion: string;
  direction: "halved" | "doubled";
  topCandidateKey: string | null;
  flipped: boolean;
}

export interface AodaResult {
  outcome: "recommended" | "abstained" | "all_excluded";
  recommendedCandidateKey: string | null;
  explanation: string;
  candidates: AodaCandidateResult[];
  paretoFrontier: string[];
  sensitivity: AodaSensitivityEntry[];
  sensitivityStable: boolean;
}

export interface AodaOperation {
  kind: "created" | "amended" | "withdrawn";
  note: string | null;
  decidedBy: string;
  decidedAt: string;
}

/** AODA (directive §12, Slice 4): one version of an evaluation. Versions are append-only; a change is a new version with a lineage parent. */
export interface AodaEvaluation {
  schema: "aletheia.aoda-evaluation/v1";
  id: string;
  tenantId: string;
  evaluationKey: string;
  version: number;
  lineageParentId: string | null;
  matterId: string | null;
  title: string;
  rationale: string;
  state: "recorded" | "withdrawn";
  contradictionNodeKey: string | null;
  contradictionVersion: number | null;
  contradictionRecordHash: string | null;
  resolutionKey: string | null;
  resolutionVersion: number | null;
  resolutionRecordHash: string | null;
  weights: Record<string, number>;
  candidates: AodaCandidate[];
  result: AodaResult;
  operation: AodaOperation;
  recordHash: string;
  createdBy: string;
  createdAt: string;
}

/** Governed Execution (directive §9, Slice 6): the authorization sealed into an order version — a second person's act, binding the exact version and intent hash. */
export interface ExecutionAuthorization {
  recordedBy: string;
  role: string;
  recordedAt: string;
  version: number;
  intentHash: string;
}

export interface ExecutionReceiptNode {
  nodeKey: string;
  version: number;
  recordHash: string;
}

/** The dispatch receipt: "confirmed" means the platform performed the change and verified it by read-back; "reported" means it records the executing actor's account of an external action. */
export interface ExecutionReceipt {
  connectorKind: "apply_node_version" | "record_execution_outcome";
  confirmation: "confirmed" | "reported";
  nodes: ExecutionReceiptNode[];
  dispatchedBy: string;
  dispatchedAt: string;
}

export interface ExecutionRefusal {
  reasonCodes: string[];
  decidedBy: string;
  decidedAt: string;
}

export interface ExecutionFailure {
  errorCode: string;
  decidedBy: string;
  decidedAt: string;
}

export interface ExecutionOperation {
  kind: "requested" | "authorized" | "amended" | "executed" | "refused" | "failed" | "withdrawn";
  note: string | null;
  decidedBy: string;
  decidedAt: string;
}

/** Governed Execution (directive §9, Slice 6): one version of an execution order. Versions are append-only; a change is a new version with a lineage parent. */
export interface ExecutionOrder {
  schema: "aletheia.execution-order/v1";
  id: string;
  tenantId: string;
  orderKey: string;
  version: number;
  lineageParentId: string | null;
  matterId: string | null;
  state: "requested" | "authorized" | "executed" | "refused" | "failed" | "withdrawn";
  actionKind: "apply_node_version" | "record_execution_outcome";
  targetKey: string;
  payload: Record<string, unknown>;
  intentHash: string;
  idempotencyKey: string;
  resolutionKey: string;
  resolutionVersion: number;
  resolutionRecordHash: string;
  evaluationKey: string | null;
  evaluationVersion: number | null;
  evaluationRecordHash: string | null;
  authorization: ExecutionAuthorization | null;
  receipt: ExecutionReceipt | null;
  refusal: ExecutionRefusal | null;
  failure: ExecutionFailure | null;
  operation: ExecutionOperation;
  recordHash: string;
  createdBy: string;
  createdAt: string;
}

export interface ExecutionReconciliationItem {
  nodeKey: string;
  version: number;
  recordHash: string;
  status: "verified" | "missing" | "hash_mismatch";
}

export interface ExecutionReconciliation {
  orderKey: string;
  state: string;
  confirmation: "confirmed" | "reported";
  consistent: boolean;
  items: ExecutionReconciliationItem[];
}

/** RFC-098: one piece of computed evidence for a satisfied control. */
export interface ControlEvidence {
  objectType: string;
  objectId: string;
  evidenceHash: string;
}

/** RFC-098: per-matter coverage, computed from the matter's own records at read time; never stored. */
export interface MatterControlCoverage {
  matterId: string;
  tenantId: string;
  requiredControlIds: string[];
  satisfied: { controlId: string; controlKey: string; evidence: ControlEvidence[]; evidenceCount: number }[];
  missing: { controlId: string; controlKey: string; evidenceObjectTypes: string[] }[];
  computedAt: string;
  notice: string;
}

/** RFC-077: one recorded human decision on a proposal (append-only). */
export interface ProposalDecision {
  decisionId: string;
  proposalId: string;
  tenantId: string;
  decision: "accepted" | "rejected" | "superseded";
  decidedBy: string;
  reason: string;
  overridesUnsupported: boolean;
  decidedAt: string;
}

export interface MatterDetail {
  matter: MatterView;
  /** Raw hours from intake to the finalized draft; null while the matter is open. Never an index or a score. */
  decisionLatencyHours: number | null;
  actions: ActionView[];
  recommendations: Recommendation[];
  proposals: ActionProposal[];
  consents: Consent[];
}

export interface Finding {
  fingerprint: string;
  category: string;
  start: number;
  end: number;
  blocking: boolean;
}

export interface ActionRevision {
  revision: number;
  change: string;
  createdAt: string;
  payloadHash: string;
}

export interface Approval {
  id: string;
  reviewerId: string;
  reviewerName: string;
  actionRevision: number;
  decision: string;
  rationale: string;
  expiresAt: string;
  createdAt: string;
  revocation: { reason: string } | null;
}

export interface RedactionReview {
  id: string;
  actionRevision: number;
  decision: string;
  notes: string | null;
  createdAt: string;
}

export interface GateCheck {
  id: string;
  passed: boolean;
  code: string;
  detail: { valid?: number; required?: number | boolean };
}

export interface GateResult {
  decision: string;
  reasons: string[];
  checks: GateCheck[];
  evaluatedAt?: string;
}

/** RFC-079: a recorded release preflight — a rehearsal, never an authorization. */
export interface PreflightCheckResult {
  check: string;
  result: "pass" | "block" | "warn";
  reasons: string[];
}

export interface ReleasePreflight {
  preflightId: string;
  type: "release_preflight";
  notAnAuthorization: true;
  matterId: string;
  actionId: string;
  releaseProfileRef: string | null;
  policy: { policyId: string; version: number };
  predictedDecision: "PERMIT" | "DENY";
  checkResults: PreflightCheckResult[];
  predictedBlockers: string[];
  evaluatedSnapshotHash: string;
  createdBy: string;
  createdAt: string;
  state: "current" | "expired";
}

/** RFC-074: a Lineage Packet — one sealed, hash-chained record of how
 * an output was formed and reviewed (Concordance). Cited, not carried:
 * lineage fields hold hashes and references only. */
export interface LineagePacket {
  packetId: string;
  matterId: string;
  artifactRef: string;
  artifactVersion: number;
  stage: "intake" | "advisory" | "draft" | "review" | "release_candidate";
  correlationId: string;
  inputLineage: { sourceHashes: string[]; snapshotHash: string | null; configurationRef: string };
  advisoryLineage: { recommendationRef: string | null; traceHash: string | null; debatePackageHash: string | null; stressTestRef: string | null };
  humanLineage: { draftRevisionRefs: string[]; decisionRef: string | null };
  outputHash: string;
  eventSpan: { fromSeq: number; toSeq: number };
  previousPacketHash: string | null;
  retrospective: boolean;
  writerKind: "service" | "human_operator";
  packetHash: string;
  createdAt: string;
}

export interface LineagePacketChain {
  artifactRef: string;
  packets: LineagePacket[];
  chainOk: boolean;
  chainErrors: string[];
}

export interface EvaluationSummary extends GateResult {
  evaluationId: string;
  phase: string;
  origin: string;
  evaluatedAt: string;
  keyId: string;
  envelopeHash: string;
}

export interface EvaluationEnvelope {
  payload: GateResult & { evaluationId: string; phase: string; origin: string; evaluatedAt: string };
  signature: { keyId: string };
  envelopeHash: string;
}

export interface Receipt {
  payload: {
    receiptId: string;
    outcome: string;
    recipient: { name: string };
    transport: { kind: string };
    completedAt: string;
    outcomeDetail: { code: string; reasons: string[]; attempts?: number };
  };
  signature: { keyId: string };
  envelopeHash: string;
}

export interface ReplayRecord {
  payload: { replayId: string; matches: boolean; evaluationId: string; replayedAt: string };
}

export interface LedgerRecord {
  payload: { finalizedAt: string; chainHead: { seq: number; eventHash: string }; closingNote: string };
}

/** The signed VerificationManifest inside an evidence package, as previewed in the UI. */
export interface ManifestEntry {
  collection: string;
  id: string;
  sha256: string;
}

export interface PackagePreview {
  manifest: {
    payload: {
      manifestId: string;
      matterReference: string;
      institution: string;
      exportMode: string;
      isSyntheticData: boolean;
      generatedAt: string;
      chainHead: { scope: string; seq: number; eventHash: string };
      entries: ManifestEntry[];
    };
    signature: { keyId: string };
    envelopeHash: string;
  };
  records: Record<string, unknown[]>;
}

export interface ExecutionRecord {
  id: string;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface OutboxRecord {
  status: string;
  attempts: number;
  next_attempt_at: string | null;
  last_error: string | null;
}

export interface ActionDetail {
  action: ActionView;
  content: string | null;
  contentIntact: boolean;
  findings: Finding[];
  revisions: ActionRevision[];
  approvals: Approval[];
  redactionReviews: RedactionReview[];
  evaluations: EvaluationSummary[];
  execution: ExecutionRecord | null;
  outbox: OutboxRecord | null;
  receipt: Receipt | null;
  jobs: unknown[];
}

export interface MatterEvent {
  eventId: string;
  seq: number;
  type: string;
  occurredAt: string;
  eventHash: string;
}

export interface ActionRule {
  requiredApprovals: number;
  approverRoles: string[];
  approvalTtlSeconds: number;
  executorRoles: string[];
  consent: { required: boolean; mustCoverRecipient: boolean };
  redaction: { reviewRequired: boolean; reviewerRoles: string[]; blockingCategories: string[] };
  allowedRecipientKinds: string[];
}

export interface PolicyDefinition {
  name: string;
  description: string;
  actionRules: Record<string, ActionRule>;
}

export interface PolicyVersionInfo {
  version: number;
  name: string;
  createdAt: string;
  definitionHash: string;
  active: boolean;
  integrityVerified: boolean;
}

export interface PolicyActive extends PolicyVersionInfo {
  definition: PolicyDefinition;
  activatedAt: string;
}

export interface PoliciesResponse {
  active: PolicyActive;
  versions: PolicyVersionInfo[];
}

export interface RfcSubstrate {
  exists: string;
  notImplemented: string;
  citations: string[];
}

export interface RfcEntry {
  id: string;
  title: string;
  description: string;
  tier: number;
  tierLabel: string;
  status: string;
  maturity: string;
  maturityLabel: string;
  dependsOn: string;
  file: string;
  substrate?: RfcSubstrate;
}

export interface RfcConcept {
  name: string;
  maturity: string;
  maturityLabel: string;
  note: string;
  source: string;
}

export interface RfcRegistry {
  registryVersion: number;
  generatedBy: string;
  source: string;
  governingNote: string;
  rfcs: RfcEntry[];
  concepts: RfcConcept[];
}

export interface RfcRegistryResponse {
  registry: RfcRegistry;
}

/** RFC-063: the signed statement of the running build's Source Manifest. */
export interface SourceManifestStatement {
  sourceManifest: {
    payload: {
      schema: string;
      manifest: {
        manifestId: string;
        version: string;
        fileCount: number;
        manifestHash: string;
        createdAt: string;
      };
    };
    signature: { keyId: string; signedAt: string };
  };
}
export type LineageStatus = "baseline" | "console" | "in-build" | "design-only" | "rejected";

export interface LineageSupportingRfc {
  rfc: string;
  reason: string;
}

export interface LineageFamily {
  id: string;
  name: string;
  annexName: string;
  titleAsWritten: string;
  primitive: string;
  annexPrimitive: string;
  coreObjects: string[];
  annexCoreObjects: string[];
  purpose: string;
  primaryRfc: string | null;
  primaryNote: string;
  supporting: LineageSupportingRfc[];
  carriedBy: LineageSupportingRfc[];
  notCarried: string[];
  familyLinks: string[];
  familyLinkNotes: string;
  disclosure: string;
  status: LineageStatus;
  statusNote: string;
}

export interface LineageRfcFamily {
  family: string;
  role: "primary" | "supporting" | "carried";
}

export interface LineageRfc {
  id: string;
  title: string;
  file: string;
  links: string[];
  mentions: number;
  status: LineageStatus;
  evidence?: string;
  reason?: string;
  vehicle?: string;
  families: LineageRfcFamily[];
}

export interface LineageHub {
  id: string;
  title: string;
  mentions: number;
}

export interface LineageExclusion {
  name: string;
  reason: string;
  source: string;
}

export interface DesignLineage {
  generatedBy: string;
  source: string;
  authorization: string;
  completeness: string;
  families: LineageFamily[];
  rfcs: LineageRfc[];
  hubs: LineageHub[];
  exclusions: LineageExclusion[];
}

export interface DesignLineageResponse {
  lineage: DesignLineage;
}

export interface LearningSignal {
  signalType: string;
  severity: "watch" | "material";
  signalSummary: string;
  sourceCounts: { matters: number; editorialOperations: number; editDeltas: number; lowConfidencePaths: number; blockedExports: number };
  recommendedAction: string;
  surfacedTo: string[];
}

export interface LearningReport {
  schema: string;
  reportId: string;
  tenantId: string;
  periodStart: string;
  periodEnd: string;
  cohortFloor: { minMatters: number; minContributors: number };
  signals: LearningSignal[];
  benchmarks: { bandDistributions: Record<string, Record<string, number>> };
  suppressedCells: string[];
  generatedAt: string;
  internalOnly: boolean;
  contentHash: string;
}

export interface LearningReportResponse {
  report: LearningReport;
}

export interface LearningReportSummary {
  reportId: string;
  tenantId: string;
  periodStart: string;
  periodEnd: string;
  reportHash: string;
  signalCount: number;
  suppressedCount: number;
  createdAt: string;
}

export interface LearningReportsResponse {
  reports: LearningReportSummary[];
}

export interface LearningGenerateResponse {
  report: LearningReport;
  created: boolean;
}

// --- Section 10: Aletheia Compliance Intelligence workspace ---------
// Analyst-facing shapes only: no ground-truth label data exists in
// any of these payloads (the evaluation response is the one exception
// in kind — it reports aggregate metrics computed by the evaluation
// action, and it is served only behind financial.evaluate).

export interface FinancialDataset {
  id: string;
  tenantId: string;
  split: string;
  seed: number;
  generatorVersion: string;
  datasetHash: string;
  manifest: {
    recordCount: number;
    employeeCount: number;
    governedCount: number;
    classDistribution: Record<string, number>;
    labelsSource: string;
    datasetHash: string;
  };
  matterId: string | null;
  outcomeForDatasetId: string | null;
  executionOrderId: string | null;
  recordCount: number;
  createdBy: string;
  createdAt: string;
}

export interface FinancialSummary {
  datasetId: string;
  recordsEvaluated: number;
  governedTransactions: number;
  findingsByRule: Record<string, number>;
  executionsByRule: Record<string, number>;
  legitimateExceptions: number;
  recurringFailureFindings: number;
  evidenceComplete: number;
  evidenceCompletenessRate: number;
}

export interface FinancialDatasetsResponse {
  datasets: FinancialDataset[];
}

export interface FinancialDatasetResponse {
  dataset: FinancialDataset;
  summary: FinancialSummary;
}

export interface FinancialImportResponse {
  dataset: FinancialDataset;
}

export interface FinancialTransaction {
  id: string;
  executedAt: string;
  amountCents: number;
  initiatorKey: string;
  departmentKey: string;
  type: string;
  governed: boolean;
  policyNodeKey: string | null;
}

export interface FinancialTransactionsResponse {
  transactions: FinancialTransaction[];
}

export interface FinancialEvaluation {
  datasetId: string;
  split: string;
  seed: number;
  generatorVersion: string;
  transactions: number;
  governedTransactions: number;
  overall: {
    precision: number;
    recall: number;
    falsePositiveRate: number;
    truePositives: number;
    falsePositives: number;
    falseNegatives: number;
  };
  perClass: { label: string; precision: number; recall: number; expectedPairs: number; predictedPairs: number }[];
  completeness: { expectedIncomplete: number; predictedIncomplete: number; precision: number; recall: number };
  recurrence: { findings: number; designatedGroups: number; designatedGroupsFound: number };
  evaluatedAt: string;
}

export interface FinancialEvaluationResponse {
  evaluation: FinancialEvaluation;
}

export interface FinancialMeasurement {
  preDatasetId: string;
  outcomeDatasetId: string;
  labelled: {
    preViolations: number;
    preGoverned: number;
    preRatePer1000: number;
    outcomeViolations: number;
    outcomeGoverned: number;
    outcomeRatePer1000: number;
    rateChangePer1000: number;
  };
  recurrence: { preGroups: number; outcomeGroups: number };
  completeness: { preRate: number; outcomeRate: number };
  measuredAt: string;
}

export interface FinancialMeasurementResponse {
  measurement: FinancialMeasurement;
}

export interface FinancialReportResponse {
  report: {
    id: string;
    reportHash: string;
    dataset: { id: string; split: string; seed: number; datasetHash: string };
    evidencePackage: { matterId: string | null; packageHash: string | null };
    generatedAt: string;
  };
  html: string;
}

export type ArtifactScope = "metadata_only" | "redacted_bundle" | "specific_artifacts";

export interface ReviewerAccessGrant {
  grantId: string;
  tenantId: string;
  reviewerUserId: string;
  matterScope: string[];
  artifactScope: ArtifactScope;
  issuedBy: string;
  issuedAt: string;
  expiresAt: string;
  status: "active" | "revoked";
  revokedBy: string | null;
  revokedAt: string | null;
}

export interface AccessReceipt {
  receiptId: string;
  grantId: string;
  tenantId: string;
  artifactRef: string;
  scopeExercised: ArtifactScope;
  accessedAt: string;
}

export interface AccessRefusal {
  refusalId: string;
  grantId: string;
  tenantId: string;
  actorRef: string;
  actorClass: string;
  attemptedAction: string;
  refusingPolicy: string;
  reasons: string[];
  occurredAt: string;
}

export interface ReviewerGrantsResponse {
  grants: ReviewerAccessGrant[];
}

export interface ReviewerGrantResponse {
  grant: ReviewerAccessGrant;
}

export interface ReviewerGrantDetailResponse {
  grant: ReviewerAccessGrant;
  receipts: AccessReceipt[];
  refusals: AccessRefusal[];
}

export interface ConstitutionProposal {
  id: string;
  tenantId: string;
  clauseId: string;
  baseVersion: number | null;
  proposedText: string;
  changeReason: string;
  proposedBy: string;
  advisoryOrigin: { originKind: string; originRef: string; debateRecordId: string | null };
  status: string;
  shadowReviewRef: string | null;
  commitRef: string | null;
  dissent: { actorRef: string; grounds: string }[];
  rollbackConditions: { kind: string; detail: string }[];
  verificationRef: string | null;
  verificationPassed: boolean | null;
  createdAt: string;
}

export interface ConstitutionRatification {
  id: string;
  proposalId: string;
  clauseId: string;
  decision: string;
  ratifierId: string;
  rationale: string;
  constitutionVersionId: string | null;
  createdAt: string;
}

export interface ConstitutionVersion {
  id: string;
  clauseId: string;
  version: number;
  text: string;
  changeReason: string;
  proposalId: string;
  ratifiedBy: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  rolledBack: { conditionFired: string; rolledBackBy: string; rolledBackAt: string } | null;
}

export interface ConstitutionProposalsResponse {
  proposals: ConstitutionProposal[];
}

export interface ConstitutionProposalResponse {
  proposal: ConstitutionProposal;
}

export interface ConstitutionProposalDetailResponse {
  proposal: ConstitutionProposal;
  ratificationEvents: ConstitutionRatification[];
}

export interface ConstitutionRatifyResponse {
  ratification: ConstitutionRatification;
  version: ConstitutionVersion;
}

export interface ConstitutionHistoryResponse {
  history: ConstitutionVersion[];
  effective: ConstitutionVersion | null;
}

export interface ConstitutionAmendmentResolution {
  entryId: string;
  clauseId: string;
  version: number;
  ratificationEventId: string;
  proposalId: string;
}

export interface PolicyProvenance {
  source: string;
  provision: string;
  reference: string;
}

export interface PolicyRule {
  ruleId: string;
  action: string;
  conditions: Record<string, unknown>;
  requirements: {
    requiredApprovals: number;
    requiredRoles: string[];
    requiredEvidenceKinds: string[];
    requiredChecks: string[];
    forbiddenChecks: string[];
    forbiddenEvidenceKinds: string[];
  };
  exceptions: string[];
  provenance: PolicyProvenance[];
  priority: number | null;
}

export interface PolicyDocument {
  schema: string;
  policyId: string;
  version: number;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  allowRedelegation: boolean;
  rules: PolicyRule[];
}

export interface PolicyDocumentRecord {
  document: PolicyDocument;
  constitutionVersionId: string;
  clauseId: string;
  ratifiedAt: string;
  rolledBackAt: string | null;
  adoptionRef: string;
  definitionHash: string;
}

export interface PolicyDocumentListing {
  policyId: string;
  versions: PolicyDocumentRecord[];
  effective: PolicyDocumentRecord | null;
  overlap: string[];
}

export interface ConstitutionEngineDocumentsResponse {
  documents: PolicyDocumentListing[];
  at: string;
}

export interface PolicyRuleTrace {
  ruleId: string;
  action: string;
  applicable: boolean;
  conditions: { attribute: string; expected: unknown; actual: unknown; result: string }[];
  requirements: { requirement: string; satisfied: boolean; exceptedBy: string | null; detail: string }[];
  exceptionsApplied: string[];
  delegationsApplied: string[];
  provenance: PolicyProvenance[];
  provenanceRecorded: boolean;
  priority: number | null;
  priorityApplied: boolean;
  supersededByPriorityOf: string | null;
}

export interface PolicyEvaluation {
  schema: string;
  policyId: string;
  documentVersion: number;
  documentHash: string;
  constitutionVersionId: string | null;
  contextHash: string;
  atInstant: string;
  outcome: string;
  conflicts: { ruleIds: string[]; detail: string; resolvedByPriority: string | null }[];
  trace: PolicyRuleTrace[];
  evaluatedContentHash: string;
}

export interface PolicyEvaluationRecord {
  id: string;
  tenantId: string;
  recordedAt: string;
  evaluation: PolicyEvaluation;
}

export interface ConstitutionEngineEvaluateResponse {
  evaluation: PolicyEvaluationRecord;
}

export interface PolicyExceptionRecord {
  id: string;
  policyId: string;
  exceptionId: string;
  recordedAt: string;
}

export interface PolicyDelegationRecord {
  id: string;
  policyId: string;
  delegationId: string;
  recordedAt: string;
}

export interface ConstitutionEngineExceptionResponse {
  exception: PolicyExceptionRecord;
}

export interface ConstitutionEngineDelegationResponse {
  delegation: PolicyDelegationRecord;
}

// Policy as Code PC3 — the seven-state presentation layer over the
// engine's evaluations, policy simulation, and rule translation.

export interface PolicyPresentation {
  schema: string;
  source: string;
  outcome: string;
  state: string;
  permits: boolean;
  notice: string;
  explanation: {
    appliedRules: {
      ruleId: string;
      action: string;
      conditionsMet: { attribute: string; expected: unknown; actual: unknown }[];
      provenance: PolicyProvenance[];
      provenanceRecorded: boolean;
      exceptionsApplied: string[];
      delegationsApplied: string[];
      priorityApplied: boolean;
      supersededByPriorityOf: string | null;
    }[];
    evidenceConsidered: { kind: string; present: boolean }[];
    satisfied: { ruleId: string | null; requirement: string; detail: string }[];
    unresolved: { kind: string; name: string; detail: string }[];
    exceptionPaths: { requirement: string; exceptionId: string | null; authorizedBy: string | null; note: string }[];
    reviewOptions: { kind: string; detail: string }[];
  };
}

export interface ConstitutionEnginePresentationResponse {
  presentation: PolicyPresentation;
}

export interface PolicySimulationScenarioResult {
  scenarioId: string;
  outcome: string;
  state: string;
  permits: boolean;
  baselineOutcome: string | null;
  baselineState: string | null;
  newlyProhibited: boolean;
  addedApprovals: number;
  addedRoles: string[];
  presentation: PolicyPresentation;
}

export interface PolicySimulationReport {
  id: string;
  tenantId: string;
  recordedAt: string;
  report: {
    schema: string;
    policyId: string;
    draftVersion: number;
    draftHash: string;
    baseline: { version: number; hash: string } | null;
    scenarioSetHash: string;
    atInstant: string;
    results: PolicySimulationScenarioResult[];
    prohibitedScenarioIds: string[];
    conflictsDetected: { scenarioId: string; ruleIds: string[]; detail: string; resolvedByPriority: string | null }[];
    missingAuthority: { scenarioId: string; role: string }[];
    bottlenecks: { scenarioId: string; approvalCountDelta: number; latencyDeltaSeconds: number | null; basis: string }[];
    reviewChecklist: { kind: string; detail: string }[];
    notice: string;
    reportContentHash: string;
  };
}

export interface ConstitutionEngineSimulationResponse {
  report: PolicySimulationReport;
}

export interface PolicyTranslationProposal {
  id: string;
  tenantId: string;
  recordedAt: string;
  submittedBy: string;
  proposal: {
    schema: string;
    policyId: string;
    version: number;
    provisions: { id: string; text: string }[];
    draftDocument: unknown;
    provisionRules: { provisionId: string; ruleIds: string[] }[];
    ruleSources: { ruleId: string; sourceProvisionIds: string[] }[];
    untranslatedProvisionIds: string[];
    unsourcedRuleIds: string[];
    ambiguities: { id: string; provisionId: string; kind: string; detail: string }[];
    translatorSource: { kind: string; name: string; version: string; isAiModel: boolean };
    notice: string;
  };
}

export interface PolicyTranslationValidation {
  schema: string;
  id: string;
  tenantId: string;
  proposalId: string;
  validatorId: string;
  confirmedAt: string;
  note: string;
  ambiguityDispositions: { ambiguityId: string; disposition: string }[];
  createdBy: string;
  createdAt: string;
}

export interface ConstitutionEngineTranslationResponse {
  proposal: PolicyTranslationProposal;
  validation?: PolicyTranslationValidation | null;
}

export interface ConstitutionEngineTranslationValidateResponse {
  validation: PolicyTranslationValidation;
}

export interface PolicyDraftMetadata {
  name: string;
  governingAuthority: string;
  jurisdiction: string;
  departments: string[];
  decisions: string[];
  reviewProcedures: string[];
  escalationConditions: { name: string; deadlineSeconds: number }[];
  approvalTtlSeconds: number | null;
  sourceText: string;
}

export interface PolicyDraftRecord {
  schema: string;
  id: string;
  tenantId: string;
  document: { policyId: string; version: number };
  metadata: PolicyDraftMetadata;
  status: string;
  proposalId: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface PolicyConflictFinding {
  fingerprint: string;
  conflictClass: string;
  ruleIds: string[];
  detail: string;
  blocking: boolean;
  acceptable: boolean;
}

export interface StoredPolicyDraft {
  draft: PolicyDraftRecord;
  findings: PolicyConflictFinding[];
}

export interface PolicyAuthoringDraftsResponse {
  notice: string;
  drafts: StoredPolicyDraft[];
}

export interface PolicyAuthoringDraftResponse {
  notice: string;
  draft: StoredPolicyDraft;
}

export interface PolicyConflictDisposition {
  id: string;
  queueEntryId: string;
  disposition: string;
  rationale: string;
  disposedBy: string;
  disposedAt: string;
}

export interface PolicyConflictQueueEntry {
  id: string;
  tenantId: string;
  draftId: string;
  policyId: string;
  finding: PolicyConflictFinding;
  detectedAt: string;
  standing: string;
  disposition: PolicyConflictDisposition | null;
}

export interface PolicyAuthoringQueueResponse {
  notice: string;
  queue: PolicyConflictQueueEntry[];
}

export interface PolicyAuthoringDispositionResponse {
  notice: string;
  disposition: PolicyConflictDisposition;
}

export interface AccessReceiptResponse {
  receipt: AccessReceipt;
}

export interface AdminUser {
  id: string;
  displayName: string;
  email: string;
  roles: string[];
  status: string;
}

export interface SigningKey {
  keyId: string;
  status: string;
  validFrom: string;
  validUntil: string | null;
  fingerprint: string;
}

export interface AuditChain {
  scope: string;
  valid: boolean;
  errors: string[];
  head: { seq: number; eventHash: string };
}

export interface AuditEvent {
  eventId: string;
  seq: number;
  type: string;
  occurredAt: string;
  payload: Record<string, unknown>;
}

export interface SecurityLogEntry {
  id: string;
  kind: string;
  userId: string | null;
  ip: string;
  occurredAt: string;
  detail: unknown;
}

export interface ScheduledJob {
  id: string;
  status: string;
  run_at: string;
  action_id: string;
  result: { reasons?: string[] } | null;
}

export interface OutboxEntry {
  id: string;
  status: string;
  execution_status: string;
  attempts: number;
  last_error: string | null;
}

export interface VerifyCheck {
  id: string;
  severity: string;
  message: string;
}

export interface VerifyReport {
  valid: boolean;
  /** How the signer was trusted: "trusted-keys-file" | "pinned-fingerprints" | "embedded-keys-UNTRUSTED" | "none". */
  trust: string;
  errorCount: number;
  warningCount: number;
  summary: { matterReference?: string | null; institution?: string; generatedAt?: string };
  checks: VerifyCheck[];
}

/** Two-person approval queue: password resets, role changes, policy versions, key rotation. */
export interface PendingChange {
  id: string;
  kind: string;
  action: string;
  targetUserId: string | null;
  payload: Record<string, unknown>;
  requestedBy: string;
  requestedAt: string;
  expiresAt: string;
  status: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionReason: string | null;
  appliedAt: string | null;
}

export interface RetentionPolicy {
  scope: string;
  retainYears: number;
  note: string;
  updatedAt: string;
}

export interface MatterAclEntry {
  userId: string;
  grantedBy: string | null;
  grantedAt: string;
}

export interface MatterAcl {
  matterId: string;
  ethicalWall: boolean;
  acl: MatterAclEntry[];
}

export interface TotpStatus {
  enrolled: boolean;
  enabled: boolean;
}

export interface WebAuthnCredential {
  credentialId: string;
  createdAt: string;
  lastUsedAt: string | null;
  signCount: number;
}

export interface LegalHold {
  id: string;
  matterId: string;
  reason: string;
  createdBy: string;
  createdAt: string;
  releasedAt: string | null;
  releasedBy: string | null;
}

export interface ReadinessItem {
  id: string;
  status: "satisfied" | "blocking";
  actor: "proposer" | "reviewer" | "caseworker" | "administrator" | null;
  detail: Record<string, unknown>;
}

export interface ActionReadiness {
  actionId: string;
  title: string;
  type: string;
  status: string;
  revision: number;
  createdAt: string;
  state: "in_progress" | "records_complete" | "in_delivery" | "delivered" | "closed";
  items: ReadinessItem[];
}

export interface MatterReadiness {
  matter: { id: string; reference: string; title: string; status: string };
  generatedAt: string;
  basis: "records";
  items: ReadinessItem[];
  actions: ActionReadiness[];
  summary: { actionsTotal: number; actionsReady: number; blockingItems: number };
}

export interface PortfolioQueueItem {
  matterId: string;
  matterReference: string;
  actionId: string;
  actionTitle: string;
  actionType: string;
  actionStatus: string;
  ageDays: number;
  detail: Record<string, unknown>;
}

export interface PortfolioBoard {
  generatedAt: string;
  totals: {
    mattersOpen: number;
    mattersClosed: number;
    actionsByStatus: Record<string, number>;
  };
  counts: Record<string, number>;
  queues: {
    awaitingSubmission: PortfolioQueueItem[];
    awaitingApproval: PortfolioQueueItem[];
    awaitingRedactionReview: PortfolioQueueItem[];
    awaitingConsent: PortfolioQueueItem[];
    blockedByFindings: PortfolioQueueItem[];
    readyToRelease: PortfolioQueueItem[];
  };
  matters: {
    id: string;
    reference: string;
    title: string;
    status: string;
    openActions: number;
    deliveredActions: number;
    blockingItems: number;
    oldestOpenActionAgeDays: number | null;
  }[];
}
