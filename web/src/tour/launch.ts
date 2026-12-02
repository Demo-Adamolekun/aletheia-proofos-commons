// Starting a tour from anywhere in the console.
//
// Launch buttons (sign-in page, top bar, demo page) call startGuidedTour;
// the controller (controller.ts) listens for the event and owns the
// session. A window event keeps launchers decoupled from the controller's
// lifecycle: the controller is mounted with the app shell, launchers are
// plain buttons.

export const GUIDED_TOUR_START_EVENT = "aletheia-guided-tour-start";

/** Ask the tour controller to start (or restart) the named tour. */
export function startGuidedTour(tourId: string): void {
  window.dispatchEvent(new CustomEvent(GUIDED_TOUR_START_EVENT, { detail: { tourId } }));
}
