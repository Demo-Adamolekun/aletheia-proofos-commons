// The five-minute guided demo: journey state model (build spec
// docs/build-specs/guided-demo-build-spec.md §2). Client-side only — no
// server state. The model is pure: every transition returns a new state,
// and persistence is a thin serialize/parse pair over a StorageLike, so
// the React layer can bind it to sessionStorage (which survives the
// sign-out/sign-in role hand-offs and page reloads within the session,
// and dies with the tab — a reviewer who closes the tab starts clean).
//
// Honesty rules baked into the model: a segment becomes "complete" only
// when the caller supplies the completion evidence the genuine flow
// returned (record ids, finding keys, verdicts); "incomplete" is the
// state a segment lands in when the system returned something the
// journey did not expect — the journey halts there rather than
// narrating a success that did not happen; "skipped" is recorded as
// skipped and named as skipped in the closing summary. Restart clears
// journey state only — it never touches any record the journey created
// (records are append-only, and the guide says so).

export type SegmentStatus = "not-started" | "active" | "complete" | "skipped" | "incomplete";

/** Record ids and other proof the genuine flows returned, keyed by name. */
export type SegmentEvidence = Record<string, string>;

export interface SegmentBudget {
  segment: number;
  startSeconds: number;
  endSeconds: number;
}

/** The §1 design budget: segment times are estimates shown to the user,
 * never a countdown that fails them. */
export const SEGMENT_BUDGETS: readonly SegmentBudget[] = [
  { segment: 1, startSeconds: 0, endSeconds: 30 },
  { segment: 2, startSeconds: 30, endSeconds: 75 },
  { segment: 3, startSeconds: 75, endSeconds: 120 },
  { segment: 4, startSeconds: 120, endSeconds: 180 },
  { segment: 5, startSeconds: 180, endSeconds: 240 },
  { segment: 6, startSeconds: 240, endSeconds: 285 },
  { segment: 7, startSeconds: 285, endSeconds: 300 },
];

export const SEGMENT_COUNT = SEGMENT_BUDGETS.length;
export const TOTAL_BUDGET_SECONDS = 300;

/** A role hand-off in progress: the guide is between sign-out and
 * sign-in as the target role, and returns to `returnSegment` after. */
export interface JourneyHandoff {
  returnSegment: number;
  targetEmail: string;
  targetRole: string;
}

export interface JourneyState {
  version: 1;
  /** ISO timestamp of the journey's start; null until Segment 1 begins. */
  startedAt: string | null;
  currentSegment: number;
  /** The furthest segment the user has reached; Back/Next may not jump past it. */
  furthestSegment: number;
  /** Indexed by segment number; index 0 is unused and always "not-started". */
  statuses: SegmentStatus[];
  /** Indexed by segment number; index 0 is unused and always empty. */
  evidence: SegmentEvidence[];
  /** Indexed by segment number: when the segment most recently became active. */
  segmentStartedAt: (string | null)[];
  handoff: JourneyHandoff | null;
}

/** The slice of the Web Storage API the journey needs (sessionStorage in the app). */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const JOURNEY_STORAGE_KEY = "aletheia-guide-journey";

const STATUSES: readonly SegmentStatus[] = ["not-started", "active", "complete", "skipped", "incomplete"];

function blankStatuses(): SegmentStatus[] {
  return Array.from({ length: SEGMENT_COUNT + 1 }, () => "not-started" as SegmentStatus);
}

function blankEvidence(): SegmentEvidence[] {
  return Array.from({ length: SEGMENT_COUNT + 1 }, () => ({}) as SegmentEvidence);
}

function blankStartedAt(): (string | null)[] {
  return Array.from({ length: SEGMENT_COUNT + 1 }, () => null);
}

function checkSegment(segment: number): void {
  if (!Number.isInteger(segment) || segment < 1 || segment > SEGMENT_COUNT) {
    throw new RangeError(`segment out of range: ${segment}`);
  }
}

/** A fresh journey: Segment 1 active, nothing else touched. */
export function newJourney(nowIso: string): JourneyState {
  const statuses = blankStatuses();
  statuses[1] = "active";
  const segmentStartedAt = blankStartedAt();
  segmentStartedAt[1] = nowIso;
  return {
    version: 1,
    startedAt: nowIso,
    currentSegment: 1,
    furthestSegment: 1,
    statuses,
    evidence: blankEvidence(),
    segmentStartedAt,
    handoff: null,
  };
}

function activate(state: JourneyState, segment: number, nowIso: string): JourneyState {
  const statuses = [...state.statuses];
  const segmentStartedAt = [...state.segmentStartedAt];
  if (statuses[segment] === "not-started") {
    statuses[segment] = "active";
    segmentStartedAt[segment] = nowIso;
  }
  return {
    ...state,
    statuses,
    segmentStartedAt,
    currentSegment: segment,
    furthestSegment: Math.max(state.furthestSegment, segment),
  };
}

/** Move the user's focus to a segment they have already reached. */
export function goToSegment(state: JourneyState, segment: number, nowIso: string): JourneyState {
  checkSegment(segment);
  if (segment > state.furthestSegment) return state;
  return activate(state, segment, nowIso);
}

/**
 * Mark a segment complete, recording the evidence the genuine flow
 * returned. The user stays on the segment — they see the result the
 * system returned, and Next (now enabled) moves them on; completion
 * extends the furthest reach so Next is permitted. Completion without
 * evidence is refused: the journey never narrates a success it cannot
 * point at.
 */
export function completeSegment(state: JourneyState, segment: number, evidence: SegmentEvidence, nowIso: string): JourneyState {
  checkSegment(segment);
  if (Object.keys(evidence).length === 0) {
    throw new Error(`segment ${segment} cannot complete without completion evidence`);
  }
  const statuses = [...state.statuses];
  statuses[segment] = "complete";
  const merged = [...state.evidence];
  merged[segment] = { ...(merged[segment] ?? {}), ...evidence };
  void nowIso;
  return {
    ...state,
    statuses,
    evidence: merged,
    furthestSegment: Math.max(state.furthestSegment, Math.min(segment + 1, SEGMENT_COUNT)),
  };
}

/** Mark a segment skipped. The user stays; Next moves them on, and the
 * skip stays on the record for the closing summary. */
export function skipSegment(state: JourneyState, segment: number, nowIso: string): JourneyState {
  checkSegment(segment);
  if (state.statuses[segment] === "complete") return state;
  const statuses = [...state.statuses];
  statuses[segment] = "skipped";
  void nowIso;
  return {
    ...state,
    statuses,
    furthestSegment: Math.max(state.furthestSegment, Math.min(segment + 1, SEGMENT_COUNT)),
  };
}

/**
 * The system returned something the journey did not expect: the segment
 * stops here, marked incomplete, and the journey halts on it. Whatever
 * partial evidence exists is kept — it is what the panel shows.
 */
export function markSegmentIncomplete(state: JourneyState, segment: number, evidence: SegmentEvidence = {}): JourneyState {
  checkSegment(segment);
  const statuses = [...state.statuses];
  statuses[segment] = "incomplete";
  const merged = [...state.evidence];
  merged[segment] = { ...(merged[segment] ?? {}), ...evidence };
  return { ...state, statuses, evidence: merged, currentSegment: segment };
}

/** Begin a role hand-off (see handoff.tsx): the journey pauses at the
 * interrupted segment until the target role has signed in. */
export function beginHandoff(state: JourneyState, handoff: JourneyHandoff): JourneyState {
  checkSegment(handoff.returnSegment);
  return { ...state, handoff };
}

/** The hand-off finished (signed in, or abandoned): clear it. */
export function endHandoff(state: JourneyState): JourneyState {
  return { ...state, handoff: null };
}

/** The first segment that is neither complete nor skipped — where a
 * resumed journey lands ("Welcome back — you left off at …"). */
export function firstIncompleteSegment(state: JourneyState): number | null {
  for (let n = 1; n <= SEGMENT_COUNT; n += 1) {
    const s = state.statuses[n];
    if (s !== "complete" && s !== "skipped") return n;
  }
  return null;
}

/** Every segment is complete or skipped: the journey has run its course. */
export function isJourneyFinished(state: JourneyState): boolean {
  return firstIncompleteSegment(state) === null;
}

/** Finished with nothing skipped and nothing incomplete. */
export function completedInFull(state: JourneyState): boolean {
  return state.statuses.slice(1).every((s) => s === "complete");
}

/** Segments the closing summary must name as skipped. */
export function skippedSegments(state: JourneyState): number[] {
  const out: number[] = [];
  for (let n = 1; n <= SEGMENT_COUNT; n += 1) if (state.statuses[n] === "skipped") out.push(n);
  return out;
}

export function elapsedSeconds(state: JourneyState, nowIso: string): number {
  if (!state.startedAt) return 0;
  const ms = Date.parse(nowIso) - Date.parse(state.startedAt);
  return Number.isFinite(ms) ? Math.max(0, Math.floor(ms / 1000)) : 0;
}

/**
 * Estimated remaining time from the §1 budget: full budgets for
 * untouched segments, the current segment's budget minus the time
 * already spent in it, nothing for finished ones. An estimate, labelled
 * as one wherever it is shown.
 */
export function estimatedRemainingSeconds(state: JourneyState, nowIso: string): number {
  let total = 0;
  for (const budget of SEGMENT_BUDGETS) {
    const status = state.statuses[budget.segment];
    if (status === "complete" || status === "skipped") continue;
    const span = budget.endSeconds - budget.startSeconds;
    if (budget.segment === state.currentSegment) {
      const since = state.segmentStartedAt[budget.segment];
      const spent = since ? Math.max(0, Math.floor((Date.parse(nowIso) - Date.parse(since)) / 1000)) : 0;
      total += Math.max(0, span - Math.min(spent, span));
    } else {
      total += span;
    }
  }
  return total;
}

export function serializeJourney(state: JourneyState): string {
  return JSON.stringify(state);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isEvidence(value: unknown): value is SegmentEvidence {
  return isRecord(value) && Object.values(value).every((v) => typeof v === "string");
}

/**
 * Parse a stored journey, failing closed: anything malformed, from an
 * older shape, or out of range parses to null, and the caller starts a
 * fresh journey rather than resuming a state it cannot trust.
 */
export function parseJourney(raw: string | null): JourneyState | null {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(value) || value["version"] !== 1) return null;
  const { startedAt, currentSegment, furthestSegment, statuses, evidence, segmentStartedAt, handoff } = value;
  if (startedAt !== null && typeof startedAt !== "string") return null;
  if (typeof currentSegment !== "number" || !Number.isInteger(currentSegment) || currentSegment < 1 || currentSegment > SEGMENT_COUNT) return null;
  if (typeof furthestSegment !== "number" || !Number.isInteger(furthestSegment) || furthestSegment < currentSegment || furthestSegment > SEGMENT_COUNT) return null;
  if (!Array.isArray(statuses) || statuses.length !== SEGMENT_COUNT + 1) return null;
  if (!statuses.every((s) => typeof s === "string" && (STATUSES as readonly string[]).includes(s))) return null;
  if (!Array.isArray(evidence) || evidence.length !== SEGMENT_COUNT + 1 || !evidence.every(isEvidence)) return null;
  if (!Array.isArray(segmentStartedAt) || segmentStartedAt.length !== SEGMENT_COUNT + 1) return null;
  if (!segmentStartedAt.every((s) => s === null || typeof s === "string")) return null;
  let parsedHandoff: JourneyHandoff | null = null;
  if (handoff !== null) {
    if (!isRecord(handoff)) return null;
    const { returnSegment, targetEmail, targetRole } = handoff;
    if (typeof returnSegment !== "number" || !Number.isInteger(returnSegment) || returnSegment < 1 || returnSegment > SEGMENT_COUNT) return null;
    if (typeof targetEmail !== "string" || typeof targetRole !== "string") return null;
    parsedHandoff = { returnSegment, targetEmail, targetRole };
  }
  return {
    version: 1,
    startedAt: startedAt as string | null,
    currentSegment,
    furthestSegment,
    statuses: [...(statuses as SegmentStatus[])],
    evidence: evidence.map((e) => ({ ...e })),
    segmentStartedAt: [...(segmentStartedAt as (string | null)[])],
    handoff: parsedHandoff,
  };
}

/** Load the stored journey, or null when there is none worth resuming. */
export function loadJourney(storage: StorageLike): JourneyState | null {
  try {
    return parseJourney(storage.getItem(JOURNEY_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function saveJourney(storage: StorageLike, state: JourneyState): void {
  try {
    storage.setItem(JOURNEY_STORAGE_KEY, serializeJourney(state));
  } catch {
    // Storage can refuse (private mode, quota). The journey continues
    // in memory; a reload simply starts clean, which is the honest
    // default the spec sets for a closed tab.
  }
}

export function clearJourney(storage: StorageLike): void {
  try {
    storage.removeItem(JOURNEY_STORAGE_KEY);
  } catch {
    // Nothing to clear if storage refuses; see saveJourney.
  }
}
