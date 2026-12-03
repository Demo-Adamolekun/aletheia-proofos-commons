// Guided-tour engine: the framework-free core of the in-product tour.
//
// This module knows nothing about the DOM or React. A tour is a list of
// step declarations (see registry.ts); a session walks them in order,
// asking an injected AnchorResolver where each step's anchor currently is
// and an injected context provider who is using the app. Because both are
// injected, the whole state machine is unit-tested under Node
// (tests/unit/tour-engine.test.ts) with fakes, and the browser controller
// (controller.ts) supplies the real DOM-backed versions.
//
// Behaviour the rest of the product relies on:
// - A step whose anchor cannot be resolved is shown "detached" (no
//   marker, box === null); it never throws and never blocks the app. The
//   controller may skip it explicitly once it is clear the feature is not
//   on screen (skipCurrent), which is the graceful-degradation path.
// - Steps declare an audience ("signed-in" / "signed-out" / "any").
//   Ineligible steps are skipped silently while walking. If the only
//   steps left are ineligible because of the audience — the classic case
//   is the sign-in step waiting for the visitor to actually sign in —
//   the session reports `stalled` instead of finishing, and
//   handleContextChange() resumes it once the context flips.

/** Who a step is for. Steps for the other audience are skipped. */
export type TourAudience = "any" | "signed-in" | "signed-out";

export interface TourStepDef {
  /** Unique within the tour (for example "demo-signin"). */
  key: string;
  /** The product feature the step explains (for example "release-gate").
   * Feature packages register steps under their own feature key. */
  feature: string;
  /** Value of the data-tour attribute on the element the step explains. */
  anchor: string;
  /** Position in the tour; unique within the tour, ascending. */
  order: number;
  /** i18n keys for the step card's heading and body. */
  titleKey: string;
  bodyKey: string;
  audience?: TourAudience;
  /** Hash path (for example "/matters") the controller navigates to when
   * this step becomes current, when the target is known statically. */
  navigateTo?: string;
  /** i18n key shown when advancing is stalled on this step (the visitor
   * still has to do what the step describes, such as sign in). */
  stallKey?: string;
}

/** A resolved anchor position, in viewport coordinates. */
export interface AnchorBox {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface AnchorResolver {
  /** The anchor's current box, or null when it is not on screen. */
  resolve(anchor: string): AnchorBox | null;
}

export interface TourContext {
  signedIn: boolean;
}

export type TourStatus = "idle" | "active" | "finished";

export interface TourView {
  status: TourStatus;
  step: TourStepDef | null;
  /** 0-based position of the current step among the eligible steps. */
  index: number;
  /** Number of steps eligible under the current context. */
  total: number;
  /** The current step's anchor box, or null when it is not on screen. */
  box: AnchorBox | null;
  canBack: boolean;
  isLast: boolean;
  /** True when the only remaining steps are audience-ineligible (the
   * visitor still has to do what the current step describes). */
  stalled: boolean;
}

const AUDIENCES: readonly string[] = ["any", "signed-in", "signed-out"];

/** Validate a step list; returns one human-readable string per problem. */
export function validateTourSteps(steps: readonly TourStepDef[]): string[] {
  const problems: string[] = [];
  const keys = new Set<string>();
  const orders = new Set<number>();
  for (const step of steps) {
    if (!step.key) problems.push("a step has an empty key");
    else if (keys.has(step.key)) problems.push(`duplicate step key "${step.key}"`);
    else keys.add(step.key);
    if (!step.feature) problems.push(`step "${step.key}" has an empty feature`);
    if (!step.anchor) problems.push(`step "${step.key}" has an empty anchor`);
    if (!step.titleKey) problems.push(`step "${step.key}" has an empty titleKey`);
    if (!step.bodyKey) problems.push(`step "${step.key}" has an empty bodyKey`);
    if (typeof step.order !== "number" || !Number.isFinite(step.order)) problems.push(`step "${step.key}" has a non-numeric order`);
    else if (orders.has(step.order)) problems.push(`duplicate step order ${step.order} (step "${step.key}")`);
    else orders.add(step.order);
    if (step.audience !== undefined && !AUDIENCES.includes(step.audience)) problems.push(`step "${step.key}" has an unknown audience "${String(step.audience)}"`);
    if (step.navigateTo !== undefined && !step.navigateTo.startsWith("/")) problems.push(`step "${step.key}" navigateTo must be a hash path starting with "/"`);
  }
  return problems;
}

/** The steps in tour order (ascending `order`), as a new array. */
export function orderTourSteps(steps: readonly TourStepDef[]): TourStepDef[] {
  return [...steps].sort((a, b) => a.order - b.order);
}

function eligible(step: TourStepDef, context: TourContext): boolean {
  const audience = step.audience ?? "any";
  if (audience === "any") return true;
  return audience === "signed-in" ? context.signedIn : !context.signedIn;
}

export class TourSession {
  private readonly steps: TourStepDef[];
  private readonly resolver: AnchorResolver;
  private readonly context: () => TourContext;
  private readonly listeners = new Set<() => void>();
  private status: TourStatus = "idle";
  private currentKey: string | null = null;
  private stalled = false;

  constructor(steps: readonly TourStepDef[], resolver: AnchorResolver, context: () => TourContext) {
    const problems = validateTourSteps(steps);
    if (problems.length > 0) throw new Error(`invalid tour steps: ${problems.join("; ")}`);
    this.steps = orderTourSteps(steps);
    this.resolver = resolver;
    this.context = context;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const listener of [...this.listeners]) listener();
  }

  private eligibleSteps(): TourStepDef[] {
    const context = this.context();
    return this.steps.filter((s) => eligible(s, context));
  }

  private currentStep(): TourStepDef | null {
    if (this.currentKey === null) return null;
    return this.steps.find((s) => s.key === this.currentKey) ?? null;
  }

  /** Begin (or restart) the tour at the first eligible step. */
  start(): TourView {
    const first = this.eligibleSteps()[0];
    this.stalled = false;
    if (!first) {
      this.status = "finished";
      this.currentKey = null;
    } else {
      this.status = "active";
      this.currentKey = first.key;
    }
    this.emit();
    return this.view();
  }

  /** Restart is start again, from the top. */
  restart(): TourView {
    return this.start();
  }

  /** Leave the tour; the visitor keeps whatever state the app is in. */
  exit(): TourView {
    this.status = "idle";
    this.currentKey = null;
    this.stalled = false;
    this.emit();
    return this.view();
  }

  /**
   * Advance to the next eligible step. When steps remain but every one is
   * audience-ineligible (the visitor has not signed in yet, say), the
   * session stays on the current step with `stalled` set rather than
   * finishing — handleContextChange() resumes it after the flip.
   */
  next(): TourView {
    return this.advance(false);
  }

  /** Advance past the current step even when the rest is audience-blocked:
   * skipping is an explicit choice, so it finishes instead of stalling. */
  skipCurrent(): TourView {
    return this.advance(true);
  }

  private advance(explicitSkip: boolean): TourView {
    if (this.status !== "active" || this.currentKey === null) return this.view();
    const context = this.context();
    const from = this.steps.findIndex((s) => s.key === this.currentKey);
    const rest = this.steps.slice(from + 1);
    const nextStep = rest.find((s) => eligible(s, context));
    if (nextStep) {
      this.currentKey = nextStep.key;
      this.stalled = false;
    } else if (rest.length > 0 && !explicitSkip) {
      this.stalled = true;
    } else {
      this.status = "finished";
      this.currentKey = null;
      this.stalled = false;
    }
    this.emit();
    return this.view();
  }

  /** Go back to the previous eligible step. */
  back(): TourView {
    if (this.status !== "active" || this.currentKey === null) return this.view();
    const context = this.context();
    const from = this.steps.findIndex((s) => s.key === this.currentKey);
    const before = this.steps.slice(0, from).filter((s) => eligible(s, context));
    const prev = before[before.length - 1];
    if (prev) {
      this.currentKey = prev.key;
      this.stalled = false;
      this.emit();
    }
    return this.view();
  }

  /**
   * Re-evaluate after the context changed (the visitor signed in or
   * out). If the current step no longer applies, move forward to the
   * next eligible step; if the session was stalled, resume.
   */
  handleContextChange(): TourView {
    if (this.status !== "active" || this.currentKey === null) return this.view();
    const context = this.context();
    const current = this.currentStep();
    if (current && !eligible(current, context)) return this.advance(true);
    if (this.stalled) {
      const from = this.steps.findIndex((s) => s.key === this.currentKey);
      const nextStep = this.steps.slice(from + 1).find((s) => eligible(s, context));
      if (nextStep) {
        this.currentKey = nextStep.key;
        this.stalled = false;
        this.emit();
      }
    }
    return this.view();
  }

  /** The current view; the anchor box is resolved fresh on every call. */
  view(): TourView {
    const step = this.status === "active" ? this.currentStep() : null;
    if (!step) {
      return { status: this.status, step: null, index: -1, total: this.eligibleSteps().length, box: null, canBack: false, isLast: false, stalled: false };
    }
    const eligibleNow = this.eligibleSteps();
    const index = eligibleNow.findIndex((s) => s.key === step.key);
    return {
      status: this.status,
      step,
      index,
      total: eligibleNow.length,
      box: this.resolver.resolve(step.anchor),
      canBack: index > 0,
      isLast: index >= 0 && index === eligibleNow.length - 1 && !this.hasBlockedRemainder(step),
      stalled: this.stalled,
    };
  }

  /** Steps remain after this one but all are audience-ineligible: the
   * current step is not really the last one, it is a waiting point. */
  private hasBlockedRemainder(step: TourStepDef): boolean {
    const context = this.context();
    const from = this.steps.findIndex((s) => s.key === step.key);
    const rest = this.steps.slice(from + 1);
    return rest.length > 0 && !rest.some((s) => eligible(s, context));
  }
}
