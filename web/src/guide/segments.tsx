// Per-segment panels for the guided demo (build spec §3). Every panel
// drives the console's genuine flows — the same endpoints the Graph and
// Matter pages call — and renders only what those flows returned. There
// is no code path here that renders an outcome the system did not
// return: an unexpected response stops the segment, shows what the
// system actually said, and marks the journey incomplete at that
// segment (see journey.ts, markSegmentIncomplete).
import { useEffect, useRef, useState } from "react";
import { ApiError, get, post } from "../api";
import type { AocaRun, Deliberation, GraphEdge, GraphNode, MatterSummary, Meta, User } from "../types";
import { Hash, LoadError, Notice, errorText, useAction, useLoad } from "../ui";
import { useLang } from "../i18n";
import { when } from "../messages";
import type { JourneyHandoff, JourneyState, SegmentEvidence } from "./journey";

export interface SegmentPanelProps {
  journey: JourneyState;
  user: User | null;
  onComplete: (segment: number, evidence: SegmentEvidence) => void;
  onIncomplete: (segment: number, evidence?: SegmentEvidence) => void;
  onBeginHandoff: (handoff: JourneyHandoff) => void;
}

const CASEWORKER_EMAIL = "caseworker@demo.invalid";
const RETENTION_POLICY_KEY = "policy:retention";
const RETENTION_EXECUTION_KEY = "execution:purge-at-year-3";
const LICENSING_REFERENCE = "M-2026-841701";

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

// ------------------------------------------------- Segments 4–7 (later slices)

function FutureSegmentPanel({ segment, journey }: { segment: number; journey: JourneyState }): React.JSX.Element {
  const { t } = useLang();
  return (
    <div>
      <Signpost segment={segment} journey={journey} />
      <div className="notice" role="note">
        <p>{t("guide.future.text", { name: t(`guide.s${segment}.name`) })}</p>
      </div>
      <p>
        <a href="#/matters">{t("guide.future.openConsole")}</a>
      </p>
    </div>
  );
}

export function SegmentPanel(props: SegmentPanelProps & { segment: number }): React.JSX.Element {
  const { segment } = props;
  if (segment === 1) return <Segment1Panel {...props} />;
  if (segment === 2) return <Segment2Panel {...props} />;
  if (segment === 3) return <Segment3Panel {...props} />;
  return <FutureSegmentPanel segment={segment} journey={props.journey} />;
}
