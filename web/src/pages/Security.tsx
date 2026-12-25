// Security page (v20, V18-UI-003): the identity flows that had no UI in v19 —
// step-up confirmation, OIDC sign-in, TOTP enrolment, WebAuthn registration,
// and (for administrators) linking an identity-provider account. Every call
// goes to the real server routes in src/server/routes.ts; nothing is simulated.
// Step-up is server-enforced (5 minutes); this page only asks for it again.

import { useState } from "react";
import { get, post } from "../api";
import { when } from "../messages";
import { Field, Hash, LoadError, Notice, useAction, useLoad } from "../ui";
import { useLang } from "../i18n";
import { oidcStart, registerWebAuthn, webauthnSupported } from "../webauthn-client";
import type { AdminUser, Meta, TotpStatus, User, WebAuthnCredential } from "../types";

function StepUp(): React.JSX.Element {
  const { t } = useLang();
  const act = useAction();
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [freshUntil, setFreshUntil] = useState<string | null>(null);
  return (
    <section className="panel">
      <h2>{t("security.stepUpTitle")}</h2>
      <p className="small">{t("security.stepUpNote")}</p>
      <form
        className="form-grid"
        onSubmit={async (e: React.FormEvent): Promise<void> => {
          e.preventDefault();
          const res = await act.run(
            () => post<{ ok: boolean; freshUntil: string; methods: string[] }>("/api/auth/step-up", { password, ...(totpCode.trim() ? { totpCode: totpCode.trim() } : {}) }),
            t("security.stepUpDone"),
          );
          if (res) {
            setFreshUntil(res.freshUntil);
            setPassword("");
            setTotpCode("");
          }
        }}
      >
        <Field label={t("security.password")} id="su-password">
          <input id="su-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </Field>
        <Field label={t("security.totpCode")} id="su-totp">
          <input id="su-totp" type="text" inputMode="numeric" autoComplete="one-time-code" value={totpCode} onChange={(e) => setTotpCode(e.target.value)} maxLength={6} />
        </Field>
        <div className="actions">
          <button type="submit" className="primary" disabled={act.busy || !password}>
            {act.busy ? t("security.confirming") : t("security.confirm")}
          </button>
        </div>
      </form>
      {freshUntil ? <p className="small muted">{t("security.freshUntil", { when: when(freshUntil) })}</p> : null}
      <Notice notice={act.notice} />
    </section>
  );
}

function Oidc({ meta }: { meta: Meta | null }): React.JSX.Element {
  const { t } = useLang();
  const act = useAction();
  if (!meta?.oidcConfigured) {
    return (
      <section className="panel">
        <h2>{t("security.oidcTitle")}</h2>
        <p className="small muted">{t("security.oidcNotConfigured")}</p>
      </section>
    );
  }
  return (
    <section className="panel">
      <h2>{t("security.oidcTitle")}</h2>
      <p className="small">{t("security.oidcNote")}</p>
      <div className="actions">
        <button
          type="button"
          className="primary"
          disabled={act.busy}
          onClick={() => act.run(() => oidcStart(), undefined)}
        >
          {t("security.oidcButton")}
        </button>
      </div>
      <Notice notice={act.notice} />
    </section>
  );
}

function Totp(): React.JSX.Element {
  const { t } = useLang();
  const status = useLoad(() => get<TotpStatus>("/api/auth/totp/status"), []);
  const act = useAction();
  const [secret, setSecret] = useState<string | null>(null);
  const [otpauthUrl, setOtpauthUrl] = useState<string | null>(null);
  const [code, setCode] = useState("");
  if (status.error) return <LoadError error={status.error} onRetry={status.reload} />;
  if (!status.data) return <p className="muted">{t("security.loading")}</p>;
  const enabled = status.data.enabled;
  return (
    <section className="panel">
      <h2>{t("security.totpTitle")}</h2>
      <p className="small">{enabled ? t("security.totpEnabled") : t("security.totpNotEnabled")}</p>
      {!enabled ? (
        <>
          <p className="small muted">{t("security.totpNeedStepUp")}</p>
          <div className="actions">
            <button
              type="button"
              disabled={act.busy}
              onClick={async () => {
                const res = await act.run(() => post<{ secret: string; otpauthUrl: string; enabled: boolean }>("/api/auth/totp/setup", {}));
                if (res) {
                  setSecret(res.secret);
                  setOtpauthUrl(res.otpauthUrl);
                }
              }}
            >
              {t("security.totpSetup")}
            </button>
          </div>
          {secret ? (
            <form
              className="form-grid"
              onSubmit={async (e: React.FormEvent): Promise<void> => {
                e.preventDefault();
                const res = await act.run(() => post<{ ok: boolean; enabled: boolean }>("/api/auth/totp/verify", { code: code.trim() }), t("security.totpEnabledDone"));
                if (res) {
                  setSecret(null);
                  setOtpauthUrl(null);
                  setCode("");
                  status.reload();
                }
              }}
            >
              <p className="small">
                {t("security.totpSecretLabel")} <code>{secret}</code>
              </p>
              {otpauthUrl ? (
                <p className="small">
                  <a href={otpauthUrl}>otpauth://…</a>
                </p>
              ) : null}
              <Field label={t("security.totpVerifyLabel")} id="totp-code">
                <input id="totp-code" type="text" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} required maxLength={6} />
              </Field>
              <div className="actions">
                <button type="submit" className="primary" disabled={act.busy || code.trim().length !== 6}>
                  {t("security.totpVerify")}
                </button>
              </div>
            </form>
          ) : null}
        </>
      ) : (
        <form
          className="form-grid"
          onSubmit={async (e: React.FormEvent): Promise<void> => {
            e.preventDefault();
            const res = await act.run(() => post<{ ok: boolean; enabled: boolean }>("/api/auth/totp/disable", { code: code.trim() }), t("security.totpDisabledDone"));
            if (res) {
              setCode("");
              status.reload();
            }
          }}
        >
          <Field label={t("security.totpVerifyLabel")} id="totp-disable-code">
            <input id="totp-disable-code" type="text" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} required maxLength={6} />
          </Field>
          <div className="actions">
            <button type="submit" className="danger" disabled={act.busy || code.trim().length !== 6}>
              {t("security.totpDisable")}
            </button>
          </div>
        </form>
      )}
      <Notice notice={act.notice} />
    </section>
  );
}

function WebAuthn(): React.JSX.Element {
  const { t } = useLang();
  const creds = useLoad(() => get<{ credentials: WebAuthnCredential[] }>("/api/auth/webauthn/credentials"), []);
  const act = useAction();
  if (creds.error) return <LoadError error={creds.error} onRetry={creds.reload} />;
  if (!creds.data) return <p className="muted">{t("security.loading")}</p>;
  return (
    <section className="panel">
      <h2>{t("security.webauthnTitle")}</h2>
      <p className="small">{t("security.webauthnNote")}</p>
      {creds.data.credentials.length === 0 ? <p className="muted small">{t("security.webauthnNoKeys")}</p> : null}
      <ul className="rows">
        {creds.data.credentials.map((c) => (
          <li key={c.credentialId}>
            <span className="row-title">{t("security.webauthnCredential")}</span>
            <span className="row-meta">
              <Hash value={c.credentialId} length={20} /> — {when(c.createdAt)}
              {c.lastUsedAt ? `, ${when(c.lastUsedAt)}` : ""}
            </span>
          </li>
        ))}
      </ul>
      {webauthnSupported() ? (
        <div className="actions">
          <button
            type="button"
            className="primary"
            disabled={act.busy}
            onClick={async () => {
              const res = await act.run(() => registerWebAuthn(), t("security.webauthnRegistered"));
              if (res) creds.reload();
            }}
          >
            {act.busy ? t("security.webauthnRegistering") : t("security.webauthnRegister")}
          </button>
        </div>
      ) : (
        <p className="small muted">{t("security.webauthnUnsupported")}</p>
      )}
      <Notice notice={act.notice} />
    </section>
  );
}

function OidcLink(): React.JSX.Element {
  const { t } = useLang();
  const users = useLoad(() => get<{ users: AdminUser[] }>("/api/admin/users"), []);
  const act = useAction();
  const [userId, setUserId] = useState("");
  const [issuer, setIssuer] = useState("");
  const [subject, setSubject] = useState("");
  const [email, setEmail] = useState("");
  if (users.error) return <LoadError error={users.error} onRetry={users.reload} />;
  if (!users.data) return <p className="muted">{t("security.loading")}</p>;
  return (
    <section className="panel">
      <h2>{t("security.oidcLinkTitle")}</h2>
      <p className="small">{t("security.oidcLinkNote")}</p>
      <form
        className="form-grid"
        onSubmit={async (e: React.FormEvent): Promise<void> => {
          e.preventDefault();
          const res = await act.run(
            () => post("/api/admin/oidc-links", { userId, issuer: issuer.trim(), subject: subject.trim(), ...(email.trim() ? { email: email.trim() } : {}) }),
            t("security.oidcLinkRequested"),
          );
          if (res) {
            setUserId("");
            setIssuer("");
            setSubject("");
            setEmail("");
          }
        }}
      >
        <Field label={t("acl.userLabel")} id="oidc-user">
          <select id="oidc-user" value={userId} onChange={(e) => setUserId(e.target.value)} required>
            <option value="">—</option>
            {users.data.users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.displayName} ({u.email})
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("security.issuer")} id="oidc-issuer">
          <input id="oidc-issuer" value={issuer} onChange={(e) => setIssuer(e.target.value)} required />
        </Field>
        <Field label={t("security.subject")} id="oidc-subject">
          <input id="oidc-subject" value={subject} onChange={(e) => setSubject(e.target.value)} required />
        </Field>
        <Field label={t("admin.email")} id="oidc-email">
          <input id="oidc-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <div className="actions">
          <button type="submit" className="primary" disabled={act.busy || !userId || !issuer.trim() || !subject.trim()}>
            {t("security.linkAccount")}
          </button>
        </div>
      </form>
      <Notice notice={act.notice} />
    </section>
  );
}

export function SecurityPage({ user, meta }: { user: User; meta: Meta | null }): React.JSX.Element {
  const { t } = useLang();
  return (
    <section>
      <h1>{t("security.title")}</h1>
      <p className="small muted">{t("security.lede")}</p>
      <StepUp />
      <Oidc meta={meta} />
      <Totp />
      <WebAuthn />
      {user.permissions.includes("users.manage") ? <OidcLink /> : null}
    </section>
  );
}

/**
 * PRV-1 forced enrolment screen. An MFA-required account (a pilot-provisioned
 * reviewer) that has not enrolled a second factor can reach nothing else —
 * the server refuses every route except enrolment — so sign-in lands here,
 * on the same TOTP and passkey panels the Security page uses; nothing is
 * simulated. Continue re-reads the session: the server lifts the restriction
 * on the first request after a factor exists.
 */
export function MfaEnrolment({ user, onContinue, onSignOut }: { user: User; onContinue: () => void; onSignOut: () => void }): React.JSX.Element {
  const { t } = useLang();
  return (
    <section>
      <h1>{t("security.mfaForcedTitle")}</h1>
      <p className="small muted">{t("security.mfaForcedLede", { name: user.displayName })}</p>
      <Totp />
      <WebAuthn />
      <div className="actions">
        <button type="button" className="primary" onClick={onContinue}>
          {t("security.mfaContinue")}
        </button>
        <button type="button" onClick={() => void onSignOut()}>
          {t("nav.signOut")}
        </button>
      </div>
    </section>
  );
}
