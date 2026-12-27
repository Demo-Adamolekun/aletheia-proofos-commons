import { useState } from "react";
import { get, post, put } from "../api";
import { useLang } from "../i18n";
import { Empty, LoadError, Notice, useAction, useLoad } from "../ui";
import type {
  ConstitutionAmendmentResolution,
  ConstitutionEngineDocumentsResponse,
  ConstitutionEngineDelegationResponse,
  ConstitutionEngineEvaluateResponse,
  ConstitutionEngineExceptionResponse,
  ConstitutionHistoryResponse,
  ConstitutionProposal,
  ConstitutionProposalDetailResponse,
  ConstitutionProposalResponse,
  ConstitutionProposalsResponse,
  ConstitutionRatifyResponse,
  PolicyAuthoringDispositionResponse,
  PolicyAuthoringDraftResponse,
  PolicyAuthoringDraftsResponse,
  PolicyAuthoringQueueResponse,
  PolicyEvaluationRecord,
  User,
} from "../types";

// Constitution Amendment Lifecycle page (RFC-028): the institution's
// rule-book changes rarely, and only by ratification. A proposal is inert
// until it is shadow-reviewed, committed by a human with dissent and
// rollback conditions recorded, verified, and ratified by a different
// authorised human — only then does the new clause text take effect, as
// an immutable ConstitutionVersion. Rollback is a recorded marker on the
// version, never a rewrite. The server enforces every step; this page
// only presents the records and the forms.
// Constitution Engine section: the policy documents that have taken
// effect as ratified constitution versions, and the evaluation form
// over them. The engine's outcomes and traces are presented exactly
// as recorded; an evaluation is a sealed record, and INDETERMINATE
// is presented as the terminal outcome it is.
export function ConstitutionEngineSection({ user }: { user: User }): React.JSX.Element {
  const { t } = useLang();
  const canEvaluate = user.permissions.includes("constitution.evaluate");
  const canManage = user.permissions.includes("constitution.manage");
  const docs = useLoad(() => get<ConstitutionEngineDocumentsResponse>("/api/constitution-engine/documents"), []);
  const action = useAction();
  const [policyId, setPolicyId] = useState("");
  const [contextText, setContextText] = useState("");
  const [contextError, setContextError] = useState("");
  const [atInstant, setAtInstant] = useState("");
  const [record, setRecord] = useState<PolicyEvaluationRecord | null>(null);
  const [exceptionText, setExceptionText] = useState("");
  const [delegationText, setDelegationText] = useState("");
  const [manageError, setManageError] = useState("");

  const listings = docs.data?.documents ?? [];
  const selected = policyId || listings.find((l) => l.effective)?.policyId || listings[0]?.policyId || "";

  const evaluate = async (): Promise<void> => {
    let context: unknown;
    try {
      context = JSON.parse(contextText);
      setContextError("");
    } catch {
      setContextError("JSON");
      return;
    }
    const body: Record<string, unknown> = { policyId: selected, context };
    if (atInstant.trim()) body["atInstant"] = atInstant.trim();
    const res = await action.run(() => post<ConstitutionEngineEvaluateResponse>("/api/constitution-engine/evaluate", body), () => t("engine.evaluatedNotice"));
    if (res) setRecord(res.evaluation);
  };

  const reloadRecord = async (): Promise<void> => {
    if (!record) return;
    const res = await action.run(() => get<ConstitutionEngineEvaluateResponse>(`/api/constitution-engine/evaluations/${record.id}`), () => t("engine.evaluatedNotice"));
    if (res) setRecord(res.evaluation);
  };

  const recordNamed = async (kind: "exception" | "delegation"): Promise<void> => {
    let body: unknown;
    try {
      body = JSON.parse(kind === "exception" ? exceptionText : delegationText);
      setManageError("");
    } catch {
      setManageError("JSON");
      return;
    }
    if (kind === "exception") {
      await action.run(() => post<ConstitutionEngineExceptionResponse>("/api/constitution-engine/exceptions", body), () => t("engine.recordedNotice"));
    } else {
      await action.run(() => post<ConstitutionEngineDelegationResponse>("/api/constitution-engine/delegations", body), () => t("engine.recordedNotice"));
    }
  };

  return (
    <div className="card">
      <h2>{t("engine.title")}</h2>
      <p>{t("engine.intro")}</p>
      <Notice notice={action.notice} onClose={() => action.setNotice(null)} />
      <h3>{t("engine.documentsTitle")}</h3>
      {docs.error ? <LoadError error={docs.error} onRetry={docs.reload} /> : null}
      {listings.length === 0 ? (
        <Empty>{t("engine.noDocuments")}</Empty>
      ) : (
        <ul className="record-list">
          {listings.map((listing) => (
            <li key={listing.policyId}>
              <strong>{listing.policyId}</strong>
              {listing.effective ? (
                <span>
                  {" "}
                  — {t("engine.effective")}: v{listing.effective.document.version} ({listing.effective.constitutionVersionId}, {listing.effective.adoptionRef})
                </span>
              ) : null}
              {listing.overlap.length > 0 ? <span> — {t("engine.overlap")}</span> : null}
              <ul>
                {listing.versions.map((version) => (
                  <li key={version.constitutionVersionId}>
                    v{version.document.version} — {version.definitionHash}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}

      {canEvaluate ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void evaluate();
          }}
        >
          <h3>{t("engine.evaluateTitle")}</h3>
          <label>
            {t("engine.policyId")}
            <select value={selected} onChange={(e) => setPolicyId(e.target.value)}>
              {listings.map((listing) => (
                <option key={listing.policyId} value={listing.policyId}>
                  {listing.policyId}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("engine.context")}
            <textarea value={contextText} onChange={(e) => setContextText(e.target.value)} rows={6} required />
          </label>
          {contextError ? <p className="error">{contextError}</p> : null}
          <label>
            {t("engine.atInstant")}
            <input value={atInstant} onChange={(e) => setAtInstant(e.target.value)} />
          </label>
          <button type="submit" disabled={action.busy || !selected}>
            {t("engine.evaluateButton")}
          </button>
        </form>
      ) : null}

      {record ? (
        <div>
          <h3>
            {t("engine.outcome")}: {record.evaluation.outcome}
          </h3>
          <p>
            {t("engine.sealedRecord")}: {record.id} — {record.recordedAt}{" "}
            <button type="button" onClick={() => void reloadRecord()} disabled={action.busy}>
              {t("engine.reloadRecord")}
            </button>
          </p>
          <dl>
            <dt>{t("engine.policyId")}</dt>
            <dd>
              {record.evaluation.policyId} — {t("engine.documentVersion")} {record.evaluation.documentVersion} ({record.evaluation.documentHash})
            </dd>
            <dt>{t("engine.traceTitle")}</dt>
            <dd>
              <ul>
                {record.evaluation.trace.map((rule) => (
                  <li key={rule.ruleId}>
                    <strong>{rule.ruleId}</strong> — {rule.applicable ? t("engine.applicable") : t("engine.notApplicable")}
                    <ul>
                      {rule.requirements.map((req, i) => (
                        <li key={i}>
                          {req.requirement}: {req.satisfied ? "✓" : "✗"} — {req.detail}
                          {req.exceptedBy ? ` (${req.exceptedBy})` : ""}
                        </li>
                      ))}
                    </ul>
                    {rule.exceptionsApplied.length > 0 ? (
                      <div>
                        {t("engine.exceptionsApplied")}: {rule.exceptionsApplied.join(", ")}
                      </div>
                    ) : null}
                    {rule.delegationsApplied.length > 0 ? (
                      <div>
                        {t("engine.delegationsApplied")}: {rule.delegationsApplied.join(", ")}
                      </div>
                    ) : null}
                    <div>
                      {t("engine.provenance")}:{" "}
                      {rule.provenanceRecorded ? rule.provenance.map((p) => `${p.source} ${p.provision} — ${p.reference}`).join("; ") : t("engine.noProvenance")}
                    </div>
                  </li>
                ))}
              </ul>
            </dd>
            {record.evaluation.conflicts.length > 0 ? (
              <>
                <dt>{t("engine.conflicts")}</dt>
                <dd>
                  <ul>
                    {record.evaluation.conflicts.map((conflict, i) => (
                      <li key={i}>
                        {conflict.ruleIds.join(", ")} — {conflict.detail}
                        {conflict.resolvedByPriority ? ` (${t("engine.resolvedByPriority")}: ${conflict.resolvedByPriority})` : ""}
                      </li>
                    ))}
                  </ul>
                </dd>
              </>
            ) : null}
          </dl>
        </div>
      ) : null}

      {canManage ? (
        <div>
          <h3>{t("engine.recordTitle")}</h3>
          <p>{t("engine.recordIntro")}</p>
          {manageError ? <p className="error">{manageError}</p> : null}
          <label>
            {t("engine.exceptionJson")}
            <textarea value={exceptionText} onChange={(e) => setExceptionText(e.target.value)} rows={6} />
          </label>
          <button type="button" onClick={() => void recordNamed("exception")} disabled={action.busy || !exceptionText.trim()}>
            {t("engine.recordException")}
          </button>
          <label>
            {t("engine.delegationJson")}
            <textarea value={delegationText} onChange={(e) => setDelegationText(e.target.value)} rows={6} />
          </label>
          <button type="button" onClick={() => void recordNamed("delegation")} disabled={action.busy || !delegationText.trim()}>
            {t("engine.recordDelegation")}
          </button>
        </div>
      ) : null}
    </div>
  );
}

// Policy as Code PC1 section (backlog item 56): the authoring
// surface over the lifecycle and the engine above. An administrator
// authors a draft policy document version with its authoring
// metadata; the static conflict checks run on save and their
// findings stand in the conflict queue for authorized human review.
// The §0 notice is displayed persistently on this surface, not as a
// dismissible banner. A draft has no effect: proposing hands it to
// the amendment lifecycle, and only ratification there gives it
// effect. The system never resolves a material conflict itself —
// the queue's only disposition is an authorized human's recorded
// acceptance, and only for the classes that allow acceptance.
export function PolicyAuthoringSection({ user }: { user: User }): React.JSX.Element | null {
  const { t } = useLang();
  const canRead = user.permissions.includes("constitution.read");
  const canManage = user.permissions.includes("constitution.manage");
  const draftsLoad = useLoad(() => get<PolicyAuthoringDraftsResponse>("/api/policy-authoring/drafts"), []);
  const queueLoad = useLoad(() => get<PolicyAuthoringQueueResponse>("/api/policy-authoring/conflicts"), []);
  const action = useAction();

  const [draftId, setDraftId] = useState("");
  const [name, setName] = useState("");
  const [authority, setAuthority] = useState("");
  const [jurisdiction, setJurisdiction] = useState("");
  const [departments, setDepartments] = useState("");
  const [decisions, setDecisions] = useState("");
  const [reviewProcedures, setReviewProcedures] = useState("");
  const [escalation, setEscalation] = useState("");
  const [approvalTtl, setApprovalTtl] = useState("");
  const [sourceText, setSourceText] = useState("");
  const [documentText, setDocumentText] = useState("");
  const [formError, setFormError] = useState("");
  const [changeReason, setChangeReason] = useState("");
  const [originRef, setOriginRef] = useState("");
  const [rationale, setRationale] = useState("");
  const [editingId, setEditingId] = useState("");

  if (!canRead) return null;

  const lines = (text: string): string[] => text.split("\n").map((s) => s.trim()).filter((s) => s.length > 0);

  const buildPayload = (): { document: unknown; metadata: unknown } | null => {
    let document: unknown;
    try {
      document = JSON.parse(documentText);
      setFormError("");
    } catch {
      setFormError("JSON");
      return null;
    }
    const escalationConditions = lines(escalation).map((line) => {
      const [condName, ...rest] = line.split("|");
      return { name: (condName ?? "").trim(), deadlineSeconds: Number(rest.join("|").trim()) };
    });
    const metadata = {
      name: name.trim(),
      governingAuthority: authority.trim(),
      jurisdiction: jurisdiction.trim(),
      departments: lines(departments),
      decisions: lines(decisions),
      reviewProcedures: lines(reviewProcedures),
      escalationConditions,
      approvalTtlSeconds: approvalTtl.trim() ? Number(approvalTtl.trim()) : null,
      sourceText,
    };
    return { document, metadata };
  };

  const resetForm = (): void => {
    setEditingId("");
    setDraftId("");
    setName("");
    setAuthority("");
    setJurisdiction("");
    setDepartments("");
    setDecisions("");
    setReviewProcedures("");
    setEscalation("");
    setApprovalTtl("");
    setSourceText("");
    setDocumentText("");
    setFormError("");
  };

  const createDraft = async (): Promise<void> => {
    const payload = buildPayload();
    if (!payload) return;
    const res = await action.run(
      () => post<PolicyAuthoringDraftResponse>("/api/policy-authoring/drafts", { draftId: draftId.trim(), ...payload }),
      () => t("authoring.createdNotice"),
    );
    if (res) {
      draftsLoad.reload();
      queueLoad.reload();
    }
  };

  const loadDraftForEdit = async (id: string): Promise<void> => {
    const res = await action.run(() => get<PolicyAuthoringDraftResponse>(`/api/policy-authoring/drafts/${encodeURIComponent(id)}`));
    if (!res) return;
    const record = res.draft.draft;
    const metadata = record.metadata;
    setEditingId(record.id);
    setDraftId(record.id);
    setName(metadata.name);
    setAuthority(metadata.governingAuthority);
    setJurisdiction(metadata.jurisdiction);
    setDepartments(metadata.departments.join("\n"));
    setDecisions(metadata.decisions.join("\n"));
    setReviewProcedures(metadata.reviewProcedures.join("\n"));
    setEscalation(metadata.escalationConditions.map((c) => `${c.name} | ${c.deadlineSeconds}`).join("\n"));
    setApprovalTtl(metadata.approvalTtlSeconds === null ? "" : String(metadata.approvalTtlSeconds));
    setSourceText(metadata.sourceText);
    setDocumentText(JSON.stringify(record.document as unknown, null, 2));
    setFormError("");
  };

  const updateDraft = async (): Promise<void> => {
    const payload = buildPayload();
    if (!payload) return;
    const res = await action.run(
      () => put<PolicyAuthoringDraftResponse>(`/api/policy-authoring/drafts/${encodeURIComponent(editingId)}`, payload),
      () => t("authoring.updatedNotice"),
    );
    if (res) {
      resetForm();
      draftsLoad.reload();
      queueLoad.reload();
    }
  };

  const proposeDraft = async (id: string): Promise<void> => {
    const res = await action.run(
      () => post<PolicyAuthoringDraftResponse>(`/api/policy-authoring/drafts/${id}/propose`, { changeReason, originRef: originRef.trim() }),
      () => t("authoring.proposedNotice"),
    );
    if (res) draftsLoad.reload();
  };

  const acceptEntry = async (entryId: string): Promise<void> => {
    const res = await action.run(
      () => post<PolicyAuthoringDispositionResponse>(`/api/policy-authoring/conflicts/${encodeURIComponent(entryId)}/dispose`, { rationale }),
      () => t("authoring.acceptedNotice"),
    );
    if (res) {
      setRationale("");
      queueLoad.reload();
    }
  };

  const drafts = draftsLoad.data?.drafts ?? [];
  const queue = queueLoad.data?.queue ?? [];

  return (
    <div className="card">
      <h2>{t("authoring.title")}</h2>
      <p>{t("authoring.intro")}</p>
      <p>
        <strong>{t("authoring.notice")}</strong>
      </p>
      <Notice notice={action.notice} onClose={() => action.setNotice(null)} />
      <h3>{t("authoring.floorsTitle")}</h3>
      <ul>
        <li>{t("authoring.floorAi")}</li>
        <li>{t("authoring.floorDelegation")}</li>
      </ul>

      {canManage ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (editingId) {
              void updateDraft();
            } else {
              void createDraft();
            }
          }}
        >
          <h3>{editingId ? t("authoring.editTitle") : t("authoring.createTitle")}</h3>
          <label>
            {t("authoring.draftId")}
            <input value={draftId} onChange={(e) => setDraftId(e.target.value)} required disabled={editingId !== ""} />
          </label>
          <label>
            {t("authoring.name")}
            <input value={name} onChange={(e) => setName(e.target.value)} required />
          </label>
          <label>
            {t("authoring.authority")}
            <input value={authority} onChange={(e) => setAuthority(e.target.value)} required />
          </label>
          <label>
            {t("authoring.jurisdiction")}
            <input value={jurisdiction} onChange={(e) => setJurisdiction(e.target.value)} required />
          </label>
          <label>
            {t("authoring.departments")}
            <textarea value={departments} onChange={(e) => setDepartments(e.target.value)} rows={2} />
          </label>
          <label>
            {t("authoring.decisions")}
            <textarea value={decisions} onChange={(e) => setDecisions(e.target.value)} rows={2} />
          </label>
          <label>
            {t("authoring.reviewProcedures")}
            <textarea value={reviewProcedures} onChange={(e) => setReviewProcedures(e.target.value)} rows={2} />
          </label>
          <label>
            {t("authoring.escalation")}
            <textarea value={escalation} onChange={(e) => setEscalation(e.target.value)} rows={2} />
          </label>
          <label>
            {t("authoring.approvalTtl")}
            <input value={approvalTtl} onChange={(e) => setApprovalTtl(e.target.value)} inputMode="numeric" />
          </label>
          <label>
            {t("authoring.sourceText")}
            <textarea value={sourceText} onChange={(e) => setSourceText(e.target.value)} rows={3} />
          </label>
          <label>
            {t("authoring.documentJson")}
            <textarea value={documentText} onChange={(e) => setDocumentText(e.target.value)} rows={8} required />
          </label>
          {formError ? <p className="error">{formError}</p> : null}
          <button type="submit" disabled={action.busy}>
            {editingId ? t("authoring.updateButton") : t("authoring.createButton")}
          </button>
          {editingId ? (
            <button type="button" disabled={action.busy} onClick={() => resetForm()}>
              {t("authoring.cancelEdit")}
            </button>
          ) : null}
        </form>
      ) : null}

      <h3>{t("authoring.draftsTitle")}</h3>
      {draftsLoad.error ? <LoadError error={draftsLoad.error} onRetry={draftsLoad.reload} /> : null}
      {drafts.length === 0 ? (
        <Empty>{t("authoring.noDrafts")}</Empty>
      ) : (
        <ul className="record-list">
          {drafts.map((stored) => (
            <li key={stored.draft.id}>
              <strong>{stored.draft.metadata.name}</strong> — {stored.draft.document.policyId} v{stored.draft.document.version} ({stored.draft.status}
              {stored.draft.proposalId ? ` — ${stored.draft.proposalId}` : ""})
              <div>
                {t("authoring.findings")}:{" "}
                {stored.findings.length === 0
                  ? t("authoring.noFindings")
                  : stored.findings.map((f) => `${f.conflictClass} — ${f.detail}`).join("; ")}
              </div>
              {canManage && stored.draft.status === "draft" ? (
                <button type="button" disabled={action.busy} onClick={() => void loadDraftForEdit(stored.draft.id)}>
                  {t("authoring.editButton")}
                </button>
              ) : null}
              {canManage && stored.draft.status === "draft" ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void proposeDraft(stored.draft.id);
                  }}
                >
                  <label>
                    {t("authoring.changeReason")}
                    <input value={changeReason} onChange={(e) => setChangeReason(e.target.value)} required />
                  </label>
                  <label>
                    {t("authoring.originRef")}
                    <input value={originRef} onChange={(e) => setOriginRef(e.target.value)} required />
                  </label>
                  <button type="submit" disabled={action.busy}>
                    {t("authoring.proposeButton")}
                  </button>
                  {stored.findings.some((f) => f.blocking) ? <p>{t("authoring.blockedNote")}</p> : null}
                </form>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <h3>{t("authoring.queueTitle")}</h3>
      {queueLoad.error ? <LoadError error={queueLoad.error} onRetry={queueLoad.reload} /> : null}
      {queue.length === 0 ? (
        <Empty>{t("authoring.noQueue")}</Empty>
      ) : (
        <ul className="record-list">
          {queue.map((entry) => (
            <li key={entry.id}>
              <strong>{entry.finding.conflictClass}</strong> — {t(`authoring.standing.${entry.standing}`)} — {entry.policyId} ({entry.draftId})
              <div>{entry.finding.detail}</div>
              {entry.disposition ? (
                <div>
                  {entry.disposition.disposition}: {entry.disposition.rationale} — {entry.disposition.disposedBy}
                </div>
              ) : null}
              {canManage && entry.standing === "open" ? (
                entry.finding.acceptable ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void acceptEntry(entry.id);
                    }}
                  >
                    <label>
                      {t("authoring.rationale")}
                      <textarea value={rationale} onChange={(e) => setRationale(e.target.value)} rows={2} required />
                    </label>
                    <button type="submit" disabled={action.busy}>
                      {t("authoring.acceptButton")}
                    </button>
                  </form>
                ) : (
                  <p>{t("authoring.notAcceptable")}</p>
                )
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ConstitutionPage({ user }: { user: User }): React.JSX.Element {
  const { t } = useLang();
  const canManage = user.permissions.includes("constitution.manage");
  const list = useLoad(() => get<ConstitutionProposalsResponse>("/api/constitution/proposals"), []);
  const [detail, setDetail] = useState<ConstitutionProposalDetailResponse | null>(null);
  const action = useAction();

  const [clauseId, setClauseId] = useState("");
  const [proposedText, setProposedText] = useState("");
  const [changeReason, setChangeReason] = useState("");
  const [originKind, setOriginKind] = useState<"human" | "advisory">("human");
  const [originRef, setOriginRef] = useState("");

  const [reviewRef, setReviewRef] = useState("");
  const [commitRef, setCommitRef] = useState("");
  const [dissentText, setDissentText] = useState("");
  const [conditionsText, setConditionsText] = useState("");
  const [verificationRef, setVerificationRef] = useState("");
  const [verificationPassed, setVerificationPassed] = useState(true);
  const [rationale, setRationale] = useState("");

  const [historyClause, setHistoryClause] = useState("");
  const [history, setHistory] = useState<ConstitutionHistoryResponse | null>(null);
  const [conditionFired, setConditionFired] = useState("");
  const [restoredText, setRestoredText] = useState("");
  const [notRestoredText, setNotRestoredText] = useState("");

  const openProposal = async (proposalId: string): Promise<void> => {
    const res = await action.run(() => get<ConstitutionProposalDetailResponse>(`/api/constitution/proposals/${proposalId}`));
    if (res) setDetail(res);
  };

  const refreshDetail = async (proposalId: string): Promise<void> => {
    list.reload();
    await openProposal(proposalId);
  };

  const propose = async (): Promise<void> => {
    const res = await action.run(
      () =>
        post<ConstitutionProposalResponse>("/api/constitution/proposals", {
          clauseId: clauseId.trim(),
          proposedText,
          changeReason,
          advisoryOrigin: { originKind, originRef: originRef.trim(), debateRecordId: null },
        }),
      () => t("constitution.proposedNotice"),
    );
    if (res) {
      setClauseId("");
      setProposedText("");
      setChangeReason("");
      setOriginRef("");
      list.reload();
      await openProposal(res.proposal.id);
    }
  };

  const lines = (text: string): string[] => text.split("\n").map((s) => s.trim()).filter((s) => s.length > 0);

  const shadowReview = async (): Promise<void> => {
    if (!detail) return;
    const res = await action.run(
      () => post<ConstitutionProposalResponse>(`/api/constitution/proposals/${detail.proposal.id}/shadow-review`, { reviewRef }),
      () => t("constitution.shadowReviewedNotice"),
    );
    if (res) await refreshDetail(detail.proposal.id);
  };

  const commit = async (): Promise<void> => {
    if (!detail) return;
    const dissent = lines(dissentText).map((line) => {
      const [actorRef, ...rest] = line.split("|");
      return { actorRef: (actorRef ?? "").trim(), grounds: rest.join("|").trim() };
    });
    const rollbackConditions = lines(conditionsText).map((line) => {
      const [kind, ...rest] = line.split("|");
      return { kind: (kind ?? "").trim(), detail: rest.join("|").trim() };
    });
    const res = await action.run(
      () => post<ConstitutionProposalResponse>(`/api/constitution/proposals/${detail.proposal.id}/commit`, { commitRef, dissent, rollbackConditions }),
      () => t("constitution.committedNotice"),
    );
    if (res) await refreshDetail(detail.proposal.id);
  };

  const verification = async (): Promise<void> => {
    if (!detail) return;
    const res = await action.run(
      () => post<ConstitutionProposalResponse>(`/api/constitution/proposals/${detail.proposal.id}/verification`, { verificationRef, passed: verificationPassed }),
      () => t("constitution.verifiedNotice"),
    );
    if (res) await refreshDetail(detail.proposal.id);
  };

  const reject = async (): Promise<void> => {
    if (!detail) return;
    const res = await action.run(
      () => post<ConstitutionProposalResponse>(`/api/constitution/proposals/${detail.proposal.id}/reject`, { rationale }),
      () => t("constitution.rejectedNotice"),
    );
    if (res) await refreshDetail(detail.proposal.id);
  };

  const [resolution, setResolution] = useState<ConstitutionAmendmentResolution | null>(null);

  const resolveAmendment = async (versionId: string): Promise<void> => {
    const res = await action.run(() => get<ConstitutionAmendmentResolution>(`/api/constitution/amendments/${versionId}`));
    if (res) setResolution(res);
  };

  const ratify = async (): Promise<void> => {
    if (!detail) return;
    const res = await action.run(
      () => post<ConstitutionRatifyResponse>(`/api/constitution/proposals/${detail.proposal.id}/ratify`, { rationale }),
      () => t("constitution.ratifiedNotice"),
    );
    if (res) {
      setRationale("");
      await refreshDetail(detail.proposal.id);
    }
  };

  const loadHistory = async (): Promise<void> => {
    const clause = historyClause.trim();
    if (!clause) return;
    const res = await action.run(() => get<ConstitutionHistoryResponse>(`/api/constitution/clauses/${encodeURIComponent(clause)}/history`));
    if (res) setHistory(res);
  };

  const rollback = async (versionId: string): Promise<void> => {
    const res = await action.run(
      () =>
        post(`/api/constitution/versions/${versionId}/rollback`, {
          conditionFired,
          restored: lines(restoredText),
          notRestored: lines(notRestoredText),
        }),
      () => t("constitution.rolledBackNotice"),
    );
    if (res) {
      setConditionFired("");
      setRestoredText("");
      setNotRestoredText("");
      await loadHistory();
    }
  };

  if (list.error) return <LoadError error={list.error} onRetry={list.reload} />;
  const proposals = list.data?.proposals ?? [];
  const p: ConstitutionProposal | null = detail?.proposal ?? null;

  return (
    <section>
      <h1>{t("constitution.title")}</h1>
      <p className="lede">{t("constitution.intro")}</p>
      <Notice notice={action.notice} onClose={() => action.setNotice(null)} />

      {canManage ? (
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            void propose();
          }}
        >
          <h2>{t("constitution.proposeTitle")}</h2>
          <label>
            {t("constitution.clauseId")}
            <input value={clauseId} onChange={(e) => setClauseId(e.target.value)} required />
          </label>
          <label>
            {t("constitution.proposedText")}
            <textarea value={proposedText} onChange={(e) => setProposedText(e.target.value)} rows={4} required />
          </label>
          <label>
            {t("constitution.changeReason")}
            <textarea value={changeReason} onChange={(e) => setChangeReason(e.target.value)} rows={2} required />
          </label>
          <label>
            {t("constitution.originKind")}
            <select value={originKind} onChange={(e) => setOriginKind(e.target.value as "human" | "advisory")}>
              <option value="human">{t("constitution.originHuman")}</option>
              <option value="advisory">{t("constitution.originAdvisory")}</option>
            </select>
          </label>
          <label>
            {t("constitution.originRef")}
            <input value={originRef} onChange={(e) => setOriginRef(e.target.value)} required />
          </label>
          <button type="submit" disabled={action.busy}>
            {t("constitution.proposeButton")}
          </button>
        </form>
      ) : null}

      <h2>{t("constitution.proposalsTitle")}</h2>
      {proposals.length === 0 ? (
        <Empty>{t("constitution.noProposals")}</Empty>
      ) : (
        <ul className="record-list">
          {proposals.map((proposal) => (
            <li key={proposal.id}>
              <button type="button" className="link" onClick={() => void openProposal(proposal.id)}>
                {proposal.clauseId} — {t(`constitution.status.${proposal.status}`)} — {proposal.id}
              </button>
              <span className="muted"> {proposal.changeReason}</span>
            </li>
          ))}
        </ul>
      )}

      {p ? (
        <div className="card">
          <h2>
            {p.clauseId} — {t(`constitution.status.${p.status}`)}
          </h2>
          <dl>
            <dt>{t("constitution.proposedText")}</dt>
            <dd>{p.proposedText}</dd>
            <dt>{t("constitution.changeReason")}</dt>
            <dd>{p.changeReason}</dd>
            <dt>{t("constitution.proposedBy")}</dt>
            <dd>{p.proposedBy}</dd>
            <dt>{t("constitution.originRef")}</dt>
            <dd>
              {p.advisoryOrigin.originKind}: {p.advisoryOrigin.originRef}
            </dd>
            {p.shadowReviewRef ? (
              <>
                <dt>{t("constitution.shadowReviewRef")}</dt>
                <dd>{p.shadowReviewRef}</dd>
              </>
            ) : null}
            {p.commitRef ? (
              <>
                <dt>{t("constitution.commitRef")}</dt>
                <dd>{p.commitRef}</dd>
              </>
            ) : null}
            {p.rollbackConditions.length > 0 ? (
              <>
                <dt>{t("constitution.rollbackConditions")}</dt>
                <dd>
                  <ul>
                    {p.rollbackConditions.map((c, i) => (
                      <li key={i}>
                        {c.kind}: {c.detail}
                      </li>
                    ))}
                  </ul>
                </dd>
              </>
            ) : null}
            {p.verificationRef ? (
              <>
                <dt>{t("constitution.verificationRef")}</dt>
                <dd>
                  {p.verificationRef} — {p.verificationPassed ? t("constitution.verificationPassed") : t("constitution.verificationFailed")}
                </dd>
              </>
            ) : null}
          </dl>

          {detail && detail.ratificationEvents.length > 0 ? (
            <>
              <h3>{t("constitution.ratificationEvents")}</h3>
              <ul>
                {detail.ratificationEvents.map((e) => (
                  <li key={e.id}>
                    {e.decision} — {e.ratifierId} — {e.rationale}
                  </li>
                ))}
              </ul>
            </>
          ) : null}

          {canManage && p.status === "proposed" ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void shadowReview();
              }}
            >
              <h3>{t("constitution.shadowReviewTitle")}</h3>
              <label>
                {t("constitution.shadowReviewRef")}
                <input value={reviewRef} onChange={(e) => setReviewRef(e.target.value)} required />
              </label>
              <button type="submit" disabled={action.busy}>
                {t("constitution.shadowReviewButton")}
              </button>
            </form>
          ) : null}

          {canManage && p.status === "shadow_reviewed" ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void commit();
              }}
            >
              <h3>{t("constitution.commitTitle")}</h3>
              <label>
                {t("constitution.commitRef")}
                <input value={commitRef} onChange={(e) => setCommitRef(e.target.value)} required />
              </label>
              <label>
                {t("constitution.dissent")}
                <textarea value={dissentText} onChange={(e) => setDissentText(e.target.value)} rows={2} placeholder={t("constitution.dissentHint")} />
              </label>
              <label>
                {t("constitution.rollbackConditions")}
                <textarea value={conditionsText} onChange={(e) => setConditionsText(e.target.value)} rows={2} placeholder={t("constitution.conditionsHint")} required />
              </label>
              <button type="submit" disabled={action.busy}>
                {t("constitution.commitButton")}
              </button>
            </form>
          ) : null}

          {canManage && p.status === "committed" ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void verification();
              }}
            >
              <h3>{t("constitution.verificationTitle")}</h3>
              <label>
                {t("constitution.verificationRef")}
                <input value={verificationRef} onChange={(e) => setVerificationRef(e.target.value)} required />
              </label>
              <label>
                <input type="checkbox" checked={verificationPassed} onChange={(e) => setVerificationPassed(e.target.checked)} /> {t("constitution.verificationPassed")}
              </label>
              <button type="submit" disabled={action.busy}>
                {t("constitution.verificationButton")}
              </button>
            </form>
          ) : null}

          {canManage && (p.status === "verified" || p.status === "proposed" || p.status === "shadow_reviewed" || p.status === "committed") ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void ratify();
              }}
            >
              <h3>{t("constitution.ratifyTitle")}</h3>
              <label>
                {t("constitution.rationale")}
                <textarea value={rationale} onChange={(e) => setRationale(e.target.value)} rows={2} required />
              </label>
              <button type="submit" disabled={action.busy || p.status !== "verified"}>
                {t("constitution.ratifyButton")}
              </button>
              <button
                type="button"
                disabled={action.busy}
                onClick={() => void reject()}
              >
                {t("constitution.rejectButton")}
              </button>
            </form>
          ) : null}
        </div>
      ) : null}

      <div className="card">
        <h2>{t("constitution.historyTitle")}</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void loadHistory();
          }}
        >
          <label>
            {t("constitution.clauseId")}
            <input value={historyClause} onChange={(e) => setHistoryClause(e.target.value)} required />
          </label>
          <button type="submit" disabled={action.busy}>
            {t("constitution.historyButton")}
          </button>
        </form>
        {history ? (
          <>
            {history.effective ? (
              <p>
                {t("constitution.effectiveNow")}: v{history.effective.version} — {history.effective.text}
              </p>
            ) : (
              <Empty>{t("constitution.noEffective")}</Empty>
            )}
            <ul>
              {history.history.map((version) => (
                <li key={version.id}>
                  v{version.version} ({version.id}) — {version.effectiveFrom}
                  {version.effectiveTo ? ` → ${version.effectiveTo}` : ""}
                  {version.rolledBack ? ` — ${t("constitution.rolledBack")}: ${version.rolledBack.conditionFired}` : ""}{" "}
                  <button type="button" className="link" disabled={action.busy} onClick={() => void resolveAmendment(version.id)}>
                    {t("constitution.resolveButton")}
                  </button>
                </li>
              ))}
            </ul>
            {resolution ? (
              <>
                <h3>{t("constitution.resolutionTitle")}</h3>
                <dl>
                  <dt>{t("constitution.clauseId")}</dt>
                  <dd>
                    {resolution.clauseId} — v{resolution.version}
                  </dd>
                  <dt>{t("constitution.ratificationEvent")}</dt>
                  <dd>{resolution.ratificationEventId}</dd>
                  <dt>{t("constitution.proposalId")}</dt>
                  <dd>{resolution.proposalId}</dd>
                </dl>
              </>
            ) : null}
            {canManage && history.effective && !history.effective.rolledBack ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (history.effective) void rollback(history.effective.id);
                }}
              >
                <h3>{t("constitution.rollbackTitle")}</h3>
                <label>
                  {t("constitution.conditionFired")}
                  <input value={conditionFired} onChange={(e) => setConditionFired(e.target.value)} required />
                </label>
                <label>
                  {t("constitution.restored")}
                  <textarea value={restoredText} onChange={(e) => setRestoredText(e.target.value)} rows={2} />
                </label>
                <label>
                  {t("constitution.notRestored")}
                  <textarea value={notRestoredText} onChange={(e) => setNotRestoredText(e.target.value)} rows={2} />
                </label>
                <button type="submit" disabled={action.busy}>
                  {t("constitution.rollbackButton")}
                </button>
              </form>
            ) : null}
          </>
        ) : null}
      </div>

      <ConstitutionEngineSection user={user} />

      <PolicyAuthoringSection user={user} />
    </section>
  );
}
