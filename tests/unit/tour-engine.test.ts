// Guided-tour engine tests: registry validation, step ordering, session
// navigation, audience handling (including the sign-in stall/resume),
// and graceful behaviour when an anchor is missing. The engine is
// framework-free, so everything here runs against fakes — no DOM.

import { test } from "node:test";
import assert from "node:assert/strict";
import { TourSession, orderTourSteps, validateTourSteps } from "../../web/src/tour/engine.js";
import type { AnchorBox, AnchorResolver, TourContext, TourStepDef } from "../../web/src/tour/engine.js";
import { clearTourRegistry, getTourSteps, listTourIds, registerTourSteps } from "../../web/src/tour/registry.js";
import { CONSOLE_TOUR_ID, CONSOLE_TOUR_STEPS } from "../../web/src/tour/console-steps.js";

function step(partial: Partial<TourStepDef> & { key: string }): TourStepDef {
  return {
    feature: partial.key,
    anchor: partial.key,
    order: 0,
    titleKey: `${partial.key}.title`,
    bodyKey: `${partial.key}.body`,
    ...partial,
  };
}

/** A resolver backed by a fixed set of anchor boxes the test can mutate. */
function fakeResolver(boxes: Record<string, AnchorBox>): AnchorResolver {
  return { resolve: (anchor) => boxes[anchor] ?? null };
}

const BOX: AnchorBox = { top: 10, left: 20, width: 100, height: 40 };

test("validateTourSteps accepts a sound list and flags each defect", () => {
  assert.deepEqual(validateTourSteps([step({ key: "a", order: 1 }), step({ key: "b", order: 2 })]), []);
  const problems = validateTourSteps([
    step({ key: "a", order: 1 }),
    step({ key: "a", order: 1 }),
    step({ key: "b", order: 3, anchor: "" }),
    step({ key: "c", order: 4, audience: "everyone" as TourStepDef["audience"] }),
    step({ key: "d", order: 5, navigateTo: "matters" }),
  ]);
  assert.ok(problems.some((p) => p.includes('duplicate step key "a"')), problems.join(" | "));
  assert.ok(problems.some((p) => p.includes("duplicate step order 1")), problems.join(" | "));
  assert.ok(problems.some((p) => p.includes('step "b" has an empty anchor')), problems.join(" | "));
  assert.ok(problems.some((p) => p.includes('step "c" has an unknown audience')), problems.join(" | "));
  assert.ok(problems.some((p) => p.includes('step "d" navigateTo')), problems.join(" | "));
});

test("orderTourSteps sorts by order without mutating the input", () => {
  const input = [step({ key: "c", order: 30 }), step({ key: "a", order: 10 }), step({ key: "b", order: 20 })];
  assert.deepEqual(orderTourSteps(input).map((s) => s.key), ["a", "b", "c"]);
  assert.deepEqual(input.map((s) => s.key), ["c", "a", "b"]);
});

test("registry: registration appends, reads back in order, rejects duplicates", () => {
  clearTourRegistry();
  registerTourSteps("t1", [step({ key: "b", order: 20 }), step({ key: "a", order: 10 })]);
  registerTourSteps("t1", [step({ key: "c", order: 15 })]);
  assert.deepEqual(getTourSteps("t1").map((s) => s.key), ["a", "c", "b"]);
  assert.deepEqual(listTourIds(), ["t1"]);
  assert.throws(() => registerTourSteps("t1", [step({ key: "a", order: 99 })]), /duplicate step key "a"/);
  assert.throws(() => registerTourSteps("t1", [step({ key: "z", order: 10 })]), /duplicate step order 10/);
  assert.deepEqual(getTourSteps("unknown"), []);
  clearTourRegistry();
});

test("session walks forward and back with correct progress", () => {
  const steps = [step({ key: "a", order: 1 }), step({ key: "b", order: 2 }), step({ key: "c", order: 3 })];
  const session = new TourSession(steps, fakeResolver({ a: BOX, b: BOX, c: BOX }), () => ({ signedIn: true }));
  let view = session.start();
  assert.equal(view.status, "active");
  assert.equal(view.step?.key, "a");
  assert.equal(view.index, 0);
  assert.equal(view.total, 3);
  assert.equal(view.canBack, false);
  assert.equal(view.isLast, false);
  assert.deepEqual(view.box, BOX);

  view = session.next();
  assert.equal(view.step?.key, "b");
  assert.equal(view.index, 1);
  assert.equal(view.canBack, true);

  view = session.back();
  assert.equal(view.step?.key, "a");
  view = session.next();
  view = session.next();
  assert.equal(view.step?.key, "c");
  assert.equal(view.isLast, true);

  view = session.next();
  assert.equal(view.status, "finished");
  assert.equal(view.step, null);

  // Restart begins again from the top; exit returns to idle.
  view = session.restart();
  assert.equal(view.status, "active");
  assert.equal(view.step?.key, "a");
  view = session.exit();
  assert.equal(view.status, "idle");
  assert.equal(view.step, null);
});

test("a missing anchor yields a detached view (box null), never a crash, and skip moves on", () => {
  const steps = [step({ key: "a", order: 1 }), step({ key: "ghost", order: 2 }), step({ key: "c", order: 3 })];
  const session = new TourSession(steps, fakeResolver({ a: BOX, c: BOX }), () => ({ signedIn: true }));
  session.start();
  const view = session.next();
  assert.equal(view.step?.key, "ghost");
  assert.equal(view.box, null);
  assert.equal(view.status, "active");
  const after = session.skipCurrent();
  assert.equal(after.step?.key, "c");
  assert.deepEqual(after.box, BOX);
});

test("audience: signed-out visitors never see signed-in steps and vice versa", () => {
  const steps = [
    step({ key: "welcome", order: 1, audience: "any" }),
    step({ key: "signin", order: 2, audience: "signed-out" }),
    step({ key: "matters", order: 3, audience: "signed-in" }),
  ];
  const out = new TourSession(steps, fakeResolver({ welcome: BOX, signin: BOX, matters: BOX }), () => ({ signedIn: false }));
  let view = out.start();
  assert.equal(view.total, 2);
  view = out.next();
  assert.equal(view.step?.key, "signin");
  // Last ELIGIBLE step, but not isLast: a signed-in step remains beyond
  // the audience wall, which is exactly the stall configuration.
  assert.equal(view.index, view.total - 1);
  assert.equal(view.isLast, false);

  const inside = new TourSession(steps, fakeResolver({ welcome: BOX, signin: BOX, matters: BOX }), () => ({ signedIn: true }));
  view = inside.start();
  assert.equal(view.total, 2);
  view = inside.next();
  assert.equal(view.step?.key, "matters");
});

test("the sign-in stall: Next waits at the sign-in step, signing in resumes the tour", () => {
  const steps = [
    step({ key: "signin", order: 1, audience: "signed-out", stallKey: "tour.signin.stall" }),
    step({ key: "matters", order: 2, audience: "signed-in" }),
    step({ key: "verify", order: 3, audience: "signed-in" }),
  ];
  let context: TourContext = { signedIn: false };
  const session = new TourSession(steps, fakeResolver({ signin: BOX, matters: BOX, verify: BOX }), () => context);
  let view = session.start();
  assert.equal(view.step?.key, "signin");
  assert.equal(view.isLast, false); // more steps exist beyond the audience wall

  view = session.next();
  assert.equal(view.status, "active");
  assert.equal(view.step?.key, "signin");
  assert.equal(view.stalled, true);

  context = { signedIn: true };
  view = session.handleContextChange();
  assert.equal(view.step?.key, "matters");
  assert.equal(view.stalled, false);
});

test("when the current step's audience goes away, the session advances past it", () => {
  const steps = [step({ key: "signin", order: 1, audience: "signed-out" }), step({ key: "matters", order: 2, audience: "signed-in" })];
  let context: TourContext = { signedIn: false };
  const session = new TourSession(steps, fakeResolver({ signin: BOX, matters: BOX }), () => context);
  session.start();
  context = { signedIn: true };
  const view = session.handleContextChange();
  assert.equal(view.step?.key, "matters");
});

test("an invalid step list is rejected at construction", () => {
  assert.throws(() => new TourSession([step({ key: "a", order: 1 }), step({ key: "a", order: 2 })], fakeResolver({}), () => ({ signedIn: true })), /invalid tour steps/);
});

test("the built-in console tour is valid and covers the required features end to end", () => {
  assert.deepEqual(validateTourSteps(CONSOLE_TOUR_STEPS), []);
  const features = new Set(CONSOLE_TOUR_STEPS.map((s) => s.feature));
  for (const required of ["welcome", "demo-signin", "signin", "matters", "workspace", "advisor", "policy", "approvals", "release-gate", "evidence", "verify", "finish"]) {
    assert.ok(features.has(required), `console tour is missing a step for feature "${required}"`);
  }
  assert.equal(CONSOLE_TOUR_ID, "console");
  // Every step's strings exist as keys the card can render: title and body
  // keys follow the tour.* convention the i18n parity test keeps honest.
  for (const s of CONSOLE_TOUR_STEPS) {
    assert.ok(s.titleKey.startsWith("tour."), `${s.key} titleKey`);
    assert.ok(s.bodyKey.startsWith("tour."), `${s.key} bodyKey`);
  }
});
