import { useState } from "react";
import { get, post } from "../api";
import { useLang } from "../i18n";
import { Empty, Hash, LoadError, Notice, useAction, useLoad } from "../ui";
import type {
  AnchorVerification,
  AnchorsResponse,
  GraphEdge,
  GraphModelViewResponse,
  GraphNode,
  GraphNodeResponse,
  GraphResponse,
  ImpactReview,
  ImpactSimulation,
  ImpactSimulationResponse,
  User,
} from "../types";

// Clause Integrity Graph page (RFC-014) with Source Lineage Anchors
// (RFC-052). One map for cases, clauses, people, rules and proof: every
// relationship shown here cites the Proof Packets behind it, changes are
// new versions rather than edits, and the model view shows exactly what a
// model would see — private fields redacted, with a receipt. The anchors
// panel walks any extracted statement back to the exact source words it
// rests on. The graph authorises nothing; it records and shows.
export function GraphPage({ user }: { user: User }): React.JSX.Element {
  const { t } = useLang();
  const canManage = user.permissions.includes("graph.manage");
  const graph = useLoad(() => get<GraphResponse>("/api/graph"), []);
  const [selected, setSelected] = useState<GraphNodeResponse | null>(null);
  const [modelView, setModelView] = useState<GraphModelViewResponse | null>(null);
  const action = useAction();

  // Node form
  const [nodeId, setNodeId] = useState("");
  const [nodeType, setNodeType] = useState("clause");
  const [lineageParent, setLineageParent] = useState("");
  const [sensitivity, setSensitivity] = useState("internal");
  const [fieldsText, setFieldsText] = useState("{}");
  // Edge form
  const [fromId, setFromId] = useState("");
  const [toId, setToId] = useState("");
  const [edgeType, setEdgeType] = useState("clause_refines_clause");
  const [evidenceText, setEvidenceText] = useState("");
  const [confidenceText, setConfidenceText] = useState("");
  const [inferred, setInferred] = useState(false);
  // Anchors panel
  const [matterId, setMatterId] = useState("");
  const [anchors, setAnchors] = useState<AnchorsResponse | null>(null);
  const [verifications, setVerifications] = useState<Record<string, AnchorVerification[]>>({});
  const [sourceId, setSourceId] = useState("");
  const [sourceHash, setSourceHash] = useState("");
  const [charStart, setCharStart] = useState("");
  const [charEnd, setCharEnd] = useState("");
  const [extractedText, setExtractedText] = useState("");
  const [method, setMethod] = useState("human");
  const [modelRunId, setModelRunId] = useState("");
  const [packetId, setPacketId] = useState("");
  // Citation form
  const [subjectKind, setSubjectKind] = useState("fact");
  const [subjectId, setSubjectId] = useState("");
  const [basis, setBasis] = useState("extracted");
  const [assertedBasis, setAssertedBasis] = useState("");
  const [citationAnchorIds, setCitationAnchorIds] = useState("");
  // Supersession form
  const [supSourceId, setSupSourceId] = useState("");
  const [supFrom, setSupFrom] = useState("");
  const [supTo, setSupTo] = useState("");
  const [supRationale, setSupRationale] = useState("");
  // Clause impact (RFC-055)
  const [impactClause, setImpactClause] = useState("");
  const [impactChange, setImpactChange] = useState("");
  const [simulation, setSimulation] = useState<ImpactSimulation | null>(null);
  const [impactReviews, setImpactReviews] = useState<ImpactReview[]>([]);
  const [reviewNote, setReviewNote] = useState("");
  const [commitNodeId, setCommitNodeId] = useState("");

  if (graph.error) return <LoadError error={graph.error} onRetry={graph.reload} />;
  if (!graph.data) return <p className="muted">{t("graph.loading")}</p>;
  const data = graph.data;

  const openNode = async (id: string): Promise<void> => {
    const res = await action.run(() => get<GraphNodeResponse>(`/api/graph/nodes/${encodeURIComponent(id)}`));
    if (res) {
      setSelected(res);
      setModelView(null);
    }
  };
  const showModelView = async (id: string): Promise<void> => {
    const res = await action.run(() => post<GraphModelViewResponse>(`/api/graph/nodes/${encodeURIComponent(id)}/model-view`, { purpose: "console preview" }));
    if (res) setModelView(res);
  };
  const createNode = async (): Promise<void> => {
    let fields: Record<string, unknown>;
    try {
      fields = JSON.parse(fieldsText) as Record<string, unknown>;
    } catch {
      action.setNotice({ kind: "error", text: t("graph.fieldsInvalid") });
      return;
    }
    const res = await action.run(
      () =>
        post<{ node: GraphNode }>("/api/graph/nodes", {
          nodeId,
          nodeType,
          lineageParent: lineageParent.trim() ? lineageParent.trim() : null,
          sensitivity,
          fields,
        }),
      () => t("graph.nodeCreated"),
    );
    if (res) {
      setNodeId("");
      setLineageParent("");
      graph.reload();
    }
  };
  const createEdge = async (): Promise<void> => {
    const evidence = evidenceText.split(",").map((s) => s.trim()).filter(Boolean);
    const res = await action.run(
      () =>
        post<{ edge: GraphEdge }>("/api/graph/edges", {
          fromId,
          toId,
          edgeType,
          evidence,
          confidence: confidenceText.trim() ? Number(confidenceText) : null,
          inferred,
        }),
      () => t("graph.edgeCreated"),
    );
    if (res) graph.reload();
  };
  const loadAnchors = async (): Promise<void> => {
    if (!matterId.trim()) return;
    const res = await action.run(() => get<AnchorsResponse>(`/api/matters/${encodeURIComponent(matterId.trim())}/anchors`));
    if (res) setAnchors(res);
  };
  const createAnchor = async (): Promise<void> => {
    const res = await action.run(
      () =>
        post(`/api/matters/${encodeURIComponent(matterId.trim())}/anchors`, {
          sourceId,
          sourceContentHash: sourceHash.trim(),
          location: { charStart: Number(charStart), charEnd: Number(charEnd) },
          extractedText,
          extractionMethod: method,
          extractedByActorId: method === "model" ? null : user.id,
          modelRunId: modelRunId.trim() ? modelRunId.trim() : null,
          packetId,
        }),
      () => t("graph.anchorCreated"),
    );
    if (res) await loadAnchors();
  };
  const loadAnchorDetail = async (anchorId: string): Promise<void> => {
    const res = await action.run(() =>
      get<{ anchor: unknown; verifications: AnchorVerification[] }>(`/api/matters/${encodeURIComponent(matterId.trim())}/anchors/${encodeURIComponent(anchorId)}`),
    );
    if (res) setVerifications((prev) => ({ ...prev, [anchorId]: res.verifications }));
  };
  const verifyAnchorRow = async (anchorId: string): Promise<void> => {
    const res = await action.run(() =>
      post<{ verification: AnchorVerification }>(`/api/matters/${encodeURIComponent(matterId.trim())}/anchors/${encodeURIComponent(anchorId)}/verify`, {}),
    );
    if (res) await loadAnchorDetail(anchorId);
  };
  const createCitation = async (): Promise<void> => {
    const res = await action.run(
      () =>
        post(`/api/matters/${encodeURIComponent(matterId.trim())}/citations`, {
          subjectKind,
          subjectId,
          basis,
          assertedBasis: basis === "asserted" ? assertedBasis : null,
          anchorIds: basis === "extracted" ? citationAnchorIds.split(",").map((s) => s.trim()).filter(Boolean) : [],
        }),
      () => t("graph.citationCreated"),
    );
    if (res) await loadAnchors();
  };
  const runSimulation = async (): Promise<void> => {
    const res = await action.run(() =>
      post<{ simulation: ImpactSimulation; created: boolean }>("/api/graph/clause-impact/simulations", {
        clauseNodeId: impactClause,
        proposedChange: impactChange,
      }),
    );
    if (res) {
      setSimulation(res.simulation);
      const detail = await action.run(() => get<ImpactSimulationResponse>(`/api/graph/clause-impact/simulations/${encodeURIComponent(res.simulation.id)}`));
      if (detail) setImpactReviews(detail.reviews);
    }
  };
  const recordReview = async (): Promise<void> => {
    if (!simulation) return;
    const res = await action.run(
      () => post<{ review: ImpactReview }>(`/api/graph/clause-impact/simulations/${encodeURIComponent(simulation.id)}/reviews`, { reviewerNote: reviewNote }),
      () => t("graph.reviewRecorded"),
    );
    if (res) {
      setImpactReviews((prev) => [...prev, res.review]);
      setReviewNote("");
    }
  };
  const commitSimulation = async (): Promise<void> => {
    if (!simulation) return;
    const res = await action.run(
      () => post<{ simulation: ImpactSimulation; node: GraphNode }>(`/api/graph/clause-impact/simulations/${encodeURIComponent(simulation.id)}/commit`, { nodeId: commitNodeId }),
      () => t("graph.committed"),
    );
    if (res) {
      setSimulation(res.simulation);
      graph.reload();
    }
  };
  const createSupersession = async (): Promise<void> => {
    const res = await action.run(
      () =>
        post(`/api/matters/${encodeURIComponent(matterId.trim())}/source-supersessions`, {
          sourceId: supSourceId,
          fromHash: supFrom.trim(),
          toHash: supTo.trim(),
          rationale: supRationale,
        }),
      () => t("graph.supersessionCreated"),
    );
    if (res) await loadAnchors();
  };

  return (
    <section>
      <h1>{t("graph.title")}</h1>
      <p className="lede">{t("graph.intro")}</p>
      <p className="notice notice-info">{t("graph.notice")}</p>
      <Notice notice={action.notice} onClose={() => action.setNotice(null)} />
      <p className="muted">
        {t("graph.version", { version: String(data.graphVersion) })} · {t("graph.counts", { nodes: String(data.nodes.length), edges: String(data.edges.length) })}
      </p>

      <h2>{t("graph.nodesTitle")}</h2>
      {data.nodes.length === 0 ? (
        <Empty>{t("graph.noNodes")}</Empty>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>{t("graph.colNode")}</th>
              <th>{t("graph.colType")}</th>
              <th>{t("graph.colVersion")}</th>
              <th>{t("graph.colSensitivity")}</th>
              <th>{t("graph.colParent")}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {data.nodes.map((n) => (
              <tr key={n.nodeId}>
                <td>{n.nodeId}</td>
                <td>{n.nodeType}</td>
                <td>{n.versionId}</td>
                <td>{n.sensitivity}</td>
                <td>{n.lineageParent ?? "—"}</td>
                <td>
                  <button type="button" className="link" onClick={() => void openNode(n.nodeId)}>
                    {t("graph.open")}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {canManage ? (
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            void createNode();
          }}
        >
          <h3>{t("graph.newNode")}</h3>
          <label>
            {t("graph.nodeId")} <input value={nodeId} onChange={(e) => setNodeId(e.target.value)} required />
          </label>
          <label>
            {t("graph.nodeType")}{" "}
            <select value={nodeType} onChange={(e) => setNodeType(e.target.value)}>
              {data.nodeTypes.map((nt) => (
                <option key={nt} value={nt}>
                  {nt}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("graph.lineageParent")} <input value={lineageParent} onChange={(e) => setLineageParent(e.target.value)} placeholder={t("graph.lineageParentHint")} />
          </label>
          <label>
            {t("graph.sensitivity")}{" "}
            <select value={sensitivity} onChange={(e) => setSensitivity(e.target.value)}>
              {data.sensitivityLevels.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("graph.fields")} <textarea value={fieldsText} onChange={(e) => setFieldsText(e.target.value)} rows={3} />
          </label>
          <button type="submit" disabled={action.busy}>
            {t("graph.createNode")}
          </button>
        </form>
      ) : null}

      {selected ? (
        <div className="card">
          <h3>
            {selected.node.nodeId} · v{selected.node.versionId}
          </h3>
          <p className="muted">
            {t("graph.versions")}: {selected.versions.map((v) => `v${v.versionId} (${v.nodeId})`).join(" → ")}
          </p>
          <pre>{JSON.stringify(selected.node.fields, null, 2)}</pre>
          <p>
            <button type="button" onClick={() => void showModelView(selected.node.nodeId)} disabled={action.busy}>
              {t("graph.modelView")}
            </button>
          </p>
          {modelView ? (
            <div>
              <p className="muted">
                {t("graph.redacted", { fields: modelView.redactedFields.join(", ") || "—" })} · {t("graph.receipt")} <Hash value={modelView.receiptId} />
              </p>
              <pre>{JSON.stringify(modelView.node.fields, null, 2)}</pre>
            </div>
          ) : null}
          <h4>{t("graph.edgesForNode")}</h4>
          {selected.edges.length === 0 ? (
            <Empty>{t("graph.noEdges")}</Empty>
          ) : (
            <ul>
              {selected.edges.map((e) => (
                <li key={e.edgeId}>
                  {e.fromId} —{e.edgeType}→ {e.toId} · {t("graph.evidence")}: {e.evidence.join(", ")}
                  {e.inferred ? ` · ${t("graph.inferred")} (${e.confidence ?? "—"})` : ""}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      <h2>{t("graph.edgesTitle")}</h2>
      {data.edges.length === 0 ? (
        <Empty>{t("graph.noEdges")}</Empty>
      ) : (
        <ul>
          {data.edges.map((e) => (
            <li key={e.edgeId}>
              {e.fromId} —{e.edgeType}→ {e.toId} · {t("graph.evidence")}: {e.evidence.join(", ")}
              {e.inferred ? ` · ${t("graph.inferred")} (${e.confidence ?? "—"})` : ""}
            </li>
          ))}
        </ul>
      )}
      {canManage ? (
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            void createEdge();
          }}
        >
          <h3>{t("graph.newEdge")}</h3>
          <label>
            {t("graph.from")} <input value={fromId} onChange={(e) => setFromId(e.target.value)} required />
          </label>
          <label>
            {t("graph.to")} <input value={toId} onChange={(e) => setToId(e.target.value)} required />
          </label>
          <label>
            {t("graph.edgeType")}{" "}
            <select value={edgeType} onChange={(e) => setEdgeType(e.target.value)}>
              {data.edgeTypes.map((et) => (
                <option key={et} value={et}>
                  {et}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("graph.evidence")} <input value={evidenceText} onChange={(e) => setEvidenceText(e.target.value)} placeholder={t("graph.evidenceHint")} required />
          </label>
          <label>
            {t("graph.confidence")} <input value={confidenceText} onChange={(e) => setConfidenceText(e.target.value)} placeholder="0.0–1.0" />
          </label>
          <label>
            <input type="checkbox" checked={inferred} onChange={(e) => setInferred(e.target.checked)} /> {t("graph.inferred")}
          </label>
          <button type="submit" disabled={action.busy}>
            {t("graph.createEdge")}
          </button>
        </form>
      ) : null}

      <h2>{t("graph.impactTitle")}</h2>
      <p className="muted">{t("graph.impactIntro")}</p>
      {canManage ? (
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            void runSimulation();
          }}
        >
          <h3>{t("graph.newSimulation")}</h3>
          <label>
            {t("graph.impactClause")} <input value={impactClause} onChange={(e) => setImpactClause(e.target.value)} required />
          </label>
          <label>
            {t("graph.proposedChange")} <textarea value={impactChange} onChange={(e) => setImpactChange(e.target.value)} rows={3} required />
          </label>
          <button type="submit" disabled={action.busy}>
            {t("graph.simulate")}
          </button>
        </form>
      ) : null}
      {simulation ? (
        <div className="card">
          <h3>
            {t("graph.severity")}: {simulation.severity}
          </h3>
          {simulation.incomplete ? <p className="notice notice-info">{t("graph.incomplete")}</p> : null}
          <p className="muted">
            {t("graph.impactGraphVersion", { version: String(simulation.graphVersion) })} ·{" "}
            {simulation.committedNodeId ? t("graph.committedAs", { node: simulation.committedNodeId }) : simulation.commitAllowed ? t("graph.commitAllowed") : t("graph.commitNeedsReview")}
          </p>
          {simulation.impacted.length === 0 ? (
            <Empty>{t("graph.noImpacted")}</Empty>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>{t("graph.colNode")}</th>
                  <th>{t("graph.colType")}</th>
                  <th>{t("graph.colKind")}</th>
                  <th>{t("graph.colDepth")}</th>
                </tr>
              </thead>
              <tbody>
                {simulation.impacted.map((i) => (
                  <tr key={i.nodeId}>
                    <td>{i.nodeId}</td>
                    <td>{i.nodeType}</td>
                    <td>{i.kind}</td>
                    <td>{i.depth}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="muted">
            {t("graph.impactedSetHash")} <Hash value={simulation.impactedHash} />
          </p>
          {canManage && !simulation.committedNodeId ? (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void recordReview();
                }}
              >
                <label>
                  {t("graph.reviewNote")} <input value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} required />
                </label>
                <button type="submit" disabled={action.busy}>
                  {t("graph.recordReview")}
                </button>
              </form>
              <p className="muted">
                {t("graph.reviewsCount", { count: String(impactReviews.length) })}
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void commitSimulation();
                }}
              >
                <label>
                  {t("graph.commitNodeId")} <input value={commitNodeId} onChange={(e) => setCommitNodeId(e.target.value)} required />
                </label>
                <button type="submit" disabled={action.busy}>
                  {t("graph.commit")}
                </button>
              </form>
            </>
          ) : null}
        </div>
      ) : null}

      <h2>{t("graph.anchorsTitle")}</h2>
      <p className="muted">{t("graph.anchorsIntro")}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void loadAnchors();
        }}
      >
        <label>
          {t("graph.matterId")} <input value={matterId} onChange={(e) => setMatterId(e.target.value)} required />
        </label>
        <button type="submit" disabled={action.busy}>
          {t("graph.loadAnchors")}
        </button>
      </form>
      {anchors ? (
        <div>
          {anchors.anchors.length === 0 ? (
            <Empty>{t("graph.noAnchors")}</Empty>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>{t("graph.colAnchor")}</th>
                  <th>{t("graph.colSource")}</th>
                  <th>{t("graph.colMethod")}</th>
                  <th>{t("graph.colExtractHash")}</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {anchors.anchors.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <button type="button" className="link" onClick={() => void loadAnchorDetail(a.id)}>
                        {a.id}
                      </button>
                    </td>
                    <td>
                      {a.sourceId} · <Hash value={a.sourceContentHash} />
                    </td>
                    <td>{a.extractionMethod}</td>
                    <td>
                      <Hash value={a.extractedTextHash} />
                    </td>
                    <td>
                      <button type="button" className="link" onClick={() => void verifyAnchorRow(a.id)}>
                        {t("graph.verify")}
                      </button>
                      {(verifications[a.id] ?? []).map((v) => (
                        <span key={v.id} className="muted">
                          {" "}
                          · {v.result}
                        </span>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <h3>{t("graph.staleTitle")}</h3>
          {anchors.stale.anchors.length === 0 ? (
            <Empty>{t("graph.noStale")}</Empty>
          ) : (
            <ul>
              {anchors.stale.anchors.map((a) => (
                <li key={a.id}>
                  {a.id} ({a.sourceId}) · {t("graph.staleCitations", { count: String(anchors.stale.citations.filter((c) => c.anchorIds.includes(a.id)).length) })}
                </li>
              ))}
            </ul>
          )}
          {canManage ? (
            <>
              <form
                className="card"
                onSubmit={(e) => {
                  e.preventDefault();
                  void createAnchor();
                }}
              >
                <h3>{t("graph.newAnchor")}</h3>
                <label>
                  {t("graph.sourceId")} <input value={sourceId} onChange={(e) => setSourceId(e.target.value)} required />
                </label>
                <label>
                  {t("graph.sourceHash")} <input value={sourceHash} onChange={(e) => setSourceHash(e.target.value)} required />
                </label>
                <label>
                  {t("graph.charStart")} <input value={charStart} onChange={(e) => setCharStart(e.target.value)} inputMode="numeric" required />
                </label>
                <label>
                  {t("graph.charEnd")} <input value={charEnd} onChange={(e) => setCharEnd(e.target.value)} inputMode="numeric" required />
                </label>
                <label>
                  {t("graph.extractedText")} <textarea value={extractedText} onChange={(e) => setExtractedText(e.target.value)} rows={3} required />
                </label>
                <label>
                  {t("graph.method")}{" "}
                  <select value={method} onChange={(e) => setMethod(e.target.value)}>
                    <option value="human">human</option>
                    <option value="model">model</option>
                    <option value="hybrid">hybrid</option>
                  </select>
                </label>
                <label>
                  {t("graph.modelRunId")} <input value={modelRunId} onChange={(e) => setModelRunId(e.target.value)} />
                </label>
                <label>
                  {t("graph.packetId")} <input value={packetId} onChange={(e) => setPacketId(e.target.value)} required />
                </label>
                <button type="submit" disabled={action.busy}>
                  {t("graph.createAnchor")}
                </button>
              </form>
              <form
                className="card"
                onSubmit={(e) => {
                  e.preventDefault();
                  void createCitation();
                }}
              >
                <h3>{t("graph.newCitation")}</h3>
                <label>
                  {t("graph.subjectKind")}{" "}
                  <select value={subjectKind} onChange={(e) => setSubjectKind(e.target.value)}>
                    <option value="fact">fact</option>
                    <option value="claim">claim</option>
                  </select>
                </label>
                <label>
                  {t("graph.subjectId")} <input value={subjectId} onChange={(e) => setSubjectId(e.target.value)} required />
                </label>
                <label>
                  {t("graph.basis")}{" "}
                  <select value={basis} onChange={(e) => setBasis(e.target.value)}>
                    <option value="extracted">extracted</option>
                    <option value="asserted">asserted</option>
                  </select>
                </label>
                {basis === "extracted" ? (
                  <label>
                    {t("graph.citationAnchors")} <input value={citationAnchorIds} onChange={(e) => setCitationAnchorIds(e.target.value)} required />
                  </label>
                ) : (
                  <label>
                    {t("graph.assertedBasis")} <input value={assertedBasis} onChange={(e) => setAssertedBasis(e.target.value)} required />
                  </label>
                )}
                <button type="submit" disabled={action.busy}>
                  {t("graph.createCitation")}
                </button>
              </form>
              <form
                className="card"
                onSubmit={(e) => {
                  e.preventDefault();
                  void createSupersession();
                }}
              >
                <h3>{t("graph.newSupersession")}</h3>
                <label>
                  {t("graph.sourceId")} <input value={supSourceId} onChange={(e) => setSupSourceId(e.target.value)} required />
                </label>
                <label>
                  {t("graph.fromHash")} <input value={supFrom} onChange={(e) => setSupFrom(e.target.value)} required />
                </label>
                <label>
                  {t("graph.toHash")} <input value={supTo} onChange={(e) => setSupTo(e.target.value)} required />
                </label>
                <label>
                  {t("graph.rationale")} <input value={supRationale} onChange={(e) => setSupRationale(e.target.value)} required />
                </label>
                <button type="submit" disabled={action.busy}>
                  {t("graph.createSupersession")}
                </button>
              </form>
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
