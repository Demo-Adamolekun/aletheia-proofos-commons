import { useState } from "react";
import { get, post } from "../api";
import { useLang } from "../i18n";
import { Empty, LoadError, Notice, useAction, useLoad } from "../ui";
import type {
  ConstitutionAmendmentResolution,
  ConstitutionHistoryResponse,
  ConstitutionProposal,
  ConstitutionProposalDetailResponse,
  ConstitutionProposalResponse,
  ConstitutionProposalsResponse,
  ConstitutionRatifyResponse,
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
                  <dt>{t("constitution.proposedText")}</dt>
                  <dd>{resolution.text}</dd>
                  <dt>{t("constitution.ratifiedBy")}</dt>
                  <dd>{resolution.amendment.ratifiedByUserId}</dd>
                  <dt>{t("constitution.ratificationEvent")}</dt>
                  <dd>{resolution.amendment.ratificationEventId}</dd>
                  <dt>{t("constitution.changeReason")}</dt>
                  <dd>{resolution.amendment.changeReason}</dd>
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
    </section>
  );
}
