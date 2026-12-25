// Role hand-off screen (build spec §4). The demo has no role switcher:
// roles are separate accounts with one shared public password, so a
// hand-off is a real sign-out and a real sign-in as a different person —
// and the guide treats the switch as a taught moment, not friction to
// hide. The screen says who you were, who you are becoming, and why the
// system requires a different person. No session is ever impersonated
// server-side, and no credentials are exposed beyond the demo set the
// deployment itself publishes through /api/auth/demo-hint (the same
// disclosure the sign-in page already makes).
import { useEffect, useState } from "react";
import { get, post, setCsrfToken } from "../api";
import type { User } from "../types";
import { Field, Notice, errorText } from "../ui";
import { useLang } from "../i18n";
import type { JourneyHandoff } from "./journey";

export function HandoffScreen({
  handoff,
  currentUser,
  onSignedIn,
  onSignOut,
  onAbandon,
}: {
  handoff: JourneyHandoff;
  currentUser: User | null;
  onSignedIn: (user: User) => void;
  onSignOut: () => void;
  onAbandon: () => void;
}): React.JSX.Element {
  const { t } = useLang();
  const [email, setEmail] = useState(handoff.targetEmail);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The demo-hint fill, exactly as the sign-in page does it: the fields
  // are populated from what the deployment publishes, and the person
  // still presses Sign in. The hint's email is the caseworker's; for any
  // other target role the email stays the target's own and only the
  // shared public demo password is filled.
  useEffect(() => {
    let cancelled = false;
    get<{ demo: boolean; email?: string; password?: string }>("/api/auth/demo-hint").then(
      (hint) => {
        if (cancelled || !hint.demo || !hint.password) return;
        setPassword(hint.password);
        if (hint.email && handoff.targetEmail === hint.email) setEmail(hint.email);
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [handoff.targetEmail]);

  const wrongUser = currentUser !== null && currentUser.email !== handoff.targetEmail;

  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await post<{ user: User; csrfToken: string }>("/api/auth/login", { email: email.trim(), password });
      setCsrfToken(res.csrfToken);
      onSignedIn(res.user);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel guide-handoff" aria-labelledby="guide-handoff-title">
      <h2 id="guide-handoff-title">{t("guide.handoff.title")}</h2>
      <p>
        {currentUser
          ? t("guide.handoff.fromSignedIn", { name: currentUser.displayName, email: currentUser.email })
          : t("guide.handoff.fromSignedOut")}
      </p>
      <p>
        <strong>{t("guide.handoff.becoming", { role: t(`guide.role.${handoff.targetRole}`), email: handoff.targetEmail })}</strong>
      </p>
      <p>{t(`guide.handoff.why.${handoff.targetRole}`)}</p>
      <p className="muted small">{t("guide.handoff.productionNote")}</p>
      {wrongUser ? (
        <>
          <Notice notice={{ kind: "error", text: t("guide.handoff.wrongUser", { email: currentUser.email, target: handoff.targetEmail }) }} />
          <div className="button-row">
            <button type="button" onClick={onSignOut}>
              {t("nav.signOut")}
            </button>
            <button type="button" className="link" onClick={onAbandon}>
              {t("guide.handoff.abandon")}
            </button>
          </div>
        </>
      ) : (
        <form onSubmit={submit}>
          <Field label={t("login.email")} id="handoff-email">
            <input id="handoff-email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </Field>
          <Field label={t("login.password")} id="handoff-password">
            <input id="handoff-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </Field>
          {error ? <Notice notice={{ kind: "error", text: error }} /> : null}
          <div className="button-row">
            <button type="submit" className="primary" disabled={busy}>
              {busy ? t("login.signingIn") : t("guide.handoff.signInAs", { role: t(`guide.role.${handoff.targetRole}`) })}
            </button>
            {currentUser ? (
              <button type="button" onClick={onSignOut}>
                {t("nav.signOut")}
              </button>
            ) : null}
            <button type="button" className="link" onClick={onAbandon}>
              {t("guide.handoff.abandon")}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
