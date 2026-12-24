import { useState } from "react";
import { get, post } from "../api";
import { useLang } from "../i18n";
import { Empty, Field, LoadError, Notice, useAction, useLoad } from "../ui";
import type { AocaRun, AodaEvaluation, ExecutionOrder, ExecutionReconciliation, GraphEdge, GraphNode, GraphTrace, ResolutionPath, User } from "../types";

// Integrity Graph page (RFC-014 record layer, AOCA Slice 2,
// Resolution Book Slice 3): the shared map of this institution's
// recorded state. Nodes are versioned by supersession and edges are
// first-class records that must cite proof nodes in the same tenant;
// the trace walks the recorded links outward from a node so a reader
// can follow the chain — regulation, policy, control, evidence,
// contradiction, decision, approval, execution, outcome — end to
// end. AOCA detection runs from here: it compares the approvals
// recorded on executions against the structured requirement on a
// policy node and records each mismatch as a contradiction. The
// Resolution Book section below the graph is the ledger of decisions
// about those findings (RFC-001): a resolution is opened against a
// contradiction from its detail panel, and approvals, dissent,
// amendments, closure, and withdrawal are each recorded as a new
// version — closing one that answers an open AOCA finding disposes
// of the finding through the same record. The graph and the book
// record claims and decisions; they authorise nothing. The
// Governed Execution section (directive §9, Slice 6) is where a
// closed decision is carried out: an order binds a closed
// resolution and one exact intent, a second person authorizes that
// intent, and dispatch re-verifies everything before a connector
// acts on the graph — every refusal and receipt is a record too.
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
const CLOSE_OUTCOMES = ["closed", "closed_with_exceptions"] as const;

interface ResolutionDetail {
  resolution: ResolutionPath;
  versions: ResolutionPath[];
}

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
  const canWriteResolutions = user.permissions.includes("resolutions.write");
  const canWriteAoda = user.permissions.includes("aoda.write");
  const canWriteExecutions = user.permissions.includes("executions.write");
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
  const [selectedResolutionKey, setSelectedResolutionKey] = useState<string | null>(null);
  const [showOpenForm, setShowOpenForm] = useState(false);
  const [openForm, setOpenForm] = useState({ resolutionKey: "", title: "", decisionStatement: "", rationale: "", authority: "", expectedOutcome: "", proofKeys: "" });
  const [approvalForm, setApprovalForm] = useState({ role: "" });
  const [dissentForm, setDissentForm] = useState({ statement: "", role: "", answersIndex: "" });
  const [amendForm, setAmendForm] = useState({ title: "", decisionStatement: "", rationale: "", expectedOutcome: "", note: "" });
  const [closeForm, setCloseForm] = useState({ outcome: "closed", rationale: "" });
  const [withdrawForm, setWithdrawForm] = useState({ rationale: "" });
  const [selectedEvaluationKey, setSelectedEvaluationKey] = useState<string | null>(null);
  const [showEvalForm, setShowEvalForm] = useState(false);
  const [evalForm, setEvalForm] = useState({
    evaluationKey: "",
    title: "",
    rationale: "",
    weights: '{\n  "benefit": 3,\n  "effectiveness": 2,\n  "fairness": 2,\n  "reversibility": 1,\n  "learning": 1,\n  "cost": 2,\n  "risk": 3,\n  "uncertainty": 1\n}',
    candidates:
      '[\n  {\n    "candidateKey": "intervention:example",\n    "subjectKind": "intervention",\n    "title": "",\n    "permitted": true,\n    "values": { "benefit": 50, "effectiveness": 50, "fairness": 50, "reversibility": 50, "learning": 50, "cost": 50, "risk": 50, "uncertainty": 50 },\n    "evidenceRefs": []\n  }\n]',
    contradictionNodeKey: "",
    resolutionKey: "",
  });
  const [evalFormError, setEvalFormError] = useState<string | null>(null);
  const [amendEvalForm, setAmendEvalForm] = useState({ title: "", rationale: "", weights: "", candidates: "", note: "" });
  const [withdrawEvalForm, setWithdrawEvalForm] = useState({ rationale: "" });
  const [selectedOrderKey, setSelectedOrderKey] = useState<string | null>(null);
  const [showOrderForm, setShowOrderForm] = useState(false);
  const [orderForm, setOrderForm] = useState({
    orderKey: "",
    idempotencyKey: "",
    resolutionKey: "",
    evaluationKey: "",
    actionKind: "apply_node_version",
    targetKey: "",
    payload: '{\n  "kind": "control",\n  "title": "",\n  "attributes": {}\n}',
  });
  const [orderFormError, setOrderFormError] = useState<string | null>(null);
  const [amendOrderForm, setAmendOrderForm] = useState({ actionKind: "apply_node_version", targetKey: "", payload: "", note: "" });
  const [withdrawOrderForm, setWithdrawOrderForm] = useState({ rationale: "" });
  const [reconciliation, setReconciliation] = useState<ExecutionReconciliation | null>(null);
  const [lastReplay, setLastReplay] = useState(false);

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

  const resolutionsList = useLoad(() => get<{ resolutions: ResolutionPath[] }>("/api/v1/resolutions"), []);

  const resolutionDetail = useLoad<ResolutionDetail | null>(async () => {
    if (!selectedResolutionKey) return null;
    const enc = encodeURIComponent(selectedResolutionKey);
    const [oneRes, versionsRes] = await Promise.all([
      get<{ resolution: ResolutionPath }>(`/api/v1/resolutions/${enc}`),
      get<{ versions: ResolutionPath[] }>(`/api/v1/resolutions/${enc}/versions`),
    ]);
    return { resolution: oneRes.resolution, versions: versionsRes.versions };
  }, [selectedResolutionKey]);

  const evaluationsList = useLoad(() => get<{ evaluations: AodaEvaluation[] }>("/api/v1/aoda/evaluations"), []);

  const evaluationDetail = useLoad<{ evaluation: AodaEvaluation; versions: AodaEvaluation[] } | null>(async () => {
    if (!selectedEvaluationKey) return null;
    const enc = encodeURIComponent(selectedEvaluationKey);
    const [oneRes, versionsRes] = await Promise.all([
      get<{ evaluation: AodaEvaluation }>(`/api/v1/aoda/evaluations/${enc}`),
      get<{ versions: AodaEvaluation[] }>(`/api/v1/aoda/evaluations/${enc}/versions`),
    ]);
    return { evaluation: oneRes.evaluation, versions: versionsRes.versions };
  }, [selectedEvaluationKey]);

  const refresh = (): void => {
    list.reload();
    detail.reload();
  };

  const refreshEvaluations = (): void => {
    evaluationsList.reload();
    evaluationDetail.reload();
  };

  const selectEvaluation = (evaluation: AodaEvaluation): void => {
    setSelectedEvaluationKey(evaluation.evaluationKey);
    setAmendEvalForm({
      title: evaluation.title,
      rationale: evaluation.rationale,
      weights: JSON.stringify(evaluation.weights, null, 2),
      candidates: JSON.stringify(evaluation.candidates, null, 2),
      note: "",
    });
  };

  const ordersList = useLoad(() => get<{ orders: ExecutionOrder[] }>("/api/v1/executions/orders"), []);

  const orderDetail = useLoad<{ order: ExecutionOrder; versions: ExecutionOrder[] } | null>(async () => {
    if (!selectedOrderKey) return null;
    const enc = encodeURIComponent(selectedOrderKey);
    const [oneRes, versionsRes] = await Promise.all([
      get<{ order: ExecutionOrder }>(`/api/v1/executions/orders/${enc}`),
      get<{ versions: ExecutionOrder[] }>(`/api/v1/executions/orders/${enc}/versions`),
    ]);
    return { order: oneRes.order, versions: versionsRes.versions };
  }, [selectedOrderKey]);

  const refreshOrders = (): void => {
    ordersList.reload();
    orderDetail.reload();
  };

  const selectOrder = (order: ExecutionOrder): void => {
    setSelectedOrderKey(order.orderKey);
    setReconciliation(null);
    setLastReplay(false);
    setAmendOrderForm({
      actionKind: order.actionKind,
      targetKey: order.targetKey,
      payload: JSON.stringify(order.payload, null, 2),
      note: "",
    });
  };

  const refreshResolutions = (): void => {
    resolutionsList.reload();
    resolutionDetail.reload();
    refresh();
  };

  const selectResolution = (resolution: ResolutionPath): void => {
    setSelectedResolutionKey(resolution.resolutionKey);
    setAmendForm({
      title: resolution.title,
      decisionStatement: resolution.decisionStatement,
      rationale: resolution.rationale,
      expectedOutcome: resolution.expectedOutcome ?? "",
      note: "",
    });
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

  const submitOpenResolution = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!selectedKey) return;
    const proofNodeKeys = openForm.proofKeys
      .split("\n")
      .map((x) => x.trim())
      .filter((x) => x.length > 0);
    const res = await action.run(
      () =>
        post<{ resolution: ResolutionPath }>("/api/v1/resolutions", {
          resolutionKey: openForm.resolutionKey,
          title: openForm.title,
          decisionStatement: openForm.decisionStatement,
          rationale: openForm.rationale,
          authority: openForm.authority,
          expectedOutcome: openForm.expectedOutcome.trim().length > 0 ? openForm.expectedOutcome : null,
          contradictionNodeKey: selectedKey,
          proofNodeKeys,
        }),
      t("resolution.opened"),
    );
    if (res) {
      setShowOpenForm(false);
      setOpenForm({ resolutionKey: "", title: "", decisionStatement: "", rationale: "", authority: "", expectedOutcome: "", proofKeys: "" });
      selectResolution(res.resolution);
      refreshResolutions();
    }
  };

  const submitApproval = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!selectedResolutionKey) return;
    const res = await action.run(
      () => post<{ resolution: ResolutionPath }>(`/api/v1/resolutions/${encodeURIComponent(selectedResolutionKey)}/approvals`, { role: approvalForm.role }),
      t("resolution.approved"),
    );
    if (res) {
      setApprovalForm({ role: "" });
      refreshResolutions();
    }
  };

  const submitDissent = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!selectedResolutionKey) return;
    const res = await action.run(
      () =>
        post<{ resolution: ResolutionPath }>(`/api/v1/resolutions/${encodeURIComponent(selectedResolutionKey)}/dissent`, {
          statement: dissentForm.statement,
          role: dissentForm.role.trim().length > 0 ? dissentForm.role : null,
          answersIndex: dissentForm.answersIndex.trim().length > 0 ? Number(dissentForm.answersIndex) - 1 : null,
        }),
      t("resolution.dissented"),
    );
    if (res) {
      setDissentForm({ statement: "", role: "", answersIndex: "" });
      refreshResolutions();
    }
  };

  const submitAmend = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!selectedResolutionKey) return;
    const res = await action.run(
      () =>
        post<{ resolution: ResolutionPath }>(`/api/v1/resolutions/${encodeURIComponent(selectedResolutionKey)}/amend`, {
          title: amendForm.title,
          decisionStatement: amendForm.decisionStatement,
          rationale: amendForm.rationale,
          expectedOutcome: amendForm.expectedOutcome.trim().length > 0 ? amendForm.expectedOutcome : null,
          note: amendForm.note,
        }),
      t("resolution.amended"),
    );
    if (res) {
      setAmendForm({ ...amendForm, note: "" });
      refreshResolutions();
    }
  };

  const submitClose = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!selectedResolutionKey) return;
    const res = await action.run(
      () =>
        post<{ resolution: ResolutionPath }>(`/api/v1/resolutions/${encodeURIComponent(selectedResolutionKey)}/close`, {
          outcome: closeForm.outcome,
          rationale: closeForm.rationale,
        }),
      t("resolution.closed"),
    );
    if (res) {
      setCloseForm({ outcome: "closed", rationale: "" });
      refreshResolutions();
    }
  };

  const submitWithdraw = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!selectedResolutionKey) return;
    const res = await action.run(
      () =>
        post<{ resolution: ResolutionPath }>(`/api/v1/resolutions/${encodeURIComponent(selectedResolutionKey)}/withdraw`, {
          rationale: withdrawForm.rationale,
        }),
      t("resolution.withdrawn"),
    );
    if (res) {
      setWithdrawForm({ rationale: "" });
      refreshResolutions();
    }
  };

  const parseEvalJson = (weightsText: string, candidatesText: string): { weights: unknown; candidates: unknown } | null => {
    try {
      return { weights: JSON.parse(weightsText) as unknown, candidates: JSON.parse(candidatesText) as unknown };
    } catch {
      return null;
    }
  };

  const submitCreateEvaluation = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setEvalFormError(null);
    const parsed = parseEvalJson(evalForm.weights, evalForm.candidates);
    if (!parsed) {
      setEvalFormError(t("graph.invalidJson"));
      return;
    }
    const res = await action.run(
      () =>
        post<{ evaluation: AodaEvaluation }>("/api/v1/aoda/evaluations", {
          evaluationKey: evalForm.evaluationKey,
          title: evalForm.title,
          rationale: evalForm.rationale,
          contradictionNodeKey: evalForm.contradictionNodeKey.trim().length > 0 ? evalForm.contradictionNodeKey : null,
          resolutionKey: evalForm.resolutionKey.trim().length > 0 ? evalForm.resolutionKey : null,
          weights: parsed.weights,
          candidates: parsed.candidates,
        }),
      t("aoda.recorded"),
    );
    if (res) {
      setShowEvalForm(false);
      selectEvaluation(res.evaluation);
      refreshEvaluations();
    }
  };

  const submitAmendEvaluation = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!selectedEvaluationKey) return;
    setEvalFormError(null);
    const parsed = parseEvalJson(amendEvalForm.weights, amendEvalForm.candidates);
    if (!parsed) {
      setEvalFormError(t("graph.invalidJson"));
      return;
    }
    const res = await action.run(
      () =>
        post<{ evaluation: AodaEvaluation }>(`/api/v1/aoda/evaluations/${encodeURIComponent(selectedEvaluationKey)}/amend`, {
          title: amendEvalForm.title,
          rationale: amendEvalForm.rationale,
          weights: parsed.weights,
          candidates: parsed.candidates,
          note: amendEvalForm.note,
        }),
      t("aoda.amended"),
    );
    if (res) {
      setAmendEvalForm({ ...amendEvalForm, note: "" });
      refreshEvaluations();
    }
  };

  const submitWithdrawEvaluation = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!selectedEvaluationKey) return;
    const res = await action.run(
      () =>
        post<{ evaluation: AodaEvaluation }>(`/api/v1/aoda/evaluations/${encodeURIComponent(selectedEvaluationKey)}/withdraw`, {
          rationale: withdrawEvalForm.rationale,
        }),
      t("aoda.withdrawn"),
    );
    if (res) {
      setWithdrawEvalForm({ rationale: "" });
      refreshEvaluations();
    }
  };

  const submitCreateOrder = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setOrderFormError(null);
    let payload: unknown;
    try {
      payload = JSON.parse(orderForm.payload) as unknown;
    } catch {
      setOrderFormError(t("graph.invalidJson"));
      return;
    }
    const res = await action.run(
      () =>
        post<{ order: ExecutionOrder }>("/api/v1/executions/orders", {
          orderKey: orderForm.orderKey,
          idempotencyKey: orderForm.idempotencyKey,
          resolutionKey: orderForm.resolutionKey,
          evaluationKey: orderForm.evaluationKey.trim().length > 0 ? orderForm.evaluationKey : null,
          actionKind: orderForm.actionKind,
          targetKey: orderForm.targetKey,
          payload,
        }),
      t("exec.requested"),
    );
    if (res) {
      setShowOrderForm(false);
      selectOrder(res.order);
      refreshOrders();
    }
  };

  const submitAuthorizeOrder = async (): Promise<void> => {
    if (!selectedOrderKey) return;
    const res = await action.run(
      () => post<{ order: ExecutionOrder }>(`/api/v1/executions/orders/${encodeURIComponent(selectedOrderKey)}/authorize`, {}),
      t("exec.authorized"),
    );
    if (res) refreshOrders();
  };

  const submitDispatchOrder = async (): Promise<void> => {
    if (!selectedOrderKey) return;
    const res = await action.run(
      () =>
        post<{ order: ExecutionOrder; receipt: ExecutionOrder["receipt"]; idempotentReplay: boolean }>(
          `/api/v1/executions/orders/${encodeURIComponent(selectedOrderKey)}/dispatch`,
          {},
        ),
      t("exec.dispatched"),
    );
    if (res) {
      setLastReplay(res.idempotentReplay);
      refreshOrders();
      refresh();
    }
  };

  const submitAmendOrder = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!selectedOrderKey) return;
    setOrderFormError(null);
    let payload: unknown;
    try {
      payload = JSON.parse(amendOrderForm.payload) as unknown;
    } catch {
      setOrderFormError(t("graph.invalidJson"));
      return;
    }
    const res = await action.run(
      () =>
        post<{ order: ExecutionOrder }>(`/api/v1/executions/orders/${encodeURIComponent(selectedOrderKey)}/amend`, {
          actionKind: amendOrderForm.actionKind,
          targetKey: amendOrderForm.targetKey,
          payload,
          note: amendOrderForm.note,
        }),
      t("exec.amended"),
    );
    if (res) {
      setAmendOrderForm({ ...amendOrderForm, note: "" });
      refreshOrders();
    }
  };

  const submitWithdrawOrder = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!selectedOrderKey) return;
    const res = await action.run(
      () =>
        post<{ order: ExecutionOrder }>(`/api/v1/executions/orders/${encodeURIComponent(selectedOrderKey)}/withdraw`, {
          rationale: withdrawOrderForm.rationale,
        }),
      t("exec.withdrawn"),
    );
    if (res) {
      setWithdrawOrderForm({ rationale: "" });
      refreshOrders();
    }
  };

  const runReconcile = async (): Promise<void> => {
    if (!selectedOrderKey) return;
    const res = await action.run(
      () => get<{ reconciliation: ExecutionReconciliation }>(`/api/v1/executions/orders/${encodeURIComponent(selectedOrderKey)}/reconcile`),
      t("exec.reconciled"),
    );
    if (res) setReconciliation(res.reconciliation);
  };

  const selected = detail.data?.node ?? null;
  const selectedResolution = resolutionDetail.data?.resolution ?? null;
  const selectedEvaluation = evaluationDetail.data?.evaluation ?? null;
  const selectedOrder = orderDetail.data?.order ?? null;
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

              {canWriteResolutions && selected.kind === "contradiction" ? (
                <>
                  <div className="actions">
                    <button
                      type="button"
                      onClick={() => {
                        setOpenForm({ ...openForm, resolutionKey: `resolution:${selected.nodeKey}`.slice(0, 200) });
                        setShowOpenForm(!showOpenForm);
                      }}
                    >
                      {t("resolution.openFor")}
                    </button>
                  </div>
                  {showOpenForm ? (
                    <form className="form-grid" onSubmit={submitOpenResolution}>
                      <Field label={t("resolution.key")} id="r-open-key">
                        <input id="r-open-key" value={openForm.resolutionKey} onChange={(e) => setOpenForm({ ...openForm, resolutionKey: e.target.value })} required maxLength={200} />
                      </Field>
                      <Field label={t("graph.title")} id="r-open-title">
                        <input id="r-open-title" value={openForm.title} onChange={(e) => setOpenForm({ ...openForm, title: e.target.value })} required maxLength={300} />
                      </Field>
                      <Field label={t("resolution.decision")} id="r-open-decision">
                        <textarea id="r-open-decision" value={openForm.decisionStatement} onChange={(e) => setOpenForm({ ...openForm, decisionStatement: e.target.value })} required maxLength={5000} />
                      </Field>
                      <Field label={t("graph.rationale")} id="r-open-rationale">
                        <textarea id="r-open-rationale" value={openForm.rationale} onChange={(e) => setOpenForm({ ...openForm, rationale: e.target.value })} required maxLength={5000} />
                      </Field>
                      <Field label={t("resolution.authority")} id="r-open-authority">
                        <input id="r-open-authority" value={openForm.authority} onChange={(e) => setOpenForm({ ...openForm, authority: e.target.value })} required maxLength={500} />
                      </Field>
                      <Field label={t("resolution.expectedOutcome")} id="r-open-expected">
                        <textarea id="r-open-expected" value={openForm.expectedOutcome} onChange={(e) => setOpenForm({ ...openForm, expectedOutcome: e.target.value })} maxLength={5000} />
                      </Field>
                      <Field label={t("resolution.proofKeys")} id="r-open-proof" hint={t("resolution.proofHelp")}>
                        <textarea id="r-open-proof" value={openForm.proofKeys} onChange={(e) => setOpenForm({ ...openForm, proofKeys: e.target.value })} required />
                      </Field>
                      <div className="actions">
                        <button type="submit" className="primary" disabled={action.busy}>
                          {t("resolution.openButton")}
                        </button>
                        <button type="button" onClick={() => setShowOpenForm(false)}>
                          {t("common.cancel")}
                        </button>
                      </div>
                    </form>
                  ) : null}
                </>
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

      <div className="section-head">
        <h2>{t("resolution.heading")}</h2>
      </div>
      <p className="muted">{t("resolution.intro")}</p>
      {resolutionsList.error ? <LoadError error={resolutionsList.error} onRetry={resolutionsList.reload} /> : null}
      {!resolutionsList.data && !resolutionsList.error ? <p className="muted">{t("common.loading")}</p> : null}
      {resolutionsList.data && resolutionsList.data.resolutions.length === 0 ? <Empty>{t("resolution.none")}</Empty> : null}
      {resolutionsList.data
        ? resolutionsList.data.resolutions.map((r) => (
            <article className="panel" key={r.id}>
              <h3>
                {r.title}{" "}
                <span className="row-meta">
                  {r.resolutionKey} · {t(`resolution.state.${r.state}`)} · {t("graph.version", { n: String(r.version) })}
                </span>
              </h3>
              <p>{r.decisionStatement}</p>
              <button type="button" className="link" onClick={() => selectResolution(r)}>
                {t("resolution.select")}
              </button>
            </article>
          ))
        : null}

      {selectedResolutionKey ? (
        <article className="panel">
          <h2>{selectedResolution ? selectedResolution.title : selectedResolutionKey}</h2>
          {resolutionDetail.error ? <LoadError error={resolutionDetail.error} onRetry={resolutionDetail.reload} /> : null}
          {!resolutionDetail.data && !resolutionDetail.error ? <p className="muted">{t("common.loading")}</p> : null}
          {selectedResolution ? (
            <>
              <p className="row-meta">
                {selectedResolution.resolutionKey} · {t(`resolution.state.${selectedResolution.state}`)} · {t("graph.version", { n: String(selectedResolution.version) })} ·{" "}
                {selectedResolution.createdAt}
              </p>
              <p>{selectedResolution.decisionStatement}</p>
              <ul className="rows">
                <li>
                  <span className="row-meta">{t("graph.rationale")}</span> {selectedResolution.rationale}
                </li>
                <li>
                  <span className="row-meta">{t("resolution.authority")}</span> {selectedResolution.authority}
                </li>
                {selectedResolution.matterId ? (
                  <li>
                    <span className="row-meta">{t("resolution.matter")}</span> {selectedResolution.matterId}
                  </li>
                ) : null}
                {selectedResolution.contradictionNodeKey ? (
                  <li>
                    <span className="row-meta">{t("resolution.linkedFinding")}</span>{" "}
                    <button type="button" className="link" onClick={() => setSelectedKey(selectedResolution.contradictionNodeKey)}>
                      {selectedResolution.contradictionNodeKey}
                    </button>{" "}
                    <span className="row-meta">{t("resolution.boundAt", { n: String(selectedResolution.contradictionVersion ?? "") })}</span>
                  </li>
                ) : null}
                <li>
                  <span className="row-meta">{t("resolution.proof")}</span> {selectedResolution.proofNodeKeys.join(", ")}
                </li>
                {selectedResolution.expectedOutcome ? (
                  <li>
                    <span className="row-meta">{t("resolution.expectedOutcome")}</span> {selectedResolution.expectedOutcome}
                  </li>
                ) : null}
              </ul>
              {selectedResolution.operation.kind === "closed" && selectedResolution.operation.findingDisposition === "disposed" ? (
                <p className="muted small">{t("resolution.findingDisposed")}</p>
              ) : null}
              {selectedResolution.operation.kind === "closed" && selectedResolution.operation.findingDisposition === "already_disposed" ? (
                <p className="muted small">{t("resolution.findingAlreadyDisposed")}</p>
              ) : null}

              <h3>{t("resolution.approvals")}</h3>
              {selectedResolution.approvals.length === 0 ? <Empty>{t("resolution.noApprovals")}</Empty> : null}
              <ul className="rows">
                {selectedResolution.approvals.map((a, i) => (
                  <li key={i}>
                    {a.role} <span className="row-meta">{a.recordedBy} · {a.recordedAt}</span>
                  </li>
                ))}
              </ul>

              <h3>{t("resolution.dissents")}</h3>
              {selectedResolution.dissents.length === 0 ? <Empty>{t("resolution.noDissents")}</Empty> : null}
              <ul className="rows">
                {selectedResolution.dissents.map((d, i) => (
                  <li key={i}>
                    {d.statement}{" "}
                    <span className="row-meta">
                      #{i + 1}
                      {d.role ? ` · ${d.role}` : ""} · {d.recordedBy} · {d.recordedAt}
                      {d.answersIndex !== null ? ` · ${t("resolution.answers", { n: String(d.answersIndex + 1) })}` : ""}
                    </span>
                  </li>
                ))}
              </ul>

              {canWriteResolutions && selectedResolution.state === "open" ? (
                <>
                  <form className="form-grid" onSubmit={submitApproval}>
                    <h3>{t("resolution.approve")}</h3>
                    <Field label={t("resolution.role")} id="r-approval-role">
                      <input id="r-approval-role" value={approvalForm.role} onChange={(e) => setApprovalForm({ role: e.target.value })} required maxLength={200} />
                    </Field>
                    <div className="actions">
                      <button type="submit" className="primary" disabled={action.busy}>
                        {t("resolution.approveButton")}
                      </button>
                    </div>
                  </form>

                  <form className="form-grid" onSubmit={submitDissent}>
                    <h3>{t("resolution.dissent")}</h3>
                    <Field label={t("resolution.statement")} id="r-dissent-statement">
                      <textarea id="r-dissent-statement" value={dissentForm.statement} onChange={(e) => setDissentForm({ ...dissentForm, statement: e.target.value })} required maxLength={5000} />
                    </Field>
                    <Field label={t("resolution.role")} id="r-dissent-role">
                      <input id="r-dissent-role" value={dissentForm.role} onChange={(e) => setDissentForm({ ...dissentForm, role: e.target.value })} maxLength={200} />
                    </Field>
                    <Field label={t("resolution.answersIndex")} id="r-dissent-answers">
                      <input id="r-dissent-answers" value={dissentForm.answersIndex} onChange={(e) => setDissentForm({ ...dissentForm, answersIndex: e.target.value })} inputMode="numeric" />
                    </Field>
                    <div className="actions">
                      <button type="submit" className="primary" disabled={action.busy}>
                        {t("resolution.dissentButton")}
                      </button>
                    </div>
                  </form>

                  <form className="form-grid" onSubmit={submitAmend}>
                    <h3>{t("resolution.amend")}</h3>
                    <Field label={t("graph.title")} id="r-amend-title">
                      <input id="r-amend-title" value={amendForm.title} onChange={(e) => setAmendForm({ ...amendForm, title: e.target.value })} required maxLength={300} />
                    </Field>
                    <Field label={t("resolution.decision")} id="r-amend-decision">
                      <textarea id="r-amend-decision" value={amendForm.decisionStatement} onChange={(e) => setAmendForm({ ...amendForm, decisionStatement: e.target.value })} required maxLength={5000} />
                    </Field>
                    <Field label={t("graph.rationale")} id="r-amend-rationale">
                      <textarea id="r-amend-rationale" value={amendForm.rationale} onChange={(e) => setAmendForm({ ...amendForm, rationale: e.target.value })} required maxLength={5000} />
                    </Field>
                    <Field label={t("resolution.expectedOutcome")} id="r-amend-expected">
                      <textarea id="r-amend-expected" value={amendForm.expectedOutcome} onChange={(e) => setAmendForm({ ...amendForm, expectedOutcome: e.target.value })} maxLength={5000} />
                    </Field>
                    <Field label={t("resolution.note")} id="r-amend-note">
                      <textarea id="r-amend-note" value={amendForm.note} onChange={(e) => setAmendForm({ ...amendForm, note: e.target.value })} required maxLength={5000} />
                    </Field>
                    <div className="actions">
                      <button type="submit" className="primary" disabled={action.busy}>
                        {t("resolution.amendButton")}
                      </button>
                    </div>
                  </form>

                  <form className="form-grid" onSubmit={submitClose}>
                    <h3>{t("resolution.close")}</h3>
                    <Field label={t("resolution.outcome")} id="r-close-outcome">
                      <select id="r-close-outcome" value={closeForm.outcome} onChange={(e) => setCloseForm({ ...closeForm, outcome: e.target.value })}>
                        {CLOSE_OUTCOMES.map((o) => (
                          <option key={o} value={o}>
                            {t(`resolution.state.${o}`)}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label={t("graph.rationale")} id="r-close-rationale">
                      <textarea id="r-close-rationale" value={closeForm.rationale} onChange={(e) => setCloseForm({ ...closeForm, rationale: e.target.value })} required maxLength={5000} />
                    </Field>
                    <div className="actions">
                      <button type="submit" className="primary" disabled={action.busy}>
                        {t("resolution.closeButton")}
                      </button>
                    </div>
                  </form>

                  <form className="form-grid" onSubmit={submitWithdraw}>
                    <h3>{t("resolution.withdraw")}</h3>
                    <Field label={t("graph.rationale")} id="r-withdraw-rationale">
                      <textarea id="r-withdraw-rationale" value={withdrawForm.rationale} onChange={(e) => setWithdrawForm({ rationale: e.target.value })} required maxLength={5000} />
                    </Field>
                    <div className="actions">
                      <button type="submit" disabled={action.busy}>
                        {t("resolution.withdrawButton")}
                      </button>
                    </div>
                  </form>
                </>
              ) : null}

              <h3>{t("resolution.versions")}</h3>
              {resolutionDetail.data ? (
                <ul className="rows">
                  {resolutionDetail.data.versions.map((v) => (
                    <li key={v.id}>
                      {t("graph.version", { n: String(v.version) })} — {t(`resolution.op.${v.operation.kind}`)}{" "}
                      <span className="row-meta">
                        {v.operation.decidedBy} · {v.createdAt}
                        {v.operation.note ? ` — ${v.operation.note}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          ) : null}
        </article>
      ) : null}

      <div className="section-head">
        <h2>{t("aoda.heading")}</h2>
        {canWriteAoda ? (
          <button type="button" onClick={() => setShowEvalForm(!showEvalForm)}>
            {t("aoda.newEvaluation")}
          </button>
        ) : null}
      </div>
      <p className="muted">{t("aoda.intro")}</p>

      {showEvalForm && canWriteAoda ? (
        <form className="panel form-grid" onSubmit={submitCreateEvaluation}>
          <Field label={t("aoda.key")} id="a-create-key">
            <input id="a-create-key" value={evalForm.evaluationKey} onChange={(e) => setEvalForm({ ...evalForm, evaluationKey: e.target.value })} required maxLength={200} />
          </Field>
          <Field label={t("graph.title")} id="a-create-title">
            <input id="a-create-title" value={evalForm.title} onChange={(e) => setEvalForm({ ...evalForm, title: e.target.value })} required maxLength={300} />
          </Field>
          <Field label={t("graph.rationale")} id="a-create-rationale">
            <textarea id="a-create-rationale" value={evalForm.rationale} onChange={(e) => setEvalForm({ ...evalForm, rationale: e.target.value })} required maxLength={5000} />
          </Field>
          <Field label={t("aoda.findingKey")} id="a-create-finding">
            <input id="a-create-finding" value={evalForm.contradictionNodeKey} onChange={(e) => setEvalForm({ ...evalForm, contradictionNodeKey: e.target.value })} maxLength={200} />
          </Field>
          <Field label={t("aoda.resolutionKey")} id="a-create-resolution">
            <input id="a-create-resolution" value={evalForm.resolutionKey} onChange={(e) => setEvalForm({ ...evalForm, resolutionKey: e.target.value })} maxLength={200} />
          </Field>
          <Field label={t("aoda.weights")} id="a-create-weights" hint={t("aoda.weightsHelp")}>
            <textarea id="a-create-weights" value={evalForm.weights} onChange={(e) => setEvalForm({ ...evalForm, weights: e.target.value })} required />
          </Field>
          <Field label={t("aoda.candidates")} id="a-create-candidates" hint={t("aoda.candidatesHelp")}>
            <textarea id="a-create-candidates" value={evalForm.candidates} onChange={(e) => setEvalForm({ ...evalForm, candidates: e.target.value })} required />
          </Field>
          {evalFormError ? <p className="error">{evalFormError}</p> : null}
          <div className="actions">
            <button type="submit" className="primary" disabled={action.busy}>
              {t("aoda.recordButton")}
            </button>
            <button type="button" onClick={() => setShowEvalForm(false)}>
              {t("common.cancel")}
            </button>
          </div>
        </form>
      ) : null}

      {evaluationsList.error ? <LoadError error={evaluationsList.error} onRetry={evaluationsList.reload} /> : null}
      {!evaluationsList.data && !evaluationsList.error ? <p className="muted">{t("common.loading")}</p> : null}
      {evaluationsList.data && evaluationsList.data.evaluations.length === 0 ? <Empty>{t("aoda.none")}</Empty> : null}
      {evaluationsList.data
        ? evaluationsList.data.evaluations.map((ev) => (
            <article className="panel" key={ev.id}>
              <h3>
                {ev.title}{" "}
                <span className="row-meta">
                  {ev.evaluationKey} · {t(`aoda.outcome.${ev.result.outcome}`)} · {t("graph.version", { n: String(ev.version) })}
                </span>
              </h3>
              <p>{ev.result.explanation}</p>
              <button type="button" className="link" onClick={() => selectEvaluation(ev)}>
                {t("aoda.select")}
              </button>
            </article>
          ))
        : null}

      {selectedEvaluationKey ? (
        <article className="panel">
          <h2>{selectedEvaluation ? selectedEvaluation.title : selectedEvaluationKey}</h2>
          {evaluationDetail.error ? <LoadError error={evaluationDetail.error} onRetry={evaluationDetail.reload} /> : null}
          {!evaluationDetail.data && !evaluationDetail.error ? <p className="muted">{t("common.loading")}</p> : null}
          {selectedEvaluation ? (
            <>
              <p className="row-meta">
                {selectedEvaluation.evaluationKey} · {t(`aoda.state.${selectedEvaluation.state}`)} · {t(`aoda.outcome.${selectedEvaluation.result.outcome}`)} ·{" "}
                {t("graph.version", { n: String(selectedEvaluation.version) })} · {selectedEvaluation.createdAt}
              </p>
              <ul className="rows">
                <li>
                  <span className="row-meta">{t("graph.rationale")}</span> {selectedEvaluation.rationale}
                </li>
                {selectedEvaluation.matterId ? (
                  <li>
                    <span className="row-meta">{t("resolution.matter")}</span> {selectedEvaluation.matterId}
                  </li>
                ) : null}
                {selectedEvaluation.contradictionNodeKey ? (
                  <li>
                    <span className="row-meta">{t("aoda.linkedFinding")}</span>{" "}
                    <button type="button" className="link" onClick={() => setSelectedKey(selectedEvaluation.contradictionNodeKey)}>
                      {selectedEvaluation.contradictionNodeKey}
                    </button>{" "}
                    <span className="row-meta">{t("resolution.boundAt", { n: String(selectedEvaluation.contradictionVersion ?? "") })}</span>
                  </li>
                ) : null}
                {selectedEvaluation.resolutionKey ? (
                  <li>
                    <span className="row-meta">{t("aoda.linkedResolution")}</span>{" "}
                    <button type="button" className="link" onClick={() => selectedEvaluation.resolutionKey && setSelectedResolutionKey(selectedEvaluation.resolutionKey)}>
                      {selectedEvaluation.resolutionKey}
                    </button>{" "}
                    <span className="row-meta">{t("resolution.boundAt", { n: String(selectedEvaluation.resolutionVersion ?? "") })}</span>
                  </li>
                ) : null}
              </ul>
              <p>{selectedEvaluation.result.explanation}</p>
              <ul className="rows">
                {selectedEvaluation.result.candidates.map((c) => (
                  <li key={c.candidateKey}>
                    <span className="row-meta">{c.candidateKey}</span>{" "}
                    {c.status === "scored"
                      ? `${t("aoda.scored")} · ${t("aoda.utility")} ${String(c.utility)} · ${t("aoda.rank")} ${String(c.rank)}${c.paretoOptimal ? ` · ${t("aoda.pareto")}` : ""}`
                      : c.status === "excluded_constraint"
                        ? t("aoda.excludedConstraint")
                        : t("aoda.excludedEvidence")}
                    {c.exclusionReason ? ` — ${c.exclusionReason}` : ""}
                    {c.contributions ? (
                      <>
                        <br />
                        <span className="row-meta">{t("aoda.contributions")}</span>{" "}
                        {Object.entries(c.contributions)
                          .map(([criterion, value]) => `${criterion}: ${value >= 0 ? "+" : ""}${String(value)}`)
                          .join(", ")}
                      </>
                    ) : null}
                  </li>
                ))}
              </ul>
              <p className="muted small">
                {t("aoda.pareto")}: {selectedEvaluation.result.paretoFrontier.length > 0 ? selectedEvaluation.result.paretoFrontier.join(", ") : "—"} · {t("aoda.sensitivity")}:{" "}
                {selectedEvaluation.result.sensitivityStable ? t("aoda.stable") : t("aoda.unstable")}
              </p>

              {canWriteAoda && selectedEvaluation.state === "recorded" ? (
                <>
                  <form className="form-grid" onSubmit={submitAmendEvaluation}>
                    <h3>{t("aoda.amend")}</h3>
                    <Field label={t("graph.title")} id="a-amend-title">
                      <input id="a-amend-title" value={amendEvalForm.title} onChange={(e) => setAmendEvalForm({ ...amendEvalForm, title: e.target.value })} required maxLength={300} />
                    </Field>
                    <Field label={t("graph.rationale")} id="a-amend-rationale">
                      <textarea id="a-amend-rationale" value={amendEvalForm.rationale} onChange={(e) => setAmendEvalForm({ ...amendEvalForm, rationale: e.target.value })} required maxLength={5000} />
                    </Field>
                    <Field label={t("aoda.weights")} id="a-amend-weights" hint={t("aoda.weightsHelp")}>
                      <textarea id="a-amend-weights" value={amendEvalForm.weights} onChange={(e) => setAmendEvalForm({ ...amendEvalForm, weights: e.target.value })} required />
                    </Field>
                    <Field label={t("aoda.candidates")} id="a-amend-candidates" hint={t("aoda.candidatesHelp")}>
                      <textarea id="a-amend-candidates" value={amendEvalForm.candidates} onChange={(e) => setAmendEvalForm({ ...amendEvalForm, candidates: e.target.value })} required />
                    </Field>
                    <Field label={t("resolution.note")} id="a-amend-note">
                      <textarea id="a-amend-note" value={amendEvalForm.note} onChange={(e) => setAmendEvalForm({ ...amendEvalForm, note: e.target.value })} required maxLength={5000} />
                    </Field>
                    {evalFormError ? <p className="error">{evalFormError}</p> : null}
                    <div className="actions">
                      <button type="submit" className="primary" disabled={action.busy}>
                        {t("aoda.amendButton")}
                      </button>
                    </div>
                  </form>

                  <form className="form-grid" onSubmit={submitWithdrawEvaluation}>
                    <h3>{t("aoda.withdraw")}</h3>
                    <Field label={t("graph.rationale")} id="a-withdraw-rationale">
                      <textarea id="a-withdraw-rationale" value={withdrawEvalForm.rationale} onChange={(e) => setWithdrawEvalForm({ rationale: e.target.value })} required maxLength={5000} />
                    </Field>
                    <div className="actions">
                      <button type="submit" disabled={action.busy}>
                        {t("aoda.withdrawButton")}
                      </button>
                    </div>
                  </form>
                </>
              ) : null}

              <h3>{t("resolution.versions")}</h3>
              {evaluationDetail.data ? (
                <ul className="rows">
                  {evaluationDetail.data.versions.map((v) => (
                    <li key={v.id}>
                      {t("graph.version", { n: String(v.version) })} — {t(`aoda.op.${v.operation.kind}`)}{" "}
                      <span className="row-meta">
                        {v.operation.decidedBy} · {v.createdAt}
                        {v.operation.note ? ` — ${v.operation.note}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          ) : null}
        </article>
      ) : null}
      <div className="section-head">
        <h2>{t("exec.heading")}</h2>
        {canWriteExecutions ? (
          <button type="button" onClick={() => setShowOrderForm(!showOrderForm)}>
            {t("exec.newOrder")}
          </button>
        ) : null}
      </div>
      <p className="muted">{t("exec.intro")}</p>

      {showOrderForm && canWriteExecutions ? (
        <form className="panel form-grid" onSubmit={submitCreateOrder}>
          <Field label={t("exec.key")} id="x-create-key">
            <input id="x-create-key" value={orderForm.orderKey} onChange={(e) => setOrderForm({ ...orderForm, orderKey: e.target.value })} required maxLength={200} />
          </Field>
          <Field label={t("exec.idempotencyKey")} id="x-create-idem">
            <input id="x-create-idem" value={orderForm.idempotencyKey} onChange={(e) => setOrderForm({ ...orderForm, idempotencyKey: e.target.value })} required maxLength={200} />
          </Field>
          <Field label={t("exec.resolutionKey")} id="x-create-resolution">
            <input id="x-create-resolution" value={orderForm.resolutionKey} onChange={(e) => setOrderForm({ ...orderForm, resolutionKey: e.target.value })} required maxLength={200} />
          </Field>
          <Field label={t("exec.evaluationKey")} id="x-create-evaluation">
            <input id="x-create-evaluation" value={orderForm.evaluationKey} onChange={(e) => setOrderForm({ ...orderForm, evaluationKey: e.target.value })} maxLength={200} />
          </Field>
          <Field label={t("exec.actionKind")} id="x-create-kind">
            <select id="x-create-kind" value={orderForm.actionKind} onChange={(e) => setOrderForm({ ...orderForm, actionKind: e.target.value })}>
              <option value="apply_node_version">{t("exec.kind.apply_node_version")}</option>
              <option value="record_execution_outcome">{t("exec.kind.record_execution_outcome")}</option>
            </select>
          </Field>
          <Field label={t("exec.targetKey")} id="x-create-target">
            <input id="x-create-target" value={orderForm.targetKey} onChange={(e) => setOrderForm({ ...orderForm, targetKey: e.target.value })} required maxLength={200} />
          </Field>
          <Field
            label={t("exec.payload")}
            id="x-create-payload"
            hint={orderForm.actionKind === "apply_node_version" ? t("exec.payloadHelpApply") : t("exec.payloadHelpOutcome")}
          >
            <textarea id="x-create-payload" value={orderForm.payload} onChange={(e) => setOrderForm({ ...orderForm, payload: e.target.value })} required />
          </Field>
          {orderFormError ? <p className="error">{orderFormError}</p> : null}
          <div className="actions">
            <button type="submit" className="primary" disabled={action.busy}>
              {t("exec.requestButton")}
            </button>
            <button type="button" onClick={() => setShowOrderForm(false)}>
              {t("common.cancel")}
            </button>
          </div>
        </form>
      ) : null}

      {ordersList.error ? <LoadError error={ordersList.error} onRetry={ordersList.reload} /> : null}
      {!ordersList.data && !ordersList.error ? <p className="muted">{t("common.loading")}</p> : null}
      {ordersList.data && ordersList.data.orders.length === 0 ? <Empty>{t("exec.none")}</Empty> : null}
      {ordersList.data
        ? ordersList.data.orders.map((order) => (
            <article className="panel" key={order.id}>
              <h3>
                {order.orderKey}{" "}
                <span className="row-meta">
                  {t(`exec.state.${order.state}`)} · {t(`exec.kind.${order.actionKind}`)} · {t("graph.version", { n: String(order.version) })}
                </span>
              </h3>
              <p className="row-meta">
                {t("exec.target")}: {order.targetKey} · {t("exec.boundResolution")}: {order.resolutionKey}
              </p>
              <button type="button" className="link" onClick={() => selectOrder(order)}>
                {t("exec.select")}
              </button>
            </article>
          ))
        : null}

      {selectedOrderKey ? (
        <article className="panel">
          <h2>{selectedOrderKey}</h2>
          {orderDetail.error ? <LoadError error={orderDetail.error} onRetry={orderDetail.reload} /> : null}
          {!orderDetail.data && !orderDetail.error ? <p className="muted">{t("common.loading")}</p> : null}
          {selectedOrder ? (
            <>
              <p className="row-meta">
                {selectedOrder.orderKey} · {t(`exec.state.${selectedOrder.state}`)} · {t(`exec.kind.${selectedOrder.actionKind}`)} ·{" "}
                {t("graph.version", { n: String(selectedOrder.version) })} · {selectedOrder.createdAt}
              </p>
              <ul className="rows">
                <li>
                  <span className="row-meta">{t("exec.target")}</span> {selectedOrder.targetKey}
                </li>
                <li>
                  <span className="row-meta">{t("exec.intentHash")}</span> {selectedOrder.intentHash}
                </li>
                <li>
                  <span className="row-meta">{t("exec.idempotency")}</span> {selectedOrder.idempotencyKey}
                </li>
                {selectedOrder.matterId ? (
                  <li>
                    <span className="row-meta">{t("resolution.matter")}</span> {selectedOrder.matterId}
                  </li>
                ) : null}
                <li>
                  <span className="row-meta">{t("exec.boundResolution")}</span>{" "}
                  <button type="button" className="link" onClick={() => setSelectedResolutionKey(selectedOrder.resolutionKey)}>
                    {selectedOrder.resolutionKey}
                  </button>{" "}
                  <span className="row-meta">{t("resolution.boundAt", { n: String(selectedOrder.resolutionVersion) })}</span>
                </li>
                {selectedOrder.evaluationKey ? (
                  <li>
                    <span className="row-meta">{t("exec.boundEvaluation")}</span>{" "}
                    <button type="button" className="link" onClick={() => selectedOrder.evaluationKey && setSelectedEvaluationKey(selectedOrder.evaluationKey)}>
                      {selectedOrder.evaluationKey}
                    </button>{" "}
                    <span className="row-meta">{t("resolution.boundAt", { n: String(selectedOrder.evaluationVersion ?? "") })}</span>
                  </li>
                ) : null}
                <li>
                  <span className="row-meta">{t("exec.payload")}</span>
                  <pre className="small">{JSON.stringify(selectedOrder.payload, null, 2)}</pre>
                </li>
              </ul>

              <h3>{t("exec.authorization")}</h3>
              {selectedOrder.authorization ? (
                <p>
                  {t("exec.authorizedBy", {
                    by: selectedOrder.authorization.recordedBy,
                    role: selectedOrder.authorization.role,
                    at: selectedOrder.authorization.recordedAt,
                    n: String(selectedOrder.authorization.version),
                  })}
                </p>
              ) : (
                <p className="muted">{t("exec.notAuthorized")}</p>
              )}

              {selectedOrder.receipt ? (
                <>
                  <h3>{t("exec.receipt")}</h3>
                  <p>{t(`exec.confirmation.${selectedOrder.receipt.confirmation}`)}</p>
                  {lastReplay ? <p className="muted">{t("exec.replayed")}</p> : null}
                  <ul className="rows">
                    {selectedOrder.receipt.nodes.map((node) => (
                      <li key={node.nodeKey}>
                        <button type="button" className="link" onClick={() => setSelectedKey(node.nodeKey)}>
                          {node.nodeKey}
                        </button>{" "}
                        <span className="row-meta">
                          {t("graph.version", { n: String(node.version) })} · {node.recordHash}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <div className="actions">
                    <button type="button" onClick={() => void runReconcile()} disabled={action.busy}>
                      {t("exec.reconcile")}
                    </button>
                  </div>
                  {reconciliation ? (
                    <p className={reconciliation.consistent ? "" : "error"}>
                      {reconciliation.consistent ? t("exec.consistent") : t("exec.diverged")}
                      {" — "}
                      {reconciliation.items.map((item) => `${item.nodeKey}: ${t(`exec.reconcileStatus.${item.status}`)}`).join("; ")}
                    </p>
                  ) : null}
                </>
              ) : null}

              {selectedOrder.refusal ? (
                <>
                  <h3>{t("exec.refusal")}</h3>
                  <p className="error">
                    {selectedOrder.refusal.reasonCodes.join(", ")}{" "}
                    <span className="row-meta">
                      {selectedOrder.refusal.decidedBy} · {selectedOrder.refusal.decidedAt}
                    </span>
                  </p>
                </>
              ) : null}

              {selectedOrder.failure ? (
                <>
                  <h3>{t("exec.failure")}</h3>
                  <p className="error">
                    {selectedOrder.failure.errorCode}{" "}
                    <span className="row-meta">
                      {selectedOrder.failure.decidedBy} · {selectedOrder.failure.decidedAt}
                    </span>
                  </p>
                </>
              ) : null}

              {canWriteExecutions && selectedOrder.state === "requested" ? (
                <div className="actions">
                  <button type="button" className="primary" onClick={() => void submitAuthorizeOrder()} disabled={action.busy}>
                    {t("exec.authorize")}
                  </button>
                </div>
              ) : null}

              {canWriteExecutions && selectedOrder.state === "authorized" ? (
                <div className="actions">
                  <button type="button" className="primary" onClick={() => void submitDispatchOrder()} disabled={action.busy}>
                    {t("exec.dispatch")}
                  </button>
                </div>
              ) : null}

              {canWriteExecutions && (selectedOrder.state === "requested" || selectedOrder.state === "authorized") ? (
                <>
                  <form className="form-grid" onSubmit={submitAmendOrder}>
                    <h3>{t("exec.amend")}</h3>
                    <p className="muted small">{t("exec.amendHelp")}</p>
                    <Field label={t("exec.actionKind")} id="x-amend-kind">
                      <select id="x-amend-kind" value={amendOrderForm.actionKind} onChange={(e) => setAmendOrderForm({ ...amendOrderForm, actionKind: e.target.value })}>
                        <option value="apply_node_version">{t("exec.kind.apply_node_version")}</option>
                        <option value="record_execution_outcome">{t("exec.kind.record_execution_outcome")}</option>
                      </select>
                    </Field>
                    <Field label={t("exec.targetKey")} id="x-amend-target">
                      <input id="x-amend-target" value={amendOrderForm.targetKey} onChange={(e) => setAmendOrderForm({ ...amendOrderForm, targetKey: e.target.value })} required maxLength={200} />
                    </Field>
                    <Field label={t("exec.payload")} id="x-amend-payload">
                      <textarea id="x-amend-payload" value={amendOrderForm.payload} onChange={(e) => setAmendOrderForm({ ...amendOrderForm, payload: e.target.value })} required />
                    </Field>
                    <Field label={t("resolution.note")} id="x-amend-note">
                      <textarea id="x-amend-note" value={amendOrderForm.note} onChange={(e) => setAmendOrderForm({ ...amendOrderForm, note: e.target.value })} required maxLength={5000} />
                    </Field>
                    {orderFormError ? <p className="error">{orderFormError}</p> : null}
                    <div className="actions">
                      <button type="submit" className="primary" disabled={action.busy}>
                        {t("exec.amendButton")}
                      </button>
                    </div>
                  </form>

                  <form className="form-grid" onSubmit={submitWithdrawOrder}>
                    <h3>{t("exec.withdraw")}</h3>
                    <Field label={t("graph.rationale")} id="x-withdraw-rationale">
                      <textarea id="x-withdraw-rationale" value={withdrawOrderForm.rationale} onChange={(e) => setWithdrawOrderForm({ rationale: e.target.value })} required maxLength={5000} />
                    </Field>
                    <div className="actions">
                      <button type="submit" disabled={action.busy}>
                        {t("exec.withdrawButton")}
                      </button>
                    </div>
                  </form>
                </>
              ) : null}

              <h3>{t("resolution.versions")}</h3>
              {orderDetail.data ? (
                <ul className="rows">
                  {orderDetail.data.versions.map((v) => (
                    <li key={v.id}>
                      {t("graph.version", { n: String(v.version) })} — {t(`exec.op.${v.operation.kind}`)} · {t(`exec.state.${v.state}`)}{" "}
                      <span className="row-meta">
                        {v.operation.decidedBy} · {v.createdAt}
                        {v.operation.note ? ` — ${v.operation.note}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          ) : null}
        </article>
      ) : null}
    </main>
  );
}
