import { useState } from "react";
import { get, post } from "../api";
import { when } from "../messages";
import { Empty, Hash, LoadError, Notice, Tabs, useAction, useLoad } from "../ui";
import { useLang } from "../i18n";
import type { AuditChain, AuditEvent, RefusedActionRecord, ScheduledJob, OutboxEntry, SecurityLogEntry, User } from "../types";

function Chains(): React.JSX.Element {
  const { t } = useLang();
  const c = useLoad(() => get<{ chains: AuditChain[] }>("/api/audit/chains"), []);
  if (c.error) return <LoadError error={c.error} onRetry={c.reload} />;
  if (!c.data) return <p className="muted">{t("audit.checkingChains")}</p>;
  const bad = c.data.chains.filter((x) => !x.valid);
  return (
    <div>
      <p className={bad.length === 0 ? "chain-ok" : "chain-bad"}>
        {bad.length === 0 ? t("audit.allIntact", { count: String(c.data.chains.length) }) : t("audit.chainsFailed", { count: String(bad.length) })}
      </p>
      <table className="table" tabIndex={0}>
        <thead>
          <tr>
            <th>{t("audit.chain")}</th>
            <th className="num">{t("audit.events")}</th>
            <th>{t("audit.head")}</th>
            <th>{t("audit.state")}</th>
          </tr>
        </thead>
        <tbody>
          {c.data.chains.map((x) => (
            <tr key={x.scope}>
              <td>{x.scope === "system" ? t("audit.systemChain") : <a href={`#/matters/${x.scope.slice(7)}`}>{x.scope}</a>}</td>
              <td className="num">{x.head.seq}</td>
              <td>
                <Hash value={x.head.eventHash} />
              </td>
              <td>
                <span className={`verdict verdict-${x.valid ? "pass" : "block"}`}>{x.valid ? t("audit.intact") : x.errors[0]}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" onClick={c.reload}>
        {t("common.checkAgain")}
      </button>
    </div>
  );
}

function SystemEvents(): React.JSX.Element {
  const { t } = useLang();
  const e = useLoad(() => get<{ events: AuditEvent[] }>("/api/audit/events?scope=system"), []);
  if (e.error) return <LoadError error={e.error} onRetry={e.reload} />;
  if (!e.data) return <p className="muted">{t("common.loading")}</p>;
  return (
    <ol className="timeline">
      {[...e.data.events].reverse().map((x) => (
        <li key={x.eventId}>
          <span className="seq">{x.seq}</span>
          <span className="etype">{x.type.replaceAll("_", " ").replace(".", ": ")}</span>
          <span className="small">{summarize(x.payload)}</span>
          <span className="muted small">{when(x.occurredAt)}</span>
        </li>
      ))}
    </ol>
  );
}

function summarize(p: Record<string, unknown>): string {
  if (typeof p.email === "string") return `${p.email} ${Array.isArray(p.roles) ? `(${p.roles.join(", ")})` : ""}`;
  if (p.to && p.from) return `${JSON.stringify(p.from)} to ${JSON.stringify(p.to)}`;
  if (typeof p.policyId === "string") return `${p.policyId} version ${String(p.version)}`;
  if (typeof p.keyId === "string") return p.keyId;
  if (typeof p.newKeyId === "string") return `new key ${p.newKeyId}`;
  return "";
}

function SecurityLog(): React.JSX.Element {
  const { t } = useLang();
  const s = useLoad(() => get<{ entries: SecurityLogEntry[] }>("/api/audit/security-log"), []);
  if (s.error) return <LoadError error={s.error} onRetry={s.reload} />;
  if (!s.data) return <p className="muted">{t("common.loading")}</p>;
  if (s.data.entries.length === 0) return <Empty>{t("audit.noSecurity")}</Empty>;
  return (
    <table className="table" tabIndex={0}>
      <thead>
        <tr>
          <th>{t("audit.when")}</th>
          <th>{t("audit.event")}</th>
          <th>{t("audit.user")}</th>
          <th>{t("audit.address")}</th>
          <th>{t("audit.detail")}</th>
        </tr>
      </thead>
      <tbody>
        {s.data.entries.map((x) => (
          <tr key={x.id} className={/rejected|denied|lockout|failed/.test(x.kind) ? "row-alert" : undefined}>
            <td>{when(x.occurredAt)}</td>
            <td>{x.kind}</td>
            <td>
              <Hash value={x.userId} />
            </td>
            <td>{x.ip}</td>
            <td className="small">{JSON.stringify(x.detail)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Jobs(): React.JSX.Element {
  const { t } = useLang();
  const j = useLoad(() => get<{ jobs: ScheduledJob[]; outbox: OutboxEntry[] }>("/api/jobs"), []);
  const act = useAction();
  if (j.error) return <LoadError error={j.error} onRetry={j.reload} />;
  if (!j.data) return <p className="muted">{t("common.loading")}</p>;
  return (
    <div>
      <h3>{t("audit.scheduled")}</h3>
      {j.data.jobs.length === 0 ? <Empty>{t("audit.noneScheduled")}</Empty> : null}
      <ul className="rows">
        {j.data.jobs.map((x) => (
          <li key={x.id}>
            <span className={`verdict verdict-${x.status === "completed" ? "pass" : x.status === "denied" || x.status === "failed" ? "block" : "neutral"}`}>{x.status}</span>
            <span className="row-meta">
              {t("audit.runsAction", { when: when(x.run_at) })} <Hash value={x.action_id} />
              {x.result && x.result.reasons && x.result.reasons.length ? `: ${x.result.reasons.join(", ")}` : ""}
            </span>
            {x.status === "scheduled" ? (
              <button
                type="button"
                disabled={act.busy}
                onClick={() => {
                  if (window.confirm(t("audit.confirmCancelJob"))) {
                    act.run(() => post(`/api/jobs/${x.id}/cancel`, {}), t("audit.jobCancelled")).then((r) => r && j.reload());
                  }
                }}
              >
                {t("common.cancel")}
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      <Notice notice={act.notice} />
      <h3>{t("audit.outbox")}</h3>
      {j.data.outbox.length === 0 ? <Empty>{t("audit.nothingWaiting")}</Empty> : null}
      <ul className="rows">
        {j.data.outbox.map((x) => (
          <li key={x.id}>
            <span className="verdict verdict-neutral">{x.status}</span>
            <span className="row-meta">
              {t("audit.executionStatus", { status: x.execution_status, attempts: String(x.attempts) })}
              {x.last_error ? t("audit.lastError", { error: x.last_error }) : ""}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** RFC-080: the cross-cutting refusal record — everything the system refused, and why. */
function Refusals(): React.JSX.Element {
  const { t } = useLang();
  const r = useLoad(() => get<{ refusals: RefusedActionRecord[] }>("/api/refusals"), []);
  if (r.error) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <p className="muted">{t("common.loading")}</p>;
  return (
    <div>
      <p className="small muted">{t("refusals.intro")}</p>
      {r.data.refusals.length === 0 ? (
        <Empty>{t("refusals.none")}</Empty>
      ) : (
        <table className="table" tabIndex={0}>
          <thead>
            <tr>
              <th>{t("refusals.when")}</th>
              <th>{t("refusals.severity")}</th>
              <th>{t("refusals.actor")}</th>
              <th>{t("refusals.attempted")}</th>
              <th>{t("refusals.policy")}</th>
              <th>{t("refusals.reasons")}</th>
            </tr>
          </thead>
          <tbody>
            {r.data.refusals.map((x) => (
              <tr key={x.refusalId}>
                <td>{when(x.occurredAt)}</td>
                <td>
                  <span className={`verdict verdict-${x.severity === "authority" ? "block" : x.severity === "policy" ? "neutral" : "pass"}`}>{t(`refusals.severity.${x.severity}`)}</span>
                </td>
                <td>{x.actorRef}</td>
                <td>
                  {x.matterId ? <a href={`#/matters/${x.matterId}`}>{x.attemptedAction}</a> : x.attemptedAction}
                </td>
                <td>{x.refusingPolicy}</td>
                <td>{x.reasons.join(", ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <button type="button" onClick={r.reload}>
        {t("common.refresh")}
      </button>
    </div>
  );
}

/** Prometheus metrics (GET /api/metrics) as served to scrapers, for operators to inspect. */
function Metrics(): React.JSX.Element {
  const { t } = useLang();
  const m = useLoad(() => get<string>("/api/metrics"), []);
  if (m.error) return <LoadError error={m.error} onRetry={m.reload} />;
  if (!m.data) return <p className="muted">{t("common.loading")}</p>;
  return (
    <div>
      <p className="small muted">{t("audit.metricsNote")}</p>
      <pre className="code-block">{m.data}</pre>
      <button type="button" onClick={m.reload}>
        {t("common.refresh")}
      </button>
    </div>
  );
}

export function AuditPage({ user }: { user: User }): React.JSX.Element {
  const { t } = useLang();
  const can = (p: string): boolean => user.permissions.includes(p);
  const tabs = [
    ...(can("audit.read") ? [{ id: "chains", label: t("audit.chainsTab") }, { id: "system", label: t("audit.systemTab") }, { id: "security", label: t("audit.securityTab") }, { id: "metrics", label: t("audit.metricsTab") }] : []),
    ...(can("refusals.read") ? [{ id: "refusals", label: t("audit.refusalsTab") }] : []),
    ...(can("jobs.read") ? [{ id: "jobs", label: t("audit.jobsTab") }] : []),
  ];
  const [tab, setTab] = useState(tabs[0]?.id ?? "jobs");
  // A role with no audit access at all (walkthrough fix, 2026-12-30):
  // say which roles may view the audit trail instead of mounting a tab
  // whose only possible outcome is the server's bare refusal.
  if (tabs.length === 0) {
    return (
      <section>
        <h1>{t("audit.title")}</h1>
        <Empty>{t("audit.notPermitted")}</Empty>
      </section>
    );
  }
  return (
    <section>
      <h1>{t("audit.title")}</h1>
      <Tabs tabs={tabs} current={tab} onChange={setTab} />
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === "chains" ? <Chains /> : null}
        {tab === "system" ? <SystemEvents /> : null}
        {tab === "security" ? <SecurityLog /> : null}
        {tab === "metrics" ? <Metrics /> : null}
        {tab === "refusals" ? <Refusals /> : null}
        {tab === "jobs" ? <Jobs /> : null}
      </div>
    </section>
  );
}
