// Enrolment landing page (v23 pilot provisioning, ADR 040).
//
// One route (#/enrol?token=..), reachable without a session: the link is
// issued at provisioning (or by an administrator) and arrives out of band.
// The person chooses their own password; the page POSTs { token,
// newPassword } to /api/auth/enrol, the single-use token is redeemed
// server-side, and the person is directed to sign in. An invalid or
// already-used link and an expired link are shown as visible errors —
// never a silent fallthrough to the sign-in page. Invite links expire
// after 7 days and reset links after 60 minutes; both are enforced
// server-side.

import { useState } from "react";
import { ApiError, post } from "../api";
import { useLang } from "../i18n";
import { Field, Notice, errorText } from "../ui";
import { navigate } from "../nav";

export function EnrolPage({ token }: { token: string | null }): React.JSX.Element {
  const { t } = useLang();
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (next !== repeat) return setError(t("pwChange.mismatch"));
    setBusy(true);
    setError(null);
    try {
      await post("/api/auth/enrol", { token, newPassword: next });
      setDone(true);
    } catch (err) {
      const code = err instanceof ApiError ? err.code : null;
      if (code === "ENROLMENT_TOKEN_EXPIRED") {
        setError(t("enrol.expired"));
      } else if (code === "ENROLMENT_TOKEN_INVALID") {
        setError(t("enrol.invalid"));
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
          <Notice notice={{ kind: "error", text: t("enrol.noToken") }} />
        </div>
      </main>
    );
  }
  return (
    <main className="login" id="main" tabIndex={-1}>
      <div className="login-panel">
        <h1 className="wordmark">{t("app.name")}</h1>
        <p className="lede">{t("enrol.title")}</p>
        {done ? (
          <div>
            <Notice notice={{ kind: "ok", text: t("enrol.done") }} />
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
            <p className="muted">{t("enrol.lede")}</p>
            <Field label={t("enrol.newPassword")} id="enrol-new" hint={t("pwChange.newHint")}>
              <input id="enrol-new" type="password" autoComplete="new-password" minLength={12} value={next} onChange={(e) => setNext(e.target.value)} required />
            </Field>
            <Field label={t("enrol.newPasswordAgain")} id="enrol-repeat">
              <input id="enrol-repeat" type="password" autoComplete="new-password" minLength={12} value={repeat} onChange={(e) => setRepeat(e.target.value)} required />
            </Field>
            {error ? <Notice notice={{ kind: "error", text: error }} /> : null}
            <button type="submit" className="primary" disabled={busy}>
              {busy ? t("enrol.setting") : t("enrol.button")}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
