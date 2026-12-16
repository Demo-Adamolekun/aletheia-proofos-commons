import { useState } from "react";
import { get, post } from "../api";
import { useLang } from "../i18n";
import { Empty, Field, LoadError, Notice, useAction, useLoad } from "../ui";
import type { AocaRun, GraphEdge, GraphNode, GraphTrace, User } from "../types";

// Integrity Graph page (RFC-014 record layer, AOCA Slice 2): the shared
// map of this institution's recorded state. Nodes are versioned by
// supersession and edges are first-class records that must cite proof
// nodes in the same tenant; the trace walks the recorded links outward
// from a node so a reader can follow the chain — regulation, policy,
// control, evidence, contradiction, decision, approval, execution,
// outcome — end to end. AOCA detection runs from here: it compares the
// approvals recorded on executions against the structured requirement
// on a policy node and records each mismatch as a contradiction. The
// graph records claims and authorises nothing; a person disposes of a
// finding, and the disposition is a new version of its node.
const NODE_KINDS = [
  "organization",
  "department",
  "actor",
  "role",
  "regulation",
  "policy",
  "control",
  "evidence",
  "contradiction",
  "hypothesis",
  "decision",
  "approval",
  "execution",
  "outcome",
  "proof",
] as const;

const EDGE_TYPES = [
  "part_of",
  "governs",
  "implements",
  "assigned_to",
  "evidences",
  "supports",
  "contradicts",
  "cites",
  "derived_from",
  "decided_by",
  "approved_by",
  "executed_by",
  "resulted_in",
  "verified_by",
  "supersedes",
  "records",
] as const;

const SENSITIVITIES = ["public", "internal", "confidential", "restricted"] as const;
const DISPOSITIONS = ["acknowledged", "disputed", "resolved"] as const;

/** Display order for a trace: the institutional chain first, the parties and proofs after. */
const CHAIN_ORDER = ["regulation", "policy", "control", "evidence", "contradiction", "hypothesis", "decision", "approval", "execution", "outcome", "actor", "role", "department", "organization", "proof"];

interface GraphDetail {
  node: GraphNode;
  versions: GraphNode[];
  edges: GraphEdge[];
  trace: GraphTrace;
}

function isAocaFinding(node: GraphNode): boolean {
  return node.kind === "contradiction" && node.attributes["detection"] === "aoca";
}

export function GraphPage({ user }: { user: User }): React.JSX.Element {
  const { t } = useLang();
  const canWrite = user.permissions.includes("graph.write");
  const action = useAction();
  const [kindFilter, setKindFilter] = useState("");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [run, setRun] = useState<AocaRun | null>(null);
  const [showNodeForm, setShowNodeForm] = useState(false);
  const [showEdgeForm, setShowEdgeForm] = useState(false);
  const [nodeForm, setNodeForm] = useState({ nodeKey: "", kind: "policy", title: "", summary: "", sensitivity: "internal", attributes: "" });
  const [edgeForm, setEdgeForm] = useState({ fromNodeKey: "", toNodeKey: "", edgeType: "governs", evidence: "", inferred: false, confidence: "" });
  const [projectionId, setProjectionId] = useState("");
  const [dispositionForm, setDispositionForm] = useState({ disposition: "acknowledged", rationale: "" });
  const [formError, setFormError] = useState<string | null>(null);

  const list = useLoad(
    () =>
      kindFilter
        ? get<{ nodes: GraphNode[] }>(`/api/v1/graph/nodes?kind=${kindFilter}`)
        : get<{ nodes: GraphNode[] }>("/api/v1/graph/nodes"),
    [kindFilter],
  );

  const detail = useLoad<GraphDetail | null>(async () => {
    if (!selectedKey) return null;
    const enc = encodeURIComponent(selectedKey);
    const [nodeRes, versionsRes, edgesRes, traceRes] = await Promise.all([
      get<{ node: GraphNode }>(`/api/v1/graph/nodes/${enc}`),
      get<{ versions: GraphNode[] }>(`/api/v1/graph/nodes/${enc}/versions`),
      get<{ edges: GraphEdge[] }>(`/api/v1/graph/nodes/${enc}/edges`),
      get<{ trace: GraphTrace }>(`/api/v1/graph/nodes/${enc}/trace?depth=5`),
    ]);
    return { node: nodeRes.node, versions: versionsRes.versions, edges: edgesRes.edges, trace: traceRes.trace };
  }, [selectedKey]);

  const refresh = (): void => {
    list.reload();
    detail.reload();
  };

  const runDetection = async (): Promise<void> => {
    const res = await action.run(() => post<{ run: AocaRun }>("/api/v1/graph/detections", {}), t("graph.detectionDone"));
    if (res) {
      setRun(res.run);
      refresh();
    }
  };

  const submitNode = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setFormError(null);
    let attributes: Record<string, unknown> = {};
    if (nodeForm.attributes.trim().length > 0) {
      try {
        const parsed: unknown = JSON.parse(nodeForm.attributes);
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("not an object");
        attributes = parsed as Record<string, unknown>;
      } catch {
        setFormError(t("graph.invalidJson"));
        return;
      }
    }
    const res = await action.run(
      () =>
        post<{ node: GraphNode }>("/api/v1/graph/nodes", {
          nodeKey: nodeForm.nodeKey,
          kind: nodeForm.kind,
          title: nodeForm.title,
          summary: nodeForm.summary.trim().length > 0 ? nodeForm.summary : null,
          sensitivity: nodeForm.sensitivity,
          attributes,
        }),
      t("graph.nodeSaved"),
    );
    if (res) {
      setShowNodeForm(false);
      setNodeForm({ nodeKey: "", kind: "policy", title: "", summary: "", sensitivity: "internal", attributes: "" });
      setSelectedKey(res.node.nodeKey);
      refresh();
    }
  };

  const submitEdge = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    const evidence = edgeForm.evidence
      .split("\n")
      .map((x) => x.trim())
      .filter((x) => x.length > 0);
    const res = await action.run(
      () =>
        post<{ edge: GraphEdge }>("/api/v1/graph/edges", {
          edgeType: edgeForm.edgeType,
          fromNodeKey: edgeForm.fromNodeKey,
          toNodeKey: edgeForm.toNodeKey,
          evidence,
          inferred: edgeForm.inferred,
          confidence: edgeForm.confidence.trim().length > 0 ? Number(edgeForm.confidence) : null,
        }),
      t("graph.edgeSaved"),
    );
    if (res) {
      setShowEdgeForm(false);
      setEdgeForm({ fromNodeKey: "", toNodeKey: "", edgeType: "governs", evidence: "", inferred: false, confidence: "" });
      refresh();
    }
  };

  const submitProjection = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    const res = await action.run(
      () => post<{ node: GraphNode; created: boolean }>(`/api/v1/graph/projections/contradictions/${encodeURIComponent(projectionId)}`, {}),
      t("graph.projected"),
    );
    if (res) {
      setProjectionId("");
      setSelectedKey(res.node.nodeKey);
      refresh();
    }
  };

  const submitDisposition = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!selectedKey) return;
    const res = await action.run(
      () =>
        post<{ node: GraphNode }>(`/api/v1/graph/contradictions/${encodeURIComponent(selectedKey)}/dispose`, {
          disposition: dispositionForm.disposition,
          rationale: dispositionForm.rationale,
        }),
      t("graph.disposed"),
    );
    if (res) {
      setDispositionForm({ disposition: "acknowledged", rationale: "" });
      refresh();
    }
  };

  const selected = detail.data?.node ?? null;
  const disposition = selected && isAocaFinding(selected) ? (selected.attributes["disposition"] as { kind?: string; rationale?: string; decidedBy?: string; decidedAt?: string } | undefined) : undefined;
  const traceNodes = detail.data
    ? [...detail.data.trace.nodes].sort((a, b) => CHAIN_ORDER.indexOf(a.kind) - CHAIN_ORDER.indexOf(b.kind) || a.nodeKey.localeCompare(b.nodeKey))
    : [];

  return (
    <main>
      <div className="section-head">
        <h1>{t("graph.heading")}</h1>
        {canWrite ? (
          <button type="button" className="primary" onClick={() => void runDetection()} disabled={action.busy}>
            {t("graph.runDetection")}
          </button>
        ) : null}
      </div>
      <p className="muted">{t("graph.intro")}</p>
      <Notice notice={action.notice} />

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
          {run.detections.length > 0 ? (
            <ul className="rows">
              {run.detections.map((d) => (
                <li key={d.node.nodeKey}>
                  <button type="button" className="link" onClick={() => setSelectedKey(d.node.nodeKey)}>
                    {d.node.nodeKey}
                  </button>{" "}
                  <span className="row-meta">{d.created ? (d.node.version === 1 ? t("graph.findingNew") : t("graph.findingUpdated")) : t("graph.findingUnchanged")}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {run.skipped.map((s) => (
            <p className="muted small" key={s.policyNodeKey}>
              {t("graph.skipped", { key: s.policyNodeKey, reason: s.reason })}
            </p>
          ))}
        </article>
      ) : null}

      <div className="section-head">
        <h2>{t("graph.nodes")}</h2>
        <label>
          {t("graph.filterKind")}{" "}
          <select value={kindFilter} onChange={(e) => setKindFilter(e.target.value)}>
            <option value="">{t("graph.allKinds")}</option>
            {NODE_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {t(`graph.kind.${kind}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {canWrite ? (
        <div className="actions">
          <button type="button" onClick={() => setShowNodeForm(!showNodeForm)}>
            {t("graph.newNode")}
          </button>
          <button type="button" onClick={() => setShowEdgeForm(!showEdgeForm)}>
            {t("graph.newEdge")}
          </button>
        </div>
      ) : null}

      {showNodeForm && canWrite ? (
        <form className="panel form-grid" onSubmit={submitNode}>
          <Field label={t("graph.nodeKey")} id="g-node-key">
            <input id="g-node-key" value={nodeForm.nodeKey} onChange={(e) => setNodeForm({ ...nodeForm, nodeKey: e.target.value })} required maxLength={200} />
          </Field>
          <Field label={t("graph.kind")} id="g-node-kind">
            <select id="g-node-kind" value={nodeForm.kind} onChange={(e) => setNodeForm({ ...nodeForm, kind: e.target.value })}>
              {NODE_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {t(`graph.kind.${kind}`)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("graph.title")} id="g-node-title">
            <input id="g-node-title" value={nodeForm.title} onChange={(e) => setNodeForm({ ...nodeForm, title: e.target.value })} required maxLength={300} />
          </Field>
          <Field label={t("graph.summary")} id="g-node-summary">
            <textarea id="g-node-summary" value={nodeForm.summary} onChange={(e) => setNodeForm({ ...nodeForm, summary: e.target.value })} maxLength={5000} />
          </Field>
          <Field label={t("graph.sensitivity")} id="g-node-sensitivity">
            <select id="g-node-sensitivity" value={nodeForm.sensitivity} onChange={(e) => setNodeForm({ ...nodeForm, sensitivity: e.target.value })}>
              {SENSITIVITIES.map((s) => (
                <option key={s} value={s}>
                  {t(`graph.sensitivity.${s}`)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("graph.attributes")} id="g-node-attributes" hint={t("graph.attributesHelp")}>
            <textarea id="g-node-attributes" value={nodeForm.attributes} onChange={(e) => setNodeForm({ ...nodeForm, attributes: e.target.value })} />
          </Field>
          {formError ? <p className="error">{formError}</p> : null}
          <div className="actions">
            <button type="submit" className="primary" disabled={action.busy}>
              {t("graph.saveNode")}
            </button>
            <button type="button" onClick={() => setShowNodeForm(false)}>
              {t("common.cancel")}
            </button>
          </div>
        </form>
      ) : null}

      {showEdgeForm && canWrite ? (
        <form className="panel form-grid" onSubmit={submitEdge}>
          <Field label={t("graph.from")} id="g-edge-from">
            <input id="g-edge-from" value={edgeForm.fromNodeKey} onChange={(e) => setEdgeForm({ ...edgeForm, fromNodeKey: e.target.value })} required maxLength={200} />
          </Field>
          <Field label={t("graph.to")} id="g-edge-to">
            <input id="g-edge-to" value={edgeForm.toNodeKey} onChange={(e) => setEdgeForm({ ...edgeForm, toNodeKey: e.target.value })} required maxLength={200} />
          </Field>
          <Field label={t("graph.edgeType")} id="g-edge-type">
            <select id="g-edge-type" value={edgeForm.edgeType} onChange={(e) => setEdgeForm({ ...edgeForm, edgeType: e.target.value })}>
              {EDGE_TYPES.map((type) => (
                <option key={type} value={type}>
                  {t(`graph.edge.${type}`)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("graph.evidenceKeys")} id="g-edge-evidence" hint={t("graph.evidenceHelp")}>
            <textarea id="g-edge-evidence" value={edgeForm.evidence} onChange={(e) => setEdgeForm({ ...edgeForm, evidence: e.target.value })} required />
          </Field>
          <Field label={t("graph.inferred")} id="g-edge-inferred">
            <input id="g-edge-inferred" type="checkbox" checked={edgeForm.inferred} onChange={(e) => setEdgeForm({ ...edgeForm, inferred: e.target.checked })} />
          </Field>
          <Field label={t("graph.confidence")} id="g-edge-confidence">
            <input id="g-edge-confidence" value={edgeForm.confidence} onChange={(e) => setEdgeForm({ ...edgeForm, confidence: e.target.value })} inputMode="decimal" />
          </Field>
          <div className="actions">
            <button type="submit" className="primary" disabled={action.busy}>
              {t("graph.saveEdge")}
            </button>
            <button type="button" onClick={() => setShowEdgeForm(false)}>
              {t("common.cancel")}
            </button>
          </div>
        </form>
      ) : null}

      {canWrite ? (
        <form className="panel form-grid" onSubmit={submitProjection}>
          <Field label={t("graph.project")} id="g-project-id">
            <input id="g-project-id" value={projectionId} onChange={(e) => setProjectionId(e.target.value)} required maxLength={200} />
          </Field>
          <div className="actions">
            <button type="submit" disabled={action.busy}>
              {t("graph.projectButton")}
            </button>
          </div>
        </form>
      ) : null}

      {list.error ? <LoadError error={list.error} onRetry={list.reload} /> : null}
      {!list.data && !list.error ? <p className="muted">{t("common.loading")}</p> : null}
      {list.data && list.data.nodes.length === 0 ? <Empty>{t("graph.none")}</Empty> : null}
      {list.data
        ? list.data.nodes.map((n) => (
            <article className="panel" key={n.id}>
              <h3>
                {n.title}{" "}
                <span className="row-meta">
                  {t(`graph.kind.${n.kind}`)} · {n.nodeKey} · {t("graph.version", { n: String(n.version) })}
                </span>
              </h3>
              {n.summary ? <p>{n.summary}</p> : null}
              {isAocaFinding(n) ? (
                <p className="row-meta">
                  {t("graph.aocaFinding")} · {t("graph.status")}: {t(`graph.status.${String(n.attributes["status"] ?? "open")}`)} ·{" "}
                  {t("graph.observed", { count: String(n.attributes["observedApprovalCount"] ?? 0) })}
                  {Array.isArray(n.attributes["missingRoles"]) && (n.attributes["missingRoles"] as string[]).length > 0
                    ? ` · ${t("graph.missingRoles", { roles: (n.attributes["missingRoles"] as string[]).join(", ") })}`
                    : ""}
                </p>
              ) : null}
              <button type="button" className="link" onClick={() => setSelectedKey(n.nodeKey)}>
                {t("graph.select")}
              </button>
            </article>
          ))
        : null}

      {selectedKey ? (
        <article className="panel">
          <h2>{selected ? selected.title : selectedKey}</h2>
          {detail.error ? <LoadError error={detail.error} onRetry={detail.reload} /> : null}
          {!detail.data && !detail.error ? <p className="muted">{t("common.loading")}</p> : null}
          {selected ? (
            <>
              <p className="row-meta">
                {t(`graph.kind.${selected.kind}`)} · {selected.nodeKey} · {t("graph.version", { n: String(selected.version) })} ·{" "}
                {t(`graph.sensitivity.${selected.sensitivity}`)} · {selected.createdAt}
              </p>
              {selected.summary ? <p>{selected.summary}</p> : null}
              {Object.keys(selected.attributes).length > 0 ? (
                <ul className="rows">
                  {Object.entries(selected.attributes).map(([key, value]) => (
                    <li key={key}>
                      <span className="row-meta">{key}</span> {typeof value === "object" ? JSON.stringify(value) : String(value)}
                    </li>
                  ))}
                </ul>
              ) : null}
              {disposition ? (
                <p>
                  {t("graph.dispositionRecord", {
                    kind: t(`graph.status.${disposition.kind ?? ""}`),
                    by: disposition.decidedBy ?? "",
                    at: disposition.decidedAt ?? "",
                  })}
                  {disposition.rationale ? ` — ${disposition.rationale}` : ""}
                </p>
              ) : null}
              {selected.attributes["priorDisposition"] !== undefined ? <p className="muted small">{t("graph.priorDisposition")}</p> : null}

              {canWrite && isAocaFinding(selected) && selected.attributes["status"] === "open" ? (
                <form className="form-grid" onSubmit={submitDisposition}>
                  <h3>{t("graph.dispose")}</h3>
                  <Field label={t("graph.disposition")} id="g-disposition">
                    <select id="g-disposition" value={dispositionForm.disposition} onChange={(e) => setDispositionForm({ ...dispositionForm, disposition: e.target.value })}>
                      {DISPOSITIONS.map((d) => (
                        <option key={d} value={d}>
                          {t(`graph.status.${d}`)}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={t("graph.rationale")} id="g-rationale">
                    <textarea id="g-rationale" value={dispositionForm.rationale} onChange={(e) => setDispositionForm({ ...dispositionForm, rationale: e.target.value })} required maxLength={5000} />
                  </Field>
                  <div className="actions">
                    <button type="submit" className="primary" disabled={action.busy}>
                      {t("graph.disposeButton")}
                    </button>
                  </div>
                </form>
              ) : null}

              <h3>{t("graph.edges")}</h3>
              {detail.data && detail.data.edges.length === 0 ? <Empty>{t("graph.noEdges")}</Empty> : null}
              {detail.data ? (
                <ul className="rows">
                  {detail.data.edges.map((edge) => (
                    <li key={edge.id}>
                      {edge.fromNodeKey} —{t(`graph.edge.${edge.edgeType}`)}→ {edge.toNodeKey}{" "}
                      <span className="row-meta">
                        {t("graph.evidence")}: {edge.evidence.join(", ")}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}

              <h3>{t("graph.versions")}</h3>
              {detail.data ? (
                <ul className="rows">
                  {detail.data.versions.map((v) => (
                    <li key={v.id}>
                      {t("graph.version", { n: String(v.version) })} — {v.title} <span className="row-meta">{v.createdAt}</span>
                    </li>
                  ))}
                </ul>
              ) : null}

              <h3>{t("graph.trace")}</h3>
              <p className="muted small">{t("graph.traceIntro")}</p>
              {detail.data ? (
                <>
                  <ul className="rows">
                    {traceNodes.map((n) => (
                      <li key={n.id}>
                        <span className="row-meta">{t(`graph.kind.${n.kind}`)}</span>{" "}
                        <button type="button" className="link" onClick={() => setSelectedKey(n.nodeKey)}>
                          {n.title}
                        </button>{" "}
                        <span className="row-meta">{n.nodeKey}</span>
                      </li>
                    ))}
                  </ul>
                  <ul className="rows">
                    {detail.data.trace.edges.map((edge) => (
                      <li key={edge.id}>
                        {edge.fromNodeKey} —{t(`graph.edge.${edge.edgeType}`)}→ {edge.toNodeKey}
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
            </>
          ) : null}
        </article>
      ) : null}
    </main>
  );
}
