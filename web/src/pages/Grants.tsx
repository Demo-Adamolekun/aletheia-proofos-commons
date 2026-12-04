import { useState } from "react";
import { get, post } from "../api";
import { useLang } from "../i18n";
import { Empty, LoadError, Notice, useAction, useLoad } from "../ui";
import type {
  AccessReceiptResponse,
  ArtifactScope,
  ReviewerAccessGrant,
  ReviewerGrantDetailResponse,
  ReviewerGrantResponse,
  ReviewerGrantsResponse,
  User,
} from "../types";

const SCOPES: ArtifactScope[] = ["metadata_only", "redacted_bundle", "specific_artifacts"];

// Reviewer Access Grants page (RFC-076): the governed invitation for a
// named outside reviewer. Issuance is fail-closed on the server (explicit
// matter scope, mandatory expiry, reviewer and matters must exist in the
// tenant); this page shows the grant record, its access receipts, and its
// refusal records, and lets the named reviewer exercise the grant.
export function GrantsPage({ user }: { user: User }): React.JSX.Element {
  const { t } = useLang();
  const canManage = user.permissions.includes("grants.manage");
  const list = useLoad(() => get<ReviewerGrantsResponse>("/api/reviewer-grants"), []);
  const [detail, setDetail] = useState<ReviewerGrantDetailResponse | null>(null);
  const action = useAction();

  const [reviewerId, setReviewerId] = useState("");
  const [matterIds, setMatterIds] = useState("");
  const [scope, setScope] = useState<ArtifactScope>("redacted_bundle");
  const [expiresAt, setExpiresAt] = useState("");

  const [matterId, setMatterId] = useState("");
  const [artifactRef, setArtifactRef] = useState("");
  const [requestedScope, setRequestedScope] = useState<ArtifactScope>("metadata_only");

  const openGrant = async (grantId: string): Promise<void> => {
    const res = await action.run(() => get<ReviewerGrantDetailResponse>(`/api/reviewer-grants/${grantId}`));
    if (res) {
      setDetail(res);
      setMatterId(res.grant.matterScope[0] ?? "");
    }
  };

  const issue = async (): Promise<void> => {
    const matters = matterIds.split(",").map((m) => m.trim()).filter((m) => m.length > 0);
    const res = await action.run(
      () =>
        post<ReviewerGrantResponse>("/api/reviewer-grants", {
          reviewerUserId: reviewerId.trim(),
          matterScope: matters,
          artifactScope: scope,
          expiresAt: expiresAt ? new Date(expiresAt).toISOString() : "",
        }),
      () => t("grants.issuedNotice"),
    );
    if (res) {
      setReviewerId("");
      setMatterIds("");
      setExpiresAt("");
      list.reload();
    }
  };

  const revoke = async (grant: ReviewerAccessGrant): Promise<void> => {
    const res = await action.run(() => post<ReviewerGrantResponse>(`/api/reviewer-grants/${grant.grantId}/revoke`, {}), () => t("grants.revokedNotice"));
    if (res) {
      list.reload();
      if (detail?.grant.grantId === grant.grantId) setDetail({ ...detail, grant: res.grant });
    }
  };

  const exercise = async (grant: ReviewerAccessGrant): Promise<void> => {
    const res = await action.run(
      () =>
        post<AccessReceiptResponse>(`/api/reviewer-grants/${grant.grantId}/access`, {
          matterId,
          artifactRef: artifactRef.trim(),
          requestedScope,
        }),
      () => t("grants.accessAllowed"),
    );
    // Whether the exercise was allowed or refused, the record changed: reload it.
    await openGrant(grant.grantId);
    if (res) setArtifactRef("");
  };

  if (list.error) return <LoadError error={list.error} onRetry={list.reload} />;
  if (!list.data) return <p className="muted">{t("grants.loading")}</p>;
  const grants = list.data.grants;

  return (
    <section>
      <h1>{t("grants.title")}</h1>
      <p className="lede">{t("grants.intro")}</p>
      <p className="notice notice-info">{t("grants.notice")}</p>
      <Notice notice={action.notice} onClose={() => action.setNotice(null)} />

      {detail ? (
        <>
          <p>
            <button type="button" className="link" onClick={() => setDetail(null)}>
              {t("grants.backToList")}
            </button>
          </p>
          <h2>{t("grants.detailTitle")}</h2>
          <table className="table" tabIndex={0}>
            <tbody>
              <tr>
                <th scope="row">{t("grants.reviewer")}</th>
                <td>{detail.grant.reviewerUserId}</td>
              </tr>
              <tr>
                <th scope="row">{t("grants.matters")}</th>
                <td>{detail.grant.matterScope.join(", ")}</td>
              </tr>
              <tr>
                <th scope="row">{t("grants.scope")}</th>
                <td>{t(`grants.scope.${detail.grant.artifactScope}`)}</td>
              </tr>
              <tr>
                <th scope="row">{t("grants.issued")}</th>
                <td>{detail.grant.issuedAt}</td>
              </tr>
              <tr>
                <th scope="row">{t("grants.expires")}</th>
                <td>{detail.grant.expiresAt}</td>
              </tr>
              <tr>
                <th scope="row">{t("grants.status")}</th>
                <td>{t(`grants.status.${detail.grant.status}`)}</td>
              </tr>
            </tbody>
          </table>
          {canManage && detail.grant.status === "active" ? (
            <div className="button-row">
              <button type="button" disabled={action.busy} onClick={() => void revoke(detail.grant)}>
                {t("grants.revoke")}
              </button>
            </div>
          ) : null}

          {user.id === detail.grant.reviewerUserId && detail.grant.status === "active" ? (
            <>
              <h2>{t("grants.exerciseTitle")}</h2>
              <p>{t("grants.exerciseIntro")}</p>
              <div className="panel form-grid">
                <label>
                  {t("grants.matter")}
                  <select value={matterId} onChange={(e) => setMatterId(e.target.value)}>
                    {detail.grant.matterScope.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t("grants.artifactRef")}
                  <input value={artifactRef} onChange={(e) => setArtifactRef(e.target.value)} />
                </label>
                <label>
                  {t("grants.requestedScope")}
                  <select value={requestedScope} onChange={(e) => setRequestedScope(e.target.value as ArtifactScope)}>
                    {SCOPES.map((s) => (
                      <option key={s} value={s}>
                        {t(`grants.scope.${s}`)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="button-row">
                <button type="button" className="primary" disabled={action.busy || artifactRef.trim().length === 0} onClick={() => void exercise(detail.grant)}>
                  {t("grants.exercise")}
                </button>
              </div>
            </>
          ) : null}

          <h2>{t("grants.receiptsTitle")}</h2>
          {detail.receipts.length === 0 ? (
            <Empty>{t("grants.noReceipts")}</Empty>
          ) : (
            <table className="table" tabIndex={0}>
              <thead>
                <tr>
                  <th>{t("grants.artifact")}</th>
                  <th>{t("grants.scopeExercised")}</th>
                  <th>{t("grants.when")}</th>
                </tr>
              </thead>
              <tbody>
                {detail.receipts.map((r) => (
                  <tr key={r.receiptId}>
                    <td>{r.artifactRef}</td>
                    <td>{t(`grants.scope.${r.scopeExercised}`)}</td>
                    <td>{r.accessedAt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <h2>{t("grants.refusalsTitle")}</h2>
          {detail.refusals.length === 0 ? (
            <Empty>{t("grants.noRefusals")}</Empty>
          ) : (
            <table className="table" tabIndex={0}>
              <thead>
                <tr>
                  <th>{t("grants.actor")}</th>
                  <th>{t("grants.attempted")}</th>
                  <th>{t("grants.reasons")}</th>
                  <th>{t("grants.when")}</th>
                </tr>
              </thead>
              <tbody>
                {detail.refusals.map((r) => (
                  <tr key={r.refusalId}>
                    <td>{r.actorRef}</td>
                    <td>{r.attemptedAction}</td>
                    <td>{r.reasons.join(", ")}</td>
                    <td>{r.occurredAt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      ) : (
        <>
          {grants.length === 0 ? (
            <Empty>{t("grants.none")}</Empty>
          ) : (
            <table className="table" tabIndex={0}>
              <thead>
                <tr>
                  <th>{t("grants.reviewer")}</th>
                  <th>{t("grants.matters")}</th>
                  <th>{t("grants.scope")}</th>
                  <th>{t("grants.expires")}</th>
                  <th>{t("grants.status")}</th>
                  <th>{t("grants.open")}</th>
                </tr>
              </thead>
              <tbody>
                {grants.map((grant) => (
                  <tr key={grant.grantId}>
                    <td>{grant.reviewerUserId}</td>
                    <td>{grant.matterScope.join(", ")}</td>
                    <td>{t(`grants.scope.${grant.artifactScope}`)}</td>
                    <td>{grant.expiresAt}</td>
                    <td>{t(`grants.status.${grant.status}`)}</td>
                    <td>
                      <button type="button" className="link" disabled={action.busy} onClick={() => void openGrant(grant.grantId)}>
                        {t("grants.open")}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {canManage ? (
            <>
              <h2>{t("grants.issueTitle")}</h2>
              <div className="panel form-grid">
                <label>
                  {t("grants.reviewerId")}
                  <input value={reviewerId} onChange={(e) => setReviewerId(e.target.value)} />
                </label>
                <label>
                  {t("grants.matterIds")}
                  <input value={matterIds} onChange={(e) => setMatterIds(e.target.value)} />
                </label>
                <label>
                  {t("grants.scope")}
                  <select value={scope} onChange={(e) => setScope(e.target.value as ArtifactScope)}>
                    {SCOPES.map((s) => (
                      <option key={s} value={s}>
                        {t(`grants.scope.${s}`)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t("grants.expiresAt")}
                  <input type="datetime-local" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
                </label>
              </div>
              <p className="small muted">{t("grants.matterIdsHint")}</p>
              <div className="button-row">
                <button
                  type="button"
                  className="primary"
                  disabled={action.busy || reviewerId.trim().length === 0 || matterIds.trim().length === 0 || expiresAt.length === 0}
                  onClick={() => void issue()}
                >
                  {t("grants.issue")}
                </button>
              </div>
            </>
          ) : null}
        </>
      )}
    </section>
  );
}
