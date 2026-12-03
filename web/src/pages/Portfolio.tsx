import { get } from "../api";
import { actionLabel } from "../messages";
import { useLang } from "../i18n";
import { Empty, LoadError, Status, useLoad } from "../ui";
import type { PortfolioBoard, PortfolioQueueItem } from "../types";

// Cross-matter portfolio operations board (A7): operational state across
// every matter the user may see — counts, ages and queues only. There is no
// composite score and no per-matter health index, by design.

const QUEUES = [
  "awaitingSubmission",
  "awaitingApproval",
  "awaitingRedactionReview",
  "awaitingConsent",
  "blockedByFindings",
  "readyToRelease",
] as const;

function QueueTable({ items }: { items: PortfolioQueueItem[] }): React.JSX.Element {
  const { t } = useLang();
  if (items.length === 0) return <Empty>{t("portfolio.queueEmpty")}</Empty>;
  return (
    <table className="table" tabIndex={0}>
      <thead>
        <tr>
          <th>{t("portfolio.col.matter")}</th>
          <th>{t("portfolio.col.action")}</th>
          <th>{t("portfolio.col.state")}</th>
          <th>{t("portfolio.col.age")}</th>
        </tr>
      </thead>
      <tbody>
        {items.map((q) => (
          <tr key={`${q.matterId}-${q.actionId}`}>
            <td>
              <a href={`#/matters/${q.matterId}`}>{q.matterReference}</a>
            </td>
            <td>
              <a href={`#/matters/${q.matterId}/actions/${q.actionId}`}>{q.actionTitle}</a>{" "}
              <span className="small muted">{actionLabel(q.actionType)}</span>
            </td>
            <td>
              <Status value={q.actionStatus} />
            </td>
            <td>{t("portfolio.ageDays", { n: String(q.ageDays) })}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function PortfolioPage(): React.JSX.Element {
  const { t } = useLang();
  const board = useLoad(() => get<PortfolioBoard>("/api/portfolio"), []);
  if (board.error) return <LoadError error={board.error} onRetry={board.reload} />;
  if (!board.data) return <p className="muted">{t("common.loading")}</p>;
  const b = board.data;
  const actionStates = Object.entries(b.totals.actionsByStatus).sort((x, y) => x[0].localeCompare(y[0]));
  return (
    <section>
      <h1>{t("portfolio.title")}</h1>
      <p className="muted">{t("portfolio.intro")}</p>
      <p>
        {t("portfolio.totals", { open: String(b.totals.mattersOpen), closed: String(b.totals.mattersClosed) })}
        {actionStates.length > 0 ? (
          <span className="muted">
            {" · "}
            {actionStates.map(([status, n]) => `${status}: ${n}`).join(" · ")}
          </span>
        ) : null}
      </p>

      <h2>{t("portfolio.mattersTitle")}</h2>
      {b.matters.length === 0 ? (
        <Empty>{t("portfolio.noMatters")}</Empty>
      ) : (
        <table className="table" tabIndex={0}>
          <thead>
            <tr>
              <th>{t("portfolio.col.matter")}</th>
              <th>{t("portfolio.col.state")}</th>
              <th>{t("portfolio.col.openActions")}</th>
              <th>{t("portfolio.col.delivered")}</th>
              <th>{t("portfolio.col.blocking")}</th>
              <th>{t("portfolio.col.oldest")}</th>
            </tr>
          </thead>
          <tbody>
            {b.matters.map((m) => (
              <tr key={m.id}>
                <td>
                  <a href={`#/matters/${m.id}`}>{m.reference}</a> <span className="small muted">{m.title}</span>
                </td>
                <td>
                  <Status value={m.status} />
                </td>
                <td>{m.openActions}</td>
                <td>{m.deliveredActions}</td>
                <td>{m.blockingItems}</td>
                <td>{m.oldestOpenActionAgeDays === null ? "—" : t("portfolio.ageDays", { n: String(m.oldestOpenActionAgeDays) })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {QUEUES.map((q) => (
        <div key={q}>
          <h2>
            {t(`portfolio.queue.${q}`)} <span className="muted">({b.counts[q] ?? 0})</span>
          </h2>
          <QueueTable items={b.queues[q]} />
        </div>
      ))}
    </section>
  );
}
