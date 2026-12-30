import { useState } from "react";
import { download, get, patch, post } from "../api";
import { roleLabel, when } from "../messages";
import { useLang } from "../i18n";
import { Field, Hash, LoadError, Notice, Tabs, useAction, useLoad } from "../ui";
import { PolicyRules } from "./Policy";
import type { AdminUser, LegalHold, Meta, PendingChange, PoliciesResponse, RetentionPolicy, SigningKey, User } from "../types";

const ALL_ROLES: string[] = ["caseworker", "reviewer", "auditor", "admin"];

function Users({ user }: { user: User }): React.JSX.Element {
  const { t } = useLang();
  const u = useLoad(() => get<{ users: AdminUser[] }>("/api/admin/users"), []);
  const act = useAction();
  const [form, setForm] = useState({ email: "", displayName: "", roles: ["caseworker"], password: "" });
  const [resetFor, setResetFor] = useState<string | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  if (u.error) return <LoadError error={u.error} onRetry={u.reload} />;
  if (!u.data) return <p className="muted">{t("admin.loadingUsers")}</p>;
  const toggle = (r: string): void => setForm({ ...form, roles: form.roles.includes(r) ? form.roles.filter((x) => x !== r) : [...form.roles, r] });
  return (
    <div>
      <table className="table" tabIndex={0}>
        <thead>
          <tr>
            <th>{t("admin.person")}</th>
            <th>{t("admin.roles")}</th>
            <th>{t("admin.account")}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {u.data.users.map((x) => (
            <tr key={x.id}>
              <td>
                {x.displayName}
                <div className="muted small">{x.email}</div>
              </td>
              <td>
                {ALL_ROLES.map((r) => (
                  <label key={r} className="check inline">
                    <input
                      type="checkbox"
                      checked={x.roles.includes(r)}
                      disabled={act.busy || x.id === user.id}
                      onChange={() => {
                        const next = x.roles.includes(r) ? x.roles.filter((y) => y !== r) : [...x.roles, r];
                        if (next.length) act.run(() => patch(`/api/admin/users/${x.id}`, { roles: next }), t("admin.rolesUpdated", { name: x.displayName })).then((res) => res && u.reload());
                      }}
                    />{" "}
                    {roleLabel(r)}
                  </label>
                ))}
              </td>
              <td>{x.status === "active" ? t("admin.active") : t("admin.disabled")}</td>
              <td>
                {x.id !== user.id ? (
                  <>
                    <button
                      type="button"
                      className={x.status === "active" ? "danger" : undefined}
                      disabled={act.busy}
                      onClick={() => act.run(() => patch(`/api/admin/users/${x.id}`, { status: x.status === "active" ? "disabled" : "active" }), x.status === "active" ? t("admin.accountDisabled") : t("admin.accountEnabled")).then((res) => res && u.reload())}
                    >
                      {x.status === "active" ? t("admin.disable") : t("admin.enable")}
                    </button>{" "}
                    <button type="button" disabled={act.busy} onClick={() => (setResetFor(resetFor === x.id ? null : x.id), setResetPassword(""))}>
                      {t("admin.resetPassword")}
                    </button>
                  </>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {resetFor ? (
        <form
          className="panel form-grid"
          onSubmit={async (e: React.FormEvent): Promise<void> => {
            e.preventDefault();
            const target = u.data?.users.find((y) => y.id === resetFor);
            if (!target) return;
            const res = await act.run(
              () => post(`/api/admin/users/${target.id}/password`, { password: resetPassword }),
              () => t("admin.passwordResetRequested", { name: target.displayName }),
            );
            if (res) {
              setResetFor(null);
              setResetPassword("");
            }
          }}
        >
          <h3>{t("admin.resetPasswordFor", { name: u.data?.users.find((y) => y.id === resetFor)?.displayName ?? "" })}</h3>
          <p className="small muted">{t("admin.resetNote")}</p>
          <Field label={t("admin.newPassword")} id="reset-pw" hint={t("admin.newPasswordHint")}>
            <input id="reset-pw" type="password" autoComplete="new-password" value={resetPassword} onChange={(e) => setResetPassword(e.target.value)} required minLength={12} />
          </Field>
          <div className="actions">
            <button type="submit" className="primary" disabled={act.busy || resetPassword.length < 12}>
              {t("admin.requestReset")}
            </button>
            <button
              type="button"
              className="link"
              onClick={() => {
                setResetFor(null);
                setResetPassword("");
              }}
            >
              {t("common.cancel")}
            </button>
          </div>
        </form>
      ) : null}
      <p className="small muted">{t("admin.rolesNote")}</p>
      <Notice notice={act.notice} />
      <form
        className="panel form-grid"
        onSubmit={async (e: React.FormEvent): Promise<void> => {
          e.preventDefault();
          const res = await act.run(() => post("/api/admin/users", form), t("admin.accountCreated"));
          if (res) {
            setForm({ email: "", displayName: "", roles: ["caseworker"], password: "" });
            u.reload();
          }
        }}
      >
        <h3>{t("admin.addPerson")}</h3>
        <div className="row3">
          <Field label={t("admin.name")} id="u-name">
            <input id="u-name" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} required />
          </Field>
          <Field label={t("admin.email")} id="u-email">
            <input id="u-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
          </Field>
          <Field label={t("admin.initialPassword")} id="u-pass" hint={t("admin.initialPasswordHint")}>
            <input id="u-pass" type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required minLength={12} />
          </Field>
        </div>
        <fieldset>
          <legend>{t("admin.roles")}</legend>
          {ALL_ROLES.map((r) => (
            <label key={r} className="check inline">
              <input type="checkbox" checked={form.roles.includes(r)} onChange={() => toggle(r)} /> {roleLabel(r)}
            </label>
          ))}
        </fieldset>
        <div className="actions">
          <button type="submit" className="primary" disabled={act.busy || form.roles.length === 0}>
            {t("admin.createAccount")}
          </button>
        </div>
      </form>
    </div>
  );
}

function Policies(): React.JSX.Element {
  const { t } = useLang();
  const p = useLoad(() => get<PoliciesResponse>("/api/policies"), []);
  const act = useAction();
  const [text, setText] = useState("");
  const [detailVersion, setDetailVersion] = useState<number | null>(null);
  const detail = useLoad(
    () =>
      detailVersion === null
        ? Promise.resolve(null)
        : get<{ record: { definition: unknown; definitionHash: string; createdBy: string | null; createdAt: string }; recordHash: string; integrityVerified: boolean }>(
            `/api/policies/release-policy/versions/${detailVersion}`,
          ),
    [detailVersion],
  );
  if (p.error) return <LoadError error={p.error} onRetry={p.reload} />;
  if (!p.data) return <p className="muted">{t("common.loading")}</p>;
  const { active, versions } = p.data;
  return (
    <div>
      <h3>{t("admin.inForce", { version: String(active.version) })}</h3>
      <PolicyRules definition={active.definition} />
      <h3>{t("admin.versions")}</h3>
      <ul className="rows">
        {versions.map((v) => (
          <li key={v.version}>
            <span className={`verdict verdict-${v.active ? "pass" : "neutral"}`}>{v.active ? t("admin.inForceBadge") : t("admin.versionBadge", { version: String(v.version) })}</span>
            <span className="row-meta">
              {v.name}, created {when(v.createdAt)} <Hash value={v.definitionHash} />
              {v.integrityVerified ? "" : " INTEGRITY FAILURE"}
            </span>
            <button type="button" onClick={() => setDetailVersion(detailVersion === v.version ? null : v.version)} aria-expanded={detailVersion === v.version}>
              {detailVersion === v.version ? t("common.hideDetails") : t("common.details")}
            </button>
            {!v.active ? (
              <button
                type="button"
                disabled={act.busy}
                onClick={() => {
                  if (window.confirm(t("admin.confirmPutInForce", { version: String(v.version) }))) {
                    act.run(() => post(`/api/admin/policies/release-policy/versions/${v.version}/activate`, {}), t("admin.versionInForce", { version: String(v.version) })).then((r) => r && p.reload());
                  }
                }}
              >
                {t("admin.putInForce")}
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {detailVersion !== null ? (
        <section className="panel" aria-label={`Policy version ${detailVersion} details`}>
          <h3>{t("admin.versionDetails", { version: String(detailVersion) })}</h3>
          {detail.loading ? (
            <p className="muted">Loading…</p>
          ) : detail.error ? (
            <LoadError error={detail.error} onRetry={detail.reload} />
          ) : detail.data ? (
            <div>
              <p className="small">
                {t("policy.createdLine", { when: when(detail.data.record.createdAt), by: detail.data.record.createdBy ? t("policy.createdBy", { name: detail.data.record.createdBy }) : "" })}{" "}
                <Hash value={detail.data.record.definitionHash} />. {detail.data.integrityVerified ? t("policy.integrityPassed") : t("policy.integrityFailed")}
              </p>
              <pre className="code-block">{JSON.stringify(detail.data.record.definition, null, 2)}</pre>
            </div>
          ) : null}
        </section>
      ) : null}
      <form
        className="panel form-grid"
        onSubmit={async (e: React.FormEvent): Promise<void> => {
          e.preventDefault();
          let definition: unknown;
          try {
            definition = JSON.parse(text);
          } catch {
            act.setNotice({ kind: "error", text: t("admin.policyInvalidJson") });
            return;
          }
          // The request only files a pending change (202 { pendingChange });
          // the version number is assigned when a second administrator
          // approves it, so the notice names the number this version will
          // get (highest existing version + 1). Reading res.version.version
          // here used to throw a TypeError on every successful filing.
          const nextVersion = Math.max(0, ...(p.data?.versions.map((v) => v.version) ?? [])) + 1;
          const r = await act.run(
            () => post<{ pendingChange: PendingChange }>("/api/admin/policies/release-policy/versions", { definition }),
            () => t("admin.policyVersionCreated", { version: String(nextVersion) }),
          );
          if (r) p.reload();
        }}
      >
        <h3>{t("admin.createVersion")}</h3>
        <p className="small">{t("admin.versionsNote")}</p>
        <button type="button" className="link" onClick={() => setText(JSON.stringify(active.definition, null, 2))}>
          {t("admin.startFromCurrent")}
        </button>
        <textarea className="code-input" rows={16} value={text} onChange={(e) => setText(e.target.value)} aria-label={t("admin.policyJson")} />
        <div className="actions">
          <button type="submit" className="primary" disabled={act.busy || !text.trim()}>
            {t("admin.createVersionBtn")}
          </button>
        </div>
      </form>
      <Notice notice={act.notice} />
    </div>
  );
}

function PendingChanges(): React.JSX.Element {
  const { t } = useLang();
  const p = useLoad(() => get<{ pendingChanges: PendingChange[] }>("/api/admin/pending-changes?status=pending"), []);
  const act = useAction();
  if (p.error) return <LoadError error={p.error} onRetry={p.reload} />;
  if (!p.data) return <p className="muted">{t("common.loading")}</p>;
  const decide = (change: PendingChange, decision: "approve" | "reject") => {
    const reason = window.prompt(decision === "approve" ? t("admin.promptApprove", { action: change.action }) : t("admin.promptReject", { action: change.action }));
    if (!reason?.trim()) return;
    act.run(() => post(`/api/admin/pending-changes/${change.id}/${decision}`, { reason: reason.trim() }), decision === "approve" ? t("admin.requestApproved") : t("admin.requestRejected")).then((r) => r && p.reload());
  };
  return (
    <div>
      <p className="small muted">{t("admin.pendingNote")}</p>
      {p.data.pendingChanges.length === 0 ? <p className="muted">{t("admin.nothingWaiting")}</p> : null}
      <ul className="rows">
        {p.data.pendingChanges.map((c) => (
          <li key={c.id}>
            <span className="verdict verdict-neutral">{c.action}</span>
            <span className="row-meta">
              {t("admin.requestedBy", { when: when(c.requestedAt) })} <Hash value={c.requestedBy} length={12} />
              {c.targetUserId ? (
                <>
                  {t("admin.forPrefix")}
                  <Hash value={c.targetUserId} length={12} />
                </>
              ) : null}
              {t("admin.expiresPrefix")}
              {when(c.expiresAt)}
            </span>
            <button type="button" disabled={act.busy} onClick={() => decide(c, "approve")}>
              {t("admin.approve")}
            </button>{" "}
            <button type="button" className="danger" disabled={act.busy} onClick={() => decide(c, "reject")}>
              {t("admin.reject")}
            </button>
          </li>
        ))}
      </ul>
      <Notice notice={act.notice} />
    </div>
  );
}

function Retention(): React.JSX.Element {
  const { t } = useLang();
  const r = useLoad(() => get<{ policy: RetentionPolicy; holds: LegalHold[] }>("/api/admin/retention"), []);
  const act = useAction();
  const [years, setYears] = useState(7);
  const [note, setNote] = useState("");
  const [holdMatter, setHoldMatter] = useState("");
  const [holdReason, setHoldReason] = useState("");
  if (r.error) return <LoadError error={r.error} onRetry={r.reload} />;
  if (!r.data) return <p className="muted">Loading…</p>;
  const { policy, holds } = r.data;
  return (
    <div>
      <h3>{t("admin.retentionPolicy")}</h3>
      <p className="small">{t("admin.retentionNote", { years: String(policy.retainYears), noteText: policy.note ? ` — ${policy.note}` : "" })}</p>
      <form
        className="panel form-grid"
        onSubmit={async (e: React.FormEvent): Promise<void> => {
          e.preventDefault();
          const res = await act.run(() => post<{ policy: RetentionPolicy }>("/api/admin/retention/policy", { retainYears: years, note }), t("admin.policyUpdated"));
          if (res) r.reload();
        }}
      >
        <Field label={t("admin.retainYears")} id="ret-years">
          <input id="ret-years" type="number" min={0} max={100} value={years} onChange={(e) => setYears(Number(e.target.value))} />
        </Field>
        <Field label={t("admin.noteLabel")} id="ret-note">
          <input id="ret-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder={policy.note || "e.g. court order 2026-11"} />
        </Field>
        <div className="actions">
          <button type="submit" className="primary" disabled={act.busy}>
            {t("admin.savePolicy")}
          </button>
        </div>
      </form>
      <h3>{t("admin.legalHolds")}</h3>
      {holds.length === 0 ? <p className="muted">{t("admin.noHolds")}</p> : null}
      <ul className="rows">
        {holds.map((h) => (
          <li key={h.id}>
            <span className={`verdict verdict-${h.releasedAt ? "neutral" : "block"}`}>{h.releasedAt ? t("admin.releasedHold") : t("admin.activeHold")}</span>
            <span className="row-meta">
              matter <Hash value={h.matterId} /> — {h.reason}, {t("admin.placedAt", { when: when(h.createdAt) })}
              {h.releasedAt ? t("admin.releasedAt", { when: when(h.releasedAt) }) : ""}
            </span>
            {!h.releasedAt ? (
              <button
                type="button"
                disabled={act.busy}
                onClick={() => {
                  if (window.confirm(t("admin.confirmReleaseHold"))) {
                    act.run(() => post(`/api/admin/matters/${h.matterId}/legal-hold/release`, {}), t("admin.holdReleased")).then((res) => res && r.reload());
                  }
                }}
              >
                {t("admin.releaseHold")}
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      <form
        className="panel form-grid"
        onSubmit={async (e: React.FormEvent): Promise<void> => {
          e.preventDefault();
          const res = await act.run(() => post(`/api/admin/matters/${holdMatter.trim()}/legal-hold`, { reason: holdReason }), t("admin.holdPlaced"));
          if (res) {
            setHoldMatter("");
            setHoldReason("");
            r.reload();
          }
        }}
      >
        <h3>{t("admin.placeHold")}</h3>
        <Field label={t("admin.matterId")} id="hold-matter" hint={t("admin.matterIdHint")}>
          <input id="hold-matter" value={holdMatter} onChange={(e) => setHoldMatter(e.target.value)} required />
        </Field>
        <Field label={t("admin.reason")} id="hold-reason">
          <input id="hold-reason" value={holdReason} onChange={(e) => setHoldReason(e.target.value)} required />
        </Field>
        <div className="actions">
          <button type="submit" className="primary" disabled={act.busy || !holdMatter.trim() || !holdReason.trim()}>
            {t("admin.placeHoldBtn")}
          </button>
        </div>
      </form>
      <Notice notice={act.notice} />
    </div>
  );
}

function Keys(): React.JSX.Element {
  const { t } = useLang();
  const k = useLoad(() => get<{ keys: SigningKey[] }>("/api/admin/keys"), []);
  const m = useLoad(() => get<Meta>("/api/meta"), []);
  const act = useAction();
  if (k.error) return <LoadError error={k.error} onRetry={k.reload} />;
  if (!k.data) return <p className="muted">{t("admin.loadingKeys")}</p>;
  const backendLabel = (backend: string): string =>
    backend === "key-service" ? t("admin.signingBackendKeyService") : backend === "file-dev-fallback" ? t("admin.signingBackendFileFallback") : backend;
  return (
    <div>
      {m.data ? (
        <div className="panel">
          <h3>{t("admin.instanceSigning")}</h3>
          <dl>
            <dt>{t("admin.signingBackend")}</dt>
            <dd>{backendLabel(m.data.signing.backend)}</dd>
            <dt>{t("admin.signingActiveKey")}</dt>
            <dd>
              <Hash value={m.data.signing.activeKeyId} length={24} />
            </dd>
          </dl>
          <p className="small muted">{t("admin.signingNote")}</p>
        </div>
      ) : null}
      <p>{t("admin.keysNote")}</p>
      <table className="table" tabIndex={0}>
        <thead>
          <tr>
            <th>{t("admin.key")}</th>
            <th>{t("admin.state")}</th>
            <th>{t("admin.valid")}</th>
            <th>{t("admin.fingerprint")}</th>
          </tr>
        </thead>
        <tbody>
          {k.data.keys.map((x) => (
            <tr key={x.keyId}>
              <td>
                <Hash value={x.keyId} length={24} />
              </td>
              <td>
                <span className={`verdict verdict-${x.status === "active" ? "pass" : x.status === "revoked" ? "block" : "neutral"}`}>{({ active: t("admin.active"), revoked: t("admin.revoked"), retired: t("admin.retired") })[x.status] ?? x.status}</span>
              </td>
              <td className="small">
                {when(x.validFrom)} {t("admin.validTo")} {x.validUntil ? when(x.validUntil) : t("admin.validNow")}
              </td>
              <td>
                <code className="fingerprint">{x.fingerprint}</code>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="button-row">
        <button type="button" className="primary" onClick={() => act.run(() => download("/api/keys/trusted?download=1", "aletheia-trusted-keys.json"), t("admin.keysDownloaded"))}>
          {t("admin.downloadKeys")}
        </button>
      </div>
      <Notice notice={act.notice} />
      <p className="small muted">{t("admin.keysOperatorNote")}</p>
      <div className="button-row">
        <button
          type="button"
          className="primary"
          disabled={act.busy}
          onClick={() => act.run(() => post("/api/admin/keys/rotate", {}), t("admin.keyRotateRequested")).then((r) => r && k.reload())}
        >
          {t("admin.rotateKey")}
        </button>
      </div>
      {k.data.keys
        .filter((x) => x.status === "active")
        .map((x) => (
          <p key={x.keyId} className="small">
            <button
              type="button"
              className="danger"
              disabled={act.busy}
              onClick={() => {
                const why = window.prompt(t("admin.promptRevokeReason"));
                if (why) act.run(() => post(`/api/admin/keys/${x.keyId}/revoke`, { reason: why }), t("admin.keyRevokeRequested")).then((r) => r && k.reload());
              }}
            >
              {t("admin.revokeKey")}
            </button>{" "}
            <Hash value={x.keyId} length={24} />
          </p>
        ))}
    </div>
  );
}

interface RoleBundleView {
  id: string;
  label: string;
  description: string;
  substrateRoles: string[];
  withheldPermissions: string[];
  assignmentScoped: boolean;
  permissions: string[];
  homeSections: { id: string; permission: string }[];
}

const SYNTHETIC_SNAPSHOT = {
  departments: ["Operations"],
  assignedBundles: ["institutional-administrator", "decision-maker"],
  approvalChains: [{ actionClass: "release", steps: ["decision-maker"] }],
  policyRequirements: [],
  workflowStates: ["open", "decided"],
  workflowInitialState: "open",
  workflowTransitions: [{ from: "open", to: "decided" }],
};
const EMPTY_SNAPSHOT = {
  departments: [],
  assignedBundles: [],
  approvalChains: [],
  policyRequirements: [],
  workflowStates: [],
  workflowInitialState: "open",
  workflowTransitions: [],
};

interface ConfigPreview {
  results: { code: string; severity: string; message: string; path: string }[];
  activatable: boolean;
  effectiveChains: { actionClass: string; steps: string[] }[];
}

function ConfigurationPreview(): React.JSX.Element {
  const { t } = useLang();
  const act = useAction();
  const [text, setText] = useState(JSON.stringify(SYNTHETIC_SNAPSHOT, null, 2));
  const [ack, setAck] = useState(false);
  const [preview, setPreview] = useState<ConfigPreview | null>(null);
  const [diff, setDiff] = useState<{ section: string; added: string[]; removed: string[] }[] | null>(null);
  const parsed = (): unknown => {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  };
  return (
    <div>
      <h3>{t("fi.configTitle")}</h3>
      <p>{t("fi.configIntro")}</p>
      <Field label={t("fi.configSnapshot")} id="fi-config-snapshot">
        <textarea id="fi-config-snapshot" rows={12} value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      <label className="small">
        <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} /> {t("fi.configAck")}
      </label>
      <div className="button-row">
        <button
          type="button"
          className="primary"
          disabled={act.busy}
          onClick={() =>
            act
              .run(() => post<{ preview: ConfigPreview }>("/api/configuration/preview", { configuration: parsed(), warningsAcknowledged: ack }), t("fi.configTitle"))
              .then((r) => r && setPreview(r.preview))
          }
        >
          {t("fi.configRun")}
        </button>
        <button
          type="button"
          disabled={act.busy}
          onClick={() =>
            act
              .run(() => post<{ diff: { section: string; added: string[]; removed: string[] }[] }>("/api/configuration/diff", { from: EMPTY_SNAPSHOT, to: parsed() }), t("fi.configTitle"))
              .then((r) => r && setDiff(r.diff))
          }
        >
          {t("fi.configDiff")}
        </button>
      </div>
      <Notice notice={act.notice} />
      {preview ? (
        <div className="panel">
          <p>
            <strong>{preview.activatable ? t("fi.configActivatable") : t("fi.configNotActivatable")}</strong>
          </p>
          <ul>
            {preview.results.map((r, i) => (
              <li key={i} className="small">
                [{r.severity}] {r.code} — {r.message} ({r.path})
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {diff ? (
        <ul>
          {diff.map((d) => (
            <li key={d.section} className="small">
              {d.section}: +{d.added.join(", ") || "—"} / −{d.removed.join(", ") || "—"}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function Institution(): React.JSX.Element {
  const { t } = useLang();
  const b = useLoad(() => get<{ bundles: RoleBundleView[] }>("/api/role-bundles"), []);
  const [selected, setSelected] = useState<string | null>(null);
  const d = useLoad(() => (selected ? get<{ bundle: RoleBundleView }>(`/api/role-bundles/${selected}`) : Promise.resolve(null)), [selected]);
  if (b.error) return <LoadError error={b.error} onRetry={b.reload} />;
  if (!b.data) return <p className="muted">{t("fi.loadingBundles")}</p>;
  const detail = d.data?.bundle;
  return (
    <div>
      <h3>{t("fi.bundlesTitle")}</h3>
      <p>{t("fi.bundlesIntro")}</p>
      <table className="table" tabIndex={0}>
        <thead>
          <tr>
            <th>{t("fi.bundlesTitle")}</th>
            <th>{t("fi.bundleSections")}</th>
            <th>{t("fi.assignmentScoped")}</th>
          </tr>
        </thead>
        <tbody>
          {b.data.bundles.map((x) => (
            <tr key={x.id}>
              <td>
                <button type="button" onClick={() => setSelected(x.id)}>
                  {x.label}
                </button>
                <p className="small muted">{x.description}</p>
              </td>
              <td className="small">{x.homeSections.map((s) => s.id).join(", ")}</td>
              <td className="small">{x.assignmentScoped ? t("fi.assignmentScoped") : t("fi.notScoped")}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {detail ? (
        <div className="panel">
          <h3>{detail.label}</h3>
          <p>{detail.description}</p>
          <dl>
            <dt>{t("fi.bundlePermissions")}</dt>
            <dd className="small">{detail.permissions.join(", ")}</dd>
            <dt>{t("fi.bundleSections")}</dt>
            <dd className="small">{detail.homeSections.map((s) => `${s.id} (${s.permission})`).join(", ")}</dd>
          </dl>
        </div>
      ) : null}
      <ConfigurationPreview />
    </div>
  );
}

export function AdminPage({ user }: { user: User }): React.JSX.Element {
  const { t } = useLang();
  const can = (p: string): boolean => user.permissions.includes(p);
  const tabs = [
    ...(can("users.manage") ? [{ id: "users", label: t("admin.usersTab") }, { id: "pending", label: t("admin.pendingTab") }, { id: "retention", label: t("admin.retentionTab") }] : []),
    ...(can("policies.manage") ? [{ id: "policies", label: t("admin.policiesTab") }] : []),
    ...(can("keys.read") ? [{ id: "keys", label: t("admin.keysTab") }] : []),
    ...(can("policies.manage") ? [{ id: "institution", label: t("fi.tab") }] : []),
  ];
  const [tab, setTab] = useState(tabs[0]?.id ?? "keys");
  return (
    <section>
      <h1>{t("admin.title")}</h1>
      <p className="small muted">{t("admin.subtitle")}</p>
      <Tabs tabs={tabs} current={tab} onChange={setTab} />
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === "users" ? <Users user={user} /> : null}
        {tab === "pending" ? <PendingChanges /> : null}
        {tab === "retention" ? <Retention /> : null}
        {tab === "policies" ? <Policies /> : null}
        {tab === "keys" ? <Keys /> : null}
        {tab === "institution" ? <Institution /> : null}
      </div>
    </section>
  );
}
