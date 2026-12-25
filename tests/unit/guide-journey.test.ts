// SPDX-License-Identifier: MPL-2.0
// The guided demo's journey state model (web/src/guide/journey.ts,
// build spec docs/build-specs/guided-demo-build-spec.md §2): pure
// transitions, sessionStorage persistence, and the honesty rules —
// completion requires evidence, an unexpected outcome halts the
// journey as "incomplete", and a skip stays on the record as a skip.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  JOURNEY_STORAGE_KEY,
  SEGMENT_COUNT,
  TOTAL_BUDGET_SECONDS,
  beginHandoff,
  clearJourney,
  completeSegment,
  completedInFull,
  elapsedSeconds,
  endHandoff,
  estimatedRemainingSeconds,
  firstIncompleteSegment,
  goToSegment,
  isJourneyFinished,
  loadJourney,
  markSegmentIncomplete,
  newJourney,
  parseJourney,
  saveJourney,
  serializeJourney,
  skipSegment,
  skippedSegments,
  type JourneyState,
  type StorageLike,
} from "../../web/src/guide/journey.js";

const T0 = "2026-12-25T00:00:00.000Z";
const at = (seconds: number): string => new Date(Date.parse(T0) + seconds * 1000).toISOString();

function memoryStorage(): StorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

function completeAll(state: JourneyState): JourneyState {
  let s = state;
  for (let n = 1; n <= SEGMENT_COUNT; n += 1) {
    s = completeSegment(s, n, { record: `record-${n}` }, at(n * 10));
    if (n < SEGMENT_COUNT) s = goToSegment(s, n + 1, at(n * 10 + 1));
  }
  return s;
}

describe("guide journey state model", () => {
  test("a fresh journey starts at Segment 1, active, everything else untouched", () => {
    const s = newJourney(T0);
    assert.equal(s.currentSegment, 1);
    assert.equal(s.furthestSegment, 1);
    assert.equal(s.startedAt, T0);
    assert.equal(s.statuses[1], "active");
    for (let n = 2; n <= SEGMENT_COUNT; n += 1) assert.equal(s.statuses[n], "not-started");
    assert.equal(s.handoff, null);
    assert.equal(firstIncompleteSegment(s), 1);
    assert.equal(isJourneyFinished(s), false);
  });

  test("completion requires evidence: an empty evidence bag is refused", () => {
    const s = newJourney(T0);
    assert.throws(() => completeSegment(s, 1, {}, at(5)), /without completion evidence/);
    assert.equal(s.statuses[1], "active", "the refused completion changed nothing");
  });

  test("completing a segment records its evidence, keeps the user on it, and unlocks Next", () => {
    let s = newJourney(T0);
    s = completeSegment(s, 1, { email: "caseworker@demo.invalid", role: "caseworker" }, at(20));
    assert.equal(s.statuses[1], "complete");
    assert.deepEqual(s.evidence[1], { email: "caseworker@demo.invalid", role: "caseworker" });
    assert.equal(s.currentSegment, 1, "the user stays to see the result the system returned");
    assert.equal(s.furthestSegment, 2, "Next is now permitted");
    assert.equal(s.statuses[2], "not-started", "the next segment activates only when the user moves to it");
    s = goToSegment(s, 2, at(21));
    assert.equal(s.currentSegment, 2);
    assert.equal(s.statuses[2], "active");
  });

  test("a skip is recorded as a skip and named in the summary set", () => {
    let s = newJourney(T0);
    s = skipSegment(s, 1, at(5));
    assert.equal(s.statuses[1], "skipped");
    assert.equal(s.currentSegment, 1, "a skip also stays put; Next moves the user on");
    assert.equal(s.furthestSegment, 2);
    assert.deepEqual(skippedSegments(s), [1]);
    // A completed segment cannot be re-marked as skipped.
    let done = completeSegment(newJourney(T0), 1, { email: "a@b.c" }, at(5));
    done = skipSegment(done, 1, at(6));
    assert.equal(done.statuses[1], "complete");
  });

  test("finishing with skips is finished but not completed in full", () => {
    let s = newJourney(T0);
    s = skipSegment(s, 1, at(1));
    for (let n = 2; n <= SEGMENT_COUNT; n += 1) s = completeSegment(s, n, { record: `r${n}` }, at(n));
    assert.equal(isJourneyFinished(s), true);
    assert.equal(completedInFull(s), false);
    assert.equal(firstIncompleteSegment(s), null);
  });

  test("completing every segment is a full completion, ending on Segment 7", () => {
    const s = completeAll(newJourney(T0));
    assert.equal(isJourneyFinished(s), true);
    assert.equal(completedInFull(s), true);
    assert.equal(s.currentSegment, SEGMENT_COUNT);
    assert.deepEqual(skippedSegments(s), []);
  });

  test("an unexpected outcome marks the segment incomplete and halts the journey there", () => {
    let s = newJourney(T0);
    s = completeSegment(s, 1, { email: "a@b.c" }, at(10));
    s = markSegmentIncomplete(s, 2, { problem: "retention-finding-not-returned", detections: "0" });
    assert.equal(s.statuses[2], "incomplete");
    assert.equal(s.currentSegment, 2, "the journey halts on the incomplete segment");
    assert.equal(firstIncompleteSegment(s), 2);
    assert.equal(s.evidence[2]?.["problem"], "retention-finding-not-returned");
    // A later genuine success completes the same segment and unlocks Next.
    s = completeSegment(s, 2, { findingKey: "aoca:retention:x:y" }, at(60));
    assert.equal(s.statuses[2], "complete");
    assert.equal(s.furthestSegment, 3);
    assert.equal(s.evidence[2]?.["findingKey"], "aoca:retention:x:y", "the problem record is kept alongside the success");
  });

  test("navigation may revisit reached segments but never jump past the furthest", () => {
    let s = newJourney(T0);
    s = completeSegment(s, 1, { email: "a@b.c" }, at(10));
    const before = s;
    s = goToSegment(s, 5, at(11));
    assert.equal(s, before, "jumping past the furthest segment is refused");
    s = goToSegment(s, 1, at(12));
    assert.equal(s.currentSegment, 1);
    assert.equal(s.statuses[1], "complete", "revisiting does not unpick a completion");
    s = goToSegment(s, 2, at(13));
    assert.equal(s.currentSegment, 2);
  });

  test("a hand-off pauses the journey and clears on completion", () => {
    let s = newJourney(T0);
    s = beginHandoff(s, { returnSegment: 1, targetEmail: "caseworker@demo.invalid", targetRole: "caseworker" });
    assert.deepEqual(s.handoff, { returnSegment: 1, targetEmail: "caseworker@demo.invalid", targetRole: "caseworker" });
    s = endHandoff(s);
    assert.equal(s.handoff, null);
  });

  test("elapsed and remaining estimates follow the segment budgets", () => {
    const s = newJourney(T0);
    assert.equal(elapsedSeconds(s, at(0)), 0);
    assert.equal(elapsedSeconds(s, at(65)), 65);
    assert.equal(estimatedRemainingSeconds(s, at(0)), TOTAL_BUDGET_SECONDS);
    // 10 seconds into Segment 1 (30s budget): 20 left there + 270 for the rest.
    assert.equal(estimatedRemainingSeconds(s, at(10)), 290);
    // Segment 1 complete, Segment 2 untouched: its full 45s plus 225s after.
    const s2 = completeSegment(s, 1, { email: "a@b.c" }, at(30));
    assert.equal(estimatedRemainingSeconds(s2, at(30)), 270);
    // A segment never reports negative remaining time, however long it takes.
    assert.equal(estimatedRemainingSeconds(s, at(3600)), 270);
    assert.equal(elapsedSeconds(newJourney("not-a-date"), at(0)), 0);
  });

  test("serialize/parse round-trips a journey exactly", () => {
    let s = newJourney(T0);
    s = completeSegment(s, 1, { email: "a@b.c", role: "caseworker" }, at(10));
    s = markSegmentIncomplete(s, 2, { problem: "x" });
    s = beginHandoff(s, { returnSegment: 2, targetEmail: "caseworker@demo.invalid", targetRole: "caseworker" });
    assert.deepEqual(parseJourney(serializeJourney(s)), s);
  });

  test("parse fails closed on anything malformed", () => {
    const good = serializeJourney(newJourney(T0));
    assert.equal(parseJourney(null), null);
    assert.equal(parseJourney(""), null);
    assert.equal(parseJourney("{not json"), null);
    assert.equal(parseJourney('"just a string"'), null);
    const tamper = (fn: (o: Record<string, unknown>) => void): string => {
      const o = JSON.parse(good) as Record<string, unknown>;
      fn(o);
      return JSON.stringify(o);
    };
    assert.equal(parseJourney(tamper((o) => (o["version"] = 2))), null, "unknown version");
    assert.equal(parseJourney(tamper((o) => (o["currentSegment"] = 99))), null, "segment out of range");
    assert.equal(parseJourney(tamper((o) => (o["statuses"] = ["bogus"]))), null, "bad status table");
    assert.equal(
      parseJourney(
        tamper((o) => {
          const st = [...(o["statuses"] as string[])];
          st[1] = "banana";
          o["statuses"] = st;
        }),
      ),
      null,
      "unknown status value",
    );
    assert.equal(parseJourney(tamper((o) => (o["evidence"] = [{ n: 1 }]))), null, "non-string evidence");
    assert.equal(parseJourney(tamper((o) => (o["handoff"] = { returnSegment: 1 }))), null, "incomplete hand-off");
  });

  test("storage round-trip: save, resume, clear — and storage failures stay silent", () => {
    const storage = memoryStorage();
    const s = completeSegment(newJourney(T0), 1, { email: "a@b.c" }, at(10));
    saveJourney(storage, s);
    assert.ok(storage.map.has(JOURNEY_STORAGE_KEY));
    assert.deepEqual(loadJourney(storage), s);
    clearJourney(storage);
    assert.equal(loadJourney(storage), null);

    const hostile: StorageLike = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    };
    assert.equal(loadJourney(hostile), null);
    assert.doesNotThrow(() => saveJourney(hostile, s));
    assert.doesNotThrow(() => clearJourney(hostile));
  });

  test("restart is a fresh journey: progress cleared, and nothing else pretends to survive", () => {
    const s = completeAll(newJourney(T0));
    const fresh = newJourney(at(999));
    assert.equal(fresh.currentSegment, 1);
    assert.equal(fresh.statuses[1], "active");
    assert.notEqual(fresh.startedAt, s.startedAt);
    assert.equal(completedInFull(fresh), false);
  });
});
