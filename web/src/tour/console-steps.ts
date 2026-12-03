// The built-in console tour: the current live feature set, end to end.
//
// Copy lives in the interface strings (web/src/i18n.tsx, keys tour.*) so
// the tour is translated like the rest of the console; steps here carry
// only keys. Orders step by 10 so feature packages can register steps
// between these without renumbering (see registry.ts).
//
// The tour follows the public demo's story: sign in with the demo box,
// open the seeded licensing matter, meet the Advisory Layer, read the
// release policy, see approvals and the release gate on a proposed
// action, export the evidence package, and verify it independently.
// Steps whose screen the visitor has to open themselves (a matter, an
// action) carry no navigateTo: the tour waits on that step, marker
// attached as soon as the screen appears, and the step can be skipped.

import { registerTourSteps } from "./registry.js";
import type { TourStepDef } from "./engine.js";

export const CONSOLE_TOUR_ID = "console";

export const CONSOLE_TOUR_STEPS: TourStepDef[] = [
  {
    key: "welcome",
    feature: "welcome",
    anchor: "welcome",
    order: 10,
    titleKey: "tour.welcome.title",
    bodyKey: "tour.welcome.body",
    audience: "any",
  },
  {
    key: "demo-signin",
    feature: "demo-signin",
    anchor: "demo-signin",
    order: 20,
    titleKey: "tour.demoSignin.title",
    bodyKey: "tour.demoSignin.body",
    audience: "signed-out",
    navigateTo: "/matters",
  },
  {
    key: "signin",
    feature: "signin",
    anchor: "signin",
    order: 30,
    titleKey: "tour.signin.title",
    bodyKey: "tour.signin.body",
    audience: "signed-out",
    stallKey: "tour.signin.stall",
  },
  {
    key: "matters-list",
    feature: "matters",
    anchor: "matters-list",
    order: 40,
    titleKey: "tour.matters.title",
    bodyKey: "tour.matters.body",
    audience: "signed-in",
    navigateTo: "/matters",
  },
  {
    key: "open-matter",
    feature: "matters",
    anchor: "matter-row",
    order: 50,
    titleKey: "tour.openMatter.title",
    bodyKey: "tour.openMatter.body",
    audience: "signed-in",
    navigateTo: "/matters",
  },
  {
    key: "workspace",
    feature: "workspace",
    anchor: "matter-tabs",
    order: 60,
    titleKey: "tour.workspace.title",
    bodyKey: "tour.workspace.body",
    audience: "signed-in",
  },
  {
    key: "advisor",
    feature: "advisor",
    anchor: "advisor",
    order: 70,
    titleKey: "tour.advisor.title",
    bodyKey: "tour.advisor.body",
    audience: "signed-in",
  },
  {
    key: "policy",
    feature: "policy",
    anchor: "policy-rules",
    order: 80,
    titleKey: "tour.policy.title",
    bodyKey: "tour.policy.body",
    audience: "signed-in",
    navigateTo: "/policy",
  },
  {
    key: "approvals",
    feature: "approvals",
    anchor: "action-approvals",
    order: 90,
    titleKey: "tour.approvals.title",
    bodyKey: "tour.approvals.body",
    audience: "signed-in",
  },
  {
    key: "release-gate",
    feature: "release-gate",
    anchor: "action-release",
    order: 100,
    titleKey: "tour.gate.title",
    bodyKey: "tour.gate.body",
    audience: "signed-in",
  },
  {
    key: "evidence",
    feature: "evidence",
    anchor: "evidence-tab",
    order: 110,
    titleKey: "tour.evidence.title",
    bodyKey: "tour.evidence.body",
    audience: "signed-in",
  },
  {
    key: "verify",
    feature: "verify",
    anchor: "verify-form",
    order: 120,
    titleKey: "tour.verify.title",
    bodyKey: "tour.verify.body",
    audience: "signed-in",
    navigateTo: "/verify",
  },
  {
    key: "finish",
    feature: "finish",
    anchor: "welcome",
    order: 130,
    titleKey: "tour.finish.title",
    bodyKey: "tour.finish.body",
    audience: "signed-in",
  },
];

let registered = false;

/** Register the built-in console tour. Idempotent. */
export function registerConsoleTour(): void {
  if (registered) return;
  registerTourSteps(CONSOLE_TOUR_ID, CONSOLE_TOUR_STEPS);
  registered = true;
}
