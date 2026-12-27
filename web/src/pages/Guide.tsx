// The five-minute guided demo (build spec §1–§2): a guided product
// experience at #/guide that drives the console's genuine flows through
// seven timed segments. This page is the shell — journey state
// (web/src/guide/journey.ts), the persistent progress indicator, the
// role hand-off screen, and the Back / Next / Skip / Restart controls.
// The segment panels live in web/src/guide/segments.tsx.
//
// The page renders the same shell signed out and signed in (it starts
// public, like #/demo, and walks the user into the console), so the
// journey's chrome never swaps mid-journey when a hand-off signs
// someone in. Since Slice C this page is the demo's entry: the login
// page, the console nav and the landing page point here first, and
// #/demo is a short pointer into the tour.
import { useCallback, useEffect, useRef, useState } from "react";
import type { User } from "../types";
import { LanguageSwitcher, useLang } from "../i18n";
import { roleLabel } from "../messages";
import {
  SEGMENT_BUDGETS,
  beginHandoff,
  completeSegment,
  elapsedSeconds,
  endHandoff,
  estimatedRemainingSeconds,
  firstIncompleteSegment,
  goToSegment,
  isJourneyFinished,
  loadJourney,
  markSegmentIncomplete,
  newJourney,
  saveJourney,
  skipSegment,
  skippedSegments,
  type JourneyHandoff,
  type JourneyState,
  type SegmentEvidence,
} from "../guide/journey";
import { HandoffScreen } from "../guide/handoff";
import { SegmentPanel } from "../guide/segments";

function nowIso(): string {
  return new Date().toISOString();
}

function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function GuidePage({
  user,
  onSignedIn,
  onSignOut,
}: {
  user: User | null;
  onSignedIn: (user: User) => void;
  onSignOut: () => void;
}): React.JSX.Element {
  const { t } = useLang();
  const [journey, setJourney] = useState<JourneyState>(() => {
    const stored = loadJourney(window.sessionStorage);
    if (!stored) return newJourney(nowIso());
    // Resume lands on the first incomplete segment (spec §2).
    const first = firstIncompleteSegment(stored);
    if (first !== null && first !== stored.currentSegment) {
      return goToSegment({ ...stored, furthestSegment: Math.max(stored.furthestSegment, first) }, first, nowIso());
    }
    return stored;
  });
  const resumed = useRef(
    journey.startedAt !== null && (journey.furthestSegment > 1 || journey.statuses.some((s) => s === "complete")),
  );
  const [resumeDismissed, setResumeDismissed] = useState(false);
  const [restartArmed, setRestartArmed] = useState(false);
  const [, setTick] = useState(0);

  useEffect(() => {
    saveJourney(window.sessionStorage, journey);
  }, [journey]);

  useEffect(() => {
    if (isJourneyFinished(journey)) return;
    const id = window.setInterval(() => setTick((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, [journey]);

  const update = useCallback((fn: (state: JourneyState) => JourneyState) => {
    setJourney((prev) => fn(prev));
  }, []);

  const onComplete = useCallback(
    (segment: number, evidence: SegmentEvidence) => update((s) => completeSegment(s, segment, evidence, nowIso())),
    [update],
  );
  const onIncomplete = useCallback(
    (segment: number, evidence?: SegmentEvidence) =>
      update((s) => (s.statuses[segment] === "incomplete" ? s : markSegmentIncomplete(s, segment, evidence ?? {}))),
    [update],
  );
  const onBeginHandoff = useCallback((handoff: JourneyHandoff) => update((s) => beginHandoff(s, handoff)), [update]);

  const handleSignedIn = (signedIn: User): void => {
    onSignedIn(signedIn);
    // The hand-off completes only when the person who signed in is the
    // person the hand-off named. Anyone else leaves the hand-off open,
    // and its screen says so — the guide never pretends the switch
    // happened when it did not.
    if (journey.handoff && signedIn.email === journey.handoff.targetEmail) {
      update((s) => endHandoff(s));
    }
  };

  const current = journey.currentSegment;
  const status = journey.statuses[current] ?? "not-started";
  const finished = isJourneyFinished(journey);
  const skipped = skippedSegments(journey);
  const now = nowIso();

  return (
    <main className="page guide" id="main" tabIndex={-1}>
      <header className="guide-top">
        <div className="guide-brand">
          <a href="#/matters" className="wordmark">
            {t("app.name")}
          </a>
          <span className="guide-title">{t("guide.title")}</span>
          <LanguageSwitcher />
        </div>
        {user ? (
          <div className="guide-who">
            <span>
              {user.displayName}
              <span className="roles">{user.roles.map((r) => roleLabel(r)).join(", ")}</span>
            </span>
            <button type="button" className="link" onClick={onSignOut}>
              {t("nav.signOut")}
            </button>
          </div>
        ) : null}
      </header>

      <div className="guide-progress" role="group" aria-label={t("guide.progressLabel")}>
        <ol className="guide-dots">
          {SEGMENT_BUDGETS.map((b) => {
            const s = journey.statuses[b.segment] ?? "not-started";
            return (
              <li key={b.segment} className={`guide-dot guide-dot-${s}${b.segment === current ? " guide-dot-current" : ""}`}>
                <span className="guide-dot-mark" aria-hidden="true">
                  {s === "complete" ? "✓" : s === "skipped" ? "–" : s === "incomplete" ? "!" : String(b.segment)}
                </span>
                <span className="guide-dot-name">{t(`guide.s${b.segment}.short`)}</span>
              </li>
            );
          })}
        </ol>
        <p className="guide-times">
          {t("guide.elapsed", { time: formatClock(elapsedSeconds(journey, now)) })} ·{" "}
          {t("guide.remaining", { time: formatClock(estimatedRemainingSeconds(journey, now)) })}
        </p>
        <p className="guide-principle">{t("guide.principle")}</p>
      </div>

      <div className="notice" role="note">
        <p>
          {t("gg.banner.text")}{" "}
          <a href="#/guide/grievance">{t("gg.banner.link")}</a>
        </p>
      </div>

      {resumed.current && !resumeDismissed && !finished ? (
        <div className="notice" role="status">
          <p>{t("guide.resume", { name: t(`guide.s${firstIncompleteSegment(journey) ?? current}.name`) })}</p>
          <button type="button" className="link" onClick={() => setResumeDismissed(true)}>
            {t("common.dismiss")}
          </button>
        </div>
      ) : null}

      {journey.handoff ? (
        <HandoffScreen
          handoff={journey.handoff}
          currentUser={user}
          onSignedIn={handleSignedIn}
          onSignOut={onSignOut}
          onAbandon={() => update((s) => endHandoff(s))}
        />
      ) : (
        <>
          {status === "incomplete" ? (
            <div className="notice notice-error" role="alert">
              <p>{t("guide.incomplete.text")}</p>
            </div>
          ) : null}
          <section className="panel guide-panel" aria-labelledby="guide-segment-title">
            <h2 id="guide-segment-title">{t(`guide.s${current}.name`)}</h2>
            <SegmentPanel
              segment={current}
              journey={journey}
              user={user}
              onComplete={onComplete}
              onIncomplete={onIncomplete}
              onBeginHandoff={onBeginHandoff}
            />
          </section>

          <div className="guide-controls">
            <button
              type="button"
              disabled={current <= 1}
              onClick={() => update((s) => goToSegment(s, s.currentSegment - 1, nowIso()))}
            >
              {t("guide.back")}
            </button>
            <button
              type="button"
              className="primary"
              disabled={current >= SEGMENT_BUDGETS.length || (status !== "complete" && status !== "skipped")}
              onClick={() => update((s) => goToSegment(s, s.currentSegment + 1, nowIso()))}
            >
              {t("guide.next")}
            </button>
            {status !== "complete" && status !== "skipped" ? (
              <button type="button" onClick={() => update((s) => skipSegment(s, s.currentSegment, nowIso()))}>
                {t("guide.skip")}
              </button>
            ) : null}
            <button
              type="button"
              className="link"
              onClick={() => {
                if (!restartArmed) {
                  setRestartArmed(true);
                  return;
                }
                setRestartArmed(false);
                setJourney(newJourney(nowIso()));
              }}
            >
              {restartArmed ? t("guide.restartConfirm") : t("guide.restart")}
            </button>
          </div>
          <p className="muted small">{t("guide.restartNote")}</p>

          {finished ? (
            <section className="panel guide-summary" aria-labelledby="guide-summary-title">
              <h2 id="guide-summary-title">{t("guide.summary.title")}</h2>
              {skipped.length === 0 ? (
                <p>{t("guide.summary.full")}</p>
              ) : (
                <p>
                  {t("guide.summary.partial", {
                    skipped: skipped.map((n) => t(`guide.s${n}.name`)).join(", "),
                  })}
                </p>
              )}
              <p className="guide-principle">{t("guide.principle")}</p>
              <div className="button-row">
                <a href="#/matters">
                  <button type="button" className="primary">
                    {t("guide.summary.openConsole")}
                  </button>
                </a>
                <button
                  type="button"
                  onClick={() => setJourney(newJourney(nowIso()))}
                >
                  {t("guide.restart")}
                </button>
              </div>
              <p className="muted small">
                <a href="#/demo">{t("guide.summary.scenarioFiles")}</a>
              </p>
            </section>
          ) : null}
        </>
      )}
    </main>
  );
}
