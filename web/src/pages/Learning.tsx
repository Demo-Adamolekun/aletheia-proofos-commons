import { useState } from "react";
import { get, post } from "../api";
import { useLang } from "../i18n";
import { Empty, Hash, LoadError, Notice, useAction, useLoad } from "../ui";
import type { LearningGenerateResponse, LearningReport, LearningReportResponse, LearningReportsResponse, User } from "../types";

// Learning Signals page (RFC-046): the institution's aggregate learning
// report. Patterns over matters and processes only — no person is named,
// ranked, or scored anywhere in this view, and any group smaller than the
// cohort floor is shown as withheld, never partially shown. The report
// recommends actions to process owners; it changes nothing itself.
export function LearningPage({ user }: { user: User }): React.JSX.Element {
  const { t } = useLang();
  const canManage = user.permissions.includes("learning.manage");
  const live = useLoad(() => get<LearningReportResponse>("/api/learning/report"), []);
  const snapshots = useLoad(() => get<LearningReportsResponse>("/api/learning/reports"), []);
  const [opened, setOpened] = useState<LearningReport | null>(null);
  const action = useAction();

  if (live.error) return <LoadError error={live.error} onRetry={live.reload} />;
  if (!live.data) return <p className="muted">{t("learning.loading")}</p>;
  const report = opened ?? live.data.report;

  const openSnapshot = async (reportId: string): Promise<void> => {
    const res = await action.run(() => get<LearningReportResponse>(`/api/learning/reports/${reportId}`));
    if (res) setOpened(res.report);
  };
  const generate = async (): Promise<void> => {
    const res = await action.run(
      () => post<LearningGenerateResponse>("/api/learning/reports", {}),
      (r) => (r.created ? t("learning.generated") : t("learning.alreadyStored")),
    );
    if (res) {
      setOpened(res.report);
      snapshots.reload();
    }
  };

  const bandGroups = Object.entries(report.benchmarks.bandDistributions);
  return (
    <section>
      <h1>{t("learning.title")}</h1>
      <p className="lede">{t("learning.intro")}</p>
      <p className="notice notice-info">{t("learning.notice")}</p>
      <Notice notice={action.notice} onClose={() => action.setNotice(null)} />
      <p className="muted">
        {t("learning.floor", { matters: String(report.cohortFloor.minMatters), contributors: String(report.cohortFloor.minContributors) })} · {t("learning.period", { start: report.periodStart.slice(0, 10), end: report.periodEnd.slice(0, 10) })}
        {opened ? (
          <>
            {" · "}
            <button type="button" className="link" onClick={() => setOpened(null)}>
              {t("learning.backToLive")}
            </button>
          </>
        ) : null}
      </p>

      <h2>{t("learning.signalsTitle")}</h2>
      {report.signals.length === 0 ? (
        <Empty>{t("learning.noSignals")}</Empty>
      ) : (
        <table className="table" tabIndex={0}>
          <thead>
            <tr>
              <th>{t("learning.signal")}</th>
              <th>{t("learning.severity")}</th>
              <th>{t("learning.summary")}</th>
              <th>{t("learning.action")}</th>
            </tr>
          </thead>
          <tbody>
            {report.signals.map((signal) => (
              <tr key={signal.signalType}>
                <th scope="row">{t(`learning.type.${signal.signalType}`)}</th>
                <td>{t(`learning.severity.${signal.severity}`)}</td>
                <td>
                  {signal.signalSummary}
                  <div className="small muted">
                    {t("learning.counts", {
                      matters: String(signal.sourceCounts.matters),
                      operations: String(signal.sourceCounts.editorialOperations),
                      deltas: String(signal.sourceCounts.editDeltas),
                      blocked: String(signal.sourceCounts.blockedExports),
                    })}
                  </div>
                </td>
                <td>{signal.recommendedAction}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h2>{t("learning.benchmarksTitle")}</h2>
      {bandGroups.length === 0 ? (
        <Empty>{t("learning.noBenchmarks")}</Empty>
      ) : (
        bandGroups.map(([group, bands]) => (
          <table className="table" tabIndex={0} key={group}>
            <thead>
              <tr>
                <th>{t(`learning.band.${group}`)}</th>
                <th>{t("learning.count")}</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(bands).map(([band, count]) => (
                <tr key={band}>
                  <th scope="row">{band}</th>
                  <td>{count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ))
      )}

      <h2>{t("learning.suppressedTitle")}</h2>
      {report.suppressedCells.length === 0 ? (
        <Empty>{t("learning.noSuppressed")}</Empty>
      ) : (
        <>
          <p>{t("learning.suppressedIntro")}</p>
          <ul>
            {report.suppressedCells.map((cell) => (
              <li key={cell}>{cell === "benchmarks" ? t("learning.type.benchmarks") : t(`learning.type.${cell}`)}</li>
            ))}
          </ul>
        </>
      )}

      <h2>{t("learning.snapshotsTitle")}</h2>
      {canManage ? (
        <div className="button-row">
          <button type="button" className="primary" disabled={action.busy} onClick={() => void generate()}>
            {t("learning.generate")}
          </button>
        </div>
      ) : null}
      {snapshots.error ? (
        <LoadError error={snapshots.error} onRetry={snapshots.reload} />
      ) : !snapshots.data ? (
        <p className="muted">{t("learning.loading")}</p>
      ) : snapshots.data.reports.length === 0 ? (
        <Empty>{t("learning.noSnapshots")}</Empty>
      ) : (
        <table className="table" tabIndex={0}>
          <thead>
            <tr>
              <th>{t("learning.periodColumn")}</th>
              <th>{t("learning.signalsColumn")}</th>
              <th>{t("learning.hash")}</th>
              <th>{t("learning.open")}</th>
            </tr>
          </thead>
          <tbody>
            {snapshots.data.reports.map((summary) => (
              <tr key={summary.reportId}>
                <td>
                  {summary.periodStart.slice(0, 10)} → {summary.periodEnd.slice(0, 10)}
                </td>
                <td>
                  {summary.signalCount} / {summary.suppressedCount} {t("learning.suppressedShort")}
                </td>
                <td>
                  <Hash value={summary.reportHash} />
                </td>
                <td>
                  <button type="button" className="link" disabled={action.busy} onClick={() => void openSnapshot(summary.reportId)}>
                    {t("learning.open")}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="small muted">
        {t("learning.reportId")}: {report.reportId} · <Hash value={report.contentHash} />
      </p>
    </section>
  );
}
