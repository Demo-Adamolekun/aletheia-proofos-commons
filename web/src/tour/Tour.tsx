// The guided tour's on-screen view: a highlight over the element the
// current step explains, a numbered marker on it, and a step card with
// the explanation and the walking controls.
//
// Accessibility contract (the screen-reader audit is a human gate this is
// built to pass):
// - The card is a non-modal dialog: it never traps focus and the
//   underlying app stays usable, because several steps ask the visitor
//   to do something (sign in, open a matter) before choosing Next.
// - Focus moves to the card's heading when the step changes, and back
//   to the tour launcher when the tour ends. The app shell moves focus
//   to the page's main landmark on navigation, which would strand
//   keyboard walkers mid-tour, so the tour's keys are handled at
//   document level while a tour is active: Escape always exits, and
//   the arrow keys walk unless focus is on a real control (a tab, a
//   field, a button) that needs them itself.
// - Markers and controls are real buttons with labels; the progress
//   indicator is a labelled progressbar.
// - Motion honours prefers-reduced-motion (see styles.css).

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { tourController } from "./controller";
import type { AnchorBox } from "./engine";
import { useLang } from "../i18n";

const CARD_WIDTH = 360;
const CARD_EST_HEIGHT = 300;
const MARGIN = 12;

function cardStyle(box: AnchorBox | null): React.CSSProperties {
  if (!box) return {};
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(CARD_WIDTH, vw - 2 * MARGIN);
  const left = Math.min(Math.max(MARGIN, box.left), Math.max(MARGIN, vw - width - MARGIN));
  const rightCorner = Math.max(MARGIN, vw - width - MARGIN);
  // An anchor that fills most of the screen (the sign-in panel, a whole
  // page) leaves no "next to it" to dock to: use the bottom-right
  // corner, clear of the content's usual centre.
  if (box.width * box.height > 0.5 * vw * vh) return { bottom: MARGIN, left: rightCorner, width };
  // Below the anchor when the estimated card fits there.
  if (box.top + box.height + MARGIN + CARD_EST_HEIGHT <= vh) return { top: box.top + box.height + MARGIN, left, width };
  // Above the anchor, docked by its bottom edge: a card taller than
  // the estimate grows upward from that edge and stays on screen (the
  // stylesheet caps its height and scrolls it internally).
  if (box.top - MARGIN - CARD_EST_HEIGHT >= 0) return { bottom: vh - box.top + MARGIN, left, width };
  // No room either side: bottom-right corner.
  return { bottom: MARGIN, left: rightCorner, width };
}

export function GuidedTour(): React.JSX.Element | null {
  const { t } = useLang();
  const snapshot = useSyncExternalStore(tourController.subscribe, tourController.getSnapshot);
  const { view } = snapshot;
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const completeRef = useRef<HTMLHeadingElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const stepKey = view.step?.key ?? null;
  const prevStatus = useRef(view.status);
  // Vertical correction applied after measuring the rendered card (see
  // the layout effect below): cardStyle() places by an estimated
  // height, and this shifts the real card back inside the viewport.
  const [dy, setDy] = useState(0);
  const dyRef = useRef(0);

  useEffect(() => {
    tourController.attach();
  }, []);

  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el || view.status !== "active" || !view.box) {
      if (dyRef.current !== 0) {
        dyRef.current = 0;
        setDy(0);
      }
      return;
    }
    const rect = el.getBoundingClientRect();
    const rawTop = rect.top - dyRef.current;
    const rawBottom = rawTop + rect.height;
    const vh = window.innerHeight;
    let next = 0;
    if (rawBottom > vh - MARGIN) next = vh - MARGIN - rawBottom;
    if (rawTop + next < MARGIN) next = MARGIN - rawTop;
    if (next !== dyRef.current) {
      dyRef.current = next;
      setDy(next);
    }
  });

  // Move focus to the card heading when a new step arrives, so keyboard
  // and screen-reader visitors land on the explanation, not nowhere.
  useEffect(() => {
    if (view.status === "active" && stepKey) titleRef.current?.focus({ preventScroll: true });
  }, [stepKey, view.status]);

  // Document-level tour keys (see the accessibility contract above).
  useEffect(() => {
    if (view.status !== "active") return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        e.preventDefault();
        tourController.exit();
        return;
      }
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      const target = e.target as HTMLElement | null;
      const inCard = !!target?.closest?.(".tour-card");
      const el = document.activeElement;
      const focusLoose = !el || el === document.body || el.id === "main";
      if (!inCard && !focusLoose) return;
      e.preventDefault();
      if (e.key === "ArrowRight") tourController.next();
      else if (view.canBack) tourController.back();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [view.status, view.canBack]);

  // When the tour finishes, focus the completion heading; when it is
  // exited, return focus to the launcher that started it.
  useEffect(() => {
    const was = prevStatus.current;
    prevStatus.current = view.status;
    if (was === "active" && view.status === "finished") completeRef.current?.focus({ preventScroll: true });
    else if (was === "active" && view.status === "idle") document.querySelector<HTMLElement>("[data-tour-launcher]")?.focus({ preventScroll: true });
  }, [view.status]);

  if (view.status === "idle") return null;

  if (view.status === "finished") {
    return (
      <div className="tour-card tour-card-centered" role="dialog" aria-modal="false" aria-labelledby="tour-complete-title">
        <p className="tour-kicker">{t("tour.cardLabel")}</p>
        <h2 id="tour-complete-title" ref={completeRef} tabIndex={-1}>
          {t("tour.completeTitle")}
        </h2>
        <p>{t("tour.completeBody")}</p>
        <div className="tour-controls">
          <button type="button" className="primary" onClick={() => tourController.close()}>
            {t("common.close")}
          </button>
        </div>
      </div>
    );
  }

  const step = view.step;
  if (!step) return null;
  const box = view.box;
  const title = t(step.titleKey);
  return (
    <>
      {box ? (
        <div
          className="tour-spotlight"
          aria-hidden="true"
          style={{ top: box.top - 6, left: box.left - 6, width: box.width + 12, height: box.height + 12 }}
        />
      ) : null}
      {box ? (
        <button
          type="button"
          className="tour-marker"
          style={{ top: box.top - 6, left: box.left + box.width + 6 }}
          aria-label={t("tour.markerLabel", { n: String(view.index + 1), title })}
          onClick={() => titleRef.current?.focus({ preventScroll: true })}
        >
          {view.index + 1}
        </button>
      ) : null}
      <div
        ref={cardRef}
        className={box ? "tour-card" : "tour-card tour-card-centered"}
        style={{ ...cardStyle(box), ...(box && dy !== 0 ? { transform: `translateY(${dy}px)` } : {}) }}
        role="dialog"
        aria-modal="false"
        aria-labelledby="tour-step-title"
      >
        <p className="tour-kicker">{t("tour.cardLabel")}</p>
        <h2 id="tour-step-title" ref={titleRef} tabIndex={-1}>
          {title}
        </h2>
        <p>{t(step.bodyKey)}</p>
        {view.stalled && step.stallKey ? (
          <p className="tour-note" role="note">
            {t(step.stallKey)}
          </p>
        ) : null}
        {!box ? (
          <p className="tour-note" role="note">
            {t("tour.waiting")}
          </p>
        ) : null}
        <div className="tour-progress-row">
          <span className="tour-progress-text">{t("tour.progress", { n: String(view.index + 1), m: String(view.total) })}</span>
          <div className="tour-progress" role="progressbar" aria-label={t("tour.cardLabel")} aria-valuemin={1} aria-valuemax={view.total} aria-valuenow={view.index + 1}>
            <div className="tour-progress-fill" style={{ width: `${view.total > 0 ? ((view.index + 1) / view.total) * 100 : 0}%` }} />
          </div>
        </div>
        <div className="tour-controls">
          <button type="button" onClick={() => tourController.back()} disabled={!view.canBack}>
            {t("tour.back")}
          </button>
          {!view.isLast ? (
            <button type="button" onClick={() => tourController.skip()}>
              {t("tour.skip")}
            </button>
          ) : null}
          <button type="button" onClick={() => tourController.exit()}>
            {t("tour.exit")}
          </button>
          <button type="button" className="primary" onClick={() => tourController.next()}>
            {view.isLast ? t("tour.finish") : t("tour.next")}
          </button>
        </div>
      </div>
    </>
  );
}
