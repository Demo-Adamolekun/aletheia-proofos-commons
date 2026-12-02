// The tour step registry: the single place tour steps are declared.
//
// Feature packages do not edit the tour engine or the console tour; they
// register their steps here. Registration is append-only and validated
// (duplicate keys or orders anywhere in a tour are rejected), so a step
// added by a later feature lands in `order` sequence alongside the steps
// that shipped before it:
//
//   registerTourSteps("console", [
//     { key: "lineage-packets", feature: "lineage-packets",
//       anchor: "lineage-packets", order: 115, titleKey: "...", bodyKey: "..." },
//   ]);
//
// The built-in console tour lives in console-steps.ts and registers
// itself through the same call.

import { orderTourSteps, validateTourSteps } from "./engine.js";
import type { TourStepDef } from "./engine.js";

const tours = new Map<string, TourStepDef[]>();

/** Append steps to a tour, creating it if needed. Throws on any problem
 * (invalid steps, or a key/order already present in the tour). */
export function registerTourSteps(tourId: string, steps: readonly TourStepDef[]): void {
  if (!tourId) throw new Error("registerTourSteps: empty tour id");
  const existing = tours.get(tourId) ?? [];
  const problems = validateTourSteps([...existing, ...steps]);
  if (problems.length > 0) throw new Error(`registerTourSteps("${tourId}"): ${problems.join("; ")}`);
  tours.set(tourId, [...existing, ...steps]);
}

/** The tour's steps in walking order. Unknown tours yield []. */
export function getTourSteps(tourId: string): TourStepDef[] {
  return orderTourSteps(tours.get(tourId) ?? []);
}

/** Ids of every registered tour. */
export function listTourIds(): string[] {
  return [...tours.keys()];
}

/** Drop every registration. For tests; the app never calls this. */
export function clearTourRegistry(): void {
  tours.clear();
}
