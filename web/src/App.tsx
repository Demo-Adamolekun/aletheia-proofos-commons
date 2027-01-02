import { useCallback, useEffect, useRef, useState } from "react";
import { get, post, setCsrfToken } from "./api";
import type { Meta, User } from "./types";
import { roleLabel } from "./messages";
import { webauthnSignIn, webauthnSupported } from "./webauthn-client";
import { navigate } from "./nav";
import { NAV_FUNCTIONS, type NavLink } from "./navigation";
import { Field, Notice, errorText } from "./ui";
import { LanguageSwitcher, useLang } from "./i18n";
import { PRODUCT_VERSION } from "./product-version";
import { MattersPage } from "./pages/Matters";
import { PortfolioPage } from "./pages/Portfolio";
import { MatterPage } from "./pages/Matter";
import { ActionPage } from "./pages/Action";
import { DoorwayVerifyPage, VerificationLabPage, VerifyPage } from "./pages/Verify";
import { AuditPage } from "./pages/Audit";
import { AdminPage } from "./pages/Admin";
import { PolicyPage } from "./pages/Policy";
import { SpecsPage } from "./pages/Specs";
import { LineagePage } from "./pages/Lineage";
import { LearningPage } from "./pages/Learning";
import { GrantsPage } from "./pages/Grants";
import { ConstitutionPage } from "./pages/Constitution";
import { ControlsPage } from "./pages/Controls";
import { GraphPage } from "./pages/Graph";
import { ComplianceWorkspacePage } from "./pages/ComplianceWorkspace";
import { RequestPasswordResetPage, ResetPasswordPage } from "./pages/PasswordReset";
import { EnrolPage } from "./pages/Enrol";
import { MfaEnrolment, SecurityPage } from "./pages/Security";
import { DemoPage } from "./pages/Demo";
import { GuidePage } from "./pages/Guide";
import { GrievanceGuidePage } from "./pages/GrievanceGuide";

function useHashRoute(): { path: string; query: URLSearchParams } {
  const read = (): { path: string; query: URLSearchParams } => {
    // The verification doorway: the short /verify path (the QR code's
    // target) arrives with no hash; the server has already served this
    // shell for it, so map it to the doorway route instead of the
    // default console route.
    if (!window.location.hash && (window.location.pathname === "/verify" || window.location.pathname === "/verify/")) return { path: "/doorway", query: new URLSearchParams() };
    const hash = window.location.hash.replace(/^#/, "") || "/matters";
    const [pathPart, queryPart] = hash.split("?");
    return { path: pathPart ?? "/matters", query: new URLSearchParams(queryPart ?? "") };
  };
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const on = () => setRoute(read());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}

function Login({ onSignedIn, notice }: { onSignedIn: (user: User) => void; notice: string | null }): React.JSX.Element {
  const { t } = useLang();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Public-demo sign-in hint: present only when the deployment itself says
  // so via /api/auth/demo-hint (demo seeding on + demo password in the
  // server environment). Any failure or a non-demo answer leaves the login
  // page exactly as it was.
  const [demoHint, setDemoHint] = useState<{ email: string; password: string } | null>(null);
  useEffect(() => {
    let cancelled = false;
    get<{ demo: boolean; email?: string; password?: string }>("/api/auth/demo-hint").then(
      (hint) => {
        if (!cancelled && hint.demo && hint.email && hint.password) setDemoHint({ email: hint.email, password: hint.password });
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, []);
  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await post<{ user: User; csrfToken: string }>("/api/auth/login", { email, password, ...(totpCode.trim() ? { totpCode: totpCode.trim() } : {}) });
      setCsrfToken(res.csrfToken);
      onSignedIn(res.user);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  const oidcSignIn = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const res = await get<{ authorizationUrl: string }>("/api/auth/oidc/start");
      window.location.href = res.authorizationUrl;
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };
  const keySignIn = async (): Promise<void> => {
    if (!email.trim()) return setError(t("login.webauthnEmailFirst"));
    setBusy(true);
    setError(null);
    try {
      const res = await webauthnSignIn(email.trim());
      setCsrfToken(res.csrfToken);
      onSignedIn(res.user);
    } catch {
      setError(t("login.webauthnFailed"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="login" id="main" tabIndex={-1}>
      <div className="login-panel">
        <img className="login-logo" src="/assets/sblc-logo.png" alt={t("app.logoAlt")} />
        <h1 className="wordmark">{t("app.name")}</h1>
        <p className="lede">{t("app.tagline")}</p>
        {notice ? <Notice notice={{ kind: "ok", text: notice }} /> : null}
        {demoHint ? (
          <div className="notice notice-demo">
            <p>
              <strong>{t("login.demoTitle")}</strong>
            </p>
            <p>{t("login.demoText", { email: demoHint.email, password: demoHint.password })}</p>
            <p>
              <button
                type="button"
                onClick={() => {
                  setEmail(demoHint.email);
                  setPassword(demoHint.password);
                }}
              >
                {t("login.demoFill")}
              </button>
            </p>
          </div>
        ) : null}
        <form onSubmit={submit}>
          <Field label={t("login.email")} id="login-email">
            <input id="login-email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </Field>
          <Field label={t("login.password")} id="login-password">
            <input id="login-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </Field>
          <Field label={t("login.totpCode")} id="login-totp" hint={t("login.totpHint")}>
            <input id="login-totp" type="text" inputMode="numeric" autoComplete="one-time-code" value={totpCode} onChange={(e) => setTotpCode(e.target.value)} maxLength={6} />
          </Field>
          {error ? <Notice notice={{ kind: "error", text: error }} /> : null}
          <button type="submit" className="primary" disabled={busy}>
            {busy ? t("login.signingIn") : t("login.signIn")}
          </button>
        </form>
        <div className="button-row">
          <button type="button" disabled={busy} onClick={oidcSignIn}>
            {t("login.oidcButton")}
          </button>
          {webauthnSupported() ? (
            <button type="button" disabled={busy} onClick={keySignIn}>
              {t("login.webauthnButton")}
            </button>
          ) : null}
        </div>
        <p>
          <a href="#/reset-password">{t("login.forgot")}</a>
        </p>
        <p>
          <a href="#/guide">{t("login.demoLink")}</a>
        </p>
        <p className="fineprint">
          {t("app.poweredBy", { version: PRODUCT_VERSION })} · <LanguageSwitcher />
        </p>
        <p className="fineprint">
          <a href="https://santabarbaralegalclinic.com/" target="_blank" rel="noreferrer">
            {t("app.clinicWebsite")}
          </a>
        </p>
      </div>
    </main>
  );
}

/**
 * Choose a new password. Shown on its own when someone else set the current password (an
 * administrator, or the command line at installation): the server refuses everything else until then.
 */
function ChangePassword({ user, forced, onChanged, onSignOut }: { user: User; forced: boolean; onChanged: () => void; onSignOut: () => void }): React.JSX.Element {
  const { t } = useLang();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (next !== repeat) return setError(t("pwChange.mismatch"));
    setBusy(true);
    setError(null);
    try {
      await post("/api/auth/password", { currentPassword: current, newPassword: next });
      onChanged();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  // Forced: a full-screen panel like sign-in. Otherwise a section inside the normal page.
  const Outer = forced ? "main" : "section";
  return (
    <Outer className={forced ? "login" : undefined} id={forced ? "main" : undefined} tabIndex={forced ? -1 : undefined}>
      <div className={forced ? "login-panel" : "panel narrow"}>
        <h1 className={forced ? "wordmark" : undefined}>{forced ? t("app.name") : t("pwChange.title")}</h1>
        {forced ? (
          <p className="lede">{t("pwChange.forcedLede", { name: user.displayName })}</p>
        ) : (
          <p className="muted">{t("pwChange.note")}</p>
        )}
        <form onSubmit={submit}>
          <Field label={t("pwChange.current")} id="pw-current">
            <input id="pw-current" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
          </Field>
          <Field label={t("pwChange.new")} id="pw-new" hint={t("pwChange.newHint")}>
            <input id="pw-new" type="password" autoComplete="new-password" minLength={12} value={next} onChange={(e) => setNext(e.target.value)} required />
          </Field>
          <Field label={t("pwChange.newAgain")} id="pw-repeat">
            <input id="pw-repeat" type="password" autoComplete="new-password" minLength={12} value={repeat} onChange={(e) => setRepeat(e.target.value)} required />
          </Field>
          {error ? <Notice notice={{ kind: "error", text: error }} /> : null}
          <div className="button-row">
            <button type="submit" className="primary" disabled={busy}>
              {busy ? t("pwChange.saving") : t("pwChange.save")}
            </button>
            {forced ? (
              <button type="button" className="link" onClick={onSignOut}>
                {t("nav.signOut")}
              </button>
            ) : null}
          </div>
        </form>
      </div>
    </Outer>
  );
}

function Nav({ user, meta, path, onSignOut }: { user: User; meta: Meta | null; path: string; onSignOut: () => void }): React.JSX.Element {
  const { t } = useLang();
  const can = (p: string): boolean => user.permissions.includes(p);
  // CN-UX (19A): the principal navigation is the seven functions of
  // web/src/navigation.ts, in lifecycle order. A function group
  // renders only when at least one of its links is visible to this
  // user; the account link stays outside the function groups.
  const visible = (link: NavLink): boolean =>
    link.permissionsAny ? link.permissionsAny.some(can) : link.permission ? can(link.permission) : true;
  const groups = NAV_FUNCTIONS.map((fn) => ({ fn, links: fn.links.filter(visible) })).filter((g) => g.links.length > 0);
  return (
    <header className="topbar">
      <div className="brand">
        <img className="brand-logo" src="/assets/sblc-logo.png" alt={t("app.logoAlt")} />
        <span className="brand-text">
          <a href="#/matters" className="wordmark">
            {t("app.name")}
          </a>
          <span className="brand-sub">{t("app.poweredBy", { version: PRODUCT_VERSION })}</span>
          <a className="brand-sub" href="https://santabarbaralegalclinic.com/" target="_blank" rel="noreferrer">
            {t("app.clinicWebsite")}
          </a>
        </span>
        <span className="institution">{meta?.institution ?? ""}</span>
      </div>
      <nav aria-label={t("nav.main")}>
        {groups.map(({ fn, links }) => (
          <span key={fn.id} className="nav-group">
            <span className="nav-group-label">{t(fn.labelKey)}</span>
            {links.map((link) => (
              <a
                key={`${fn.id}:${link.href}:${link.labelKey}`}
                href={`#${link.href}`}
                className={path.startsWith(link.href) ? "current" : undefined}
                aria-current={path.startsWith(link.href) ? "page" : undefined}
              >
                {t(link.labelKey)}
              </a>
            ))}
          </span>
        ))}
      </nav>
      <div className="who">
        <span>
          {user.displayName}
          <span className="roles">{user.roles.map((r) => roleLabel(r)).join(", ")}</span>
        </span>
        <LanguageSwitcher />
        <a href="#/account" className="link">
          {t("nav.account")}
        </a>
        <button type="button" className="link" onClick={onSignOut}>
          {t("nav.signOut")}
        </button>
      </div>
    </header>
  );
}

export function App(): React.JSX.Element {
  const { t } = useLang();
  const [session, setSession] = useState<{ loading: boolean; user: User | null }>({ loading: true, user: null });
  const [loginNotice, setLoginNotice] = useState<string | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const { path, query } = useHashRoute();
  // On in-app navigation, move keyboard focus to the main landmark so screen
  // reader and keyboard users land on the new page (not on first mount).
  const firstPath = useRef(true);
  useEffect(() => {
    if (firstPath.current) {
      firstPath.current = false;
      return;
    }
    document.getElementById("main")?.focus({ preventScroll: true });
  }, [path]);

  const loadSession = useCallback(async () => {
    try {
      const res = await get<{ user: User | null; csrfToken: string }>("/api/auth/session");
      if (res.user) setCsrfToken(res.csrfToken);
      setSession({ loading: false, user: res.user });
    } catch {
      setSession({ loading: false, user: null });
    }
  }, []);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  useEffect(() => {
    if (session.user && !session.user.passwordChangeRequired && !session.user.mfaEnrolmentRequired) get<Meta>("/api/meta").then(setMeta, () => setMeta(null));
  }, [session.user]);

  // The server signs the user out everywhere after a password change.
  const passwordChanged = () => {
    setCsrfToken(null);
    setLoginNotice(t("pwChange.done"));
    setSession({ loading: false, user: null });
    navigate("/matters");
  };

  const signOut = async () => {
    try {
      await post("/api/auth/logout", {});
    } finally {
      setCsrfToken(null);
      setSession({ loading: false, user: null });
      navigate("/matters");
    }
  };

  if (session.loading) return <p className="boot">{t("common.loading")}</p>;
  // The demo page is public: since Slice C it is a short pointer into
  // the guided tour, with the scenario-files section preserved.
  if (path === "/demo") {
    return (
      <>
        <a className="skip-link" href="#main">
          {t("nav.skip")}
        </a>
        <DemoPage />
      </>
    );
  }
  // The verification laboratory is public: it verifies the published
  // flagship sample in the visitor's browser and lets them tamper with a
  // copy. No session, no upload, nothing leaves the device.
  if (path === "/lab") {
    return (
      <>
        <a className="skip-link" href="#main">
          {t("nav.skip")}
        </a>
        <main className="page" id="main" tabIndex={-1}>
          <VerificationLabPage />
        </main>
      </>
    );
  }
  // The verification doorway is public, like the laboratory: a person
  // arriving from the printed QR code or the short /verify URL checks
  // their own package in the browser, with no session. The laboratory
  // (flagship sample + tampering bench) renders below it on the same
  // page, so the sample is one scroll away, not a navigation.
  if (path === "/doorway") {
    return (
      <>
        <a className="skip-link" href="#main">
          {t("nav.skip")}
        </a>
        <main className="page" id="main" tabIndex={-1}>
          <DoorwayVerifyPage />
          <VerificationLabPage />
        </main>
      </>
    );
  }
  // The guided demo starts public (like #/demo) and walks the visitor
  // into the console: it renders with or without a session, under its
  // own chrome, so a role hand-off's sign-in never swaps the shell
  // mid-journey. Since Slice C this is the entry: the login page, the
  // console nav and the landing page point here first.
  if (path === "/guide") {
    return (
      <>
        <a className="skip-link" href="#main">
          {t("nav.skip")}
        </a>
        <GuidePage
          user={session.user}
          onSignedIn={(user) => (setLoginNotice(null), setSession({ loading: false, user }))}
          onSignOut={signOut}
        />
      </>
    );
  }
  // The GS-1 Executive Demonstration: the guided demo's second
  // scenario, under the same public-shell treatment as #/guide.
  if (path === "/guide/grievance") {
    return (
      <>
        <a className="skip-link" href="#main">
          {t("nav.skip")}
        </a>
        <GrievanceGuidePage
          user={session.user}
          onSignedIn={(user) => (setLoginNotice(null), setSession({ loading: false, user }))}
          onSignOut={signOut}
        />
      </>
    );
  }
  // Password reset is reachable without a session: the link arrives by email.
  if (path === "/reset-password") {
    const token = query.get("token");
    return (
      <>
        <a className="skip-link" href="#main">
          {t("nav.skip")}
        </a>
        {token ? <ResetPasswordPage token={token} /> : <RequestPasswordResetPage />}
      </>
    );
  }
  // Enrolment is reachable without a session: the single-use link is
  // issued at provisioning (or by an administrator) and arrives out of
  // band. Without this branch the link fell through to the sign-in page
  // and the token was never redeemed.
  if (path === "/enrol") {
    return (
      <>
        <a className="skip-link" href="#main">
          {t("nav.skip")}
        </a>
        <EnrolPage token={query.get("token")} />
      </>
    );
  }
  if (!session.user)
    return (
      <>
        <a className="skip-link" href="#main">
          {t("nav.skip")}
        </a>
        <Login notice={loginNotice} onSignedIn={(user) => (setLoginNotice(null), setSession({ loading: false, user }))} />
      </>
    );

  const user = session.user;
  if (user.passwordChangeRequired)
    return (
      <>
        <a className="skip-link" href="#main">
          {t("nav.skip")}
        </a>
        <ChangePassword user={user} forced onChanged={passwordChanged} onSignOut={signOut} />
      </>
    );
  // PRV-1: an MFA-required account with no second factor enrolled lands on
  // the forced enrolment screen; the server refuses everything else anyway.
  if (user.mfaEnrolmentRequired)
    return (
      <>
        <a className="skip-link" href="#main">
          {t("nav.skip")}
        </a>
        <main className="page" id="main" tabIndex={-1}>
          <MfaEnrolment user={user} onContinue={() => void loadSession()} onSignOut={signOut} />
        </main>
      </>
    );
  const parts = path.split("/").filter(Boolean);
  let page;
  // Keyed by the URL's own ids (walkthrough fix, 2026-12-30): navigating
  // from one matter (or action) to another remounts the page, so no
  // per-matter state — open tab, editor, gate result — can linger under
  // the wrong URL; the pages additionally refuse to render a record
  // whose id does not match the URL while the new one loads.
  if (parts[0] === "matters" && parts[1] && parts[2] === "actions" && parts[3]) page = <ActionPage key={parts[3]} user={user} matterId={parts[1]} actionId={parts[3]} />;
  else if (parts[0] === "matters" && parts[1]) page = <MatterPage key={parts[1]} user={user} meta={meta} matterId={parts[1]} />;
  else if (parts[0] === "portfolio") page = <PortfolioPage />;
  else if (parts[0] === "verify") page = <VerifyPage />;
  else if (parts[0] === "lab") page = <VerificationLabPage />;
  else if (parts[0] === "security") page = <SecurityPage user={user} meta={meta} />;
  else if (parts[0] === "audit") page = <AuditPage user={user} />;
  else if (parts[0] === "admin") page = <AdminPage user={user} />;
  else if (parts[0] === "policy") page = <PolicyPage />;
  else if (parts[0] === "specs") page = <SpecsPage />;
  else if (parts[0] === "lineage") page = <LineagePage />;
  else if (parts[0] === "learning") page = <LearningPage user={user} />;
  else if (parts[0] === "grants") page = <GrantsPage user={user} />;
  else if (parts[0] === "constitution") page = <ConstitutionPage user={user} />;
  else if (parts[0] === "controls") page = <ControlsPage user={user} />;
  else if (parts[0] === "graph") page = <GraphPage user={user} />;
  else if (parts[0] === "compliance") page = <ComplianceWorkspacePage user={user} />;
  else if (parts[0] === "account") page = <ChangePassword user={user} forced={false} onChanged={passwordChanged} onSignOut={signOut} />;
  else page = <MattersPage user={user} meta={meta} />;

  return (
    <>
      <a className="skip-link" href="#main">
        {t("nav.skip")}
      </a>
      <Nav user={user} meta={meta} path={path} onSignOut={signOut} />
      <main className="page" id="main" tabIndex={-1}>
        {page}
      </main>
    </>
  );
}
