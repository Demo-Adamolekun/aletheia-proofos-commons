import { useEffect, useState } from "react";
import { download, get, patch, post } from "../api";
import { actionLabel, categoryLabel, originLabel, recipientLabel, reason as reasonText, when } from "../messages";
import { Empty, Field, Hash, LoadError, Loading, Notice, Status, SyntheticTag, Tabs, errorText, useAction, useLoad } from "../ui";
import { navigate } from "../nav";
import { useLang } from "../i18n";
import type { ActionProposal, ActionView, AdminUser, Consent, Deliberation, EvaluationEnvelope, LedgerRecord, MatterAcl, MatterControlCoverage, MatterDetail, MatterEvent, MatterReadiness, MatterView, Meta, PackagePreview, ProposalDecision, Receipt, Recommendation, RefusedActionRecord, ReplayRecord, User } from "../types";
import { ReadinessChecklist } from "./Readiness";

const ACTION_DEFAULT_RECIPIENT: Record<string, string> = { send_client_notice: "client", release_records_to_third_party: "third_party", submit_agency_filing: "agency" };

function NewActionForm({ matter, meta, initial, onCreated, onCancel }: { matter: MatterView; meta: Meta | null; initial: Recommendation | null; onCreated: (a: ActionView) => void; onCancel: () => void }): React.JSX.Element {
  const { t } = useLang();
  const [form, setForm] = useState(() => ({
    type: initial?.proposedActionType ?? "send_client_notice",
    title: initial ? initial.summary.slice(0, 120) : "",
    // The map covers every action type the server can send; "client" is an unreachable fallback for the type checker.
    recipientKind: initial?.proposedRecipientKind ?? ACTION_DEFAULT_RECIPIENT[initial?.proposedActionType ?? "send_client_notice"] ?? "client",
    recipientName: initial?.proposedRecipientKind === "client" || !initial ? matter.clientName : "",
    recipientAddress: "",
    content: initial?.draftContent ?? "",
  }));
  const { busy, notice, run } = useAction();
  const set =
    (k: "title" | "recipientKind" | "recipientName" | "recipientAddress" | "content") =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>): void =>
      setForm({ ...form, [k]: e.target.value });
  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    const res = await run(() =>
      post<{ action: ActionView }>(`/api/matters/${matter.id}/actions`, {
        type: form.type,
        title: form.title,
        recipient: { kind: form.recipientKind, name: form.recipientName, address: form.recipientAddress },
        content: form.content,
        recommendationId: initial?.id ?? null,
      }),
    );
    if (res) onCreated(res.action);
  };
  return (
    <form className="panel form-grid" onSubmit={submit}>
      <h3>{initial ? t("matter.draftFromSuggestion") : t("matter.draftAction")}</h3>
      <Field label={t("matter.kindOfAction")} id="a-type">
        <select id="a-type" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value, recipientKind: ACTION_DEFAULT_RECIPIENT[e.target.value] ?? "client" })}>
          {(meta?.actionTypes ?? ["send_client_notice", "release_records_to_third_party", "submit_agency_filing"]).map((ty) => (
            <option key={ty} value={ty}>
              {actionLabel(ty)}
            </option>
          ))}
        </select>
      </Field>
      <Field label={t("matter.titleLabel")} id="a-title">
        <input id="a-title" value={form.title} onChange={set("title")} required maxLength={200} />
      </Field>
      <div className="row3">
        <Field label={t("matter.recipientType")} id="a-rkind">
          <select id="a-rkind" value={form.recipientKind} onChange={set("recipientKind")}>
            {["client", "third_party", "agency"].map((k) => (
              <option key={k} value={k}>
                {recipientLabel(k)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("matter.recipientName")} id="a-rname">
          <input id="a-rname" value={form.recipientName} onChange={set("recipientName")} required maxLength={200} />
        </Field>
        <Field label={t("matter.recipientAddress")} id="a-raddr">
          <input id="a-raddr" value={form.recipientAddress} onChange={set("recipientAddress")} required maxLength={500} />
        </Field>
      </div>
      <Field label={t("matter.docToRelease")} id="a-content" hint={t("matter.docHint")}>
        <textarea id="a-content" className="document-input" rows={12} value={form.content} onChange={set("content")} required />
      </Field>
      <Notice notice={notice} />
      <div className="actions">
        <button type="submit" className="primary" disabled={busy}>
          {busy ? t("matter.saving") : t("matter.saveDraft")}
        </button>
        <button type="button" onClick={onCancel}>
          {t("common.cancel")}
        </button>
      </div>
    </form>
  );
}

function ProposalsSection({ user, meta, matter, proposals, reload }: { user: User; meta: Meta | null; matter: MatterView; proposals: ActionProposal[]; reload: () => void }): React.JSX.Element {
  const { t } = useLang();
  const can = (p: string): boolean => user.permissions.includes(p);
  const open = matter.status === "open";
  const [items, setItems] = useState<ActionProposal[]>(proposals);
  useEffect(() => {
    setItems(proposals);
  }, [proposals]);
  const refresh = async (): Promise<void> => {
    try {
      const res = await get<{ proposals: ActionProposal[] }>(`/api/matters/${matter.id}/proposals`);
      setItems(res.proposals);
    } catch {
      // Keep the matter-detail copy already on screen.
    }
  };
  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matter.id]);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ proposedAction: "", actionType: "", purpose: "", consentBasis: "", expectedBenefit: "", evidenceBasis: "", requiredArtifacts: "", requiredApprovals: "", blockedUntil: "", risksReduced: "", risksIntroduced: "" });
  const create = useAction();
  const lines = (s: string): string[] => s.split("\n").map((x) => x.trim()).filter((x) => x.length > 0);
  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    const res = await create.run(
      () =>
        post(`/api/matters/${matter.id}/proposals`, {
          proposedAction: form.proposedAction,
          actionType: form.actionType === "" ? null : form.actionType,
          purpose: form.purpose,
          consentBasis: form.consentBasis,
          expectedBenefit: form.expectedBenefit,
          evidenceBasis: lines(form.evidenceBasis),
          requiredArtifacts: lines(form.requiredArtifacts),
          requiredApprovals: lines(form.requiredApprovals),
          blockedUntil: lines(form.blockedUntil),
          risksReduced: lines(form.risksReduced),
          risksIntroduced: lines(form.risksIntroduced),
        }),
      t("proposals.recorded"),
    );
    if (res) {
      setCreating(false);
      await refresh();
      reload();
    }
  };
  const set =
    (k: keyof typeof form) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>): void =>
      setForm({ ...form, [k]: e.target.value });
  return (
    <section>
      <div className="section-head">
        <h2>{t("proposals.heading")}</h2>
        {can("proposals.create") && open ? (
          <button type="button" onClick={() => setCreating(!creating)}>
            {t("proposals.new")}
          </button>
        ) : null}
      </div>
      <p className="muted small">{t("proposals.note")}</p>
      <Notice notice={create.notice} />
      {creating ? (
        <form onSubmit={submit}>
          <Field label={t("proposals.action")} id="p-action">
            <input value={form.proposedAction} onChange={set("proposedAction")} required />
          </Field>
          <Field label={t("proposals.governedAction")} id="p-action-type" hint={t("proposals.governedActionHelp")}>
            <select id="p-action-type" value={form.actionType} onChange={set("actionType")}>
              <option value="">{t("proposals.governedActionNone")}</option>
              {(meta?.actionTypes ?? ["send_client_notice", "release_records_to_third_party", "submit_agency_filing"]).map((ty) => (
                <option key={ty} value={ty}>
                  {actionLabel(ty)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("proposals.purpose")} id="p-purpose">
            <textarea value={form.purpose} onChange={set("purpose")} required />
          </Field>
          <Field label={t("proposals.consentBasis")} id="p-consent">
            <input value={form.consentBasis} onChange={set("consentBasis")} required />
          </Field>
          <Field label={t("proposals.expectedBenefit")} id="p-benefit">
            <input value={form.expectedBenefit} onChange={set("expectedBenefit")} required />
          </Field>
          <Field label={t("proposals.evidenceBasis")} id="p-evidence">
            <textarea value={form.evidenceBasis} onChange={set("evidenceBasis")} />
          </Field>
          <Field label={t("proposals.requiredArtifacts")} id="p-artifacts">
            <textarea value={form.requiredArtifacts} onChange={set("requiredArtifacts")} />
          </Field>
          <Field label={t("proposals.requiredApprovals")} id="p-approvals">
            <textarea value={form.requiredApprovals} onChange={set("requiredApprovals")} />
          </Field>
          <Field label={t("proposals.blockedUntil")} id="p-blocked">
            <textarea value={form.blockedUntil} onChange={set("blockedUntil")} />
          </Field>
          <Field label={t("proposals.risksReduced")} id="p-risks-reduced">
            <textarea value={form.risksReduced} onChange={set("risksReduced")} />
          </Field>
          <Field label={t("proposals.risksIntroduced")} id="p-risks-introduced">
            <textarea value={form.risksIntroduced} onChange={set("risksIntroduced")} />
          </Field>
          <button type="submit" disabled={create.busy}>
            {t("proposals.save")}
          </button>
        </form>
      ) : null}
      {items.length === 0 ? <Empty>{t("proposals.none")}</Empty> : null}
      {items.map((p) => (
        <ProposalCard
          key={p.proposalId}
          user={user}
          proposal={p}
          reload={() => {
            void refresh();
            reload();
          }}
        />
      ))}
    </section>
  );
}

function ProposalCard({ user, proposal, reload }: { user: User; proposal: ActionProposal; reload: () => void }): React.JSX.Element {
  const { t } = useLang();
  const can = (p: string): boolean => user.permissions.includes(p);
  const [reason, setReason] = useState("");
  const [override, setOverride] = useState(false);
  const [record, setRecord] = useState<ProposalDecision[] | null>(null);
  const [recordOpen, setRecordOpen] = useState(false);
  const decide = useAction();
  const toggleRecord = async (): Promise<void> => {
    if (!recordOpen && record === null) {
      try {
        const res = await get<{ proposal: ActionProposal; decisions: ProposalDecision[] }>(`/api/proposals/${proposal.proposalId}`);
        setRecord(res.decisions);
      } catch {
        setRecord([]);
      }
    }
    setRecordOpen(!recordOpen);
  };
  const statusText = t(`proposals.status.${proposal.status}`);
  const run = (decision: "accepted" | "rejected" | "superseded") => async (): Promise<void> => {
    const res = await decide.run(
      () => post(`/api/proposals/${proposal.proposalId}/decide`, { decision, reason, overrideUnsupported: override }),
      t("proposals.decisionRecorded"),
    );
    if (res) reload();
  };
  return (
    <article className="suggestion">
      <header>
        <strong>{proposal.proposedAction}</strong>
        <span className={proposal.supportLabel === "unsupported" ? "source source-ai" : "source"}>{proposal.supportLabel === "unsupported" ? t("proposals.unsupported") : t("proposals.supported")}</span>
      </header>
      <p>{proposal.purpose}</p>
      {proposal.blockedUntil.length ? (
        <ul className="risks">
          {proposal.blockedUntil.map((b) => (
            <li key={b}>{b}</li>
          ))}
        </ul>
      ) : null}
      <footer>
        <span className="muted small">
          {statusText} · {when(proposal.createdAt)}
        </span>
        {proposal.status !== "proposed" ? (
          <button type="button" onClick={toggleRecord}>
            {t("proposals.decisionRecord")}
          </button>
        ) : null}
      </footer>
      {recordOpen ? (
        <div>
          {record === null || record.length === 0 ? (
            <p className="muted small">{t("proposals.noDecisions")}</p>
          ) : (
            record.map((d) => (
              <div key={d.decisionId}>
                <p className="muted small">{t("proposals.decidedBy", { name: d.decidedBy, when: when(d.decidedAt) })}</p>
                <p>{d.reason}</p>
                {d.overridesUnsupported ? <p className="muted small">{t("proposals.overrideRecorded")}</p> : null}
              </div>
            ))
          )}
        </div>
      ) : null}
      {proposal.status === "proposed" && can("proposals.decide") ? (
        <div>
          <Field label={t("proposals.reason")} id="p-reason">
            <input value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          {proposal.supportLabel === "unsupported" ? (
            <label>
              <input type="checkbox" checked={override} onChange={(e) => setOverride(e.target.checked)} /> {t("proposals.override")}
            </label>
          ) : null}
          <div className="button-row">
            <button type="button" disabled={decide.busy || reason.trim().length === 0} onClick={run("accepted")}>
              {t("proposals.decision.accepted")}
            </button>
            <button type="button" disabled={decide.busy || reason.trim().length === 0} onClick={run("rejected")}>
              {t("proposals.decision.rejected")}
            </button>
            <button type="button" disabled={decide.busy || reason.trim().length === 0} onClick={run("superseded")}>
              {t("proposals.decision.superseded")}
            </button>
          </div>
          <Notice notice={decide.notice} />
        </div>
      ) : null}
    </article>
  );
}

function WorkTab({ user, meta, detail, reload }: { user: User; meta: Meta | null; detail: MatterDetail; reload: () => void }): React.JSX.Element {
  const { t } = useLang();
  const { matter, recommendations, actions, proposals } = detail;
  const [drafting, setDrafting] = useState<Recommendation | "blank" | null>(null);
  const gen = useAction();
  // Which advisor is generating right now, so its button can say so
  // (walkthrough fix, 2026-12-30): generation previously disabled the
  // buttons silently and the suggestion surfaced only after a reload.
  const [genAdvisor, setGenAdvisor] = useState<string | null>(null);
  const can = (p: string): boolean => user.permissions.includes(p);
  const open = matter.status === "open";
  const advisors = meta?.advisors ?? [];
  return (
    <div className="work">
      <section>
        <div className="section-head">
          <h2>{t("matter.proposedActions")}</h2>
          {can("actions.create") && open ? (
            <button type="button" onClick={() => setDrafting("blank")}>
              {t("matter.draftAction")}
            </button>
          ) : null}
        </div>
        {drafting ? (
          <NewActionForm
            matter={matter}
            meta={meta}
            initial={drafting === "blank" ? null : drafting}
            onCancel={() => setDrafting(null)}
            onCreated={(a) => navigate(`/matters/${matter.id}/actions/${a.id}`)}
          />
        ) : null}
        {actions.length === 0 ? <Empty>{t("matter.noActions")}</Empty> : null}
        <ul className="rows">
          {actions.map((a) => (
            <li key={a.id}>
              <a href={`#/matters/${matter.id}/actions/${a.id}`} className="row-title">
                {a.title}
              </a>
              <span className="row-meta">
                {t("matter.actionRow", { label: actionLabel(a.type), name: a.recipient.name, rev: String(a.revision) })}
              </span>
              <Status value={a.status} />
            </li>
          ))}
        </ul>
      </section>

      <section id="advisor-suggestions">
        <div className="section-head">
          <h2>{t("matter.advisorSuggestions")}</h2>
          {can("recommendations.create") && open ? (
            <div className="button-row">
              {advisors.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  disabled={gen.busy}
                  onClick={() => {
                    setGenAdvisor(a.id);
                    void gen
                      .run(() => post(`/api/matters/${matter.id}/recommendations/generate`, { advisor: a.id }), t("matter.suggestionRecorded"))
                      .then((r) => r && reload())
                      .finally(() => setGenAdvisor(null));
                  }}
                >
                  {gen.busy && genAdvisor === a.id ? t("matter.generating") : a.isAiModel ? t("matter.askAi") : t("matter.templateSuggestion")}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <p className="muted small">{t("matter.suggestionsNote")}</p>
        <Notice notice={gen.notice} />
        {recommendations.length === 0 ? <Empty>{t("matter.noSuggestions")}</Empty> : null}
        {recommendations.map((r) => (
          <article key={r.id} className="suggestion">
            <header>
              <strong>{r.summary}</strong>
              <span className={r.source.isAiModel ? "source source-ai" : "source"}>
                {r.source.isAiModel ? t("action.sourceAi", { model: r.source.model ?? "" }) : r.source.kind === "human" ? t("action.sourceHuman") : t("action.sourceTemplate")}
              </span>
            </header>
            <p>{r.rationale}</p>
            {r.risks.length ? (
              <ul className="risks">
                {r.risks.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            ) : null}
            <footer>
              <span className="muted small">{when(r.createdAt)}</span>
              {r.draftContent && can("actions.create") && open ? (
                <button type="button" onClick={() => setDrafting(r)}>
                  {t("matter.useAsDraft")}
                </button>
              ) : null}
            </footer>
          </article>
        ))}
      </section>

      <DeliberationSection user={user} meta={meta} matter={matter} />
      <ProposalsSection user={user} meta={meta} matter={matter} proposals={proposals} reload={reload} />
      <ControlCoverageSection user={user} matter={matter} />
      <RefusalsSection user={user} matter={matter} />
    </div>
  );
}

/** RFC-073: typed advisory deliberation — the synthesis with dissent shown as dissent, and each role's contribution with its provenance. */
function DeliberationSection({ user, meta, matter }: { user: User; meta: Meta | null; matter: MatterView }): React.JSX.Element {
  const { t } = useLang();
  const can = (p: string): boolean => user.permissions.includes(p);
  const open = matter.status === "open";
  const advisors = meta?.advisors ?? [];
  const list = useLoad(() => get<{ deliberations: Deliberation[] }>(`/api/matters/${matter.id}/deliberations`), [matter.id]);
  const run = useAction();
  const [runAdvisor, setRunAdvisor] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const deliberations = list.data?.deliberations ?? [];
  return (
    <section>
      <div className="section-head">
        <h2>{t("delib.heading")}</h2>
        {can("recommendations.create") && open ? (
          <div className="button-row">
            {advisors.map((a) => (
              <button
                key={a.id}
                type="button"
                disabled={run.busy}
                onClick={() => {
                  setRunAdvisor(a.id);
                  void run
                    .run(() => post(`/api/matters/${matter.id}/deliberations`, { advisor: a.id }), t("delib.recorded"))
                    .then((r) => r && list.reload())
                    .finally(() => setRunAdvisor(null));
                }}
              >
                {run.busy && runAdvisor === a.id ? t("delib.generating") : a.isAiModel ? t("delib.run") : t("delib.runTemplate")}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <p className="muted small">{t("delib.note")}</p>
      <p className="muted small">{t("delib.provenance")}</p>
      <Notice notice={run.notice} />
      {list.error ? <LoadError error={list.error} onRetry={list.reload} /> : null}
      {!list.data && !list.error ? <Loading label={t("common.loading")} /> : null}
      {list.data && deliberations.length === 0 ? <Empty>{t("delib.none")}</Empty> : null}
      {deliberations.map((d) => (
        <article key={d.id} className="suggestion">
          <header>
            <strong>{d.synthesis.agreementSummary}</strong>
            <span className="source">{t("delib.producerRule")}</span>
          </header>
          <p>
            <span className={d.dissentPresent ? "verdict verdict-block" : "verdict verdict-pass"}>{d.dissentPresent ? t("delib.dissent") : t("delib.noDissent")}</span>{" "}
            <span className="muted small">
              {t("delib.candidatePath")}: {d.source.name}@{d.source.version} ·{" "}
              {d.source.isAiModel ? t("action.sourceAi", { model: d.source.model ?? "" }) : d.source.kind === "human" ? t("action.sourceHuman") : t("action.sourceTemplate")} · {t("delib.snapshot")}: {d.snapshotHash.slice(0, 12)}… · {when(d.createdAt)}
            </span>
          </p>
          {d.synthesis.dissent.present ? (
            <ul className="risks">
              {d.synthesis.dissent.statements.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          ) : null}
          {d.synthesis.disagreementRegister.map((entry) => (
            <div key={entry.topic}>
              <p className="muted small">{t("delib.register")}</p>
              <ul className="rows">
                {entry.positions.map((p) => (
                  <li key={p.roleKey}>
                    <span>{p.roleName}</span>
                    <span className="row-meta">
                      {t(`delib.stance.${p.stance}`)} — {p.statement}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <footer>
            <button type="button" onClick={() => setExpanded(expanded === d.id ? null : d.id)}>
              {expanded === d.id ? t("delib.hide") : t("delib.view")}
            </button>
          </footer>
          {expanded === d.id ? <DeliberationContributions matterId={matter.id} deliberationId={d.id} /> : null}
        </article>
      ))}
    </section>
  );
}

function DeliberationContributions({ matterId, deliberationId }: { matterId: string; deliberationId: string }): React.JSX.Element {
  const { t } = useLang();
  const detail = useLoad(() => get<{ deliberation: Deliberation }>(`/api/matters/${matterId}/deliberations/${deliberationId}`), [matterId, deliberationId]);
  if (detail.error) return <LoadError error={detail.error} onRetry={detail.reload} />;
  if (!detail.data) return <Loading label={t("common.loading")} />;
  const d = detail.data.deliberation;
  return (
    <div>
      {d.contributions.map((c) => (
        <article key={c.id} className="suggestion">
          <header>
            <strong>{c.roleName}</strong>
            <span className="row-meta">
              {t(`delib.stance.${c.stance}`)}
              {c.dissent ? ` · ${t("delib.dissent")}` : ""}
            </span>
          </header>
          <ul className="risks">
            {c.findings.map((f, i) => (
              <li key={i}>
                <strong>{t(`delib.finding.${f.kind}`)}:</strong> {f.statement}
              </li>
            ))}
          </ul>
          <footer>
            <span className="muted small">
              {t("delib.producerRule")} · {c.producer.name}@{c.producer.version} · {t("delib.candidatePath")}: {c.source.name}@{c.source.version} ·{" "}
              {c.source.isAiModel ? t("action.sourceAi", { model: c.source.model ?? "" }) : c.source.kind === "human" ? t("action.sourceHuman") : t("action.sourceTemplate")} · {c.recordHash.slice(0, 12)}…
            </span>
          </footer>
        </article>
      ))}
    </div>
  );
}

/** RFC-080: this matter's refusal history — rendered only for refusals.read holders (admin, auditor). */
function ControlCoverageSection({ user, matter }: { user: User; matter: MatterView }): React.JSX.Element | null {
  const { t } = useLang();
  const can = (p: string): boolean => user.permissions.includes(p);
  const r = useLoad(() => get<{ coverage: MatterControlCoverage }>(`/api/matters/${matter.id}/control-coverage`), [matter.id]);
  if (!can("controls.read")) return null;
  const coverage = r.data?.coverage;
  return (
    <section>
      <h2>{t("controls.coverageHeading")}</h2>
      <p className="muted small">{t("controls.coverageIntro")}</p>
      {r.error ? <LoadError error={r.error} onRetry={r.reload} /> : null}
      {!r.data && !r.error ? <Loading label={t("common.loading")} /> : null}
      {coverage ? (
        <>
          <p>
            {t("controls.coverageSummary", { satisfied: String(coverage.satisfied.length), total: String(coverage.requiredControlIds.length) })}
          </p>
          {coverage.satisfied.length > 0 ? (
            <ul className="rows">
              {coverage.satisfied.map((s) => (
                <li key={s.controlId}>
                  <span className="verdict verdict-pass">{t("controls.satisfied")}</span>
                  <span>{s.controlKey}</span>
                  <span className="row-meta">
                    {s.evidence.slice(0, 3).map((e) => `${e.objectType} ${e.evidenceHash.slice(0, 12)}…`).join(" · ")}
                    {s.evidenceCount > s.evidence.length ? ` · +${s.evidenceCount - s.evidence.length}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {coverage.missing.length > 0 ? (
            <ul className="rows">
              {coverage.missing.map((m) => (
                <li key={m.controlId}>
                  <span className="verdict verdict-block">{t("controls.missing")}</span>
                  <span>{m.controlKey}</span>
                  <span className="row-meta">
                    {t("controls.needsEvidence")}: {m.evidenceObjectTypes.join(", ")}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          <p className="muted small">{coverage.notice}</p>
        </>
      ) : null}
    </section>
  );
}

function RefusalsSection({ user, matter }: { user: User; matter: MatterView }): React.JSX.Element | null {
  const { t } = useLang();
  const can = (p: string): boolean => user.permissions.includes(p);
  const r = useLoad(() => get<{ refusals: RefusedActionRecord[] }>(`/api/matters/${matter.id}/refusals`), [matter.id]);
  if (!can("refusals.read")) return null;
  return (
    <section>
      <h2>{t("refusals.heading")}</h2>
      {r.error ? <LoadError error={r.error} onRetry={r.reload} /> : null}
      {!r.data && !r.error ? <Loading label={t("common.loading")} /> : null}
      {r.data && r.data.refusals.length === 0 ? <Empty>{t("refusals.noneMatter")}</Empty> : null}
      {r.data && r.data.refusals.length > 0 ? (
        <ul className="rows">
          {r.data.refusals.map((x) => (
            <li key={x.refusalId}>
              <span className={`verdict verdict-${x.severity === "authority" ? "block" : x.severity === "policy" ? "neutral" : "pass"}`}>{t(`refusals.severity.${x.severity}`)}</span>
              <span>{x.attemptedAction}</span>
              <span className="row-meta">
                {x.refusingPolicy} · {x.reasons.join(", ")} · {when(x.occurredAt)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function ConsentTab({ user, meta, detail, reload }: { user: User; meta: Meta | null; detail: MatterDetail; reload: () => void }): React.JSX.Element {
  const { t } = useLang();
  const { matter, consents } = detail;
  const consentStatus = (s: string): string =>
    ({ active: t("matter.consentStatusActive"), revoked: t("matter.consentStatusRevoked"), expired: t("matter.consentStatusExpired"), not_yet_valid: t("matter.consentStatusNotYet") })[s] ?? s;
  const methodLabel = (m: string): string =>
    ({ written: t("matter.methodWritten"), electronic: t("matter.methodElectronic"), verbal_recorded: t("matter.methodVerbal") })[m] ?? m;
  const can = (p: string): boolean => user.permissions.includes(p);
  const [form, setForm] = useState<{
    subjectName: string;
    scope: string[];
    hasRecipient: boolean;
    recipientKind: string;
    recipientName: string;
    recipientAddress: string;
    method: string;
    evidenceReference: string;
    expiresAt: string;
  }>({ subjectName: matter.clientName, scope: [], hasRecipient: false, recipientKind: "third_party", recipientName: "", recipientAddress: "", method: "written", evidenceReference: "", expiresAt: "" });
  const rec = useAction();
  const rev = useAction();
  const toggleScope = (t: string): void => setForm({ ...form, scope: form.scope.includes(t) ? form.scope.filter((x) => x !== t) : [...form.scope, t] });
  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    const body = {
      subjectName: form.subjectName,
      scope: form.scope,
      recipient: form.hasRecipient ? { kind: form.recipientKind, name: form.recipientName, address: form.recipientAddress } : null,
      method: form.method,
      evidenceReference: form.evidenceReference,
      expiresAt: form.expiresAt ? new Date(form.expiresAt).toISOString() : null,
    };
    const res = await rec.run(() => post(`/api/matters/${matter.id}/consents`, body), t("matter.consentRecorded"));
    if (res) reload();
  };
  return (
    <div>
      <p className="muted">{t("matter.consentNote")}</p>
      <table className="table" tabIndex={0}>
        <thead>
          <tr>
            <th>{t("matter.givenBy")}</th>
            <th>{t("matter.covers")}</th>
            <th>{t("matter.recipient")}</th>
            <th>{t("matter.evidenceRef")}</th>
            <th>{t("matter.status")}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {consents.length === 0 ? (
            <tr>
              <td colSpan={6} className="empty">
                {t("matter.noConsent")}
              </td>
            </tr>
          ) : null}
          {consents.map((c) => (
            <tr key={c.id}>
              <td>
                {c.subjectName}
                <div className="muted small">{when(c.grantedAt)}</div>
              </td>
              <td>{c.scope.map((s) => actionLabel(s)).join("; ")}</td>
              <td>{c.recipient ? `${c.recipient.name} (${c.recipient.address})` : t("matter.anyRecipient")}</td>
              <td>
                {c.evidenceReference}
                <div className="muted small">{methodLabel(c.method)}</div>
              </td>
              <td>
                <span className={`status status-${c.status === "active" ? "pass" : "block"}`}>{consentStatus(c.status)}</span>
                {c.revocation ? <div className="muted small">{c.revocation.reason}</div> : null}
              </td>
              <td>
                {c.status === "active" && can("consents.revoke") ? (
                  <button
                    type="button"
                    className="danger"
                    disabled={rev.busy}
                    onClick={() => {
                      const reason = window.prompt(t("matter.promptWithdrawConsent"));
                      if (reason) rev.run(() => post(`/api/consents/${c.id}/revoke`, { reason }), t("matter.consentWithdrawn")).then((r) => r && reload());
                    }}
                  >
                    {t("matter.recordWithdrawal")}
                  </button>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Notice notice={rev.notice} />
      {can("consents.record") && matter.status === "open" ? (
        <form className="panel form-grid" onSubmit={submit}>
          <h3>{t("matter.recordConsent")}</h3>
          <Field label={t("matter.consentPerson")} id="c-subject">
            <input id="c-subject" value={form.subjectName} onChange={(e) => setForm({ ...form, subjectName: e.target.value })} required />
          </Field>
          <fieldset>
            <legend>{t("matter.consentCovers")}</legend>
            {(meta?.actionTypes ?? ["send_client_notice", "release_records_to_third_party", "submit_agency_filing"]).map((ty) => (
              <label key={ty} className="check">
                <input type="checkbox" checked={form.scope.includes(ty)} onChange={() => toggleScope(ty)} /> {actionLabel(ty)}
              </label>
            ))}
          </fieldset>
          <label className="check">
            <input type="checkbox" checked={form.hasRecipient} onChange={(e) => setForm({ ...form, hasRecipient: e.target.checked })} /> {t("matter.limitedRecipient")}
          </label>
          {form.hasRecipient ? (
            <div className="row3">
              <Field label={t("matter.recipientType")} id="c-rkind">
                <select id="c-rkind" value={form.recipientKind} onChange={(e) => setForm({ ...form, recipientKind: e.target.value })}>
                  {["client", "third_party", "agency"].map((k) => (
                    <option key={k} value={k}>
                      {recipientLabel(k)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t("matter.recipientName")} id="c-rname">
                <input id="c-rname" value={form.recipientName} onChange={(e) => setForm({ ...form, recipientName: e.target.value })} required />
              </Field>
              <Field label={t("matter.recipientAddress")} id="c-raddr">
                <input id="c-raddr" value={form.recipientAddress} onChange={(e) => setForm({ ...form, recipientAddress: e.target.value })} required />
              </Field>
            </div>
          ) : null}
          <div className="row3">
            <Field label={t("matter.howGiven")} id="c-method">
              <select id="c-method" value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>
                <option value="written">{t("matter.methodWritten")}</option>
                <option value="electronic">{t("matter.methodElectronic")}</option>
                <option value="verbal_recorded">{t("matter.methodVerbal")}</option>
              </select>
            </Field>
            <Field label={t("matter.evidenceReference")} id="c-evidence" hint={t("matter.evidenceReferenceHint")}>
              <input id="c-evidence" value={form.evidenceReference} onChange={(e) => setForm({ ...form, evidenceReference: e.target.value })} required />
            </Field>
            <Field label={t("matter.expiresOptional")} id="c-expires">
              <input id="c-expires" type="datetime-local" value={form.expiresAt} onChange={(e) => setForm({ ...form, expiresAt: e.target.value })} />
            </Field>
          </div>
          <Notice notice={rec.notice} />
          <div className="actions">
            <button type="submit" className="primary" disabled={rec.busy || form.scope.length === 0}>
              {t("matter.recordConsent")}
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

/** The signed VerificationManifest of an evidence package, rendered from the preview fetch. */
function ManifestPreview({ preview }: { preview: PackagePreview }): React.JSX.Element {
  const { t } = useLang();
  const m = preview.manifest.payload;
  const counts = new Map<string, number>();
  for (const e of m.entries) counts.set(e.collection, (counts.get(e.collection) ?? 0) + 1);
  return (
    <div className="manifest-preview" aria-label={t("matter.previewPackage")}>
      <p>
        <strong>{m.matterReference}</strong> · {m.institution} · {when(m.generatedAt)}
      </p>
      <p className="small">
        {t("matter.manifestMode")}: {m.exportMode} · {m.isSyntheticData ? t("matter.manifestSynthetic") : t("matter.manifestReal")}
      </p>
      <p className="small">
        {t("matter.chainHeadLabel", { seq: String(m.chainHead.seq) })} <Hash value={m.chainHead.eventHash} />
      </p>
      <p className="small">
        {m.entries.length} {t("matter.manifestEntries")}:{" "}
        {[...counts.entries()]
          .map(([collection, n]) => `${collection} ${n}`)
          .join(", ")}
      </p>
      <p className="small muted">
        {t("action.storedHash")} <Hash value={preview.manifest.envelopeHash} />; {t("action.byKey")} <Hash value={preview.manifest.signature.keyId} length={20} />
      </p>
    </div>
  );
}

function EvidenceTab({ user, matter, reload }: { user: User; matter: MatterView; reload: () => void }): React.JSX.Element {
  const { t } = useLang();
  const ev = useLoad(
    () =>
      Promise.all([
        get<{ evaluations: EvaluationEnvelope[] }>(`/api/matters/${matter.id}/evaluations`),
        get<{ receipts: Receipt[]; replays: ReplayRecord[]; ledger: LedgerRecord | null }>(`/api/matters/${matter.id}/receipts`),
      ]),
    [matter.id],
  );
  const exp = useAction();
  const fin = useAction();
  const can = (p: string): boolean => user.permissions.includes(p);
  const [note, setNote] = useState("");
  // Manifest preview: the same signed file the download produces, fetched as
  // JSON and shown before download. Fetching it records an export receipt on
  // the server, exactly like downloading does.
  const [preview, setPreview] = useState<PackagePreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const loadPreview = async (): Promise<void> => {
    if (preview) return setPreview(null);
    setPreviewLoading(true);
    setPreviewError(null);
    try {
      setPreview(await get<PackagePreview>(`/api/matters/${matter.id}/evidence-package?mode=full`));
    } catch (err) {
      setPreviewError(errorText(err));
    } finally {
      setPreviewLoading(false);
    }
  };
  if (ev.error) return <LoadError error={ev.error} onRetry={ev.reload} />;
  if (!ev.data) return <Loading label={t("matter.loadingEvidence")} />;
  const [{ evaluations }, { receipts, replays, ledger }] = ev.data;
  // The export control is ALWAYS on this tab (walkthrough fix, 2026-12-30):
  // the matter page's own guidance sends every role here to export, and a
  // silent absence reads as a broken page. Export itself stays behind the
  // server's evidence.export permission — a role without it sees the
  // control, a note naming the permission, and the server's own refusal
  // when it tries. Nothing here is a second authorization path.
  const canExport = can("evidence.export");
  return (
    <div>
      <section className="panel">
        <h3>{t("matter.evidencePackage")}</h3>
        <p>{t("matter.evidencePackageNote")}</p>
        {canExport ? null : <p className="small muted">{t("matter.exportPermissionNote")}</p>}
          <div className="button-row">
            <button type="button" className="primary" disabled={exp.busy} onClick={() => exp.run(() => download(`/api/matters/${matter.id}/evidence-package?mode=full`, "evidence.json"), (name) => t("matter.downloaded", { name }))}>
              {t("matter.downloadPackage")}
            </button>
            <button type="button" disabled={exp.busy} onClick={() => exp.run(() => download(`/api/matters/${matter.id}/evidence-package?mode=hashes-only`, "evidence-hashes-only.json"), (name) => t("matter.downloaded", { name }))}>
              {t("matter.downloadHashesOnly")}
            </button>
            <button type="button" disabled={exp.busy} onClick={() => exp.run(() => download(`/api/matters/${matter.id}/evidence-package/companion-sheet`, "companion-sheet.html"), (name) => t("matter.downloaded", { name }))}>
              {t("matter.downloadCompanionSheet")}
            </button>
            <button type="button" className="link" onClick={() => exp.run(() => download("/api/keys/trusted?download=1", "aletheia-trusted-keys.json"), t("matter.keysDownloaded"))}>
              {t("matter.downloadKeys")}
            </button>
            <a href="#/verify">{t("nav.verify")}</a>
          </div>
          <Notice notice={exp.notice} />
          <div className="button-row">
            <button type="button" disabled={previewLoading} onClick={() => void loadPreview()} aria-expanded={preview !== null}>
              {preview ? t("matter.closePreview") : previewLoading ? t("matter.previewLoading") : t("matter.previewPackage")}
            </button>
          </div>
          <p className="small muted">{t("matter.previewNote")}</p>
          {previewError ? <Notice notice={{ kind: "error", text: previewError }} /> : null}
          {preview ? <ManifestPreview preview={preview} /> : null}
      </section>

      <h3>{t("matter.authDecisions")}</h3>
      {evaluations.length === 0 ? <Empty>{t("matter.noAttempts")}</Empty> : null}
      <table className="table" tabIndex={0}>
        <tbody>
          {evaluations.map((e) => (
            <tr key={e.payload.evaluationId}>
              <td>
                <span className={`verdict verdict-${e.payload.decision === "PERMIT" ? "pass" : "block"}`}>{e.payload.decision === "PERMIT" ? t("matter.permitted") : t("matter.denied")}</span>
              </td>
              <td>
                {e.payload.phase === "dispatch" ? t("action.recheckBeforeSending") : t("action.releaseRequest", { origin: originLabel(e.payload.origin) })}
                <div className="muted small">{e.payload.reasons.length ? e.payload.reasons.map(reasonText).join(" ") : t("matter.allConditionsMet")}</div>
                {e.payload.reasons.length ? (
                  <div className="muted small">
                    <code>{e.payload.reasons.join(", ")}</code>
                  </div>
                ) : null}
              </td>
              <td>{when(e.payload.evaluatedAt)}</td>
              <td>
                <Hash value={e.signature.keyId} length={20} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>{t("matter.deliveryReceipts")}</h3>
      {receipts.length === 0 ? <Empty>{t("matter.noReceipts")}</Empty> : null}
      <ul className="rows">
        {receipts.map((r) => (
          <li key={r.payload.receiptId}>
            <span className={`verdict verdict-${r.payload.outcome === "DELIVERED" ? "pass" : "block"}`}>{({ DELIVERED: t("matter.outcomeDelivered"), HALTED: t("matter.outcomeHalted"), FAILED: t("matter.outcomeFailed") })[r.payload.outcome] ?? r.payload.outcome.toLowerCase()}</span>
            <span className="row-meta">
              to {r.payload.recipient.name} via {r.payload.transport.kind}, {when(r.payload.completedAt)}
            </span>
            <Hash value={r.envelopeHash} />
          </li>
        ))}
      </ul>

      {replays.length ? (
        <>
          <h3>{t("matter.replays")}</h3>
          <ul className="rows">
            {replays.map((r) => (
              <li key={r.payload.replayId}>
                <span className={`verdict verdict-${r.payload.matches ? "pass" : "block"}`}>{r.payload.matches ? t("matter.replayMatched") : t("matter.replayMismatch")}</span>
                <span className="row-meta">
                  {t("matter.evaluationWord")} <Hash value={r.payload.evaluationId} />, {when(r.payload.replayedAt)}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      <h3>{t("matter.ledgerRecord")}</h3>
      {ledger ? (
        <p>
          {t("matter.sealedNote", { when: when(ledger.payload.finalizedAt), seq: String(ledger.payload.chainHead.seq) })} (<Hash value={ledger.payload.chainHead.eventHash} />). {ledger.payload.closingNote}
        </p>
      ) : can("matters.finalize") && matter.status === "open" ? (
        <form
          className="inline-form"
          onSubmit={async (e: React.FormEvent): Promise<void> => {
            e.preventDefault();
            const r = await fin.run(() => post(`/api/matters/${matter.id}/finalize`, { closingNote: note }), t("matter.matterClosed"));
            if (r) {
              ev.reload();
              reload();
            }
          }}
        >
          <Field label={t("matter.closingNote")} id="f-note">
            <input id="f-note" value={note} onChange={(e) => setNote(e.target.value)} required />
          </Field>
          <button type="submit" disabled={fin.busy}>
            {t("matter.closeSeal")}
          </button>
        </form>
      ) : (
        <Empty>{t("matter.notClosed")}</Empty>
      )}
      <Notice notice={fin.notice} />
    </div>
  );
}

function TimelineTab({ matter }: { matter: MatterView }): React.JSX.Element {
  const { t: tr } = useLang();
  const t = useLoad(() => get<{ events: MatterEvent[]; chain: { valid: boolean; errors: string[] } }>(`/api/matters/${matter.id}/events`), [matter.id]);
  if (t.error) return <LoadError error={t.error} onRetry={t.reload} />;
  if (!t.data) return <Loading label={tr("matter.loadingTimeline")} />;
  return (
    <div>
      <p className={t.data.chain.valid ? "chain-ok" : "chain-bad"}>
        {t.data.chain.valid ? tr("matter.chainIntact", { count: String(t.data.events.length) }) : tr("matter.chainBroken", { error: t.data.chain.errors[0] ?? "" })}
      </p>
      <ol className="timeline">
        {t.data.events.map((e) => (
          <li key={e.eventId}>
            <span className="seq">{e.seq}</span>
            <span className="etype">{e.type.replaceAll("_", " ").replace(".", ": ")}</span>
            <span className="muted small">{when(e.occurredAt)}</span>
            <Hash value={e.eventHash} />
          </li>
        ))}
      </ol>
    </div>
  );
}


/** Per-matter ethical wall (v20, V18-ID-004): list, grant and revoke access. */
function AclTab({ user, matter }: { user: User; matter: MatterView }): React.JSX.Element {
  const { t } = useLang();
  const a = useLoad(() => get<MatterAcl>(`/api/matters/${matter.id}/acl`), [matter.id]);
  const users = useLoad(
    () => (user.permissions.includes("users.manage") ? get<{ users: AdminUser[] }>("/api/admin/users") : Promise.resolve(null)),
    [user.permissions],
  );
  const act = useAction();
  const [grantId, setGrantId] = useState("");
  if (a.error) return <LoadError error={a.error} onRetry={a.reload} />;
  if (!a.data) return <Loading label={t("acl.loading")} />;
  const canManage = user.permissions.includes("users.manage");
  const displayName = (id: string): string => users.data?.users.find((u) => u.id === id)?.displayName ?? id;
  const listed = new Set(a.data.acl.map((x) => x.userId));
  const candidates = (users.data?.users ?? []).filter((u) => !listed.has(u.id));
  return (
    <div>
      <p className="muted">{t("acl.note")}</p>
      <p className={a.data.ethicalWall ? "chain-ok" : "muted"}>{a.data.ethicalWall ? t("acl.wallOn") : t("acl.wallOff")}</p>
      {canManage && matter.status === "open" ? (
        <div className="button-row">
          <button
            type="button"
            disabled={act.busy}
            onClick={() => {
              const next = !a.data!.ethicalWall;
              act.run(() => post(`/api/matters/${matter.id}/acl`, { enabled: next, grantUserIds: [] }), next ? t("acl.wallEnabled") : t("acl.wallDisabled")).then((r) => r && a.reload());
            }}
          >
            {a.data.ethicalWall ? t("acl.disableWall") : t("acl.enableWall")}
          </button>
        </div>
      ) : null}
      <h3>{t("acl.people")}</h3>
      {a.data.acl.length === 0 ? <Empty>{t("acl.noOne")}</Empty> : null}
      <ul className="rows">
        {a.data.acl.map((x) => (
          <li key={x.userId}>
            <span className="row-title">{displayName(x.userId)}</span>
            <span className="row-meta">
              {when(x.grantedAt)}
            </span>
            {canManage && x.userId !== matter.createdBy ? (
              <button
                type="button"
                className="danger"
                disabled={act.busy}
                onClick={() => act.run(() => post(`/api/matters/${matter.id}/acl/revoke`, { userId: x.userId }), t("acl.revoked")).then((r) => r && a.reload())}
              >
                {t("acl.revoke")}
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {canManage && matter.status === "open" ? (
        <form
          className="panel form-grid"
          onSubmit={async (e: React.FormEvent): Promise<void> => {
            e.preventDefault();
            if (!grantId) return;
            const res = await act.run(() => post(`/api/matters/${matter.id}/acl/grant`, { userId: grantId }), t("acl.granted"));
            if (res) {
              setGrantId("");
              a.reload();
            }
          }}
        >
          <h3>{t("acl.grant")}</h3>
          {candidates.length > 0 ? (
            <Field label={t("acl.userLabel")} id="acl-user">
              <select id="acl-user" value={grantId} onChange={(e) => setGrantId(e.target.value)} required>
                <option value="">—</option>
                {candidates.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.displayName} ({u.email})
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <Field label={t("acl.userLabel")} id="acl-user">
              <input id="acl-user" value={grantId} onChange={(e) => setGrantId(e.target.value)} required placeholder="usr_…" />
            </Field>
          )}
          <div className="actions">
            <button type="submit" className="primary" disabled={act.busy || !grantId}>
              {t("acl.grant")}
            </button>
          </div>
        </form>
      ) : null}
      <Notice notice={act.notice} />
    </div>
  );
}

function ReadinessTab({ matterId }: { matterId: string }): React.JSX.Element {
  const { t } = useLang();
  const r = useLoad(() => get<MatterReadiness>(`/api/matters/${matterId}/readiness`), [matterId]);
  if (r.error) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <Loading label={t("common.loading")} />;
  return <ReadinessChecklist readiness={r.data} matterId={matterId} />;
}

export function MatterPage({ user, meta, matterId }: { user: User; meta: Meta | null; matterId: string }): React.JSX.Element {
  const { t } = useLang();
  const { data, error, reload } = useLoad(() => get<MatterDetail>(`/api/matters/${matterId}`), [matterId]);
  const [tab, setTab] = useState("work");
  const [editing, setEditing] = useState(false);
  const save = useAction();
  if (error) return <LoadError error={error} onRetry={reload} />;
  if (!data) return <Loading label={t("matter.loading")} />;
  // The displayed matter must always be the one the URL names
  // (walkthrough fix, 2026-12-30): while the newly addressed matter is
  // still loading, the previous matter's record is stale for this URL —
  // show the loading state, never the wrong matter.
  if (data.matter.id !== matterId) return <Loading label={t("matter.loading")} />;
  const { matter } = data;
  return (
    <section>
      <p className="crumbs">
        <a href="#/matters">{t("nav.matters")}</a> / {matter.reference}
      </p>
      <div className="matter-head">
        <h1 className="doc-title">{matter.title}</h1>
        <div className="matter-meta">
          <Status value={matter.status} />
          {matter.isSynthetic ? <SyntheticTag /> : null}
          <span>{categoryLabel(matter.category)}</span>
          <span>{t("matter.clientPrefix")} {matter.clientName}</span>
          <span>{t("matter.openedPrefix")} {when(matter.createdAt)}</span>
          {data.decisionLatencyHours !== null ? <span>{t("matter.decisionLatency", { hours: data.decisionLatencyHours.toFixed(2) })}</span> : null}
        </div>
        {editing ? (
          <form
            className="panel form-grid"
            onSubmit={async (e: React.FormEvent<HTMLFormElement>): Promise<void> => {
              e.preventDefault();
              const fd = new FormData(e.currentTarget);
              const r = await save.run(() => patch(`/api/matters/${matter.id}`, { title: fd.get("title"), description: fd.get("description"), expectedRowVersion: matter.rowVersion }), t("matter.saved"));
              if (r) {
                setEditing(false);
                reload();
              }
            }}
          >
            <Field label={t("matter.titleLabel")} id="e-title">
              <input id="e-title" name="title" defaultValue={matter.title} required />
            </Field>
            <Field label={t("matter.whatHappened")} id="e-desc">
              <textarea id="e-desc" name="description" rows={4} defaultValue={matter.description} required />
            </Field>
            <Notice notice={save.notice} />
            <div className="actions">
              <button type="submit" className="primary" disabled={save.busy}>
                {t("matter.saveChanges")}
              </button>
              <button type="button" onClick={() => setEditing(false)}>
                {t("common.cancel")}
              </button>
            </div>
          </form>
        ) : (
          <p className="description">
            {matter.description}{" "}
            {user.permissions.includes("matters.update") && matter.status === "open" ? (
              <button type="button" className="link" onClick={() => setEditing(true)}>
                {t("matter.edit")}
              </button>
            ) : null}
          </p>
        )}
      </div>
      <section className="panel matter-guide" aria-label={t("matter.guideTitle")}>
        <h2>{t("matter.guideTitle")}</h2>
        <ul className="rows">
          <li>
            <span>{t("matter.guideAdvisor")}</span>{" "}
            <button
              type="button"
              className="link"
              onClick={() => {
                setTab("work");
                window.setTimeout(() => document.getElementById("advisor-suggestions")?.scrollIntoView(), 60);
              }}
            >
              {t("matter.guideAdvisorLink")}
            </button>
          </li>
          <li>
            <span>{t("matter.guideGate")}</span> <a href="#/guide">{t("matter.guideGateLink")}</a>
          </li>
          <li>
            <span>{t("matter.guideVerify")}</span> <a href="#/lab">{t("matter.guideVerifyLink")}</a>
          </li>
        </ul>
      </section>
      <Tabs
        current={tab}
        onChange={setTab}
        tabs={[
          { id: "work", label: t("matter.work"), count: data.actions.length },
          { id: "readiness", label: t("matter.readiness") },
          { id: "consent", label: t("matter.consent"), count: data.consents.length },
          { id: "evidence", label: t("matter.evidence") },
          { id: "timeline", label: t("matter.timeline") },
          { id: "access", label: t("matter.access") },
        ]}
      />
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === "work" ? <WorkTab user={user} meta={meta} detail={data} reload={reload} /> : null}
        {tab === "readiness" ? <ReadinessTab matterId={matterId} /> : null}
        {tab === "consent" ? <ConsentTab user={user} meta={meta} detail={data} reload={reload} /> : null}
        {tab === "evidence" ? <EvidenceTab user={user} matter={matter} reload={reload} /> : null}
        {tab === "timeline" ? <TimelineTab matter={matter} /> : null}
        {tab === "access" ? <AclTab user={user} matter={matter} /> : null}
      </div>
    </section>
  );
}
