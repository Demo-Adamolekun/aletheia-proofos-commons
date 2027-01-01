// Per-segment panels for the guided demo (build spec §3). Every panel
// drives the console's genuine flows — the same endpoints the Graph and
// Matter pages call — and renders only what those flows returned. There
// is no code path here that renders an outcome the system did not
// return: an unexpected response stops the segment, shows what the
// system actually said, and marks the journey incomplete at that
// segment (see journey.ts, markSegmentIncomplete).
import { useEffect, useRef, useState } from "react";
import { ApiError, execute, get, post } from "../api";
import type {
  ActionDetail,
  ActionView,
  AocaRun,
  Deliberation,
  ExecutionOrder,
  GateResult,
  GraphEdge,
  GraphNode,
  MatterDetail,
  MatterSummary,
  Meta,
  ResolutionPath,
  User,
  VerifyReport,
} from "../types";
import { Hash, LoadError, Notice, errorText, useAction, useLoad } from "../ui";
import { useLang } from "../i18n";
import { when } from "../messages";
import { GateChecklist } from "../pages/Action";
import { verifyPackageObject } from "../pages/Verify";
import type { JourneyHandoff, JourneyState, SegmentEvidence } from "./journey";

export interface SegmentPanelProps {
  journey: JourneyState;
  user: User | null;
  onComplete: (segment: number, evidence: SegmentEvidence) => void;
  onIncomplete: (segment: number, evidence?: SegmentEvidence) => void;
  onBeginHandoff: (handoff: JourneyHandoff) => void;
}

const CASEWORKER_EMAIL = "caseworker@demo.invalid";
const REVIEWER1_EMAIL = "reviewer1@demo.invalid";
const RETENTION_POLICY_KEY = "policy:retention";
const RETENTION_EXECUTION_KEY = "execution:purge-at-year-3";
const RETENTION_FINDING_KEY = "aoca:retention:policy:retention:execution:purge-at-year-3";
const RETENTION_PROOF_KEY = "proof:retention-pkt";
const LICENSING_REFERENCE = "M-2026-841701";

/** Resolve the licensing matter the journey deliberates and acts on:
 * the seeded reference where it exists, else the open synthetic
 * licensing matter this deployment carries (the same resolution
 * Segment 3 records in its evidence). */
async function resolveLicensingMatter(): Promise<MatterSummary | null> {
  const { matters } = await get<{ matters: MatterSummary[] }>("/api/matters");
  return (
    matters.find((m) => m.reference === LICENSING_REFERENCE) ??
    matters.find((m) => m.status === "open" && m.isSynthetic && m.category === "licensing") ??
    null
  );
}

/** A per-journey stamp derived from the journey's own start time, so
 * the records a journey creates carry keys no other journey reuses —
 * and the same journey, resumed after a hand-off or a reload, finds
 * its own records again by the same keys. */
function journeySuffix(journey: JourneyState): string {
  const digits = (journey.startedAt ?? "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : "session";
}

/** The signpost block every segment opens with (spec §2): where you
 * are, what this is, why it matters, what to do, what happens next —
 * function before terminology, in that order. */
function Signpost({ segment, journey }: { segment: number; journey: JourneyState }): React.JSX.Element {
  const { t } = useLang();
  const previous = segment - 1;
  const recap =
    previous >= 1 && journey.statuses[previous] === "complete"
      ? t(`guide.s${previous}.recap`, journey.evidence[previous] ?? {})
      : null;
  return (
    <div className="guide-signpost">
      <p className="guide-where">
        {t("guide.signpost.where", { segment: String(segment), total: "7", name: t(`guide.s${segment}.name`) })}
      </p>
      {recap ? <p className="guide-recap">{t("guide.signpost.recapPrefix")} {recap}</p> : null}
      <p>{t(`guide.s${segment}.what`)}</p>
      <p className="guide-why">
        <strong>{t("guide.signpost.whyLabel")}</strong> {t(`guide.s${segment}.why`)}
      </p>
      <p>
        <strong>{t("guide.signpost.doLabel")}</strong> {t(`guide.s${segment}.do`)}
      </p>
      <p className="muted">
        <strong>{t("guide.signpost.nextLabel")}</strong> {t(`guide.s${segment}.next`)}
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

// ---------------------------------------------------------- Segment 1

function Segment1Panel({ journey, user, onComplete, onBeginHandoff }: SegmentPanelProps): React.JSX.Element {
  const { t } = useLang();
  const hint = useLoad(() => get<{ demo: boolean; email?: string }>("/api/auth/demo-hint"), []);
  const caseworkerEmail = hint.data?.demo && hint.data.email ? hint.data.email : CASEWORKER_EMAIL;
  const isCaseworker = user?.roles.includes("caseworker") ?? false;
  const complete = journey.statuses[1] === "complete";
  return (
    <div>
      <Signpost segment={1} journey={journey} />
      <p>{t("guide.s1.story")}</p>
      <div className="notice" role="note">
        <p>{t("demo.fictional")}</p>
      </div>
      <p>{t("guide.s1.promise")}</p>
      {complete ? (
        <p className="guide-done">
          {t("guide.s1.doneAs", { email: journey.evidence[1]?.["email"] ?? user?.email ?? "" })}
        </p>
      ) : isCaseworker && user ? (
        <>
          <p>{t("guide.s1.alreadyIn", { name: user.displayName })}</p>
          <button
            type="button"
            className="primary"
            onClick={() => onComplete(1, { email: user.email, role: "caseworker" })}
          >
            {t("guide.s1.continue")}
          </button>
        </>
      ) : (
        <>
          {user ? <p>{t("guide.s1.otherRole", { name: user.displayName })}</p> : null}
          <button
            type="button"
            className="primary"
            onClick={() => onBeginHandoff({ returnSegment: 1, targetEmail: caseworkerEmail, targetRole: "caseworker" })}
          >
            {t("guide.s1.begin")}
          </button>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------- Segment 2

interface WorkedExample {
  policy: GraphNode;
  execution: GraphNode;
  approvals: GraphEdge[];
}

function Segment2Panel({ journey, user, onComplete, onIncomplete, onBeginHandoff }: SegmentPanelProps): React.JSX.Element {
  const { t } = useLang();
  const action = useAction();
  const [run, setRun] = useState<AocaRun | null>(null);
  const [finding, setFinding] = useState<GraphNode | null>(null);
  const absentMarked = useRef(false);

  const example = useLoad<WorkedExample | null>(async () => {
    if (!user) return null;
    const { nodes } = await get<{ nodes: GraphNode[] }>("/api/v1/graph/nodes");
    const policy = nodes.find((n) => n.nodeKey === RETENTION_POLICY_KEY);
    const execution = nodes.find((n) => n.nodeKey === RETENTION_EXECUTION_KEY);
    if (!policy || !execution) return null;
    const { edges } = await get<{ edges: GraphEdge[] }>(
      `/api/v1/graph/nodes/${encodeURIComponent(RETENTION_EXECUTION_KEY)}/edges`,
    );
    return { policy, execution, approvals: edges.filter((e) => e.edgeType === "approved_by" && e.fromNodeKey === RETENTION_EXECUTION_KEY) };
  }, [user?.id]);

  // The worked example is not in this deployment's graph: the segment
  // cannot run, and the journey says so instead of improvising one.
  useEffect(() => {
    if (user && example.data === null && !example.loading && !example.error && !absentMarked.current) {
      absentMarked.current = true;
      onIncomplete(2, { problem: "worked-example-not-present" });
    }
  }, [user, example.data, example.loading, example.error, onIncomplete]);

  if (!user) {
    return (
      <div>
        <Signpost segment={2} journey={journey} />
        <p>{t("guide.needSignIn")}</p>
        <button
          type="button"
          className="primary"
          onClick={() => onBeginHandoff({ returnSegment: 2, targetEmail: CASEWORKER_EMAIL, targetRole: "caseworker" })}
        >
          {t("guide.s1.begin")}
        </button>
      </div>
    );
  }
  if (example.error) return (
    <div>
      <Signpost segment={2} journey={journey} />
      <LoadError error={example.error} onRetry={example.reload} />
    </div>
  );
  if (!example.data) {
    return (
      <div>
        <Signpost segment={2} journey={journey} />
        {example.loading ? <p className="muted">{t("common.loading")}</p> : <p>{t("guide.s2.absent")}</p>}
      </div>
    );
  }

  const { policy, execution, approvals } = example.data;
  const retentionYears = policy.attributes["retentionYears"];
  const complete = journey.statuses[2] === "complete";

  const runDetection = async (): Promise<void> => {
    const res = await action.run(() => post<{ run: AocaRun }>("/api/v1/graph/detections", {}), t("graph.detectionDone"));
    if (!res) {
      onIncomplete(2, { problem: "detection-request-failed" });
      return;
    }
    setRun(res.run);
    const hit = res.run.detections.find(
      (d) => d.policyNodeKey === RETENTION_POLICY_KEY && d.executionNodeKey === RETENTION_EXECUTION_KEY,
    );
    if (!hit) {
      // The run is genuine but the retention finding is not in it:
      // show what the run returned and stop, exactly as the spec
      // requires — the panel never upgrades a run into a finding.
      onIncomplete(2, { problem: "retention-finding-not-returned", detections: String(res.run.detections.length) });
      return;
    }
    setFinding(hit.node);
    onComplete(2, {
      findingKey: hit.node.nodeKey,
      created: String(hit.created),
      detectedAt: res.run.detectedAt,
    });
  };

  const shownFinding = finding ?? null;
  return (
    <div>
      <Signpost segment={2} journey={journey} />
      <div className="guide-example">
        <article className="panel">
          <h3>{policy.title}</h3>
          <p className="row-meta">
            {t("guide.s2.policyMeta", {
              years: typeof retentionYears === "number" ? String(retentionYears) : "?",
              version: String(policy.version),
            })}
          </p>
        </article>
        <article className="panel">
          <h3>{execution.title}</h3>
          <p className="row-meta">
            {t("guide.s2.executionMeta", {
              created: String(execution.attributes["recordCreatedAt"] ?? "—"),
              executed: String(execution.attributes["executedAt"] ?? "—"),
              version: String(execution.version),
            })}
          </p>
          <p className="row-meta">
            {approvals.length > 0
              ? t("guide.s2.approvalRecorded", { approver: approvals.map((a) => a.toNodeKey).join(", ") })
              : t("guide.s2.noApproval")}
          </p>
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
          {shownFinding ? (
            <>
              <p>
                <strong>{shownFinding.title}</strong>
              </p>
              <p className="row-meta">
                {t("guide.s2.findingMeta", {
                  rule: String(shownFinding.attributes["rule"] ?? ""),
                  deadline: String(shownFinding.attributes["retentionDeadline"] ?? "").slice(0, 10),
                })}
              </p>
              <p>{findingWasCreated(shownFinding, run) ? t("guide.s2.foundNew") : t("guide.s2.foundExisting")}</p>
              <p>{t("guide.s2.caption")}</p>
              <TechnicalDepth>
                <ul className="rows">
                  <li>
                    <span className="row-meta">{t("guide.depth.findingKey")}</span> <code>{shownFinding.nodeKey}</code>
                  </li>
                  <li>
                    <span className="row-meta">{t("guide.depth.recordHash")}</span> <Hash value={shownFinding.recordHash} />
                  </li>
                  <li>
                    <span className="row-meta">{t("guide.depth.fingerprint")}</span>{" "}
                    <Hash value={typeof shownFinding.attributes["fingerprint"] === "string" ? shownFinding.attributes["fingerprint"] : null} />
                  </li>
                  <li>
                    <span className="row-meta">{t("guide.depth.policyKey")}</span> <code>{policy.nodeKey}</code> · v{policy.version} ·{" "}
                    <Hash value={policy.recordHash} />
                  </li>
                  <li>
                    <span className="row-meta">{t("guide.depth.executionKey")}</span> <code>{execution.nodeKey}</code> · v{execution.version} ·{" "}
                    <Hash value={execution.recordHash} />
                  </li>
                </ul>
                <p>
                  <a href="#/graph">{t("guide.depth.openGraph")}</a>
                </p>
              </TechnicalDepth>
            </>
          ) : (
            <p>{t("guide.s2.notReturned", { count: String(run.detections.length) })}</p>
          )}
        </article>
      ) : null}
      {complete && !run ? <p className="guide-done">{t("guide.s2.doneRecorded", { finding: journey.evidence[2]?.["findingKey"] ?? "" })}</p> : null}
    </div>
  );
}

/** A detection entry whose node was returned unchanged was not created
 * by this run; the run summary says which, per detection. */
function findingWasCreated(node: GraphNode, run: AocaRun): boolean {
  return run.detections.find((d) => d.node.nodeKey === node.nodeKey)?.created ?? false;
}

// ---------------------------------------------------------- Segment 3

function DeliberationView({ deliberation }: { deliberation: Deliberation }): React.JSX.Element {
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
      {d.contributions.map((c) => (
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
      <p className="muted small">{t("delib.provenance")}</p>
      <p className="muted small">{t("delib.note")}</p>
    </article>
  );
}

function Segment3Panel({ journey, user, onComplete, onIncomplete, onBeginHandoff }: SegmentPanelProps): React.JSX.Element {
  const { t } = useLang();
  const action = useAction();
  const [deliberation, setDeliberation] = useState<Deliberation | null>(null);
  const absentMarked = useRef(false);

  const resolved = useLoad(async () => {
    if (!user) return null;
    const [{ matters }, meta] = await Promise.all([
      get<{ matters: MatterSummary[] }>("/api/matters"),
      get<Meta>("/api/meta"),
    ]);
    const matter =
      matters.find((m) => m.reference === LICENSING_REFERENCE) ??
      matters.find((m) => m.status === "open" && m.isSynthetic && m.category === "licensing") ??
      null;
    if (!matter) return { matter: null, meta, existing: null as Deliberation | null };
    const { deliberations } = await get<{ deliberations: Deliberation[] }>(`/api/matters/${matter.id}/deliberations`);
    const latest = deliberations[0] ?? null;
    let existing: Deliberation | null = null;
    if (latest) {
      const detail = await get<{ deliberation: Deliberation }>(`/api/matters/${matter.id}/deliberations/${latest.id}`);
      existing = detail.deliberation;
    }
    return { matter, meta, existing };
  }, [user?.id]);

  useEffect(() => {
    if (user && resolved.data && resolved.data.matter === null && !absentMarked.current) {
      absentMarked.current = true;
      onIncomplete(3, { problem: "licensing-matter-not-present" });
    }
  }, [user, resolved.data, onIncomplete]);

  // A deliberation this journey already recorded: show the record.
  useEffect(() => {
    const id = journey.evidence[3]?.["deliberationId"];
    if (!id || deliberation || !resolved.data?.matter) return;
    let cancelled = false;
    get<{ deliberation: Deliberation }>(`/api/matters/${resolved.data.matter.id}/deliberations/${id}`).then(
      (res) => {
        if (!cancelled) setDeliberation(res.deliberation);
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [journey.evidence, deliberation, resolved.data]);

  if (!user) {
    return (
      <div>
        <Signpost segment={3} journey={journey} />
        <p>{t("guide.needSignIn")}</p>
        <button
          type="button"
          className="primary"
          onClick={() => onBeginHandoff({ returnSegment: 3, targetEmail: CASEWORKER_EMAIL, targetRole: "caseworker" })}
        >
          {t("guide.s1.begin")}
        </button>
      </div>
    );
  }
  if (resolved.error) {
    return (
      <div>
        <Signpost segment={3} journey={journey} />
        <LoadError error={resolved.error} onRetry={resolved.reload} />
      </div>
    );
  }
  if (!resolved.data) {
    return (
      <div>
        <Signpost segment={3} journey={journey} />
        <p className="muted">{t("common.loading")}</p>
      </div>
    );
  }
  const { matter, meta, existing } = resolved.data;
  if (!matter) {
    return (
      <div>
        <Signpost segment={3} journey={journey} />
        <p>{t("guide.s3.absent")}</p>
      </div>
    );
  }

  const complete = journey.statuses[3] === "complete";
  const shown = deliberation ?? (complete ? null : existing);

  const recordDeliberation = (d: Deliberation): void => {
    if (d.contributionIds.length < 1 || !d.synthesis) {
      onIncomplete(3, { problem: "deliberation-without-contributions", deliberationId: d.id });
      return;
    }
    setDeliberation(d);
    onComplete(3, { deliberationId: d.id, matterReference: matter.reference });
  };

  const runDeliberation = async (): Promise<void> => {
    const advisor = meta.advisors.find((a) => !a.isAiModel) ?? meta.advisors[0];
    if (!advisor) {
      onIncomplete(3, { problem: "no-advisor-configured" });
      return;
    }
    const res = await action.run(
      () => post<{ deliberation: Deliberation }>(`/api/matters/${matter.id}/deliberations`, { advisor: advisor.id }),
      t("delib.recorded"),
    );
    if (!res) {
      onIncomplete(3, { problem: "deliberation-request-failed" });
      return;
    }
    // Render the sealed record as stored, contributions included —
    // the detail read is the same one the Matter page expands.
    try {
      const detail = await get<{ deliberation: Deliberation }>(`/api/matters/${matter.id}/deliberations/${res.deliberation.id}`);
      recordDeliberation(detail.deliberation);
    } catch (err) {
      action.setNotice({ kind: "error", text: errorText(err), code: err instanceof ApiError ? err.code : undefined });
      onIncomplete(3, { problem: "deliberation-detail-unreadable", deliberationId: res.deliberation.id });
    }
  };

  return (
    <div>
      <Signpost segment={3} journey={journey} />
      <article className="panel">
        <h3>
          {matter.title} <span className="row-meta">{matter.reference}</span>
        </h3>
        <p className="row-meta">{t("guide.s3.matterMeta", { client: matter.clientName, status: matter.status })}</p>
      </article>
      <Notice notice={action.notice} />
      {shown ? <DeliberationView deliberation={shown} /> : null}
      {!complete ? (
        <div className="button-row">
          {existing && !deliberation ? (
            <button type="button" className="primary" onClick={() => recordDeliberation(existing)}>
              {t("guide.s3.useRecorded")}
            </button>
          ) : null}
          <button type="button" className={existing && !deliberation ? undefined : "primary"} onClick={() => void runDeliberation()} disabled={action.busy}>
            {existing && !deliberation ? t("guide.s3.runNew") : t("guide.s3.run")}
          </button>
        </div>
      ) : null}
      {complete ? <p>{t("guide.s3.bridge")}</p> : null}
    </div>
  );
}

// ---------------------------------------------------------- Segment 4

/** The decision letter the guide drafts on the licensing matter. Its
 * content is the scenario's own: the fictional applicant's fictional
 * phone number is in it on purpose, so the scanner flags it and the
 * reviewer must acknowledge the finding — the beat the release policy
 * exists for. */
const DECISION_LETTER = [
  "Dear Alexandra Fictional,",
  "",
  "We have reviewed your written request for additional time on the licensing examination and the evaluation summary you provided.",
  "",
  "The board grants 50% additional time and a separate room for your examination, as recommended in the evaluation. This decision rests on the evaluation, not on any other consideration.",
  "",
  "If anything in your circumstances changes, please contact our office at 555-014-2287.",
  "",
  "Sincerely,",
  "Meridian State Board of Professional Licensing (fictional)",
].join("\n");

interface Segment4Scratch {
  denyObserved: boolean;
  permitObserved: boolean;
}

/** What this journey's Segment 4 panel has itself observed of the
 * gate's answers. The gate previews are live reads, not records, so
 * the observation is kept in the tab's session storage, keyed by the
 * journey's start: a resumed journey remembers what it watched; a
 * restarted journey starts honestly blank. */
function readSegment4Scratch(journey: JourneyState): Segment4Scratch {
  try {
    const raw = window.sessionStorage.getItem(`aletheia-guide-s4:${journey.startedAt ?? ""}`);
    if (raw) {
      const value = JSON.parse(raw) as Partial<Segment4Scratch>;
      return { denyObserved: value.denyObserved === true, permitObserved: value.permitObserved === true };
    }
  } catch {
    // Storage can refuse; the panel then re-derives what it can from
    // the records themselves and claims nothing more.
  }
  return { denyObserved: false, permitObserved: false };
}

function writeSegment4Scratch(journey: JourneyState, scratch: Segment4Scratch): void {
  try {
    window.sessionStorage.setItem(`aletheia-guide-s4:${journey.startedAt ?? ""}`, JSON.stringify(scratch));
  } catch {
    // See readSegment4Scratch.
  }
}

function Segment4Panel({ journey, user, onComplete, onIncomplete, onBeginHandoff }: SegmentPanelProps): React.JSX.Element {
  const { t } = useLang();
  const action = useAction();
  const [rationale, setRationale] = useState("");
  const [ack, setAck] = useState<string[]>([]);
  const [needsStepUp, setNeedsStepUp] = useState(false);
  const [stepUpPassword, setStepUpPassword] = useState("");
  const [stepUpBusy, setStepUpBusy] = useState(false);
  const [stepUpError, setStepUpError] = useState<string | null>(null);
  const [execResult, setExecResult] = useState<GateResult | null>(null);
  const absentMarked = useRef(false);
  const title = `Decision letter — accommodation request (guided tour ${journeySuffix(journey)})`;

  const loaded = useLoad(async () => {
    if (!user) return null;
    const matter = await resolveLicensingMatter();
    if (!matter) return { matter: null, detail: null as ActionDetail | null, preview: null as GateResult | null };
    const md = await get<MatterDetail>(`/api/matters/${matter.id}`);
    const mine =
      md.actions.filter((a) => a.title === title).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1) ?? null;
    let detail: ActionDetail | null = null;
    let preview: GateResult | null = null;
    if (mine) {
      detail = await get<ActionDetail>(`/api/actions/${mine.id}`);
      if (detail.action.status === "submitted") {
        preview = await get<GateResult>(`/api/actions/${mine.id}/gate-preview`);
      }
    }
    return { matter, detail, preview };
  }, [user?.id]);

  const preview = loaded.data?.preview ?? null;
  const detail = loaded.data?.detail ?? null;

  // Record what the gate actually answered while this journey watched.
  useEffect(() => {
    if (!preview || !detail || detail.action.status !== "submitted") return;
    const scratch = readSegment4Scratch(journey);
    const next = {
      denyObserved: scratch.denyObserved || preview.decision === "DENY",
      permitObserved: scratch.permitObserved || preview.decision === "PERMIT",
    };
    if (next.denyObserved !== scratch.denyObserved || next.permitObserved !== scratch.permitObserved) {
      writeSegment4Scratch(journey, next);
    }
  }, [preview, detail, journey]);

  useEffect(() => {
    if (user && loaded.data && loaded.data.matter === null && !absentMarked.current) {
      absentMarked.current = true;
      onIncomplete(4, { problem: "licensing-matter-not-present" });
    }
  }, [user, loaded.data, onIncomplete]);

  if (!user) {
    return (
      <div>
        <Signpost segment={4} journey={journey} />
        <p>{t("guide.needSignIn")}</p>
        <button
          type="button"
          className="primary"
          onClick={() => onBeginHandoff({ returnSegment: 4, targetEmail: CASEWORKER_EMAIL, targetRole: "caseworker" })}
        >
          {t("guide.s1.begin")}
        </button>
      </div>
    );
  }
  if (loaded.error) {
    return (
      <div>
        <Signpost segment={4} journey={journey} />
        <LoadError error={loaded.error} onRetry={loaded.reload} />
      </div>
    );
  }
  if (!loaded.data) {
    return (
      <div>
        <Signpost segment={4} journey={journey} />
        <p className="muted">{t("common.loading")}</p>
      </div>
    );
  }
  const { matter } = loaded.data;
  if (!matter) {
    return (
      <div>
        <Signpost segment={4} journey={journey} />
        <p>{t("guide.s4.absent")}</p>
      </div>
    );
  }

  const complete = journey.statuses[4] === "complete";
  const isCaseworker = user.roles.includes("caseworker");
  const isProposer = detail ? detail.action.proposedBy === user.id : false;
  const settled = detail !== null && detail.action.status !== "draft" && detail.action.status !== "submitted";

  const draftAndSubmit = async (): Promise<void> => {
    const created = await action.run(
      () =>
        post<{ action: ActionView }>(`/api/matters/${matter.id}/actions`, {
          type: "send_client_notice",
          title,
          recipient: { kind: "client", name: matter.clientName, address: "alexandra@example.invalid" },
          content: DECISION_LETTER,
          recommendationId: null,
        }),
      t("guide.s4.drafted"),
    );
    if (!created) {
      onIncomplete(4, { problem: "action-create-failed", matterReference: matter.reference });
      return;
    }
    const submitted = await action.run(
      () => post(`/api/actions/${created.action.id}/submit`, { expectedRevision: created.action.revision }),
      t("guide.s4.submitted"),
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
      t("guide.s4.submitted"),
    );
    if (!res) {
      onIncomplete(4, { problem: "action-submit-failed", actionId: detail.action.id });
      return;
    }
    loaded.reload();
  };

  const clearRedaction = async (): Promise<void> => {
    if (!detail) return;
    const res = await action.run(
      () =>
        post(`/api/actions/${detail.action.id}/redaction-reviews`, {
          expectedRevision: detail.action.revision,
          decision: "cleared",
          acknowledgedFingerprints: ack,
          notes: "",
        }),
      t("action.redactionRecorded"),
    );
    if (res) loaded.reload();
  };

  const approve = async (): Promise<void> => {
    if (!detail) return;
    const res = await action.run(
      () => post(`/api/actions/${detail.action.id}/approvals`, { expectedRevision: detail.action.revision, decision: "approve", rationale }),
      t("action.approved"),
    );
    if (res) loaded.reload();
  };

  const runExecute = async (): Promise<void> => {
    if (!detail) return;
    try {
      const res = await execute<GateResult>(`/api/actions/${detail.action.id}/execute`);
      setExecResult(res);
      if (res.decision === "PERMIT") {
        const scratch = readSegment4Scratch(journey);
        onComplete(4, {
          actionId: detail.action.id,
          matterReference: matter.reference,
          denyObserved: String(scratch.denyObserved),
          permitObserved: "true",
        });
        loaded.reload();
      } else {
        onIncomplete(4, { problem: "execute-denied", actionId: detail.action.id });
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === "STEP_UP_REQUIRED") {
        // A protected change needs a fresh confirmation it is you;
        // the panel offers exactly that, through the same endpoint
        // the Security page uses, and then the release can be retried.
        setNeedsStepUp(true);
        return;
      }
      action.setNotice({ kind: "error", text: errorText(err), code: err instanceof ApiError ? err.code : undefined });
      onIncomplete(4, { problem: "execute-failed", actionId: detail.action.id });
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

  const recordSettled = (): void => {
    if (!detail) return;
    const scratch = readSegment4Scratch(journey);
    const authorizing = detail.evaluations.find((e) => e.phase === "execute" && e.decision === "PERMIT");
    onComplete(4, {
      actionId: detail.action.id,
      matterReference: matter.reference,
      denyObserved: String(scratch.denyObserved),
      permitObserved: String(scratch.permitObserved || authorizing !== undefined),
    });
  };

  return (
    <div>
      <Signpost segment={4} journey={journey} />
      <article className="panel">
        <h3>
          {matter.title} <span className="row-meta">{matter.reference}</span>
        </h3>
        <p className="row-meta">{t("guide.s3.matterMeta", { client: matter.clientName, status: matter.status })}</p>
      </article>
      <Notice notice={action.notice} />

      {detail === null ? (
        <>
          <p>{t("guide.s4.draftNote")}</p>
          {isCaseworker ? (
            <button type="button" className="primary" onClick={() => void draftAndSubmit()} disabled={action.busy}>
              {t("guide.s4.draftButton")}
            </button>
          ) : (
            <>
              <p>{t("guide.s4.needCaseworker")}</p>
              <button
                type="button"
                className="primary"
                onClick={() => onBeginHandoff({ returnSegment: 4, targetEmail: CASEWORKER_EMAIL, targetRole: "caseworker" })}
              >
                {t("guide.s4.toCaseworker")}
              </button>
            </>
          )}
        </>
      ) : null}

      {detail && detail.action.status === "draft" ? (
        <>
          <p>{t("guide.s4.draftReady")}</p>
          {isProposer ? (
            <button type="button" className="primary" onClick={() => void submitExisting()} disabled={action.busy}>
              {t("guide.s4.submitButton")}
            </button>
          ) : (
            <p>{t("guide.s4.waitingSubmit")}</p>
          )}
        </>
      ) : null}

      {detail && detail.action.status === "submitted" ? (
        <>
          <h3>{t("guide.s4.gateTitle")}</h3>
          {preview ? (
            <>
              <p className={preview.decision === "PERMIT" ? "decision decision-pass" : "decision decision-block"}>
                {t("guide.s4.decisionLine", { decision: preview.decision })}
              </p>
              <GateChecklist result={preview} />
            </>
          ) : (
            <p className="muted">{t("common.loading")}</p>
          )}

          {preview && preview.decision === "DENY" ? (
            <>
              <p>{t("guide.s4.denyNote")}</p>
              {isProposer || !user.permissions.includes("actions.approve") ? (
                <>
                  <p>{t("guide.s4.waitingReviewer")}</p>
                  <button
                    type="button"
                    className="primary"
                    onClick={() => onBeginHandoff({ returnSegment: 4, targetEmail: REVIEWER1_EMAIL, targetRole: "reviewer" })}
                  >
                    {t("guide.s4.toReviewer")}
                  </button>
                </>
              ) : (
                <ReviewerGateWork
                  detail={detail}
                  ack={ack}
                  setAck={setAck}
                  rationale={rationale}
                  setRationale={setRationale}
                  busy={action.busy}
                  onClear={() => void clearRedaction()}
                  onApprove={() => void approve()}
                />
              )}
            </>
          ) : null}

          {preview && preview.decision === "PERMIT" ? (
            <>
              <p>{t("guide.s4.permitNote")}</p>
              {execResult && execResult.decision !== "PERMIT" ? (
                <p className="decision decision-block">{t("guide.s4.decisionLine", { decision: execResult.decision })}</p>
              ) : null}
              {needsStepUp ? (
                <div className="guide-stepup">
                  <p>{t("guide.s4.stepUpNote")}</p>
                  <label>
                    {t("login.password")}
                    <input
                      type="password"
                      autoComplete="current-password"
                      value={stepUpPassword}
                      onChange={(e) => setStepUpPassword(e.target.value)}
                    />
                  </label>
                  {stepUpError ? <Notice notice={{ kind: "error", text: stepUpError }} /> : null}
                  <button type="button" className="primary" disabled={stepUpBusy || stepUpPassword.length === 0} onClick={() => void confirmStepUp()}>
                    {t("guide.s4.stepUpButton")}
                  </button>
                </div>
              ) : user.permissions.includes("actions.execute") ? (
                <button type="button" className="primary" onClick={() => void runExecute()} disabled={action.busy}>
                  {t("guide.s4.executeButton")}
                </button>
              ) : (
                <p>{t("guide.s4.waitingExecute")}</p>
              )}
            </>
          ) : null}
        </>
      ) : null}

      {detail && settled ? (
        <>
          <h3>{t("guide.s4.settledTitle")}</h3>
          <p>{t("guide.s4.settledNote", { status: detail.action.status })}</p>
          <GateChecklist result={detail.evaluations.find((e) => e.phase === "execute" && e.decision === "PERMIT") ?? null} />
          {detail.receipt ? (
            <p className="row-meta">
              {t("guide.s4.receiptLine", { outcome: detail.receipt.payload.outcome, when: when(detail.receipt.payload.completedAt) })}
            </p>
          ) : null}
          <p>{t("guide.s4.caption")}</p>
          {!complete ? (
            <button type="button" className="primary" onClick={recordSettled}>
              {t("guide.s4.useRecorded")}
            </button>
          ) : (
            <p className="guide-done">{t("guide.s4.doneRecorded", { action: detail.action.id })}</p>
          )}
        </>
      ) : null}
    </div>
  );
}

/** The reviewer's half of Segment 4: clear the scanner's findings,
 * then approve — the Action page's own two recorded acts, driven from
 * the guide panel with the same payloads the Action page sends. */
function ReviewerGateWork({
  detail,
  ack,
  setAck,
  rationale,
  setRationale,
  busy,
  onClear,
  onApprove,
}: {
  detail: ActionDetail;
  ack: string[];
  setAck: (next: string[]) => void;
  rationale: string;
  setRationale: (next: string) => void;
  busy: boolean;
  onClear: () => void;
  onApprove: () => void;
}): React.JSX.Element {
  const { t } = useLang();
  const { action: act, findings } = detail;
  const currentReviews = detail.redactionReviews.filter((r) => r.actionRevision === act.revision);
  const cleared = currentReviews.some((r) => r.decision === "cleared");
  const approved = detail.approvals.some(
    (a) => a.actionRevision === act.revision && a.decision === "approve" && !a.revocation,
  );
  const blocking = findings.filter((f) => f.blocking);
  const acknowledgeable = findings.filter((f) => !f.blocking);
  const allAcked = acknowledgeable.every((f) => ack.includes(f.fingerprint));
  return (
    <div>
      <h3>{t("guide.s4.redactionTitle")}</h3>
      {cleared ? (
        <p className="guide-done">{t("guide.s4.redactionDone")}</p>
      ) : (
        <>
          <p>{t("guide.s4.redactionNote")}</p>
          {findings.length === 0 ? <p className="muted small">{t("action.scanNone")}</p> : null}
          {findings.map((f) => (
            <label key={f.fingerprint} className="check">
              <input
                type="checkbox"
                disabled={f.blocking}
                checked={ack.includes(f.fingerprint)}
                onChange={() => setAck(ack.includes(f.fingerprint) ? ack.filter((x) => x !== f.fingerprint) : [...ack, f.fingerprint])}
              />{" "}
              {t("guide.s4.findingLine", {
                category: f.category,
                text: (detail.content ?? "").slice(f.start, f.end),
              })}
              {f.blocking ? ` ${t("action.findingMustRedact")}` : ""}
            </label>
          ))}
          <div className="button-row">
            <button type="button" className="primary" disabled={busy || blocking.length > 0 || !allAcked} onClick={onClear}>
              {t("guide.s4.clearButton")}
            </button>
          </div>
        </>
      )}
      <h3>{t("guide.s4.approveTitle")}</h3>
      {approved ? (
        <p className="guide-done">{t("guide.s4.approveDone")}</p>
      ) : (
        <>
          <label>
            {t("guide.s4.rationaleLabel")}
            <textarea rows={3} value={rationale} onChange={(e) => setRationale(e.target.value)} />
          </label>
          <div className="button-row">
            <button type="button" className="primary" disabled={busy || rationale.trim().length < 3} onClick={onApprove}>
              {t("guide.s4.approveButton")}
            </button>
          </div>
        </>
      )}
      {cleared && approved ? <p>{t("guide.s4.recordedNote")}</p> : null}
    </div>
  );
}

// ---------------------------------------------------------- Segment 5

const DEMO_NOTICE_BEFORE = "Records are kept for three years.";
const DEMO_NOTICE_AFTER = "Records are kept for seven years.";

/** A GET that treats 404 as "not there yet" — the segment discovers
 * how far its own records have got instead of assuming. */
async function tryGet<T>(path: string): Promise<T | null> {
  try {
    return await get<T>(path);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

/** The notice text an order's intent would publish, read from the
 * order record itself (payload.attributes.notice). */
function orderNotice(order: ExecutionOrder): string {
  const attrs = order.payload["attributes"];
  if (attrs && typeof attrs === "object" && "notice" in attrs) {
    return String((attrs as Record<string, unknown>)["notice"] ?? "");
  }
  return "";
}

function OrderCard({ order, label }: { order: ExecutionOrder; label: string }): React.JSX.Element {
  const { t } = useLang();
  return (
    <article className="panel">
      <h3>
        {label} <span className="row-meta">{order.orderKey}</span>
      </h3>
      <p>
        {t("guide.s5.orderState", { state: order.state })} ·{" "}
        {t("guide.s5.intentLine", { notice: orderNotice(order) })}
      </p>
      <p className="row-meta">
        {t("guide.s5.orderMeta", { version: String(order.version), when: when(order.createdAt) })}
      </p>
      {order.refusal ? (
        <p>
          <span className="verdict verdict-block">{order.refusal.reasonCodes.join(", ")}</span>{" "}
          <span className="muted small">
            {order.operation.note ?? ""} ({when(order.refusal.decidedAt)})
          </span>
        </p>
      ) : null}
    </article>
  );
}

function Segment5Panel({ journey, user, onComplete, onIncomplete, onBeginHandoff }: SegmentPanelProps): React.JSX.Element {
  const { t } = useLang();
  const action = useAction();
  const [selfRefusal, setSelfRefusal] = useState<string | null>(null);
  const suffix = journeySuffix(journey);
  const nodeKey = `guide:demonstration-record-${suffix}`;
  const resolutionKey = `resolution:guide-demo-${suffix}`;
  const orderAKey = `execution-order:guide-demo-${suffix}`;
  const orderBKey = `execution-order:guide-demo-${suffix}-b`;
  const enc = encodeURIComponent;

  const loaded = useLoad(async () => {
    if (!user) return null;
    const [nodeRes, resRes, aRes, bRes] = await Promise.all([
      tryGet<{ node: GraphNode }>(`/api/v1/graph/nodes/${enc(nodeKey)}`),
      tryGet<{ resolution: ResolutionPath }>(`/api/v1/resolutions/${enc(resolutionKey)}`),
      tryGet<{ order: ExecutionOrder }>(`/api/v1/executions/orders/${enc(orderAKey)}`),
      tryGet<{ order: ExecutionOrder }>(`/api/v1/executions/orders/${enc(orderBKey)}`),
    ]);
    return {
      node: nodeRes?.node ?? null,
      resolution: resRes?.resolution ?? null,
      orderA: aRes?.order ?? null,
      orderB: bRes?.order ?? null,
    };
  }, [user?.id]);

  if (!user) {
    return (
      <div>
        <Signpost segment={5} journey={journey} />
        <p>{t("guide.needSignIn")}</p>
        <button
          type="button"
          className="primary"
          onClick={() => onBeginHandoff({ returnSegment: 5, targetEmail: CASEWORKER_EMAIL, targetRole: "caseworker" })}
        >
          {t("guide.s1.begin")}
        </button>
      </div>
    );
  }
  if (loaded.error) {
    return (
      <div>
        <Signpost segment={5} journey={journey} />
        <LoadError error={loaded.error} onRetry={loaded.reload} />
      </div>
    );
  }
  if (!loaded.data) {
    return (
      <div>
        <Signpost segment={5} journey={journey} />
        <p className="muted">{t("common.loading")}</p>
      </div>
    );
  }

  const { node, resolution, orderA, orderB } = loaded.data;
  const complete = journey.statuses[5] === "complete";
  const isCaseworker = user.roles.includes("caseworker");
  const setupDone = node !== null && resolution !== null && orderA !== null;

  const orderBody = (key: string, idem: string): Record<string, unknown> => ({
    orderKey: key,
    idempotencyKey: idem,
    resolutionKey,
    evaluationKey: null,
    actionKind: "apply_node_version",
    targetKey: nodeKey,
    payload: {
      kind: "control",
      title: "Guide demonstration record",
      attributes: { guideDemonstration: true, notice: DEMO_NOTICE_AFTER },
    },
  });

  const prepare = async (): Promise<void> => {
    // The demonstration decision cites the worked example Segment 2
    // ran over; without it there is nothing honest to anchor to.
    const { nodes } = await get<{ nodes: GraphNode[] }>("/api/v1/graph/nodes");
    const policy = nodes.find((n) => n.nodeKey === RETENTION_POLICY_KEY);
    const proof = nodes.find((n) => n.nodeKey === RETENTION_PROOF_KEY);
    if (!policy || !proof) {
      onIncomplete(5, { problem: "worked-example-not-present" });
      return;
    }
    if (!node) {
      const created = await action.run(
        () =>
          post<{ node: GraphNode }>("/api/v1/graph/nodes", {
            nodeKey,
            kind: "control",
            title: "Guide demonstration record",
            attributes: { guideDemonstration: true, notice: DEMO_NOTICE_BEFORE },
          }),
        t("guide.s5.nodeCreated"),
      );
      if (!created) {
        onIncomplete(5, { problem: "demonstration-node-failed" });
        return;
      }
    }
    if (!resolution) {
      const finding =
        nodes.find((n) => n.nodeKey === (journey.evidence[2]?.["findingKey"] ?? "")) ??
        nodes.find((n) => n.nodeKey === RETENTION_FINDING_KEY) ??
        null;
      const opened = await action.run(
        () =>
          post<{ resolution: ResolutionPath }>("/api/v1/resolutions", {
            resolutionKey,
            title: "Correct the retention notice on the guide demonstration record",
            decisionStatement: "The demonstration record's notice is corrected from three years to the seven years the retention policy requires.",
            rationale: "The retention contradiction found in this tour is the reason: a record that states the wrong retention term teaches the wrong rule.",
            authority: "Guide demonstration (synthetic)",
            contradictionNodeKey: finding ? finding.nodeKey : null,
            // A resolution's proof list may only cite proof-kind nodes
            // (the server refuses anything else): the worked example's
            // proof packet, not its policy node.
            proofNodeKeys: [RETENTION_PROOF_KEY],
          }),
        t("guide.s5.resolutionOpened"),
      );
      if (!opened) {
        onIncomplete(5, { problem: "resolution-open-failed" });
        return;
      }
      const closed = await action.run(
        () =>
          post<{ resolution: ResolutionPath }>(`/api/v1/resolutions/${enc(resolutionKey)}/close`, {
            outcome: "closed",
            rationale: "The decision is taken and stands closed; an execution order may now carry it out.",
          }),
        t("guide.s5.resolutionClosed"),
      );
      if (!closed) {
        onIncomplete(5, { problem: "resolution-close-failed" });
        return;
      }
    }
    if (!orderA) {
      const created = await action.run(
        () => post<{ order: ExecutionOrder }>("/api/v1/executions/orders", orderBody(orderAKey, `idem:guide-demo-${suffix}`)),
        t("exec.requested"),
      );
      if (!created) {
        onIncomplete(5, { problem: "order-request-failed" });
        return;
      }
    }
    loaded.reload();
  };

  const trySelfAuthorize = async (): Promise<void> => {
    try {
      await post(`/api/v1/executions/orders/${enc(orderAKey)}/authorize`, {});
      // The system authorized the requester's own order: not the
      // designed refusal, and the journey does not narrate past it.
      onIncomplete(5, { problem: "self-authorization-not-refused", orderKey: orderAKey });
    } catch (err) {
      if (err instanceof ApiError && err.code === "EXECUTION_SELF_AUTHORIZATION") {
        setSelfRefusal(err.message);
        loaded.reload();
      } else {
        action.setNotice({ kind: "error", text: errorText(err), code: err instanceof ApiError ? err.code : undefined });
        onIncomplete(5, { problem: "self-authorization-error", orderKey: orderAKey });
      }
    }
  };

  const tryDispatch = async (): Promise<void> => {
    try {
      await post(`/api/v1/executions/orders/${enc(orderAKey)}/dispatch`, {});
      onIncomplete(5, { problem: "unauthorized-dispatch-not-refused", orderKey: orderAKey });
    } catch (err) {
      if (err instanceof ApiError && err.code === "EXECUTION_NOT_AUTHORIZED") {
        loaded.reload();
      } else {
        action.setNotice({ kind: "error", text: errorText(err), code: err instanceof ApiError ? err.code : undefined });
        onIncomplete(5, { problem: "dispatch-error", orderKey: orderAKey });
      }
    }
  };

  const requestOrderB = async (): Promise<void> => {
    const created = await action.run(
      () => post<{ order: ExecutionOrder }>("/api/v1/executions/orders", orderBody(orderBKey, `idem:guide-demo-${suffix}-b`)),
      t("exec.requested"),
    );
    if (!created) {
      onIncomplete(5, { problem: "order-request-failed", orderKey: orderBKey });
      return;
    }
    loaded.reload();
  };

  const authorizeOrderB = async (): Promise<void> => {
    const res = await action.run(
      () => post<{ order: ExecutionOrder }>(`/api/v1/executions/orders/${enc(orderBKey)}/authorize`, {}),
      t("exec.authorized"),
    );
    if (res) loaded.reload();
  };

  const dispatchOrderB = async (): Promise<void> => {
    try {
      const res = await post<{ order: ExecutionOrder; receipt: ExecutionOrder["receipt"] }>(
        `/api/v1/executions/orders/${enc(orderBKey)}/dispatch`,
        {},
      );
      if (res.order.state === "executed") {
        onComplete(5, {
          orderKey: orderBKey,
          blockedOrderKey: orderAKey,
          refusalCode: orderA?.refusal?.reasonCodes[0] ?? "EXECUTION_NOT_AUTHORIZED",
          receiptConfirmation: res.receipt?.confirmation ?? res.order.receipt?.confirmation ?? "",
        });
        loaded.reload();
      } else {
        onIncomplete(5, { problem: "dispatch-did-not-execute", orderKey: orderBKey, state: res.order.state });
      }
    } catch (err) {
      action.setNotice({ kind: "error", text: errorText(err), code: err instanceof ApiError ? err.code : undefined });
      onIncomplete(5, { problem: "dispatch-failed", orderKey: orderBKey });
      loaded.reload();
    }
  };

  const recordExecuted = (): void => {
    if (!orderB) return;
    onComplete(5, {
      orderKey: orderBKey,
      blockedOrderKey: orderAKey,
      refusalCode: orderA?.refusal?.reasonCodes[0] ?? "EXECUTION_NOT_AUTHORIZED",
      receiptConfirmation: orderB.receipt?.confirmation ?? "",
    });
  };

  return (
    <div>
      <Signpost segment={5} journey={journey} />
      <Notice notice={action.notice} />

      {!setupDone ? (
        <>
          <p>{t("guide.s5.prepareNote")}</p>
          {isCaseworker ? (
            <button type="button" className="primary" onClick={() => void prepare()} disabled={action.busy}>
              {t("guide.s5.prepareButton")}
            </button>
          ) : (
            <>
              <p>{t("guide.s5.needCaseworker")}</p>
              <button
                type="button"
                className="primary"
                onClick={() => onBeginHandoff({ returnSegment: 5, targetEmail: CASEWORKER_EMAIL, targetRole: "caseworker" })}
              >
                {t("guide.s5.toCaseworker")}
              </button>
            </>
          )}
        </>
      ) : null}

      {setupDone && resolution ? (
        <p className="row-meta">
          {t("guide.s5.resolutionLine", { key: resolution.resolutionKey, state: resolution.state })}
        </p>
      ) : null}

      {orderA && orderA.state === "requested" ? (
        <>
          <OrderCard order={orderA} label={t("guide.s5.orderTitle")} />
          <p>{t("guide.s5.requestedNote")}</p>
          {selfRefusal ? (
            <div className="guide-refusal">
              <h3>{t("guide.s5.selfRefusedTitle")}</h3>
              <p>“{selfRefusal}”</p>
              <p>{t("guide.s5.selfRefusedNote")}</p>
            </div>
          ) : null}
          {isCaseworker ? (
            <div className="button-row">
              <button type="button" onClick={() => void trySelfAuthorize()} disabled={action.busy}>
                {t("guide.s5.trySelfButton")}
              </button>
              <button type="button" className="primary" onClick={() => void tryDispatch()} disabled={action.busy}>
                {t("guide.s5.tryDispatchButton")}
              </button>
            </div>
          ) : (
            <>
              <p>{t("guide.s5.waitingRequester")}</p>
              <button
                type="button"
                className="primary"
                onClick={() => onBeginHandoff({ returnSegment: 5, targetEmail: CASEWORKER_EMAIL, targetRole: "caseworker" })}
              >
                {t("guide.s5.toCaseworker")}
              </button>
            </>
          )}
        </>
      ) : null}

      {orderA && orderA.state === "refused" ? (
        <>
          <OrderCard order={orderA} label={t("guide.s5.orderTitle")} />
          <div className="guide-refusal">
            <h3>{t("guide.s5.blockTitle")}</h3>
            <dl className="guide-qa">
              <dt>{t("guide.s5.qPrevented")}</dt>
              <dd>{t("guide.s5.qPreventedBody", { notice: orderNotice(orderA) })}</dd>
              <dt>{t("guide.s5.qRequirement")}</dt>
              <dd>{t("guide.s5.qRequirementBody")}</dd>
              <dt>{t("guide.s5.qRisk")}</dt>
              <dd>{t("guide.s5.qRiskBody")}</dd>
              <dt>{t("guide.s5.qWho")}</dt>
              <dd>{t("guide.s5.qWhoBody")}</dd>
              <dt>{t("guide.s5.qWhat")}</dt>
              <dd>{t("guide.s5.qWhatBody")}</dd>
            </dl>
          </div>
          {!orderB ? (
            isCaseworker ? (
              <>
                <p>{t("guide.s5.newOrderNote")}</p>
                <button type="button" className="primary" onClick={() => void requestOrderB()} disabled={action.busy}>
                  {t("guide.s5.newOrderButton")}
                </button>
              </>
            ) : (
              <>
                <p>{t("guide.s5.waitingRequester")}</p>
                <button
                  type="button"
                  className="primary"
                  onClick={() => onBeginHandoff({ returnSegment: 5, targetEmail: CASEWORKER_EMAIL, targetRole: "caseworker" })}
                >
                  {t("guide.s5.toCaseworker")}
                </button>
              </>
            )
          ) : null}
        </>
      ) : null}

      {orderB && orderB.state === "requested" ? (
        <>
          <OrderCard order={orderB} label={t("guide.s5.orderTitle")} />
          {isCaseworker ? (
            <>
              <p>{t("guide.s5.waitingAuthorizer")}</p>
              <button
                type="button"
                className="primary"
                onClick={() => onBeginHandoff({ returnSegment: 5, targetEmail: REVIEWER1_EMAIL, targetRole: "reviewer" })}
              >
                {t("guide.s5.toAuthorizer")}
              </button>
            </>
          ) : (
            <button type="button" className="primary" onClick={() => void authorizeOrderB()} disabled={action.busy}>
              {t("guide.s5.authorizeButton")}
            </button>
          )}
        </>
      ) : null}

      {orderB && orderB.state === "authorized" ? (
        <>
          <OrderCard order={orderB} label={t("guide.s5.orderTitle")} />
          <p>{t("guide.s5.authorizedNote")}</p>
          {isCaseworker ? (
            <>
              <p>{t("guide.s5.waitingAuthorizer")}</p>
              <button
                type="button"
                className="primary"
                onClick={() => onBeginHandoff({ returnSegment: 5, targetEmail: REVIEWER1_EMAIL, targetRole: "reviewer" })}
              >
                {t("guide.s5.toAuthorizer")}
              </button>
            </>
          ) : (
            <button type="button" className="primary" onClick={() => void dispatchOrderB()} disabled={action.busy}>
              {t("guide.s5.dispatchButton")}
            </button>
          )}
        </>
      ) : null}

      {orderB && orderB.state === "executed" ? (
        <>
          <OrderCard order={orderB} label={t("guide.s5.orderTitle")} />
          <h3>{t("guide.s5.executedTitle")}</h3>
          {orderB.receipt ? <p>{t("guide.s5.receiptLine", { confirmation: orderB.receipt.confirmation })}</p> : null}
          {node ? (
            <p>
              {t("guide.s5.lineageLine", {
                version: String(node.version),
                notice: String(node.attributes["notice"] ?? ""),
              })}
            </p>
          ) : null}
          <p>{t("guide.s5.caption")}</p>
          {!complete ? (
            <button type="button" className="primary" onClick={recordExecuted}>
              {t("guide.s5.useRecorded")}
            </button>
          ) : (
            <p className="guide-done">{t("guide.s5.doneRecorded", { order: orderBKey })}</p>
          )}
        </>
      ) : null}

      {orderB && (orderB.state === "refused" || orderB.state === "failed") ? (
        <>
          <OrderCard order={orderB} label={t("guide.s5.orderTitle")} />
          <p>{t("guide.s5.secondOrderStopped", { state: orderB.state })}</p>
        </>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------- Segment 6

/** The core verifier's report carries claim lists beyond the web
 * VerifyReport type (the verification laboratory renders the same
 * fields); the segment reads them as the verifier returned them. */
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

function Segment6Panel({ journey, user, onComplete, onIncomplete, onBeginHandoff }: SegmentPanelProps): React.JSX.Element {
  const { t } = useLang();
  const action = useAction();
  const [pkg, setPkg] = useState<unknown>(null);
  const [pkgMeta, setPkgMeta] = useState<{ id: string; ref: string } | null>(null);
  const [report, setReport] = useState<GuideVerifyReport | null>(null);
  const [tamperReport, setTamperReport] = useState<GuideVerifyReport | null>(null);
  const [exportDenied, setExportDenied] = useState(false);
  const [busy, setBusy] = useState(false);
  const complete = journey.statuses[6] === "complete";

  if (!user) {
    return (
      <div>
        <Signpost segment={6} journey={journey} />
        <p>{t("guide.needSignIn")}</p>
        <button
          type="button"
          className="primary"
          onClick={() => onBeginHandoff({ returnSegment: 6, targetEmail: CASEWORKER_EMAIL, targetRole: "caseworker" })}
        >
          {t("guide.s1.begin")}
        </button>
      </div>
    );
  }

  const exportPackage = async (): Promise<void> => {
    const matter = await resolveLicensingMatter();
    if (!matter) {
      onIncomplete(6, { problem: "licensing-matter-not-present" });
      return;
    }
    setBusy(true);
    try {
      const p = await get<unknown>(`/api/matters/${matter.id}/evidence-package?mode=full`);
      const manifest = (p as { manifest?: { payload?: { manifestId?: string; matterReference?: string } } }).manifest;
      setPkg(p);
      setPkgMeta({ id: manifest?.payload?.manifestId ?? "", ref: manifest?.payload?.matterReference ?? matter.reference });
      setReport(null);
      setTamperReport(null);
      setExportDenied(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        // The export is a permissioned act (evidence.export); the
        // system said no, and the panel shows that instead of
        // routing around it.
        setExportDenied(true);
        action.setNotice({ kind: "error", text: errorText(err), code: err.code });
        return;
      }
      action.setNotice({ kind: "error", text: errorText(err), code: err instanceof ApiError ? err.code : undefined });
      onIncomplete(6, { problem: "export-failed", matterReference: matter.reference });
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
        // The genuine verdict on a live export is the segment's whole
        // claim; when it is not valid, the segment stops and says so
        // (build spec §6–§7). There is no path past this point that
        // renders a pass the verifier did not return.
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
    // The laboratory's character tamper, applied to a copy: one
    // character of one stored document inside the package changes;
    // nothing else does. The original package is untouched.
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
      <Signpost segment={6} journey={journey} />
      <Notice notice={action.notice} />
      <p>{t(journey.statuses[4] === "complete" ? "guide.s6.exportNote" : "guide.s6.exportNoteAlt")}</p>
      <p className="muted small">{t("guide.s6.liveNote")}</p>
      {!pkg ? (
        <button type="button" className="primary" onClick={() => void exportPackage()} disabled={busy}>
          {t("guide.s6.exportButton")}
        </button>
      ) : null}
      {exportDenied ? (
        <>
          <p>{t("guide.s6.exportDenied")}</p>
          <button
            type="button"
            className="primary"
            onClick={() => onBeginHandoff({ returnSegment: 6, targetEmail: REVIEWER1_EMAIL, targetRole: "reviewer" })}
          >
            {t("guide.s6.toReviewer")}
          </button>
        </>
      ) : null}
      {pkg && pkgMeta ? (
        <>
          <p className="row-meta">{t("guide.s6.packageLine", { id: pkgMeta.id, ref: pkgMeta.ref })}</p>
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
      {complete ? <p className="guide-done">{t("guide.s6.doneRecorded", { package: journey.evidence[6]?.["packageId"] ?? "" })}</p> : null}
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
    </div>
  );
}

// ---------------------------------------------------------- Segment 7

function Segment7Panel({ journey, user, onComplete, onBeginHandoff }: SegmentPanelProps): React.JSX.Element {
  const { t } = useLang();
  const complete = journey.statuses[7] === "complete";
  // The closing table describes this visit, not an ideal one: each
  // cell tied to an earlier step states what happened here when the
  // step ran, and what the step does when it did not (judge-critique
  // Finding 3, 2027-01-01). The per-step "What you did" list above
  // already marks skips; the table no longer contradicts it.
  const ran = (segment: number): boolean => journey.statuses[segment] === "complete";
  const rows: [string, string][] = [
    ["guide.s7.row1a", ran(6) ? "guide.s7.row1b" : "guide.s7.row1bAlt"],
    ["guide.s7.row2a", ran(4) ? "guide.s7.row2b" : "guide.s7.row2bAlt"],
    ["guide.s7.row3a", ran(5) ? "guide.s7.row3b" : "guide.s7.row3bAlt"],
    ["guide.s7.row4a", "guide.s7.row4b"],
  ];
  return (
    <div>
      <Signpost segment={7} journey={journey} />
      {!user ? (
        <p>
          {t("guide.s7.signedOutNote")}{" "}
          <button
            type="button"
            className="link"
            onClick={() => onBeginHandoff({ returnSegment: 7, targetEmail: CASEWORKER_EMAIL, targetRole: "caseworker" })}
          >
            {t("guide.s1.begin")}
          </button>
        </p>
      ) : null}
      <h3>{t("guide.s7.summaryTitle")}</h3>
      <ul className="rows">
        {[1, 2, 3, 4, 5, 6].map((n) => {
          const status = journey.statuses[n];
          if (status === "complete") {
            return (
              <li key={n}>
                <span>{t(`guide.s${n}.name`)}</span>
                <span className="row-meta">{t(`guide.s${n}.recap`, journey.evidence[n] ?? {})}</span>
              </li>
            );
          }
          if (status === "skipped") {
            return (
              <li key={n}>
                <span>{t(`guide.s${n}.name`)}</span>
                <span className="row-meta">{t("guide.s7.skippedLine")}</span>
              </li>
            );
          }
          return (
            <li key={n}>
              <span>{t(`guide.s${n}.name`)}</span>
              <span className="row-meta">{t("guide.s7.unfinishedLine")}</span>
            </li>
          );
        })}
      </ul>
      <h3>{t("guide.s7.compareTitle")}</h3>
      <table className="guide-compare">
        <thead>
          <tr>
            <th>{t("guide.s7.colConventional")}</th>
            <th>{t(ran(4) && ran(5) && ran(6) ? "guide.s7.colProof" : "guide.s7.colProofAlt")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([a, b]) => (
            <tr key={a}>
              <td>{t(a)}</td>
              <td>{t(b)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="guide-principle">{t("guide.principle")}</p>
      <div className="guide-cta">
        <h3>{t("guide.s7.ctaTitle")}</h3>
        <p>{t("guide.s7.ctaText")}</p>
        <p>
          <a
            href="https://demo-adamolekun.github.io/aletheia-proofos-commons/pilot.html"
            target="_blank"
            rel="noreferrer"
          >
            {t("guide.s7.ctaLink")}
          </a>
        </p>
      </div>
      {!complete ? (
        <button type="button" className="primary" onClick={() => onComplete(7, { finishedAt: new Date().toISOString() })}>
          {t("guide.s7.finishButton")}
        </button>
      ) : (
        <p className="guide-done">{t("guide.s7.doneRecorded")}</p>
      )}
    </div>
  );
}

export function SegmentPanel(props: SegmentPanelProps & { segment: number }): React.JSX.Element {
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
