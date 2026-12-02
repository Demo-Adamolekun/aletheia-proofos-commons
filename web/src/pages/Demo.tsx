// Public demo-environment page (no sign-in required): the entry point for the
// licensing-decision walkthrough. It explains the scenario, states plainly that
// every person, policy and piece of evidence is fictional, and links into the
// app. It never shows a password: demo accounts are created by the operator with
// `aletheia seed-demo`, which prints each account's password.
import { useLang } from "../i18n";
import { navigate } from "../nav";
import { startGuidedTour } from "../tour/launch";

export function DemoPage(): React.JSX.Element {
  const { t } = useLang();
  const steps = ["demo.s1", "demo.s2", "demo.s3", "demo.s4", "demo.s5", "demo.s6", "demo.s7", "demo.s8"];
  return (
    <main className="page narrow" id="main" tabIndex={-1} data-tour="welcome">
      <h1>{t("demo.title")}</h1>
      <p className="lede">{t("demo.lede")}</p>
      <div className="notice" role="note">
        <p>{t("demo.fictional")}</p>
      </div>
      <section aria-labelledby="demo-start">
        <h2 id="demo-start">{t("demo.startTitle")}</h2>
        <p>{t("demo.startBody")}</p>
        <p>
          <button
            type="button"
            className="primary"
            data-tour-launcher
            onClick={() => {
              startGuidedTour("console");
              navigate("/matters");
            }}
          >
            {t("tour.startDemo")}
          </button>{" "}
          <a href="#/matters">{t("demo.openMatters")}</a>
        </p>
      </section>
      <section aria-labelledby="demo-steps">
        <h2 id="demo-steps">{t("demo.stepsTitle")}</h2>
        <ol className="demo-steps">
          {steps.map((key, i) => (
            <li key={key}>
              <span className="demo-step-num" aria-hidden="true">
                {i + 1}
              </span>
              {t(key)}
            </li>
          ))}
        </ol>
      </section>
      <section aria-labelledby="demo-files">
        <h2 id="demo-files">{t("demo.scenarioTitle")}</h2>
        <p>{t("demo.scenarioBody")}</p>
      </section>
    </main>
  );
}
