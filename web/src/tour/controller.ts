// The browser-side tour controller: owns the live TourSession and glues
// it to the page — DOM anchor resolution, hash navigation, waiting for
// screens that render asynchronously, and remembering (per browser) that
// a tour was completed or dismissed. The React view (Tour.tsx) is a pure
// rendering of this controller's snapshot.
//
// Waiting rules, by design:
// - A step with navigateTo: the controller navigates, then waits up to
//   ANCHOR_WAIT_MS for the anchor to appear. If it never does — the
//   feature is not on that screen, the page errored — the step is
//   skipped (the engine's graceful degradation), never a hang or a crash.
// - A step without navigateTo waits indefinitely at a slower tick: the
//   visitor is meant to open that screen themselves (a matter, an
//   action), and the marker attaches the moment they arrive.
// - While a tour is active a light tick keeps the highlight glued to its
//   anchor across scrolls, resizes and late renders.

import { TourSession } from "./engine";
import type { AnchorBox, AnchorResolver, TourContext, TourView } from "./engine";
import { getTourSteps } from "./registry";
import { CONSOLE_TOUR_ID, registerConsoleTour } from "./console-steps";
import { GUIDED_TOUR_START_EVENT } from "./launch";
import { navigate } from "../nav";

const ANCHOR_WAIT_MS = 4000;
const TICK_MS = 250;
const STORAGE_PREFIX = "aletheia-tour:";

const domResolver: AnchorResolver = {
  resolve(anchor: string): AnchorBox | null {
    const el = document.querySelector(`[data-tour="${anchor}"]`);
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    return { top: rect.top, left: rect.left, width: rect.width, height: rect.height };
  },
};

function currentHashPath(): string {
  const hash = window.location.hash.replace(/^#/, "");
  return (hash.split("?")[0] ?? "") || "/matters";
}

export interface TourSnapshot {
  view: TourView;
  tourId: string | null;
  version: number;
}

const IDLE_VIEW: TourView = { status: "idle", step: null, index: -1, total: 0, box: null, canBack: false, isLast: false, stalled: false };

class TourController {
  private session: TourSession | null = null;
  private tourId: string | null = null;
  private signedIn = false;
  private listeners = new Set<() => void>();
  private snapshot: TourSnapshot = { view: IDLE_VIEW, tourId: null, version: 0 };
  private tickTimer: number | null = null;
  private stepSince = 0;
  private stepKey: string | null = null;
  private navigatedForStep: string | null = null;
  private scrolledForStep: string | null = null;
  private attached = false;

  /** Install global listeners. Called by the Tour component on mount. */
  attach(): void {
    if (this.attached) return;
    this.attached = true;
    window.addEventListener(GUIDED_TOUR_START_EVENT, this.onStartEvent);
    window.addEventListener("resize", this.onViewportChange);
    window.addEventListener("scroll", this.onViewportChange, true);
    window.addEventListener("hashchange", this.onViewportChange);
  }

  private onStartEvent = (e: Event): void => {
    const tourId = (e as CustomEvent<{ tourId?: string }>).detail?.tourId ?? CONSOLE_TOUR_ID;
    this.start(tourId);
  };

  private onViewportChange = (): void => {
    if (this.session) this.publish();
  };

  /** The app reports sign-in state here; the session re-evaluates. */
  setContext(context: TourContext): void {
    if (context.signedIn === this.signedIn) return;
    this.signedIn = context.signedIn;
    this.session?.handleContextChange();
  }

  start(tourId: string): void {
    registerConsoleTour();
    const steps = getTourSteps(tourId);
    this.session?.exit();
    this.tourId = tourId;
    this.session = new TourSession(steps, domResolver, () => ({ signedIn: this.signedIn }));
    this.session.subscribe(() => this.onSessionChange());
    this.stepKey = null;
    this.session.start();
    this.ensureTick();
  }

  next(): void {
    this.session?.next();
  }

  back(): void {
    this.session?.back();
  }

  skip(): void {
    this.session?.skipCurrent();
  }

  exit(): void {
    if (this.tourId) this.remember(this.tourId, "dismissed");
    this.session?.exit();
  }

  /** Close the completion card after a finished tour. */
  close(): void {
    this.session?.exit();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): TourSnapshot => this.snapshot;

  private remember(tourId: string, state: "completed" | "dismissed"): void {
    try {
      window.localStorage.setItem(`${STORAGE_PREFIX}${tourId}`, state);
    } catch {
      // Storage unavailable (private mode, embedded frame): the tour
      // simply doesn't remember, which is always safe.
    }
  }

  private onSessionChange(): void {
    const view = this.session?.view() ?? IDLE_VIEW;
    if (view.status === "finished" && this.tourId) this.remember(this.tourId, "completed");
    if (view.step?.key !== this.stepKey) {
      this.stepKey = view.step?.key ?? null;
      this.stepSince = Date.now();
      this.navigatedForStep = null;
      this.scrolledForStep = null;
    }
    this.applyNavigation(view);
    this.publish();
    this.ensureTick();
  }

  /** Navigate for steps that declare a destination, once per step. */
  private applyNavigation(view: TourView): void {
    const step = view.step;
    if (!step?.navigateTo || view.status !== "active") return;
    if (this.navigatedForStep === step.key) return;
    this.navigatedForStep = step.key;
    if (currentHashPath() !== step.navigateTo) navigate(step.navigateTo);
  }

  private ensureTick(): void {
    const active = this.session !== null && this.snapshot.view.status === "active";
    if (active && this.tickTimer === null) {
      this.tickTimer = window.setInterval(() => this.tick(), TICK_MS);
    } else if (!active && this.tickTimer !== null) {
      window.clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  private tick(): void {
    const session = this.session;
    if (!session) return;
    const view = session.view();
    if (view.status !== "active" || !view.step) {
      this.publish();
      this.ensureTick();
      return;
    }
    if (view.box) {
      // First sight of this step's anchor: bring it into view if needed.
      if (this.scrolledForStep !== view.step.key) {
        this.scrolledForStep = view.step.key;
        const el = document.querySelector(`[data-tour="${view.step.anchor}"]`);
        const rect = el?.getBoundingClientRect();
        if (el && rect && (rect.top < 0 || rect.bottom > window.innerHeight)) {
          const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          el.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
        }
      }
    } else if (view.step.navigateTo && Date.now() - this.stepSince > ANCHOR_WAIT_MS) {
      // The step declared where it lives and the anchor never appeared:
      // the feature is not there. Skip it rather than hang.
      session.skipCurrent();
      return;
    }
    this.publish();
  }

  private publish(): void {
    const view = this.session?.view() ?? IDLE_VIEW;
    this.snapshot = { view, tourId: this.tourId, version: this.snapshot.version + 1 };
    for (const listener of [...this.listeners]) listener();
  }
}

/** The app's single tour controller. */
export const tourController = new TourController();

/** Report sign-in state to the tour controller (called by the app shell). */
export function setTourContext(context: TourContext): void {
  tourController.setContext(context);
}
