// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// activity.mjs — the local verification history behind the Activity
// tab: what was verified on this device, when, in which mode, and the
// result.
//
// Phase One privacy posture, stated plainly: the record is kept in
// memory only. It is never written to storage, never leaves the
// device, and is gone when the app closes; the Activity tab can also
// clear it at any time. A persistent, deletable on-device record
// belongs to the evidence-wallet phase (Phase Three) and is not
// claimed here.

const entries = [];

/** Record one completed verification run. */
export function recordVerification(entry) {
  entries.unshift({ ...entry });
}

/** The recorded runs, newest first. Returns a copy. */
export function listActivity() {
  return [...entries];
}

/** Delete the whole record. */
export function clearActivity() {
  entries.length = 0;
}
