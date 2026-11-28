// Self-service password reset pages (V18-UI-003).
//
// Two pages, one route (#/reset-password):
//   * no token  -> request a link (POST /api/auth/password-reset/request)
//   * ?token=.. -> choose a new password (POST /api/auth/password-reset/reset)
// The request page always shows the same "sent" notice, whether or not the
// email belongs to an account. The reset page distinguishes an expired link
// (ask for a new one) from an invalid/used one. Tokens expire after 60
// minutes and work once; both are enforced server-side.

import { useState } from "react";
import { ApiError, post } from "../api";
import { useLang } from "../i18n";
import { Field, Notice, errorText } from "../ui";
import { navigate } from "../nav";

export function RequestPasswordResetPage(): React.JSX.Element {
  const { t, lang } = useLang();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await post("/api/auth/password-reset/request", { email, lang });
      setSent(true);
    } catch (err) {
      // MAIL_NOT_CONFIGURED is the one honest failure: no link can be sent.
      setError(err instanceof ApiError && err.code === "MAIL_NOT_CONFIGURED" ? t("reset.notConfigured") : errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="login" id="main" tabIndex={-1}>
      <div className="login-panel">
        <h1 className="wordmark">{t("app.name")}</h1>
        <p className="lede">{t("reset.requestTitle")}</p>
        <p>{t("reset.requestLede")}</p>
        {sent ? (
          <div>
            <Notice notice={{ kind: "ok", text: t("reset.sent") }} />
            <p>
              <a
                href="#/matters"
                onClick={(e) => {
                  e.preventDefault();
                  navigate("/matters");
                }}
              >
                {t("reset.backToSignIn")}
              </a>
            </p>
          </div>
        ) : (
          <form onSubmit={submit}>
            <Field label={t("reset.email")} id="reset-email">
              <input id="reset-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </Field>
            {error ? <Notice notice={{ kind: "error", text: error }} /> : null}
            <button type="submit" className="primary" disabled={busy}>
              {busy ? t("reset.sending") : t("reset.sendLink")}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}

export function ResetPasswordPage({ token }: { token: string | null }): React.JSX.Element {
  const { t } = useLang();
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorKind, setErrorKind] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (next !== repeat) return setError(t("pwChange.mismatch"));
    setBusy(true);
    setError(null);
    setErrorKind(null);
    try {
      await post("/api/auth/password-reset/reset", { token, newPassword: next });
      setDone(true);
    } catch (err) {
      const code = err instanceof ApiError ? err.code : null;
      if (code === "RESET_TOKEN_EXPIRED") {
        setErrorKind("expired");
        setError(t("reset.expired"));
      } else if (code === "RESET_TOKEN_INVALID") {
        setErrorKind("invalid");
        setError(t("reset.invalid"));
      } else {
        setError(errorText(err));
      }
    } finally {
      setBusy(false);
    }
  };
  if (!token) {
    return (
      <main className="login" id="main" tabIndex={-1}>
        <div className="login-panel">
          <h1 className="wordmark">{t("app.name")}</h1>
          <Notice notice={{ kind: "error", text: t("reset.noToken") }} />
          <p>
            <a href="#/reset-password">{t("reset.requestAgain")}</a>
          </p>
        </div>
      </main>
    );
  }
  return (
    <main className="login" id="main" tabIndex={-1}>
      <div className="login-panel">
        <h1 className="wordmark">{t("app.name")}</h1>
        <p className="lede">{t("reset.resetTitle")}</p>
        {done ? (
          <div>
            <Notice notice={{ kind: "ok", text: t("reset.done") }} />
            <p>
              <a
                href="#/matters"
                onClick={(e) => {
                  e.preventDefault();
                  navigate("/matters");
                }}
              >
                {t("reset.backToSignIn")}
              </a>
            </p>
          </div>
        ) : (
          <form onSubmit={submit}>
            <p className="muted">{t("reset.resetLede")}</p>
            <Field label={t("reset.newPassword")} id="reset-new" hint={t("pwChange.newHint")}>
              <input id="reset-new" type="password" autoComplete="new-password" minLength={12} value={next} onChange={(e) => setNext(e.target.value)} required />
            </Field>
            <Field label={t("reset.newPasswordAgain")} id="reset-repeat">
              <input id="reset-repeat" type="password" autoComplete="new-password" minLength={12} value={repeat} onChange={(e) => setRepeat(e.target.value)} required />
            </Field>
            {error ? <Notice notice={{ kind: "error", text: error }} /> : null}
            {errorKind ? (
              <p>
                <a href="#/reset-password">{t("reset.requestAgain")}</a>
              </p>
            ) : null}
            <button type="submit" className="primary" disabled={busy}>
              {busy ? t("reset.resetting") : t("reset.resetButton")}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
