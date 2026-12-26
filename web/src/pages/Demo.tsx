// Public demo-environment page (no sign-in required). Since Guided Demo
// Slice C flipped the entry, this page is a short pointer into the
// five-minute guided tour at #/guide: the tour is the demonstration's
// entry narrative now. The scenario-files section is preserved — the
// guide's closing links back here for it. It never shows a password:
// demo accounts are created by the operator with `aletheia seed-demo`,
// which prints each account's password.
import { useLang } from "../i18n";

export function DemoPage(): React.JSX.Element {
  const { t } = useLang();
  return (
    <main className="page narrow" id="main" tabIndex={-1}>
      <h1>{t("demo.title")}</h1>
      <p className="lede">{t("demo.lede")}</p>
      <div className="notice" role="note">
        <p>{t("demo.fictional")}</p>
      </div>
      <section aria-labelledby="demo-start">
        <h2 id="demo-start">{t("demo.pointerTitle")}</h2>
        <p>{t("demo.pointerBody")}</p>
        <p>
          <a href="#/guide">{t("demo.pointerCta")}</a>
        </p>
      </section>
      <section aria-labelledby="demo-files">
        <h2 id="demo-files">{t("demo.scenarioTitle")}</h2>
        <p>{t("demo.scenarioBody")}</p>
      </section>
    </main>
  );
}
