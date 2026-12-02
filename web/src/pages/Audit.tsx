import { useState } from "react";
import { get, post } from "../api";
import { when } from "../messages";
import { Empty, Hash, LoadError, Notice, Tabs, errorText, useAction, useLoad } from "../ui";
import { useLang } from "../i18n";
import type { AuditChain, AuditEvent, ScheduledJob, OutboxEntry, SecurityLogEntry, User } from "../types";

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

/** Correlation lookup (RFC-066): every record carrying one reference code, in order. */
function CorrelationLookup(): React.JSX.Element {
  const { t } = useLang();
  const [code, setCode] = useState("");
  const [events, setEvents] = useState<AuditEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lookup = async (): Promise<void> => {
    const id = code.trim();
    if (!id) return;
    setBusy(true);
    setError(null);
    try {
      const r = await get<{ correlationId: string; events: AuditEvent[] }>(`/api/audit/correlation/${encodeURIComponent(id)}`);
      setEvents(r.events);
    } catch (err) {
      setEvents(null);
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <p className="small muted">{t("audit.correlationNote")}</p>
      <div className="row">
        <label>
          {t("audit.correlationLabel")}
          <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="corr_…" size={36} />
        </label>
        <button type="button" disabled={busy || code.trim().length === 0} onClick={() => void lookup()}>
          {t("audit.correlationLookup")}
        </button>
      </div>
      {error ? <p className="chain-bad">{error}</p> : null}
      {events !== null && events.length === 0 ? <Empty>{t("audit.correlationNone")}</Empty> : null}
      {events !== null && events.length > 0 ? (
        <ol className="timeline">
          {events.map((x) => (
            <li key={x.eventId}>
              <span className="seq">{x.seq}</span>
              <span className="etype">{x.type.replaceAll("_", " ").replace(".", ": ")}</span>
              <span className="muted small">{when(x.occurredAt)}</span>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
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

interface ReadinessCheckView {
  checkId: string;
  result: string;
  evidenceRef: string | null;
  checkedAt: string;
  maxAgeSeconds: number;
}
interface ReadinessView {
  envelope: { payload: { recordId: string; computedAt: string; state: string; stateDefinition: string; checks: ReadinessCheckView[] } };
  state: string;
}

/**
 * Operational Readiness Mirror (RFC-065): the current signed readiness
 * record with its state recomputed at read time, and the full history —
 * including every not-ready period. "Ready" is always rendered with its
 * definition: ready to request Proof Spine evaluation, and nothing more.
 */
function Readiness(): React.JSX.Element {
  const { t } = useLang();
  const cur = useLoad(() => get<{ readiness: ReadinessView | null; stateDefinition: string }>("/api/readiness"), []);
  const hist = useLoad(() => get<{ history: ReadinessView[] }>("/api/readiness/history"), []);
  if (cur.error) return <LoadError error={cur.error} onRetry={cur.reload} />;
  if (!cur.data) return <p className="muted">{t("common.loading")}</p>;
  const r = cur.data.readiness;
  return (
    <div>
      <p className="small muted">{t("audit.readinessNote")}</p>
      {!r ? (
        <Empty>{t("audit.readinessNone")}</Empty>
      ) : (
        <div>
          <p>
            <span className={`verdict ${r.state === "ready" ? "verdict-pass" : "verdict-neutral"}`}>{t("audit.readinessState", { state: r.state })}</span>{" "}
            <span className="row-meta">{r.envelope.payload.stateDefinition}</span>
          </p>
          <table className="table">
            <thead>
              <tr>
                <th>{t("audit.readinessCheck")}</th>
                <th>{t("audit.readinessResult")}</th>
                <th>{t("audit.readinessCheckedAt")}</th>
                <th>{t("audit.readinessEvidence")}</th>
              </tr>
            </thead>
            <tbody>
              {r.envelope.payload.checks.map((c) => (
                <tr key={c.checkId}>
                  <td>{c.checkId}</td>
                  <td>{c.result}</td>
                  <td>{when(c.checkedAt)}</td>
                  <td>{c.evidenceRef ?? t("audit.readinessNoEvidence")}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {hist.data && hist.data.history.length > 0 ? (
            <div>
              <h3>{t("audit.readinessHistory")}</h3>
              <ul className="list">
                {hist.data.history.map((h) => (
                  <li key={h.envelope.payload.recordId}>
                    <span className="row-meta">{when(h.envelope.payload.computedAt)}</span> <span>{t("audit.readinessState", { state: h.state })}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

export function AuditPage({ user }: { user: User }): React.JSX.Element {
  const { t } = useLang();
  const can = (p: string): boolean => user.permissions.includes(p);
  const tabs = [
    ...(can("audit.read") ? [{ id: "chains", label: t("audit.chainsTab") }, { id: "system", label: t("audit.systemTab") }, { id: "correlation", label: t("audit.correlationTab") }, { id: "security", label: t("audit.securityTab") }, { id: "metrics", label: t("audit.metricsTab") }, { id: "readiness", label: t("audit.readinessTab") }] : []),
    ...(can("jobs.read") ? [{ id: "jobs", label: t("audit.jobsTab") }] : []),
  ];
  const [tab, setTab] = useState(tabs[0]?.id ?? "jobs");
  return (
    <section>
      <h1>{t("audit.title")}</h1>
      <Tabs tabs={tabs} current={tab} onChange={setTab} />
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === "chains" ? <Chains /> : null}
        {tab === "system" ? <SystemEvents /> : null}
        {tab === "correlation" ? <CorrelationLookup /> : null}
        {tab === "security" ? <SecurityLog /> : null}
        {tab === "metrics" ? <Metrics /> : null}
        {tab === "readiness" ? <Readiness /> : null}
        {tab === "jobs" ? <Jobs /> : null}
      </div>
    </section>
  );
}
