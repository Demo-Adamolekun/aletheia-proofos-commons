// The GS-1 Executive Demonstration (Golden Scenario spec §9.1): the
// guided demo's second scenario — "The Unauthorized Institutional
// Decision" at the fictional Pacific Crest Hospitality Group — as a
// configuration of the guided-demo build. Same journey shell, same
// signposts, same role hand-offs as #/guide, pointed at the grievance
// scenario pack instead of the retention/licensing matters. Journey
// state reuses web/src/guide/journey.ts's pure state functions and
// persists under this page's own sessionStorage key, so the two
// journeys never overwrite each other.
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
  markSegmentIncomplete,
  newJourney,
  parseJourney,
  serializeJourney,
  skipSegment,
  skippedSegments,
  type JourneyHandoff,
  type JourneyState,
  type SegmentEvidence,
} from "../guide/journey";
import { HandoffScreen } from "../guide/handoff";
import { GrievanceSegmentPanel } from "../guide/grievance-segments";

/** This journey's own storage key — distinct from journey.ts's
 * JOURNEY_STORAGE_KEY, which belongs to the retention/licensing tour. */
export const GRIEVANCE_JOURNEY_STORAGE_KEY = "aletheia-guide-journey-grievance";

function loadGrievanceJourney(): JourneyState | null {
  try {
    return parseJourney(window.sessionStorage.getItem(GRIEVANCE_JOURNEY_STORAGE_KEY));
  } catch {
    return null;
  }
}

function saveGrievanceJourney(state: JourneyState): void {
  try {
    window.sessionStorage.setItem(GRIEVANCE_JOURNEY_STORAGE_KEY, serializeJourney(state));
  } catch {
    // Storage can refuse (private mode, quota). The journey continues
    // in memory; a reload simply starts clean.
  }
}

function nowIso(): string {
  return new Date().toISOString();
}

function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function GrievanceGuidePage({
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
    const stored = loadGrievanceJourney();
    if (!stored) return newJourney(nowIso());
    // Resume lands on the first incomplete segment.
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
    saveGrievanceJourney(journey);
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
    // person the hand-off named. Anyone else leaves the hand-off open.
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
          <span className="guide-title">{t("gg.title")}</span>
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
                <span className="guide-dot-name">{t(`gg.s${b.segment}.short`)}</span>
              </li>
            );
          })}
        </ol>
        <p className="guide-times">
          {t("guide.elapsed", { time: formatClock(elapsedSeconds(journey, now)) })} ·{" "}
          {t("guide.remaining", { time: formatClock(estimatedRemainingSeconds(journey, now)) })}
        </p>
        <p className="guide-principle">{t("guide.principle")}</p>
        <p className="muted small">
          <a href="#/guide">{t("gg.backToGuide")}</a>
        </p>
      </div>

      {resumed.current && !resumeDismissed && !finished ? (
        <div className="notice" role="status">
          <p>{t("guide.resume", { name: t(`gg.s${firstIncompleteSegment(journey) ?? current}.name`) })}</p>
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
          <section className="panel guide-panel" aria-labelledby="grievance-guide-segment-title">
            <h2 id="grievance-guide-segment-title">{t(`gg.s${current}.name`)}</h2>
            <GrievanceSegmentPanel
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
            <section className="panel guide-summary" aria-labelledby="grievance-guide-summary-title">
              <h2 id="grievance-guide-summary-title">{t("gg.summary.title")}</h2>
              {skipped.length === 0 ? (
                <p>{t("guide.summary.full")}</p>
              ) : (
                <p>
                  {t("guide.summary.partial", {
                    skipped: skipped.map((n) => t(`gg.s${n}.name`)).join(", "),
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
            </section>
          ) : null}
        </>
      )}
    </main>
  );
}
