// Per-segment panels for the GS-1 Executive Demonstration: the guided
// demo's second scenario, "The Unauthorized Institutional Decision" at
// the fictional Pacific Crest Hospitality Group (Golden Scenario spec
// §9.1). This is a configuration of the guided-demo build — the same
// journey state model, the same hand-off machinery, the same honesty
// rules as web/src/guide/segments.tsx: every panel drives the genuine
// flows and renders only what those flows returned; an unexpected
// response stops the segment, shows what the system actually said, and
// marks the journey incomplete at that segment. Nothing is simulated.
import { useEffect, useRef, useState } from "react";
import { ApiError, execute, get, post } from "../api";
import type {
  ActionDetail,
  AodaEvaluation,
  Deliberation,
  GateResult,
  GraphNode,
  MatterSummary,
  Meta,
  Recommendation,
  User,
  VerifyReport,
} from "../types";
import { LoadError, Notice, errorText, useAction, useLoad } from "../ui";
import { useLang } from "../i18n";
import { when } from "../messages";
import { GateChecklist } from "../pages/Action";
import { verifyPackageObject } from "../pages/Verify";
import type { JourneyHandoff, JourneyState, SegmentEvidence } from "./journey";

export interface GrievanceSegmentPanelProps {
  journey: JourneyState;
  user: User | null;
  onComplete: (segment: number, evidence: SegmentEvidence) => void;
  onIncomplete: (segment: number, evidence?: SegmentEvidence) => void;
  onBeginHandoff: (handoff: JourneyHandoff) => void;
}

const CASEWORKER_EMAIL = "caseworker@demo.invalid";
const REVIEWER1_EMAIL = "reviewer1@demo.invalid";
const REVIEWER2_EMAIL = "reviewer2@demo.invalid";
const AUDITOR_EMAIL = "auditor@demo.invalid";
const ACTION_TITLE = "Adverse administrative action — determination notice (proposed)";
const GRIEVANT_ADDRESS = "grievant@pacific-crest.example.invalid";

/** The scenario context Segment 1 establishes and later segments act
 * on. Kept in this tab's session storage (the journey state itself
 * carries the completion evidence; this is the working context —
 * dataset, matter, tenant — the panels re-read on every mount). */
const GG_CONTEXT_KEY = "aletheia-grievance-guide-context";

interface GrievanceContext {
  datasetId?: string;
  matterId?: string;
  tenantId?: string;
  matterReference?: string;
  grievantName?: string;
  reviewCompleted?: boolean;
}

function readContext(journey: JourneyState): GrievanceContext {
  let stored: GrievanceContext = {};
  try {
    const raw = window.sessionStorage.getItem(GG_CONTEXT_KEY);
    if (raw) stored = JSON.parse(raw) as GrievanceContext;
  } catch {
    // Storage can refuse; the journey evidence still carries the ids.
  }
  return {
    ...stored,
    datasetId: stored.datasetId ?? journey.evidence[1]?.["datasetId"],
    matterReference: stored.matterReference ?? journey.evidence[1]?.["matterReference"],
  };
}

function writeContext(patch: GrievanceContext): void {
  try {
    const raw = window.sessionStorage.getItem(GG_CONTEXT_KEY);
    const current = raw ? (JSON.parse(raw) as GrievanceContext) : {};
    window.sessionStorage.setItem(GG_CONTEXT_KEY, JSON.stringify({ ...current, ...patch }));
  } catch {
    // See readContext.
  }
}

// ------------------------------------------------- grievance API shapes

export interface GrievanceArtefact {
  key: string;
  title: string;
  present: boolean;
  recordRef: string | null;
}

export interface GrievanceDataset {
  id: string;
  tenantId?: string;
  matterId?: string | null;
  split: string;
  seed: number;
  generatorVersion?: string;
  datasetHash?: string;
  manifest?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface ResolutionOption {
  candidateKey: string;
  subjectKind?: string;
  title: string;
  summary?: string | null;
  permitted: boolean;
  constraint: string | null;
  values?: Record<string, number> | null;
  evidenceRefs?: string[];
  [key: string]: unknown;
}

export interface GrievanceSummary {
  artefacts: GrievanceArtefact[];
  completeness: { required: string[]; present: string[]; missing: string[] };
  resolutionOptions: ResolutionOption[];
  weights?: Record<string, number> | null;
  improvementProposals?: {
    key: string;
    problem: string;
    intervention: string;
    mechanism: string;
    unintendedConsequences: string;
    evidenceRefs: string[];
  }[];
  [key: string]: unknown;
}

export interface GrievanceDatasetDetail {
  dataset: GrievanceDataset;
  summary: GrievanceSummary;
}

async function fetchDatasetDetail(datasetId: string): Promise<GrievanceDatasetDetail> {
  return get<GrievanceDatasetDetail>(`/api/v1/grievance/datasets/${encodeURIComponent(datasetId)}`);
}

function manifestText(manifest: Record<string, unknown> | undefined, keys: string[]): string | null {
  if (!manifest) return null;
  for (const key of keys) {
    const value = manifest[key];
    if (typeof value === "string" && value.length > 0) return value;
    if (value && typeof value === "object" && "name" in value) {
      const name = (value as { name?: unknown }).name;
      if (typeof name === "string" && name.length > 0) return name;
    }
  }
  return null;
}

/** A GET that treats 404 as "not there yet" — a panel discovers how
 * far its own records have got instead of assuming. */
async function tryGet<T>(path: string): Promise<T | null> {
  try {
    return await get<T>(path);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

/** The signpost block every segment opens with (guide spec §2): where
 * you are, what this is, why it matters, what to do, what happens
 * next — function before terminology, in that order. */
function GSignpost({ segment, journey }: { segment: number; journey: JourneyState }): React.JSX.Element {
  const { t } = useLang();
  const previous = segment - 1;
  const recap =
    previous >= 1 && journey.statuses[previous] === "complete"
      ? t(`gg.s${previous}.recap`, journey.evidence[previous] ?? {})
      : null;
  return (
    <div className="guide-signpost">
      <p className="guide-where">
        {t("guide.signpost.where", { segment: String(segment), total: "7", name: t(`gg.s${segment}.name`) })}
      </p>
      {recap ? (
        <p className="guide-recap">
          {t("guide.signpost.recapPrefix")} {recap}
        </p>
      ) : null}
      <p>{t(`gg.s${segment}.what`)}</p>
      <p className="guide-why">
        <strong>{t("guide.signpost.whyLabel")}</strong> {t(`gg.s${segment}.why`)}
      </p>
      <p>
        <strong>{t("guide.signpost.doLabel")}</strong> {t(`gg.s${segment}.do`)}
      </p>
      <p className="muted">
        <strong>{t("guide.signpost.nextLabel")}</strong> {t(`gg.s${segment}.next`)}
      </p>
    </div>
  );
}

function TechnicalDepth({ children }: { children: React.ReactNode }): React.JSX.Element {
  const { t } = useLang();
  return (
    <details className="guide-depth">
      <summary>{t("guide.depth")}</summary>
      {children}
    </details>
  );
}

/** The signed-out / wrong-role gate every panel opens with: the guide
 * never pretends an act can be done by someone the system will refuse. */
function NeedHandoff({
  segment,
  journey,
  targetEmail,
  targetRole,
  label,
  onBeginHandoff,
}: GrievanceSegmentPanelProps & { segment: number; targetEmail: string; targetRole: string; label: string }): React.JSX.Element {
  const { t } = useLang();
  return (
    <div>
      <GSignpost segment={segment} journey={journey} />
      <p>{t("gg.needSignIn")}</p>
      <button type="button" className="primary" onClick={() => onBeginHandoff({ returnSegment: segment, targetEmail, targetRole })}>
        {label}
      </button>
    </div>
  );
}

// ---------------------------------------------------------- Segment 1

function Segment1Panel(props: GrievanceSegmentPanelProps): React.JSX.Element {
  const { journey, user, onComplete, onIncomplete } = props;
  const { t } = useLang();
  const action = useAction();
  const [detail, setDetail] = useState<GrievanceDatasetDetail | null>(null);
  const [matter, setMatter] = useState<MatterSummary | null>(null);
  const complete = journey.statuses[1] === "complete";
  const ctx = readContext(journey);

  // A journey that already imported the pack re-reads the dataset so
  // the panel shows the record, not a memory of it.
  useEffect(() => {
    if (!user || !ctx.datasetId || detail) return;
    let cancelled = false;
    fetchDatasetDetail(ctx.datasetId).then(
      (d) => {
        if (!cancelled) setDetail(d);
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, ctx.datasetId]);

  if (!user) {
    return <NeedHandoff {...props} segment={1} targetEmail={CASEWORKER_EMAIL} targetRole="caseworker" label={t("guide.s1.begin")} />;
  }

  const recordDetail = async (d: GrievanceDatasetDetail): Promise<void> => {
    setDetail(d);
    const ds = d.dataset;
    let resolvedMatter: MatterSummary | null = null;
    const matterId = ds.matterId ?? manifestText(ds.manifest, ["matterId"]);
    if (matterId) {
      try {
        const md = await get<{ matter: MatterSummary }>(`/api/matters/${matterId}`);
        resolvedMatter = md.matter;
        setMatter(md.matter);
      } catch {
        // The dataset detail is the segment's evidence; the matter
        // read is corroboration, and its failure is shown by absence.
      }
    }
    // The grievant's name is a record, not manifest prose: the pack
    // materializes the grievant as an actor node flagged grievant.
    let grievantName = manifestText(ds.manifest, ["grievantName", "grievant"]);
    if (!grievantName && matterId) {
      try {
        const params = new URLSearchParams();
        if (ds.tenantId) params.set("tenantId", ds.tenantId);
        params.set("matterId", matterId);
        const { nodes } = await get<{ nodes: GraphNode[] }>(`/api/v1/graph/nodes?${params.toString()}`);
        grievantName = nodes.find((n) => n.attributes["grievant"] === true)?.title ?? null;
      } catch {
        // Absence is handled at Segment 4, which cannot draft the
        // notice without a named recipient and says so there.
      }
    }
    const matterReference =
      resolvedMatter?.reference ?? manifestText(ds.manifest, ["matterReference", "reference"]) ?? ds.id;
    writeContext({
      datasetId: ds.id,
      matterId: matterId ?? undefined,
      tenantId: ds.tenantId,
      matterReference,
      grievantName: grievantName ?? undefined,
    });
    if (!complete) {
      onComplete(1, { datasetId: ds.id, matterReference });
    }
  };

  const importPack = async (): Promise<void> => {
    let dataset: GrievanceDataset | null = null;
    try {
      const res = await post<{ dataset: GrievanceDataset }>("/api/v1/grievance/import", { split: "development", seed: 1 });
      dataset = res.dataset;
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        // The pack is already imported in this deployment: select the
        // development / seed-1 dataset from the list, as specified.
        try {
          const { datasets } = await get<{ datasets: GrievanceDataset[] }>("/api/v1/grievance/datasets");
          dataset = datasets.find((d) => d.split === "development" && d.seed === 1) ?? null;
        } catch (listErr) {
          action.setNotice({ kind: "error", text: errorText(listErr), code: listErr instanceof ApiError ? listErr.code : undefined });
          onIncomplete(1, { problem: "grievance-datasets-unreadable" });
          return;
        }
      } else {
        action.setNotice({ kind: "error", text: errorText(err), code: err instanceof ApiError ? err.code : undefined });
        onIncomplete(1, { problem: "grievance-import-failed" });
        return;
      }
    }
    if (!dataset) {
      onIncomplete(1, { problem: "grievance-dataset-not-found" });
      return;
    }
    try {
      const d = await fetchDatasetDetail(dataset.id);
      await recordDetail(d);
    } catch (err) {
      action.setNotice({ kind: "error", text: errorText(err), code: err instanceof ApiError ? err.code : undefined });
      onIncomplete(1, { problem: "grievance-dataset-detail-unreadable", datasetId: dataset.id });
    }
  };

  return (
    <div>
      <GSignpost segment={1} journey={journey} />
      <p>{t("gg.s1.story")}</p>
      <div className="notice" role="note">
        <p>{t("demo.fictional")}</p>
      </div>
      <Notice notice={action.notice} />
      {!detail ? (
        <button type="button" className="primary" onClick={() => void importPack()} disabled={action.busy}>
          {t("gg.s1.importButton")}
        </button>
      ) : (
        <>
          <article className="panel">
            <h3>
              {matter ? matter.title : t("gg.s1.grievanceTitle")}{" "}
              <span className="row-meta">{matter?.reference ?? ctx.matterReference ?? detail.dataset.id}</span>
            </h3>
            <p className="row-meta">
              {t("gg.s1.datasetLine", {
                dataset: detail.dataset.id,
                split: detail.dataset.split,
                seed: String(detail.dataset.seed),
              })}
            </p>
            {matter ? <p>{matter.description}</p> : null}
          </article>
          <h3>{t("gg.s1.inventoryTitle")}</h3>
          <ul className="rows">
            {detail.summary.artefacts.map((a) => (
              <li key={a.key}>
                <span>{a.title}</span>
                <span className="row-meta">
                  {a.present ? t("gg.s1.present") : t("gg.s1.absent")}
                  {a.recordRef ? (
                    <>
                      {" · "}
                      <code>{a.recordRef}</code>
                    </>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
          {complete ? (
            <p className="guide-done">
              {t("gg.s1.doneRecorded", { dataset: detail.dataset.id, reference: ctx.matterReference ?? "" })}
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------- Segment 2

interface AocaRunView {
  id?: string;
  tenantId: string;
  scannedPolicies: number;
  scannedExecutions: number;
  detections: { node: GraphNode; created: boolean }[];
  detectedBy: string;
  detectedAt: string;
}

function Segment2Panel(props: GrievanceSegmentPanelProps): React.JSX.Element {
  const { journey, user, onComplete, onIncomplete } = props;
  const { t } = useLang();
  const action = useAction();
  const [run, setRun] = useState<AocaRunView | null>(null);
  const ctx = readContext(journey);
  const complete = journey.statuses[2] === "complete";

  const loaded = useLoad(async () => {
    if (!user || !ctx.datasetId) return null;
    const detail = await fetchDatasetDetail(ctx.datasetId);
    const params = new URLSearchParams();
    const tenantId = ctx.tenantId ?? detail.dataset.tenantId;
    if (tenantId) params.set("tenantId", tenantId);
    const matterId = ctx.matterId ?? detail.dataset.matterId ?? undefined;
    if (matterId) params.set("matterId", matterId);
    const { nodes } = await get<{ nodes: GraphNode[] }>(`/api/v1/graph/nodes?${params.toString()}`);
    return { detail, nodes };
  }, [user?.id, ctx.datasetId]);

  if (!user) {
    return <NeedHandoff {...props} segment={2} targetEmail={CASEWORKER_EMAIL} targetRole="caseworker" label={t("guide.s1.begin")} />;
  }
  if (!ctx.datasetId) {
    return (
      <div>
        <GSignpost segment={2} journey={journey} />
        <p>{t("gg.needDataset")}</p>
      </div>
    );
  }
  if (loaded.error) {
    return (
      <div>
        <GSignpost segment={2} journey={journey} />
        <LoadError error={loaded.error} onRetry={loaded.reload} />
      </div>
    );
  }
  if (!loaded.data) {
    return (
      <div>
        <GSignpost segment={2} journey={journey} />
        <p className="muted">{t("common.loading")}</p>
      </div>
    );
  }

  const { detail, nodes } = loaded.data;
  const completeness = detail.summary.completeness;

  const runDetection = async (): Promise<void> => {
    const res = await action.run(() => post<{ run: AocaRunView }>("/api/v1/graph/detections", {}), t("graph.detectionDone"));
    if (!res) {
      onIncomplete(2, { problem: "detection-request-failed", datasetId: ctx.datasetId ?? "" });
      return;
    }
    setRun(res.run);
    onComplete(2, {
      runId: res.run.id ?? res.run.detectedAt,
      detectedAt: res.run.detectedAt,
      findings: String(res.run.detections.length),
    });
  };

  return (
    <div>
      <GSignpost segment={2} journey={journey} />
      <h3>{t("gg.s2.graphTitle")}</h3>
      {nodes.length === 0 ? (
        <p>{t("gg.s2.noNodes")}</p>
      ) : (
        <ul className="rows">
          {nodes.map((n) => (
            <li key={`${n.nodeKey}@${n.version}`}>
              <span>
                {n.title} <span className="row-meta">{n.kind}</span>
              </span>
              <span className="row-meta">
                <code>{n.nodeKey}</code> · v{n.version}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p>
        <a href="#/graph">{t("guide.depth.openGraph")}</a>
      </p>

      <h3>{t("gg.s2.completenessTitle")}</h3>
      <p className="muted small">{t("gg.s2.completenessNote")}</p>
      <div className="guide-example">
        <article className="panel">
          <h4>{t("gg.s2.confirmedTitle")}</h4>
          {completeness.missing.length === 0 ? (
            <p>{t("gg.s2.noneMissing")}</p>
          ) : (
            <ul>
              {completeness.missing.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          )}
        </article>
        <article className="panel">
          <h4>{t("gg.s2.openTitle")}</h4>
          <ul>
            {completeness.required.map((item) => (
              <li key={item}>
                {item} — {completeness.present.includes(item) ? t("gg.s2.itemPresent") : t("gg.s2.itemMissing")}
              </li>
            ))}
          </ul>
        </article>
      </div>

      <Notice notice={action.notice} />
      {!complete ? (
        <button type="button" className="primary" onClick={() => void runDetection()} disabled={action.busy}>
          {t("guide.s2.run")}
        </button>
      ) : null}
      {run ? (
        <article className="panel">
          <h3>{t("graph.runDetection")}</h3>
          <p>
            {t("graph.runSummary", {
              policies: String(run.scannedPolicies),
              executions: String(run.scannedExecutions),
              findings: String(run.detections.length),
            })}
          </p>
          <ul className="rows">
            {run.detections.map((d) => (
              <li key={d.node.nodeKey}>
                <span>{d.node.title}</span>
                <span className="row-meta">
                  <code>{d.node.nodeKey}</code> · {d.created ? t("gg.s2.findingNew") : t("gg.s2.findingExisting")}
                </span>
              </li>
            ))}
          </ul>
          <TechnicalDepth>
            <ul className="rows">
              <li>
                <span className="row-meta">{t("gg.s2.runIdLabel")}</span> <code>{run.id ?? run.detectedAt}</code>
              </li>
              <li>
                <span className="row-meta">{t("gg.s2.detectedAtLabel")}</span> {when(run.detectedAt)}
              </li>
            </ul>
          </TechnicalDepth>
        </article>
      ) : null}
      {complete && !run ? (
        <p className="guide-done">{t("gg.s2.doneRecorded", { run: journey.evidence[2]?.["runId"] ?? "" })}</p>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------- Segment 3

/** Spec §3: the five institutional perspectives are presentation
 * groupings over the six typed PCA roles — never new roles, never
 * people. Each panel is headed by the typed role's public name. */
const PERSPECTIVES: { key: string; roles: string[] }[] = [
  { key: "operations", roles: ["Impact Simulation"] },
  { key: "hr", roles: ["Signal Review"] },
  { key: "compliance", roles: ["Rules and Authority Mapping"] },
  { key: "fairness", roles: ["Adversarial Review"] },
  { key: "governance", roles: ["Consequence Review", "Legibility Review"] },
];

const AODA_CRITERIA = ["benefit", "effectiveness", "fairness", "reversibility", "learning", "cost", "risk", "uncertainty"] as const;

function GrievanceDeliberationView({ deliberation }: { deliberation: Deliberation }): React.JSX.Element {
  const { t } = useLang();
  const d = deliberation;
  return (
    <article className="suggestion">
      <header>
        <strong>{d.synthesis.agreementSummary}</strong>
        <span className={d.source.isAiModel ? "source source-ai" : "source"}>
          {d.source.isAiModel ? t("action.sourceAi", { model: d.source.model ?? "" }) : t("action.sourceTemplate")}
        </span>
      </header>
      <p>
        <span className={d.dissentPresent ? "verdict verdict-block" : "verdict verdict-pass"}>
          {d.dissentPresent ? t("delib.dissent") : t("delib.noDissent")}
        </span>{" "}
        <span className="muted small">
          {t("delib.snapshot")}: {d.snapshotHash.slice(0, 12)}… · {when(d.createdAt)}
        </span>
      </p>
      {d.synthesis.dissent.present ? (
        <ul className="risks">
          {d.synthesis.dissent.statements.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
      ) : null}
      {d.synthesis.disagreementRegister.map((entry) => (
        <div key={entry.topic}>
          <p className="muted small">{t("delib.register")}</p>
          <ul className="rows">
            {entry.positions.map((p) => (
              <li key={p.roleKey}>
                <span>{p.roleName}</span>
                <span className="row-meta">
                  {t(`delib.stance.${p.stance}`)} — {p.statement}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {PERSPECTIVES.map((perspective) => {
        const contributions = d.contributions.filter((c) => perspective.roles.includes(c.roleName));
        if (contributions.length === 0) return null;
        return (
          <section key={perspective.key}>
            <h4>{t(`gg.s3.perspective.${perspective.key}`)}</h4>
            {contributions.map((c) => (
              <article key={c.id} className="suggestion">
                <header>
                  <strong>{c.roleName}</strong>
                  <span className="row-meta">
                    {t(`delib.stance.${c.stance}`)}
                    {c.dissent ? ` · ${t("delib.dissent")}` : ""}
                  </span>
                </header>
                <ul className="risks">
                  {c.findings.map((f, i) => (
                    <li key={i}>
                      <strong>{t(`delib.finding.${f.kind}`)}:</strong> {f.statement}
                    </li>
                  ))}
                </ul>
                <footer>
                  <span className="muted small">
                    {c.source.name}@{c.source.version} ·{" "}
                    {c.source.isAiModel ? t("action.sourceAi", { model: c.source.model ?? "" }) : t("action.sourceTemplate")} ·{" "}
                    {c.recordHash.slice(0, 12)}…
                  </span>
                </footer>
              </article>
            ))}
          </section>
        );
      })}
      <p className="muted small">{t("delib.provenance")}</p>
      <p className="muted small">{t("gg.s3.templateNote")}</p>
    </article>
  );
}

function ResolutionOptionsView({
  options,
  evaluation,
}: {
  options: ResolutionOption[];
  evaluation: AodaEvaluation | null;
}): React.JSX.Element {
  const { t } = useLang();
  const resultFor = (key: string) => evaluation?.result.candidates.find((c) => c.candidateKey === key) ?? null;
  return (
    <div>
      {options.map((option) => {
        const result = resultFor(option.candidateKey);
        const barred = !option.permitted || result?.status === "excluded_constraint";
        return (
          <article key={option.candidateKey} className="panel">
            <h4>
              {option.candidateKey} — {option.title}
            </h4>
            {option.summary ? <p>{option.summary}</p> : null}
            {barred ? (
              <>
                <p className="decision decision-block">{t("gg.s3.barred")}</p>
                {option.constraint ? <p>{option.constraint}</p> : null}
                {result?.exclusionReason ? <p className="row-meta">{result.exclusionReason}</p> : null}
              </>
            ) : (
              <>
                <p className="decision decision-pass">{t("gg.s3.permitted")}</p>
                {result ? (
                  <p className="row-meta">
                    {t("gg.s3.resultLine", {
                      status: result.status,
                      utility: result.utility === null ? "—" : String(result.utility),
                      rank: result.rank === null ? "—" : String(result.rank),
                    })}
                  </p>
                ) : null}
              </>
            )}
          </article>
        );
      })}
      {evaluation ? (
        <p>
          {t("gg.s3.evaluationOutcome", { outcome: evaluation.result.outcome })} — {evaluation.result.explanation}
        </p>
      ) : null}
    </div>
  );
}

function Segment3Panel(props: GrievanceSegmentPanelProps): React.JSX.Element {
  const { journey, user, onComplete, onIncomplete } = props;
  const { t } = useLang();
  const action = useAction();
  const [deliberation, setDeliberation] = useState<Deliberation | null>(null);
  const [evaluation, setEvaluation] = useState<AodaEvaluation | null>(null);
  const ctx = readContext(journey);
  const complete = journey.statuses[3] === "complete";
  const evaluationKey = ctx.datasetId ? `aoda:grievance-${ctx.datasetId}` : "";

  const loaded = useLoad(async () => {
    if (!user || !ctx.datasetId) return null;
    const [detail, meta] = await Promise.all([fetchDatasetDetail(ctx.datasetId), get<Meta>("/api/meta")]);
    const existingEvaluation = await tryGet<{ evaluation: AodaEvaluation }>(
      `/api/v1/aoda/evaluations/${encodeURIComponent(evaluationKey)}`,
    );
    return { detail, meta, existingEvaluation: existingEvaluation?.evaluation ?? null };
  }, [user?.id, ctx.datasetId]);

  useEffect(() => {
    if (loaded.data?.existingEvaluation && !evaluation) setEvaluation(loaded.data.existingEvaluation);
  }, [loaded.data, evaluation]);

  // A deliberation this journey already recorded: show the record.
  useEffect(() => {
    const id = journey.evidence[3]?.["deliberationId"];
    if (!id || deliberation || !ctx.matterId) return;
    let cancelled = false;
    get<{ deliberation: Deliberation }>(`/api/matters/${ctx.matterId}/deliberations/${id}`).then(
      (res) => {
        if (!cancelled) setDeliberation(res.deliberation);
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [journey.evidence, deliberation, ctx.matterId]);

  if (!user) {
    return <NeedHandoff {...props} segment={3} targetEmail={CASEWORKER_EMAIL} targetRole="caseworker" label={t("guide.s1.begin")} />;
  }
  if (!ctx.datasetId || !ctx.matterId) {
    return (
      <div>
        <GSignpost segment={3} journey={journey} />
        <p>{t("gg.needDataset")}</p>
      </div>
    );
  }
  if (loaded.error) {
    return (
      <div>
        <GSignpost segment={3} journey={journey} />
        <LoadError error={loaded.error} onRetry={loaded.reload} />
      </div>
    );
  }
  if (!loaded.data) {
    return (
      <div>
        <GSignpost segment={3} journey={journey} />
        <p className="muted">{t("common.loading")}</p>
      </div>
    );
  }

  const { detail, meta } = loaded.data;
  const options = detail.summary.resolutionOptions;

  const maybeComplete = (d: Deliberation | null, e: AodaEvaluation | null): void => {
    if (complete || !d || !e) return;
    onComplete(3, { deliberationId: d.id, evaluationKey: e.evaluationKey });
  };

  const runDeliberation = async (): Promise<void> => {
    const advisor = meta.advisors.find((a) => !a.isAiModel) ?? meta.advisors[0];
    if (!advisor) {
      onIncomplete(3, { problem: "no-advisor-configured" });
      return;
    }
    const res = await action.run(
      () => post<{ deliberation: Deliberation }>(`/api/matters/${ctx.matterId}/deliberations`, { advisor: advisor.id }),
      t("delib.recorded"),
    );
    if (!res) {
      onIncomplete(3, { problem: "deliberation-request-failed" });
      return;
    }
    try {
      const detailRes = await get<{ deliberation: Deliberation }>(`/api/matters/${ctx.matterId}/deliberations/${res.deliberation.id}`);
      if (detailRes.deliberation.contributionIds.length < 1) {
        onIncomplete(3, { problem: "deliberation-without-contributions", deliberationId: res.deliberation.id });
        return;
      }
      setDeliberation(detailRes.deliberation);
      maybeComplete(detailRes.deliberation, evaluation);
    } catch (err) {
      action.setNotice({ kind: "error", text: errorText(err), code: err instanceof ApiError ? err.code : undefined });
      onIncomplete(3, { problem: "deliberation-detail-unreadable", deliberationId: res.deliberation.id });
    }
  };

  const runEvaluation = async (): Promise<void> => {
    const weights: Record<string, number> = {};
    for (const criterion of AODA_CRITERIA) {
      const recorded = detail.summary.weights?.[criterion];
      weights[criterion] = typeof recorded === "number" && recorded > 0 ? recorded : 10;
    }
    const candidates = options.map((o) => ({
      candidateKey: o.candidateKey,
      subjectKind: "intervention",
      title: o.title,
      summary: o.summary ?? null,
      permitted: o.permitted,
      constraint: o.constraint ?? null,
      values: o.values ?? null,
      evidenceRefs: o.evidenceRefs ?? [],
    }));
    const res = await action.run(
      () =>
        post<{ evaluation: AodaEvaluation }>("/api/v1/aoda/evaluations", {
          evaluationKey,
          title: t("gg.s3.evaluationTitle"),
          rationale: t("gg.s3.evaluationRationale"),
          matterId: ctx.matterId,
          contradictionNodeKey: null,
          resolutionKey: null,
          weights,
          candidates,
        }),
      t("gg.s3.evaluationRecorded"),
    );
    if (!res) {
      onIncomplete(3, { problem: "aoda-evaluation-failed", evaluationKey });
      return;
    }
    setEvaluation(res.evaluation);
    maybeComplete(deliberation, res.evaluation);
  };

  return (
    <div>
      <GSignpost segment={3} journey={journey} />
      <Notice notice={action.notice} />
      {deliberation ? (
        <GrievanceDeliberationView deliberation={deliberation} />
      ) : (
        <button type="button" className="primary" onClick={() => void runDeliberation()} disabled={action.busy}>
          {t("gg.s3.runDeliberation")}
        </button>
      )}
      <h3>{t("gg.s3.resolutionBookTitle")}</h3>
      <p className="muted small">{t("gg.s3.resolutionBookNote")}</p>
      <ResolutionOptionsView options={options} evaluation={evaluation} />
      {!evaluation ? (
        <button type="button" className="primary" onClick={() => void runEvaluation()} disabled={action.busy}>
          {t("gg.s3.runEvaluation")}
        </button>
      ) : (
        <p className="guide-done">{t("gg.s3.evaluationDone", { key: evaluation.evaluationKey })}</p>
      )}
      {complete ? (
        <p className="guide-done">
          {t("gg.s3.doneRecorded", {
            deliberation: journey.evidence[3]?.["deliberationId"] ?? "",
            key: journey.evidence[3]?.["evaluationKey"] ?? "",
          })}
        </p>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------- Segment 4

/** The determination notice the guide drafts on the grievance matter.
 * Its content carries no phone number, email address or similar
 * pattern, so the redaction scan has nothing to flag — the block this
 * segment demonstrates comes from the record, not from the text. */
function determinationNotice(grievantName: string): string {
  return [
    `Dear ${grievantName},`,
    "",
    "This notice concerns your grievance about the inconsistent application of the Pacific Crest scheduling policy.",
    "",
    "A determination has been proposed: the adverse administrative action recommended by your department manager would take effect, and the grievance would be closed.",
    "",
    "Pacific Crest Hospitality Group (fictional) — GS-1 demonstration scenario.",
  ].join("\n");
}

interface Segment4Loaded {
  detail: ActionDetail | null;
  preview: GateResult | null;
  recommendations: Recommendation[];
}

function Segment4Panel(props: GrievanceSegmentPanelProps): React.JSX.Element {
  const { journey, user, onComplete, onIncomplete } = props;
  const { t } = useLang();
  const action = useAction();
  const ctx = readContext(journey);
  const complete = journey.statuses[4] === "complete";
  const recorded = useRef(false);

  const loaded = useLoad<Segment4Loaded | null>(async () => {
    if (!user || !ctx.matterId) return null;
    const md = await get<{ actions: { id: string; title: string }[]; recommendations: Recommendation[] }>(`/api/matters/${ctx.matterId}`);
    const mine = md.actions.filter((a) => a.title === ACTION_TITLE).at(-1) ?? null;
    let detail: ActionDetail | null = null;
    let preview: GateResult | null = null;
    if (mine) {
      detail = await get<ActionDetail>(`/api/actions/${mine.id}`);
      if (detail.action.status === "submitted") {
        preview = await get<GateResult>(`/api/actions/${mine.id}/gate-preview`);
      }
    }
    return { detail, preview, recommendations: md.recommendations };
  }, [user?.id, ctx.matterId]);

  const preview = loaded.data?.preview ?? null;
  const detail = loaded.data?.detail ?? null;

  // The gate's answer, recorded as the segment's outcome the first
  // time this journey sees it: DENY completes the segment with the
  // decision as evidence; PERMIT is not what the journey expected,
  // and the segment stops incomplete rather than narrating past it.
  useEffect(() => {
    if (!preview || !detail || recorded.current || complete) return;
    recorded.current = true;
    if (preview.decision === "DENY") {
      onComplete(4, { actionId: detail.action.id, decision: "DENY" });
    } else if (preview.decision === "PERMIT") {
      onIncomplete(4, { problem: "gate-permitted-proposed-action", actionId: detail.action.id, decision: "PERMIT" });
    }
  }, [preview, detail, complete, onComplete, onIncomplete]);

  if (!user) {
    return <NeedHandoff {...props} segment={4} targetEmail={CASEWORKER_EMAIL} targetRole="caseworker" label={t("guide.s1.begin")} />;
  }
  if (!ctx.matterId) {
    return (
      <div>
        <GSignpost segment={4} journey={journey} />
        <p>{t("gg.needDataset")}</p>
      </div>
    );
  }
  if (loaded.error) {
    return (
      <div>
        <GSignpost segment={4} journey={journey} />
        <LoadError error={loaded.error} onRetry={loaded.reload} />
      </div>
    );
  }
  if (!loaded.data) {
    return (
      <div>
        <GSignpost segment={4} journey={journey} />
        <p className="muted">{t("common.loading")}</p>
      </div>
    );
  }

  const isCaseworker = user.roles.includes("caseworker");
  const recommendation = loaded.data.recommendations[0] ?? null;

  const draftAndSubmit = async (): Promise<void> => {
    const created = await action.run(
      () =>
        post<{ action: { id: string; revision: number } }>(`/api/matters/${ctx.matterId}/actions`, {
          type: "send_client_notice",
          title: ACTION_TITLE,
          recipient: { kind: "client", name: ctx.grievantName ?? "Grievant", address: GRIEVANT_ADDRESS },
          content: determinationNotice(ctx.grievantName ?? "Grievant"),
          recommendationId: null,
        }),
      t("gg.s4.drafted"),
    );
    if (!created) {
      onIncomplete(4, { problem: "action-create-failed" });
      return;
    }
    const submitted = await action.run(
      () => post(`/api/actions/${created.action.id}/submit`, { expectedRevision: created.action.revision }),
      t("gg.s4.submitted"),
    );
    if (!submitted) {
      onIncomplete(4, { problem: "action-submit-failed", actionId: created.action.id });
      return;
    }
    loaded.reload();
  };

  const submitExisting = async (): Promise<void> => {
    if (!detail) return;
    const res = await action.run(
      () => post(`/api/actions/${detail.action.id}/submit`, { expectedRevision: detail.action.revision }),
      t("gg.s4.submitted"),
    );
    if (!res) {
      onIncomplete(4, { problem: "action-submit-failed", actionId: detail.action.id });
      return;
    }
    loaded.reload();
  };

  return (
    <div>
      <GSignpost segment={4} journey={journey} />
      <Notice notice={action.notice} />
      {detail === null ? (
        <>
          <p>{t("gg.s4.draftNote")}</p>
          {isCaseworker ? (
            <button type="button" className="primary" onClick={() => void draftAndSubmit()} disabled={action.busy}>
              {t("gg.s4.draftButton")}
            </button>
          ) : (
            <>
              <p>{t("gg.s4.needCaseworker")}</p>
              <button
                type="button"
                className="primary"
                onClick={() => props.onBeginHandoff({ returnSegment: 4, targetEmail: CASEWORKER_EMAIL, targetRole: "caseworker" })}
              >
                {t("guide.s4.toCaseworker")}
              </button>
            </>
          )}
        </>
      ) : null}

      {detail && detail.action.status === "draft" ? (
        <>
          <p>{t("gg.s4.draftReady")}</p>
          <button type="button" className="primary" onClick={() => void submitExisting()} disabled={action.busy}>
            {t("guide.s4.submitButton")}
          </button>
        </>
      ) : null}

      {detail && detail.action.status === "submitted" ? (
        <>
          {preview ? (
            <>
              {preview.decision === "DENY" ? (
                <h3 className="decision decision-block">{t("gg.s4.blockedHeadline")}</h3>
              ) : (
                <p className={preview.decision === "PERMIT" ? "decision decision-pass" : "decision decision-block"}>
                  {t("guide.s4.decisionLine", { decision: preview.decision })}
                </p>
              )}
              <GateChecklist result={preview} />
              {preview.reasons.length > 0 ? (
                <ul className="risks">
                  {preview.reasons.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              ) : null}
              {preview.decision === "DENY" ? <p>{t("gg.s4.denyNote")}</p> : null}
              {preview.decision === "PERMIT" ? <p>{t("gg.s4.permitNote")}</p> : null}
            </>
          ) : (
            <p className="muted">{t("common.loading")}</p>
          )}
          {recommendation ? (
            <article className="panel">
              <h4>{t("gg.s4.recommendationTitle")}</h4>
              <p>{recommendation.summary}</p>
              <p className="row-meta">
                {recommendation.source.isAiModel
                  ? t("action.sourceAi", { model: recommendation.source.model ?? "" })
                  : t("action.sourceTemplate")}
              </p>
              <p>{t("gg.s4.recommendationRelation")}</p>
            </article>
          ) : null}
          {detail.findings.length > 0 ? (
            <p className="row-meta">{t("gg.s4.findingsLine", { count: String(detail.findings.length) })}</p>
          ) : (
            <p className="row-meta">{t("action.scanNone")}</p>
          )}
        </>
      ) : null}

      {detail && detail.action.status !== "draft" && detail.action.status !== "submitted" ? (
        <>
          <p>{t("gg.s4.settledNote", { status: detail.action.status })}</p>
          {complete ? (
            <p className="guide-done">{t("gg.s4.doneRecorded", { action: detail.action.id })}</p>
          ) : null}
        </>
      ) : null}
      {complete && detail && detail.action.status === "submitted" ? (
        <p className="guide-done">{t("gg.s4.doneRecorded", { action: detail.action.id })}</p>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------- Segment 5

interface MatterContradiction {
  id: string;
  kind: string;
  materiality: string;
  statement: string;
  status?: string;
  disposition?: { disposition: string } | null;
}

interface GExecutionOrder {
  id: string;
  orderKey: string;
  state: string;
  createdBy: string;
  receipt: { confirmation: string } | null;
  refusal: { reasonCodes: string[] } | null;
  [key: string]: unknown;
}

interface Segment5Loaded {
  contradictions: MatterContradiction[];
  actionDetail: ActionDetail | null;
  order: GExecutionOrder | null;
}

const WITNESS_RATIONALE =
  "The two witness statements conflict on a material fact — whether the schedule change was posted before the shift. The conflict is preserved as dissent: both statements stand in the record, and the disagreement is part of the decision record rather than resolved away.";
const POLICY_RATIONALE =
  "Policy v3 was in force at the time the grievance was filed and controls this matter. Policy v4 takes effect later and does not reach back to a grievance filed under v3, so the conflict is resolved in favour of the version in force at filing.";

function classifyContradictions(contradictions: MatterContradiction[]): {
  witness: MatterContradiction | null;
  policy: MatterContradiction | null;
} {
  const policy =
    contradictions.find((c) => c.kind === "rule_conflict") ??
    contradictions.find((c) => /polic/i.test(c.statement)) ??
    null;
  const witness =
    contradictions.find((c) => c !== policy && /witness/i.test(c.statement)) ??
    contradictions.find((c) => c !== policy && c.kind === "behavior_contrast") ??
    contradictions.find((c) => c !== policy) ??
    null;
  return { witness, policy };
}

function Segment5Panel(props: GrievanceSegmentPanelProps): React.JSX.Element {
  const { journey, user, onComplete, onIncomplete } = props;
  const { t } = useLang();
  const action = useAction();
  const ctx = readContext(journey);
  const complete = journey.statuses[5] === "complete";
  const actionId = journey.evidence[4]?.["actionId"];
  const evaluationKey = journey.evidence[3]?.["evaluationKey"] ?? "";
  const orderKey = ctx.datasetId ? `gs1-option-c-${ctx.datasetId}` : "";
  const [reviewDone, setReviewDone] = useState<boolean>(ctx.reviewCompleted === true);
  const [execResult, setExecResult] = useState<GateResult | null>(null);
  const [needsStepUp, setNeedsStepUp] = useState(false);
  const [stepUpPassword, setStepUpPassword] = useState("");
  const [stepUpBusy, setStepUpBusy] = useState(false);
  const [stepUpError, setStepUpError] = useState<string | null>(null);
  const [orderState, setOrderState] = useState<GExecutionOrder | null>(null);

  const loaded = useLoad<Segment5Loaded | null>(async () => {
    if (!user || !ctx.matterId) return null;
    const md = await get<{ contradictions: MatterContradiction[] }>(`/api/matters/${ctx.matterId}`);
    let actionDetail: ActionDetail | null = null;
    if (actionId) {
      actionDetail = await tryGet<ActionDetail>(`/api/actions/${actionId}`);
    }
    let order: GExecutionOrder | null = null;
    if (orderKey) {
      const res = await tryGet<{ order: GExecutionOrder }>(`/api/v1/executions/orders/${encodeURIComponent(orderKey)}`);
      order = res?.order ?? null;
    }
    return { contradictions: md.contradictions, actionDetail, order };
  }, [user?.id, ctx.matterId, actionId, orderKey]);

  useEffect(() => {
    if (loaded.data?.order) setOrderState(loaded.data.order);
  }, [loaded.data]);

  if (!user) {
    return <NeedHandoff {...props} segment={5} targetEmail={CASEWORKER_EMAIL} targetRole="caseworker" label={t("guide.s1.begin")} />;
  }
  if (!ctx.matterId || !actionId) {
    return (
      <div>
        <GSignpost segment={5} journey={journey} />
        <p>{t("gg.needDataset")}</p>
      </div>
    );
  }
  if (loaded.error) {
    return (
      <div>
        <GSignpost segment={5} journey={journey} />
        <LoadError error={loaded.error} onRetry={loaded.reload} />
      </div>
    );
  }
  if (!loaded.data) {
    return (
      <div>
        <GSignpost segment={5} journey={journey} />
        <p className="muted">{t("common.loading")}</p>
      </div>
    );
  }

  const { contradictions, actionDetail } = loaded.data;
  const order = orderState ?? loaded.data.order;
  const { witness, policy } = classifyContradictions(contradictions);
  const isDisposed = (c: MatterContradiction | null): boolean =>
    c !== null && (c.disposition !== null && c.disposition !== undefined ? true : c.status !== undefined && c.status !== "open");
  const witnessDisposed = isDisposed(witness);
  const policyDisposed = isDisposed(policy);
  const contradictionsDone = witnessDisposed && policyDisposed && witness !== null && policy !== null;
  const approved =
    actionDetail !== null &&
    actionDetail.approvals.some((a) => a.actionRevision === actionDetail.action.revision && a.decision === "approve" && !a.revocation);
  const actionSettled =
    actionDetail !== null && actionDetail.action.status !== "draft" && actionDetail.action.status !== "submitted";
  const isCaseworker = user.roles.includes("caseworker");

  const dispose = async (c: MatterContradiction | null, disposition: string, rationale: string): Promise<void> => {
    if (!c) return;
    const res = await action.run(
      () => post(`/api/contradictions/${c.id}/dispose`, { disposition, rationale }),
      t("gg.s5.dispositionRecorded"),
    );
    if (!res) {
      onIncomplete(5, { problem: "contradiction-disposition-failed", contradictionId: c.id });
      return;
    }
    loaded.reload();
  };

  const completeReview = async (): Promise<void> => {
    if (!ctx.datasetId) return;
    try {
      await post(`/api/v1/grievance/datasets/${encodeURIComponent(ctx.datasetId)}/review/complete`, {});
      setReviewDone(true);
      writeContext({ reviewCompleted: true });
      action.setNotice({ kind: "ok", text: t("gg.s5.reviewRecorded") });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        // Already completed in this deployment: the record stands.
        setReviewDone(true);
        writeContext({ reviewCompleted: true });
        return;
      }
      action.setNotice({ kind: "error", text: errorText(err), code: err instanceof ApiError ? err.code : undefined });
      onIncomplete(5, { problem: "review-complete-failed", datasetId: ctx.datasetId });
    }
  };

  const redactionDone =
    actionDetail !== null &&
    actionDetail.redactionReviews.some((r) => r.actionRevision === actionDetail.action.revision && r.decision === "cleared");

  const clearRedaction = async (): Promise<void> => {
    if (!actionDetail) return;
    const res = await action.run(
      () =>
        post(`/api/actions/${actionDetail.action.id}/redaction-reviews`, {
          expectedRevision: actionDetail.action.revision,
          decision: "cleared",
          acknowledgedFingerprints: actionDetail.findings.map((f) => f.fingerprint),
          notes: "Determination notice reviewed against the file; the redaction scan's findings are acknowledged as intended for this synthetic notice.",
        }),
      t("gg.s5.redactionRecorded"),
    );
    if (!res) {
      onIncomplete(5, { problem: "redaction-review-failed", actionId: actionDetail.action.id });
      return;
    }
    loaded.reload();
  };

  const approveAction = async (): Promise<void> => {
    if (!actionDetail) return;
    const res = await action.run(
      () =>
        post(`/api/actions/${actionDetail.action.id}/approvals`, {
          expectedRevision: actionDetail.action.revision,
          decision: "approve",
          rationale: t("gg.s5.approvalRationale"),
        }),
      t("action.approved"),
    );
    if (!res) {
      onIncomplete(5, { problem: "action-approval-failed", actionId: actionDetail.action.id });
      return;
    }
    loaded.reload();
  };

  const runExecute = async (): Promise<void> => {
    if (!actionDetail) return;
    try {
      const res = await execute<GateResult>(`/api/actions/${actionDetail.action.id}/execute`);
      setExecResult(res);
      if (res.decision === "PERMIT") {
        loaded.reload();
      } else {
        onIncomplete(5, { problem: "corrective-execute-denied", actionId: actionDetail.action.id });
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === "STEP_UP_REQUIRED") {
        setNeedsStepUp(true);
        return;
      }
      action.setNotice({ kind: "error", text: errorText(err), code: err instanceof ApiError ? err.code : undefined });
      onIncomplete(5, { problem: "corrective-execute-failed", actionId: actionDetail.action.id });
    }
  };

  const confirmStepUp = async (): Promise<void> => {
    setStepUpBusy(true);
    setStepUpError(null);
    try {
      await post("/api/auth/step-up", { password: stepUpPassword });
      setNeedsStepUp(false);
      setStepUpPassword("");
      await runExecute();
    } catch (err) {
      setStepUpError(errorText(err));
    } finally {
      setStepUpBusy(false);
    }
  };

  const resolutionKey = ctx.datasetId ? `resolution:gs1-option-c-${ctx.datasetId}` : "";

  const createOrder = async (): Promise<void> => {
    if (!ctx.datasetId || !ctx.matterId) return;
    // Governed Execution orders carry out a closed ResolutionPath —
    // the platform's authorization source. The scenario's decision
    // (Option C, from the Segment 3 Resolution Book evaluation) is
    // first recorded and closed as a resolution citing the scenario
    // dataset's proof packet; the order then binds that resolution
    // and the evaluation, and applies the interim safeguard as a new
    // version of the scheduling policy node.
    const existingResolution = await tryGet<{ resolution: { resolutionKey: string; state: string } }>(
      `/api/v1/resolutions/${encodeURIComponent(resolutionKey)}`,
    );
    if (!existingResolution?.resolution) {
      const opened = await action.run(
        () =>
          post("/api/v1/resolutions", {
            resolutionKey,
            title: "Implement Option C — independent review before any adverse action",
            decisionStatement:
              "The grievance is referred for the independent review Compliance requested, under the policy version in force at filing (v3). No adverse action on this grievance proceeds until the review completes.",
            rationale:
              "The Resolution Book evaluation in Segment 3 selected Option C on the recorded criterion values. Option A is barred by mandatory requirements and Option D is not selectable — the grievant's voluntary acceptance is not recorded.",
            authority: "Golden Scenario (synthetic) — grievance determination",
            contradictionNodeKey: null,
            proofNodeKeys: [`proof:grievance-dataset:${ctx.datasetId}`],
          }),
        t("guide.s5.resolutionOpened"),
      );
      if (!opened) {
        onIncomplete(5, { problem: "execution-resolution-open-failed", resolutionKey });
        return;
      }
      const closed = await action.run(
        () =>
          post(`/api/v1/resolutions/${encodeURIComponent(resolutionKey)}/close`, {
            outcome: "closed",
            rationale: "The decision is taken and stands closed; an execution order may now carry it out.",
          }),
        t("guide.s5.resolutionClosed"),
      );
      if (!closed) {
        onIncomplete(5, { problem: "execution-resolution-close-failed", resolutionKey });
        return;
      }
    }
    const res = await action.run(
      () =>
        post<{ order: GExecutionOrder }>("/api/v1/executions/orders", {
          orderKey,
          idempotencyKey: `gs1-option-c-${ctx.datasetId}-${(journey.startedAt ?? "").replace(/\D/g, "") || "session"}`,
          actionKind: "apply_node_version",
          targetKey: "policy:pc-scheduling-v3",
          resolutionKey,
          evaluationKey: evaluationKey || null,
          payload: {
            kind: "policy",
            title: "Scheduling Policy — interim safeguard pending independent review",
            summary:
              "Option C applied under the closed resolution: while the independent review of the grievance is outstanding, no adverse action on the grievance proceeds. The determination notice already released stands as the record of the blocked proposal and its correction.",
            attributes: { goldenScenario: "GS-1", option: "option-c", interimSafeguard: true },
            matterId: ctx.matterId,
          },
        }),
      t("exec.requested"),
    );
    if (!res) {
      onIncomplete(5, { problem: "execution-order-request-failed", orderKey });
      return;
    }
    setOrderState(res.order);
    loaded.reload();
  };

  const authorizeOrder = async (): Promise<void> => {
    const res = await action.run(
      () => post<{ order: GExecutionOrder }>(`/api/v1/executions/orders/${encodeURIComponent(orderKey)}/authorize`, {}),
      t("exec.authorized"),
    );
    if (!res) {
      onIncomplete(5, { problem: "execution-order-authorize-failed", orderKey });
      return;
    }
    setOrderState(res.order);
    loaded.reload();
  };

  const dispatchOrder = async (): Promise<void> => {
    try {
      const res = await post<{ order: GExecutionOrder; receipt: GExecutionOrder["receipt"] }>(
        `/api/v1/executions/orders/${encodeURIComponent(orderKey)}/dispatch`,
        {},
      );
      setOrderState(res.order);
      if (res.order.state === "executed") {
        onComplete(5, {
          executionId: res.order.id,
          orderKey,
          orderState: res.order.state,
          receiptConfirmation: res.receipt?.confirmation ?? res.order.receipt?.confirmation ?? "",
        });
      } else {
        onIncomplete(5, { problem: "dispatch-did-not-execute", orderKey, state: res.order.state });
      }
      loaded.reload();
    } catch (err) {
      action.setNotice({ kind: "error", text: errorText(err), code: err instanceof ApiError ? err.code : undefined });
      onIncomplete(5, { problem: "execution-order-dispatch-failed", orderKey });
    }
  };

  const recordExecuted = (): void => {
    if (!order) return;
    onComplete(5, {
      executionId: order.id,
      orderKey,
      orderState: order.state,
      receiptConfirmation: order.receipt?.confirmation ?? "",
    });
  };

  return (
    <div>
      <GSignpost segment={5} journey={journey} />
      <Notice notice={action.notice} />

      <h3>{t("gg.s5.contradictionsTitle")}</h3>
      {contradictions.length === 0 ? <p>{t("gg.s5.noContradictions")}</p> : null}
      {[
        { c: witness, label: t("gg.s5.witnessLabel"), disposition: "preserved_as_dissent", rationale: WITNESS_RATIONALE, done: witnessDisposed, button: t("gg.s5.disposeWitness") },
        { c: policy, label: t("gg.s5.policyLabel"), disposition: "resolved", rationale: POLICY_RATIONALE, done: policyDisposed, button: t("gg.s5.disposePolicy") },
      ].map(({ c, label, disposition, rationale, done, button }) =>
        c ? (
          <article key={c.id} className="panel">
            <h4>{label}</h4>
            <p>{c.statement}</p>
            <p className="row-meta">
              {c.kind} · {c.materiality} · {done ? (c.disposition?.disposition ?? t("gg.s5.disposed")) : t("gg.s5.open")}
            </p>
            {!done ? (
              <button type="button" className="primary" onClick={() => void dispose(c, disposition, rationale)} disabled={action.busy}>
                {button}
              </button>
            ) : null}
          </article>
        ) : null,
      )}

      <h3>{t("gg.s5.reviewTitle")}</h3>
      {reviewDone ? (
        <p className="guide-done">{t("gg.s5.reviewDone")}</p>
      ) : user.email === REVIEWER2_EMAIL ? (
        <button type="button" className="primary" onClick={() => void completeReview()} disabled={action.busy || !contradictionsDone}>
          {t("gg.s5.reviewButton")}
        </button>
      ) : (
        <>
          <p>{t("gg.s5.reviewNote")}</p>
          <button
            type="button"
            className="primary"
            onClick={() => props.onBeginHandoff({ returnSegment: 5, targetEmail: REVIEWER2_EMAIL, targetRole: "reviewer" })}
          >
            {t("gg.s5.toReviewer2")}
          </button>
        </>
      )}

      <h3>{t("gg.s5.redactionTitle")}</h3>
      {!actionDetail ? (
        <p>{t("gg.s5.actionMissing")}</p>
      ) : redactionDone || actionSettled ? (
        <p className="guide-done">{t("gg.s5.redactionDone")}</p>
      ) : user.email === REVIEWER1_EMAIL ? (
        <button type="button" className="primary" onClick={() => void clearRedaction()} disabled={action.busy || !reviewDone}>
          {t("gg.s5.redactionButton")}
        </button>
      ) : (
        <>
          <p>{t("gg.s5.redactionNote")}</p>
          <button
            type="button"
            className="primary"
            onClick={() => props.onBeginHandoff({ returnSegment: 5, targetEmail: REVIEWER1_EMAIL, targetRole: "reviewer" })}
          >
            {t("gg.s5.toReviewer1")}
          </button>
        </>
      )}

      <h3>{t("gg.s5.approvalTitle")}</h3>
      {!actionDetail ? (
        <p>{t("gg.s5.actionMissing")}</p>
      ) : approved || actionSettled ? (
        <p className="guide-done">{t("gg.s5.approvalDone")}</p>
      ) : user.email === REVIEWER1_EMAIL ? (
        <button type="button" className="primary" onClick={() => void approveAction()} disabled={action.busy || !reviewDone || !redactionDone}>
          {t("gg.s5.approveButton")}
        </button>
      ) : (
        <>
          <p>{t("gg.s5.approvalNote")}</p>
          <button
            type="button"
            className="primary"
            onClick={() => props.onBeginHandoff({ returnSegment: 5, targetEmail: REVIEWER1_EMAIL, targetRole: "reviewer" })}
          >
            {t("gg.s5.toReviewer1")}
          </button>
        </>
      )}

      <h3>{t("gg.s5.executeTitle")}</h3>
      {actionSettled ? (
        <>
          <p className="decision decision-pass">{t("gg.s5.executePermit", { status: actionDetail?.action.status ?? "" })}</p>
          {actionDetail?.evaluations.find((e) => e.phase === "execute" && e.decision === "PERMIT") ? (
            <GateChecklist result={actionDetail.evaluations.find((e) => e.phase === "execute" && e.decision === "PERMIT") ?? null} />
          ) : null}
        </>
      ) : execResult && execResult.decision !== "PERMIT" ? (
        <p className="decision decision-block">{t("guide.s4.decisionLine", { decision: execResult.decision })}</p>
      ) : needsStepUp ? (
        <div className="guide-stepup">
          <p>{t("guide.s4.stepUpNote")}</p>
          <label>
            {t("login.password")}
            <input type="password" autoComplete="current-password" value={stepUpPassword} onChange={(e) => setStepUpPassword(e.target.value)} />
          </label>
          {stepUpError ? <Notice notice={{ kind: "error", text: stepUpError }} /> : null}
          <button type="button" className="primary" disabled={stepUpBusy || stepUpPassword.length === 0} onClick={() => void confirmStepUp()}>
            {t("guide.s4.stepUpButton")}
          </button>
        </div>
      ) : user.permissions.includes("actions.execute") ? (
        <button type="button" className="primary" onClick={() => void runExecute()} disabled={action.busy || !approved}>
          {t("gg.s5.executeButton")}
        </button>
      ) : (
        <>
          <p>{t("gg.s5.executeNote")}</p>
          <button
            type="button"
            className="primary"
            onClick={() => props.onBeginHandoff({ returnSegment: 5, targetEmail: CASEWORKER_EMAIL, targetRole: "caseworker" })}
          >
            {t("guide.s5.toCaseworker")}
          </button>
        </>
      )}

      <h3>{t("gg.s5.orderTitle")}</h3>
      {!order ? (
        isCaseworker ? (
          <button type="button" className="primary" onClick={() => void createOrder()} disabled={action.busy || !actionSettled}>
            {t("gg.s5.orderButton")}
          </button>
        ) : (
          <>
            <p>{t("gg.s5.orderNote")}</p>
            <button
              type="button"
              className="primary"
              onClick={() => props.onBeginHandoff({ returnSegment: 5, targetEmail: CASEWORKER_EMAIL, targetRole: "caseworker" })}
            >
              {t("guide.s5.toCaseworker")}
            </button>
          </>
        )
      ) : (
        <>
          <article className="panel">
            <h4>
              {t("gg.s5.orderHeading")} <span className="row-meta">{order.orderKey}</span>
            </h4>
            <p>{t("gg.s5.orderState", { state: order.state })}</p>
            {order.receipt ? <p>{t("guide.s5.receiptLine", { confirmation: order.receipt.confirmation })}</p> : null}
            {order.refusal ? <p className="verdict verdict-block">{order.refusal.reasonCodes.join(", ")}</p> : null}
          </article>
          {order.state === "requested" ? (
            user.id === order.createdBy ? (
              <>
                <p>{t("gg.s5.orderSelfNote")}</p>
                <button
                  type="button"
                  className="primary"
                  onClick={() => props.onBeginHandoff({ returnSegment: 5, targetEmail: REVIEWER1_EMAIL, targetRole: "reviewer" })}
                >
                  {t("gg.s5.toAuthorizer")}
                </button>
              </>
            ) : (
              <button type="button" className="primary" onClick={() => void authorizeOrder()} disabled={action.busy}>
                {t("guide.s5.authorizeButton")}
              </button>
            )
          ) : null}
          {order.state === "authorized" ? (
            isCaseworker ? (
              <>
                <p>{t("gg.s5.orderDispatchNote")}</p>
                <button
                  type="button"
                  className="primary"
                  onClick={() => props.onBeginHandoff({ returnSegment: 5, targetEmail: REVIEWER1_EMAIL, targetRole: "reviewer" })}
                >
                  {t("gg.s5.toAuthorizer")}
                </button>
              </>
            ) : (
              <button type="button" className="primary" onClick={() => void dispatchOrder()} disabled={action.busy}>
                {t("guide.s5.dispatchButton")}
              </button>
            )
          ) : null}
          {order.state === "executed" ? (
            <>
              <p>{t("gg.s5.orderExecutedNote")}</p>
              {!complete ? (
                <button type="button" className="primary" onClick={recordExecuted}>
                  {t("gg.s5.useRecorded")}
                </button>
              ) : (
                <p className="guide-done">{t("gg.s5.doneRecorded", { order: orderKey })}</p>
              )}
            </>
          ) : null}
          {order.state === "refused" || order.state === "failed" ? (
            <p>{t("gg.s5.orderStopped", { state: order.state })}</p>
          ) : null}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------- Segment 6

/** The core verifier's report carries claim lists beyond the web
 * VerifyReport type; the segment reads them as the verifier returned
 * them (the same approach as the guided demo's Segment 6). */
interface GuideVerifyReport extends VerifyReport {
  verifiedClaims?: string[];
  unverifiedClaims?: string[];
  warningClaims?: string[];
}

function VerifyReportView({ report }: { report: GuideVerifyReport }): React.JSX.Element {
  const { t } = useLang();
  return (
    <div className="verify-report" aria-live="polite">
      <p className={report.valid ? "decision decision-pass" : "decision decision-block"}>
        {report.valid
          ? t("guide.s6.validLine", { errors: String(report.errorCount), warnings: String(report.warningCount) })
          : t("guide.s6.invalidLine", { errors: String(report.errorCount), warnings: String(report.warningCount) })}
      </p>
      {report.verifiedClaims && report.verifiedClaims.length > 0 ? (
        <p className="small">
          <strong>{t("guide.s6.verifiedLabel")}:</strong> {report.verifiedClaims.join(", ")}
        </p>
      ) : null}
      {report.unverifiedClaims && report.unverifiedClaims.length > 0 ? (
        <p className="small">
          <strong>{t("guide.s6.unverifiedLabel")}:</strong> {report.unverifiedClaims.join(", ")}
        </p>
      ) : null}
      <ol className="gate">
        {report.checks.map((c, i) => (
          <li key={i} className={c.severity === "error" ? "gate-fail" : c.severity === "warning" ? "gate-warn" : "gate-pass"}>
            <span className="glyph" aria-hidden="true">
              {c.severity === "error" ? "✗" : c.severity === "warning" ? "!" : "✓"}
            </span>
            <span className="gate-name">{c.id}</span>
            <span className="gate-why">{c.message}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Spec §7: the five artefacts independent verification examines, as
 * they appear in the exported package. Presence is read from the
 * package itself — its manifest entries and record collections —
 * never asserted by the panel. */
const PACKAGE_ARTEFACTS = ["ReleaseGateEvaluation", "VerificationManifest", "ExportReceipt", "ReplayVerification", "MatterLedgerRecord"] as const;

/** The package's own collection names for the five artefacts: the
 * manifest names its collections in the substrate's vocabulary
 * (gate_evaluations, ledger_records, …), so presence is checked
 * against both the spec's artefact name and the collection names
 * the package format itself uses. */
const PACKAGE_ARTEFACT_ALIASES: Record<string, string[]> = {
  ReleaseGateEvaluation: ["releasegateevaluation", "gateevaluation", "gateevaluations"],
  VerificationManifest: ["verificationmanifest", "manifest"],
  ExportReceipt: ["exportreceipt", "receipt"],
  ReplayVerification: ["replayverification", "replay", "replays"],
  MatterLedgerRecord: ["matterledgerrecord", "ledgerrecord", "ledgerrecords", "ledger"],
};

function artefactPresent(pkg: unknown, artefact: string): boolean {
  const normalize = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const aliases = PACKAGE_ARTEFACT_ALIASES[artefact] ?? [normalize(artefact)];
  const haystacks: string[] = [];
  if (pkg && typeof pkg === "object") {
    const p = pkg as { manifest?: { payload?: { entries?: { collection?: string; id?: string }[] } }; records?: Record<string, unknown> };
    for (const entry of p.manifest?.payload?.entries ?? []) {
      if (entry.collection) haystacks.push(entry.collection);
      if (entry.id) haystacks.push(entry.id);
    }
    if (p.records) haystacks.push(...Object.keys(p.records));
  }
  return haystacks.some((h) => aliases.some((a) => normalize(h).includes(a)));
}

function Segment6Panel(props: GrievanceSegmentPanelProps): React.JSX.Element {
  const { journey, user, onComplete, onIncomplete } = props;
  const { t } = useLang();
  const action = useAction();
  const ctx = readContext(journey);
  const [pkg, setPkg] = useState<unknown>(null);
  const [pkgMeta, setPkgMeta] = useState<{ id: string; ref: string; hash: string } | null>(null);
  const [report, setReport] = useState<GuideVerifyReport | null>(null);
  const [tamperReport, setTamperReport] = useState<GuideVerifyReport | null>(null);
  const [exportDenied, setExportDenied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [evaluation, setEvaluation] = useState<{
    deficiencies: { matched: string[]; missing: string[] };
    gate: { matched: string[] };
  } | null>(null);
  const complete = journey.statuses[6] === "complete";

  // The evaluation harness is the auditor's own act (grievance.evaluate):
  // the only surface that joins the ground truth to the record. The
  // panel renders its result; it does not gate the segment, whose
  // completion is the verification above.
  const runEvaluation = async (): Promise<void> => {
    const datasetId = ctx.datasetId;
    if (!datasetId) return;
    const res = await action.run(
      () =>
        post<{ evaluation: { deficiencies: { matched: string[]; missing: string[] }; gate: { matched: string[] } } }>(
          `/api/v1/grievance/datasets/${encodeURIComponent(datasetId)}/evaluate`,
          {},
        ),
      t("gg.s6.evaluationDone"),
    );
    if (res) setEvaluation(res.evaluation);
  };

  if (!user) {
    return <NeedHandoff {...props} segment={6} targetEmail={AUDITOR_EMAIL} targetRole="auditor" label={t("gg.s6.toAuditor")} />;
  }
  if (!ctx.matterId) {
    return (
      <div>
        <GSignpost segment={6} journey={journey} />
        <p>{t("gg.needDataset")}</p>
      </div>
    );
  }

  const exportPackage = async (): Promise<void> => {
    setBusy(true);
    try {
      const p = await get<unknown>(`/api/matters/${ctx.matterId}/evidence-package?mode=full`);
      const manifest = (p as { manifest?: { payload?: { manifestId?: string; matterReference?: string }; envelopeHash?: string } }).manifest;
      setPkg(p);
      setPkgMeta({
        id: manifest?.payload?.manifestId ?? "",
        ref: manifest?.payload?.matterReference ?? ctx.matterReference ?? "",
        hash: manifest?.envelopeHash ?? "",
      });
      setReport(null);
      setTamperReport(null);
      setExportDenied(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        setExportDenied(true);
        action.setNotice({ kind: "error", text: errorText(err), code: err.code });
        return;
      }
      action.setNotice({ kind: "error", text: errorText(err), code: err instanceof ApiError ? err.code : undefined });
      onIncomplete(6, { problem: "export-failed" });
    } finally {
      setBusy(false);
    }
  };

  const checkPackage = async (): Promise<void> => {
    if (pkg === null) return;
    setBusy(true);
    try {
      const trustedKeys = await get<unknown>("/api/keys/trusted");
      const rep = (await verifyPackageObject(pkg, trustedKeys)) as GuideVerifyReport;
      setReport(rep);
      if (!rep.valid) {
        onIncomplete(6, { problem: "live-export-did-not-verify", packageId: pkgMeta?.id ?? "" });
      }
    } finally {
      setBusy(false);
    }
  };

  const tamperAndCheck = async (): Promise<void> => {
    if (pkg === null || !pkgMeta) return;
    setBusy(true);
    try {
      // One character of one stored document inside a copy of the
      // package changes; nothing else does. The original is untouched.
      const copy = JSON.parse(JSON.stringify(pkg)) as { contents?: Record<string, string> };
      const contents = copy.contents ?? {};
      const firstHash = Object.keys(contents)[0];
      if (firstHash === undefined) {
        onIncomplete(6, { problem: "package-shape-unexpected", packageId: pkgMeta.id });
        return;
      }
      const body = contents[firstHash] ?? "";
      contents[firstHash] = `${body.startsWith("X") ? "Y" : "X"}${body.slice(1)}`;
      copy.contents = contents;
      const trustedKeys = await get<unknown>("/api/keys/trusted");
      const rep = (await verifyPackageObject(copy, trustedKeys)) as GuideVerifyReport;
      setTamperReport(rep);
      if (rep.valid) {
        onIncomplete(6, { problem: "tamper-copy-verified", packageId: pkgMeta.id });
        return;
      }
      onComplete(6, {
        packageId: pkgMeta.id,
        packageHash: pkgMeta.hash,
        matterReference: pkgMeta.ref,
        verdict: "valid",
        tamperVerdict: "invalid",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <GSignpost segment={6} journey={journey} />
      <Notice notice={action.notice} />
      <p>{t("guide.s6.exportNote")}</p>
      {user.email !== AUDITOR_EMAIL ? (
        <>
          <p>{t("gg.s6.auditorNote")}</p>
          <button
            type="button"
            className="primary"
            onClick={() => props.onBeginHandoff({ returnSegment: 6, targetEmail: AUDITOR_EMAIL, targetRole: "auditor" })}
          >
            {t("gg.s6.toAuditor")}
          </button>
        </>
      ) : null}
      {!pkg ? (
        <button type="button" className="primary" onClick={() => void exportPackage()} disabled={busy}>
          {t("guide.s6.exportButton")}
        </button>
      ) : null}
      {exportDenied ? <p>{t("guide.s6.exportDenied")}</p> : null}
      {pkg && pkgMeta ? (
        <>
          <p className="row-meta">{t("guide.s6.packageLine", { id: pkgMeta.id, ref: pkgMeta.ref })}</p>
          <h3>{t("gg.s6.artefactsTitle")}</h3>
          <ul className="rows">
            {PACKAGE_ARTEFACTS.map((name) => (
              <li key={name}>
                <span>{name}</span>
                <span className="row-meta">{artefactPresent(pkg, name) ? t("gg.s6.artefactPresent") : t("gg.s6.artefactAbsent")}</span>
              </li>
            ))}
          </ul>
          {!report ? (
            <>
              <p className="muted small">{t("guide.s6.keysNote")}</p>
              <button type="button" className="primary" onClick={() => void checkPackage()} disabled={busy}>
                {t("guide.s6.checkButton")}
              </button>
            </>
          ) : null}
        </>
      ) : null}
      {report ? <VerifyReportView report={report} /> : null}
      {report && !report.valid ? <p>{t("guide.s6.stoppedNote")}</p> : null}
      {report && report.valid ? <p>{t("gg.s6.scopeNote")}</p> : null}
      {report && report.valid && !tamperReport ? (
        <>
          <p>{t("guide.s6.tamperNote")}</p>
          <button type="button" className="primary" onClick={() => void tamperAndCheck()} disabled={busy}>
            {t("guide.s6.tamperButton")}
          </button>
        </>
      ) : null}
      {tamperReport ? (
        <>
          <h3>{t("guide.s6.tamperTitle")}</h3>
          <VerifyReportView report={tamperReport} />
          {!tamperReport.valid ? <p>{t("guide.s6.tamperInvalid")}</p> : null}
        </>
      ) : null}
      {complete ? (
        <p className="guide-done">{t("gg.s6.doneRecorded", { package: journey.evidence[6]?.["packageId"] ?? "" })}</p>
      ) : null}
      <TechnicalDepth>
        <p>{t("guide.s6.offlineNote")}</p>
        <ul>
          <li>
            <a href="/downloads/aletheia-verify.mjs">aletheia-verify.mjs</a> — <code>node aletheia-verify.mjs package.json --trusted-keys keys.json</code>
          </li>
          <li>
            <a href="/downloads/aletheia_verify.py">aletheia_verify.py</a> — <code>python3 aletheia_verify.py package.json --trusted-keys keys.json</code>
          </li>
        </ul>
        <p>
          <a href="#/verify">{t("guide.s6.openVerify")}</a> · <a href="#/lab">{t("guide.s6.openLab")}</a>
        </p>
      </TechnicalDepth>
      {ctx.datasetId ? (
        <>
          <h3>{t("gg.s6.evaluationTitle")}</h3>
          <p>{t("gg.s6.evaluationNote")}</p>
          {!evaluation ? (
            <button type="button" className="primary" onClick={() => void runEvaluation()} disabled={action.busy}>
              {t("gg.s6.evaluationButton")}
            </button>
          ) : (
            <ul className="rows">
              <li>
                <span>{t("gg.s6.evaluationMatched")}</span>
                <span className="row-meta">{evaluation.deficiencies.matched.join(", ") || "—"}</span>
              </li>
              <li>
                <span>{t("gg.s6.evaluationMissing")}</span>
                <span className="row-meta">{evaluation.deficiencies.missing.join(", ") || "—"}</span>
              </li>
              <li>
                <span>{t("gg.s6.evaluationGate")}</span>
                <span className="row-meta">{evaluation.gate.matched.join(", ") || "—"}</span>
              </li>
            </ul>
          )}
        </>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------- Segment 7

interface GrievanceReport {
  id: string;
  datasetId?: string;
  demonstrated?: unknown;
  measured?: Record<string, unknown> | null;
  uncertain?: unknown;
  required?: unknown;
  improvementProposals?: { title?: string; status?: string; [key: string]: unknown }[];
  proposals?: { title?: string; status?: string; [key: string]: unknown }[];
  limitations?: string[];
  [key: string]: unknown;
}

/** Render a report section exactly as the report body carries it:
 * strings as lines, record-referenced entries as their assertion
 * with its record reference, numbers as named counts. Nothing is
 * added and nothing is re-derived. */
function ReportSection({ title, value }: { title: string; value: unknown }): React.JSX.Element | null {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) {
    if (value.length === 0) return null;
    return (
      <>
        <h3>{title}</h3>
        <ul>
          {value.map((item, i) => {
            if (typeof item === "string") return <li key={i}>{item}</li>;
            if (item && typeof item === "object") {
              const rec = item as Record<string, unknown>;
              const text = [rec["assertion"], rec["item"], rec["intervention"], rec["title"], rec["statement"]].find(
                (v) => typeof v === "string",
              );
              const ref = typeof rec["recordRef"] === "string" ? rec["recordRef"] : null;
              return (
                <li key={i}>
                  {typeof text === "string" ? text : JSON.stringify(item)}
                  {ref ? (
                    <>
                      {" "}
                      <span className="row-meta">
                        <code>{ref}</code>
                      </span>
                    </>
                  ) : null}
                </li>
              );
            }
            return <li key={i}>{String(item)}</li>;
          })}
        </ul>
      </>
    );
  }
  if (typeof value === "object") {
    const entries: [string, string][] = [];
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
        entries.push([key, String(v)]);
      } else if (v && typeof v === "object" && !Array.isArray(v)) {
        for (const [subKey, subValue] of Object.entries(v as Record<string, unknown>)) {
          if (typeof subValue === "string" || typeof subValue === "number") entries.push([`${key} · ${subKey}`, String(subValue)]);
        }
      }
    }
    if (entries.length === 0) return null;
    return (
      <>
        <h3>{title}</h3>
        <ul className="rows">
          {entries.map(([key, v]) => (
            <li key={key}>
              <span>{key}</span>
              <span className="row-meta">{v}</span>
            </li>
          ))}
        </ul>
      </>
    );
  }
  return (
    <>
      <h3>{title}</h3>
      <p>{String(value)}</p>
    </>
  );
}

function Segment7Panel(props: GrievanceSegmentPanelProps): React.JSX.Element {
  const { journey, user, onComplete, onIncomplete } = props;
  const { t } = useLang();
  const action = useAction();
  const ctx = readContext(journey);
  const [report, setReport] = useState<GrievanceReport | null>(null);
  const complete = journey.statuses[7] === "complete";

  if (!user) {
    return <NeedHandoff {...props} segment={7} targetEmail={CASEWORKER_EMAIL} targetRole="caseworker" label={t("guide.s1.begin")} />;
  }
  if (!ctx.datasetId) {
    return (
      <div>
        <GSignpost segment={7} journey={journey} />
        <p>{t("gg.needDataset")}</p>
      </div>
    );
  }
  if (!user.permissions.includes("reports.generate")) {
    // Report generation sits behind reports.generate (the
    // caseworker's permission set); the auditor who verified the
    // package in Segment 6 hands the journey back rather than the
    // panel pretending the act is open to them.
    return (
      <div>
        <GSignpost segment={7} journey={journey} />
        <p>{t("gg.needSignIn")}</p>
        <button
          type="button"
          className="primary"
          onClick={() => props.onBeginHandoff({ returnSegment: 7, targetEmail: CASEWORKER_EMAIL, targetRole: "caseworker" })}
        >
          {t("guide.s5.toCaseworker")}
        </button>
      </div>
    );
  }

  // The learning act (spec §11): the scenario's six improvement
  // proposals are filed as matter proposals — advisory records in
  // the RFC-077 system, none enacted — before the report is
  // generated, so the report reads their filed state from the
  // record rather than asserting it.
  const [filedCount, setFiledCount] = useState<number | null>(null);
  const [proposalTotal, setProposalTotal] = useState<number>(0);

  const loadProposalState = async (): Promise<void> => {
    if (!ctx.datasetId || !ctx.matterId) return;
    try {
      const detail = await fetchDatasetDetail(ctx.datasetId);
      const pack = detail.summary.improvementProposals ?? [];
      const { proposals: existing } = await get<{ proposals: { proposedAction: string }[] }>(`/api/matters/${ctx.matterId}/proposals`);
      const filed = pack.filter((p) => existing.some((e) => e.proposedAction === p.intervention)).length;
      setProposalTotal(pack.length);
      setFiledCount(filed);
    } catch {
      // The generate button stays gated on the filing state; a
      // failed read leaves the count unknown rather than assumed.
    }
  };

  useEffect(() => {
    void loadProposalState();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, ctx.datasetId, ctx.matterId]);

  const fileProposals = async (): Promise<void> => {
    if (!ctx.datasetId || !ctx.matterId) return;
    const detail = await fetchDatasetDetail(ctx.datasetId);
    const pack = detail.summary.improvementProposals ?? [];
    const { proposals: existing } = await get<{ proposals: { proposedAction: string }[] }>(`/api/matters/${ctx.matterId}/proposals`);
    for (const proposal of pack) {
      if (existing.some((e) => e.proposedAction === proposal.intervention)) continue;
      const res = await action.run(
        () =>
          post(`/api/matters/${ctx.matterId}/proposals`, {
            proposedAction: proposal.intervention,
            purpose: proposal.problem,
            requiredArtifacts: [],
            requiredApprovals: [],
            consentBasis: "Synthetic demonstration record — no real person's consent is engaged.",
            evidenceBasis: proposal.evidenceRefs,
            blockedUntil: [],
            expectedBenefit: proposal.mechanism,
            risksReduced: [],
            risksIntroduced: [proposal.unintendedConsequences],
            actionType: null,
          }),
        t("gg.s7.proposalsFiled"),
      );
      if (!res) {
        onIncomplete(7, { problem: "improvement-proposal-filing-failed", proposalKey: proposal.key });
        return;
      }
    }
    await loadProposalState();
  };

  const generateReport = async (): Promise<void> => {
    const res = await action.run(
      () => post<{ report: GrievanceReport }>("/api/v1/grievance/reports", { datasetId: ctx.datasetId }),
      t("gg.s7.generated"),
    );
    if (!res) {
      onIncomplete(7, { problem: "grievance-report-failed", datasetId: ctx.datasetId ?? "" });
      return;
    }
    const rep = (res as { report?: GrievanceReport }).report ?? (res as unknown as GrievanceReport);
    // Read the report back as recorded: the panel renders the stored
    // record, not the generation response.
    let recorded = rep;
    if (rep && typeof rep.id === "string") {
      try {
        const back = await get<{ report: GrievanceReport }>(`/api/v1/grievance/reports/${encodeURIComponent(rep.id)}`);
        if (back.report) recorded = back.report;
      } catch {
        // The generation response stands if the read-back fails.
      }
    }
    setReport(recorded);
    if (rep && typeof rep.id === "string") {
      onComplete(7, { reportId: rep.id });
    } else {
      onIncomplete(7, { problem: "grievance-report-without-id", datasetId: ctx.datasetId ?? "" });
    }
  };

  const proposals = report?.improvementProposals ?? report?.proposals ?? [];

  return (
    <div>
      <GSignpost segment={7} journey={journey} />
      <Notice notice={action.notice} />
      {!report ? (
        <>
          <h3>{t("gg.s7.proposalsTitle")}</h3>
          {filedCount !== null && proposalTotal > 0 ? (
            <p>{t("gg.s7.proposalsFiledLine", { filed: String(filedCount), total: String(proposalTotal) })}</p>
          ) : null}
          {filedCount !== null && filedCount < proposalTotal ? (
            <button type="button" className="primary" onClick={() => void fileProposals()} disabled={action.busy}>
              {t("gg.s7.fileProposals")}
            </button>
          ) : (
            <button type="button" className="primary" onClick={() => void generateReport()} disabled={action.busy}>
              {t("gg.s7.generateButton")}
            </button>
          )}
        </>
      ) : (
        <>
          <p className="row-meta">{t("gg.s7.reportLine", { id: report.id })}</p>
          <ReportSection title={t("gg.s7.demonstrated")} value={report.demonstrated} />
          <ReportSection title={t("gg.s7.measured")} value={report.measured} />
          <ReportSection title={t("gg.s7.uncertain")} value={report.uncertain} />
          <ReportSection title={t("gg.s7.required")} value={report.required} />
          {proposals.length > 0 ? (
            <>
              <h3>{t("gg.s7.proposalsTitle")}</h3>
              <ul className="rows">
                {proposals.map((p, i) => (
                  <li key={i}>
                    <span>{typeof p.intervention === "string" ? p.intervention : p.title ?? JSON.stringify(p)}</span>
                    <span className="row-meta">{typeof p.status === "string" ? p.status : t("gg.s7.proposalStatus")}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          <h3>{t("gg.s7.limitationsTitle")}</h3>
          {report.limitations && report.limitations.length > 0 ? (
            <ul>
              {report.limitations.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          ) : null}
          <ul>
            <li>{t("gg.s7.limitationDelegation")}</li>
            <li>{t("gg.s7.limitationCompleteness")}</li>
          </ul>
          {complete ? (
            <p className="guide-done">{t("gg.s7.doneRecorded", { report: journey.evidence[7]?.["reportId"] ?? report.id })}</p>
          ) : null}
        </>
      )}
    </div>
  );
}

export function GrievanceSegmentPanel(props: GrievanceSegmentPanelProps & { segment: number }): React.JSX.Element {
  const { segment } = props;
  if (segment === 1) return <Segment1Panel {...props} />;
  if (segment === 2) return <Segment2Panel {...props} />;
  if (segment === 3) return <Segment3Panel {...props} />;
  if (segment === 4) return <Segment4Panel {...props} />;
  if (segment === 5) return <Segment5Panel {...props} />;
  if (segment === 6) return <Segment6Panel {...props} />;
  if (segment === 7) return <Segment7Panel {...props} />;
  return <Segment1Panel {...props} />;
}
