// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Operational Readiness Mirror (RFC-065).
//
// A signed, expiring statement of platform operational fitness, computed
// from evidence: drill runs recorded on the system chain, the
// transparency log's latest signed tree head, the key service's own key
// list, and the current signed revocation list. Each named check is
// pass or fail — no partial credit, no weighting, no score. A check
// with no resolvable evidence is a failed check.
//
// The state vocabulary is closed at two values, and the ceiling is part
// of the record: "ready" means ready to request Proof Spine evaluation
// — and nothing more. State is derived from check currency at read
// time, never merely asserted at write time: a record whose restore
// drill ages out degrades to not_ready by computation, without anyone
// editing it. The mirror authorises nothing and blocks nothing; the
// gate never reads it. Records are system-scope chain events, so the
// operational history — including every not_ready period — is replayable
// and cannot be quietly rewritten before an audit.
//
// Signing uses the production release signer path (the key service in
// production) via signPayloadForPurposeAsync — never a file signer.

import type { AppContext } from "../context.js";
import { recordHash } from "../crypto/hash.js";
import { resolveRevocationList, revocationListDigest } from "../crypto/revocation.js";
import { signPayloadForPurposeAsync, type Envelope } from "../crypto/signing.js";
import { appendEventStore } from "../db/store.js";
import { listEventsAsync, SYSTEM_SCOPE, type Actor } from "../events.js";
import { newId } from "../util.js";
import { TransparencyLog } from "./transparency-log.js";

export const READINESS_SCHEMA = "aletheia.operational-readiness/v1";
export const READINESS_STATE_DEFINITION = "ready means ready to request Proof Spine evaluation — and nothing more";
export const READINESS_STATES = ["not_ready", "ready"] as const;
export type ReadinessState = (typeof READINESS_STATES)[number];

export const READINESS_CHECK_IDS = ["restore_drill", "failover_drill", "anchoring_heartbeat", "key_service", "tsa_pair", "observability", "revocation_currency"] as const;
export type ReadinessCheckId = (typeof READINESS_CHECK_IDS)[number];

/** Checks whose evidence is a recorded run (drills and probes), as opposed to live state evaluated at recompute time. */
export const RECORDED_CHECK_IDS: readonly ReadinessCheckId[] = ["restore_drill", "failover_drill", "tsa_pair", "observability"];

const MAX_AGE_SECONDS: Record<ReadinessCheckId, number> = {
  restore_drill: 2_592_000, // 30 days
  failover_drill: 2_592_000, // 30 days
  anchoring_heartbeat: 86_400, // 24 hours
  key_service: 300, // evaluated live at recompute time
  tsa_pair: 86_400, // 24 hours
  observability: 604_800, // 7 days
  revocation_currency: 86_400, // 24 hours
};

export interface ReadinessCheck {
  checkId: ReadinessCheckId;
  result: "pass" | "fail";
  /** The drill/check run's recorded evidence (a chain record reference). Null when there is none — which is a failed check. */
  evidenceRef: string | null;
  checkedAt: string;
  maxAgeSeconds: number;
}

export interface OperationalReadinessPayload {
  schema: typeof READINESS_SCHEMA;
  type: "operational_readiness_record";
  recordId: string;
  scope: "deployment";
  computedAt: string;
  checks: ReadinessCheck[];
  state: ReadinessState;
  stateDefinition: string;
  recordHash: string;
}

export type OperationalReadinessEnvelope = Envelope<OperationalReadinessPayload>;

/**
 * State is a pure function of the checks and the time: every check must
 * pass, and no check may be older than its maximum age. Any verifier
 * recomputing from the same checks at the same time gets the same state.
 */
export function deriveReadinessState(checks: readonly ReadinessCheck[], atIso: string): ReadinessState {
  const at = Date.parse(atIso);
  for (const check of checks) {
    if (check.result !== "pass") return "not_ready";
    if (typeof check.evidenceRef !== "string" || check.evidenceRef.length === 0) return "not_ready";
    const ageSeconds = (at - Date.parse(check.checkedAt)) / 1000;
    if (!Number.isFinite(ageSeconds) || ageSeconds < 0 || ageSeconds > check.maxAgeSeconds) return "not_ready";
  }
  return checks.length === READINESS_CHECK_IDS.length ? "ready" : "not_ready";
}

/**
 * Shape and vocabulary guard for a readiness payload: the closed check
 * set, binary results, the two-value state vocabulary, the ceiling
 * definition carried verbatim, and no numeric score field anywhere.
 * Returns a list of problems (empty = conformant).
 */
export function readinessRecordProblems(payload: unknown): string[] {
  const problems: string[] = [];
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return ["record is not an object"];
  const p = payload as Record<string, unknown>;
  if (p["schema"] !== READINESS_SCHEMA) problems.push("schema is not the readiness schema");
  if (p["type"] !== "operational_readiness_record") problems.push("type is not operational_readiness_record");
  if (p["stateDefinition"] !== READINESS_STATE_DEFINITION) problems.push("stateDefinition does not carry the ceiling definition verbatim");
  if (!READINESS_STATES.includes(p["state"] as ReadinessState)) problems.push(`state ${String(p["state"])} is outside the closed vocabulary`);
  for (const key of Object.keys(p)) {
    if (/score|percent|grade|index/i.test(key)) problems.push(`field ${key} is a score-like field; readiness has no scores`);
  }
  if (!Array.isArray(p["checks"])) {
    problems.push("checks is not an array");
    return problems;
  }
  const seen = new Set<string>();
  for (const raw of p["checks"]) {
    const c = raw as Record<string, unknown>;
    if (!READINESS_CHECK_IDS.includes(c["checkId"] as ReadinessCheckId)) problems.push(`unknown checkId ${String(c["checkId"])}`);
    if (seen.has(String(c["checkId"]))) problems.push(`duplicate check ${String(c["checkId"])}`);
    seen.add(String(c["checkId"]));
    if (c["result"] !== "pass" && c["result"] !== "fail") problems.push(`check ${String(c["checkId"])} result is not binary`);
    if (typeof c["maxAgeSeconds"] !== "number" || !(Number(c["maxAgeSeconds"]) > 0)) problems.push(`check ${String(c["checkId"])} has no positive maxAgeSeconds`);
  }
  for (const id of READINESS_CHECK_IDS) if (!seen.has(id)) problems.push(`check ${id} is missing`);
  return problems;
}

export function readinessRecordHash(payload: Omit<OperationalReadinessPayload, "recordHash">): string {
  return `sha256:${recordHash(payload)}`;
}

interface RecordedCheck {
  result: "pass" | "fail";
  evidenceRef: string;
  checkedAt: string;
  eventId: string;
}

/** The latest recorded run per recorded-check id, from the system chain. */
async function latestRecordedChecks(app: AppContext): Promise<Map<ReadinessCheckId, RecordedCheck>> {
  const events = await listEventsAsync(app.store, SYSTEM_SCOPE);
  const out = new Map<ReadinessCheckId, RecordedCheck>();
  for (const e of events) {
    if (e.type !== "ops.check.recorded") continue;
    const p = e.payload as { checkId?: unknown; result?: unknown; evidenceRef?: unknown };
    if (!RECORDED_CHECK_IDS.includes(p.checkId as ReadinessCheckId)) continue;
    if (p.result !== "pass" && p.result !== "fail") continue;
    if (typeof p.evidenceRef !== "string" || p.evidenceRef.length === 0) continue;
    out.set(p.checkId as ReadinessCheckId, { result: p.result, evidenceRef: p.evidenceRef, checkedAt: e.occurredAt, eventId: e.eventId });
  }
  return out;
}

/**
 * Evaluate every check from the evidence available in this deployment:
 * recorded drill/probe runs from the chain; the transparency log's
 * latest signed tree head; the release signer's key list; the current
 * signed revocation list. Absent evidence is a failed check, never an
 * assumed pass.
 */
export async function evaluateReadinessChecks(app: AppContext): Promise<ReadinessCheck[]> {
  const now = app.clock.now().toISOString();
  const recorded = await latestRecordedChecks(app);
  const checks: ReadinessCheck[] = [];
  const push = (checkId: ReadinessCheckId, result: "pass" | "fail", evidenceRef: string | null, checkedAt: string) =>
    checks.push({ checkId, result, evidenceRef, checkedAt, maxAgeSeconds: MAX_AGE_SECONDS[checkId] });

  for (const id of RECORDED_CHECK_IDS) {
    const run = recorded.get(id);
    if (run) push(id, run.result, run.evidenceRef, run.checkedAt);
    else push(id, "fail", null, now);
  }

  // Anchoring heartbeat: the transparency log's latest signed tree head.
  try {
    const log = new TransparencyLog(`${app.config.dataDir}/transparency-log.json`, app.releaseSigner);
    const sth = log.latestSth();
    if (sth) push("anchoring_heartbeat", "pass", `sth:treeSize=${sth.treeSize}:root=${sth.rootHash}`, sth.timestamp);
    else push("anchoring_heartbeat", "fail", null, now);
  } catch {
    push("anchoring_heartbeat", "fail", null, now);
  }

  // Key service: the release signer can enumerate its keys.
  try {
    const keys = app.releaseSigner.list();
    if (keys.length > 0) push("key_service", "pass", `key:${app.releaseSigner.activeKeyId}`, now);
    else push("key_service", "fail", null, now);
  } catch {
    push("key_service", "fail", null, now);
  }

  // Revocation currency: the current signed revocation list resolves.
  try {
    const list = await resolveRevocationList(app);
    push("revocation_currency", "pass", `revocation-list:${revocationListDigest(list)}`, list.issuedAt);
  } catch {
    push("revocation_currency", "fail", null, now);
  }

  return checks.sort((a, b) => READINESS_CHECK_IDS.indexOf(a.checkId) - READINESS_CHECK_IDS.indexOf(b.checkId));
}

/** Compute a fresh record from current evidence, sign it, and anchor it on the system chain. */
export async function computeReadinessRecord(app: AppContext, actor: Actor & { userId: string }): Promise<OperationalReadinessEnvelope> {
  const now = app.clock.now().toISOString();
  const checks = await evaluateReadinessChecks(app);
  const draft: Omit<OperationalReadinessPayload, "recordHash"> = {
    schema: READINESS_SCHEMA,
    type: "operational_readiness_record",
    recordId: newId("readiness"),
    scope: "deployment",
    computedAt: now,
    checks,
    state: deriveReadinessState(checks, now),
    stateDefinition: READINESS_STATE_DEFINITION,
  };
  const payload: OperationalReadinessPayload = { ...draft, recordHash: readinessRecordHash(draft) };
  const envelope = await signPayloadForPurposeAsync(app.releaseSigner, payload, now);
  await app.store.transaction(async (tx) => {
    await appendEventStore(tx, app.store.eventKeys, {
      scope: SYSTEM_SCOPE,
      type: "readiness.computed",
      actor,
      occurredAt: now,
      subjectHash: payload.recordHash,
      payload: { recordId: payload.recordId, recordHash: payload.recordHash, state: payload.state, envelope },
    });
  });
  return envelope;
}

function envelopeFromEvent(payload: unknown): OperationalReadinessEnvelope | null {
  const env = (payload as { envelope?: unknown })?.envelope;
  if (typeof env !== "object" || env === null) return null;
  return env as OperationalReadinessEnvelope;
}

/** The latest record, with its state recomputed at read time from check currency. */
export async function latestReadiness(app: AppContext): Promise<{ envelope: OperationalReadinessEnvelope; state: ReadinessState } | null> {
  const events = await listEventsAsync(app.store, SYSTEM_SCOPE);
  const mine = events.filter((e) => e.type === "readiness.computed");
  const last = mine[mine.length - 1];
  if (!last) return null;
  const envelope = envelopeFromEvent(last.payload);
  if (!envelope) return null;
  return { envelope, state: deriveReadinessState(envelope.payload.checks, app.clock.now().toISOString()) };
}

/** Every computed record, newest first, each with its read-time state. */
export async function readinessHistory(app: AppContext): Promise<{ envelope: OperationalReadinessEnvelope; state: ReadinessState }[]> {
  const events = await listEventsAsync(app.store, SYSTEM_SCOPE);
  const now = app.clock.now().toISOString();
  const out: { envelope: OperationalReadinessEnvelope; state: ReadinessState }[] = [];
  for (const e of events) {
    if (e.type !== "readiness.computed") continue;
    const envelope = envelopeFromEvent(e.payload);
    if (envelope) out.push({ envelope, state: deriveReadinessState(envelope.payload.checks, now) });
  }
  return out.reverse();
}

/**
 * Record a drill or probe run's result as a system chain event — the
 * evidence a later recompute cites. The recorded result is the drill's
 * own recorded outcome, referenced by evidenceRef; recording an
 * assertion without a reference is refused.
 */
export async function recordReadinessCheck(
  app: AppContext,
  actor: Actor & { userId: string },
  input: { checkId: ReadinessCheckId; result: "pass" | "fail"; evidenceRef: string },
): Promise<void> {
  const now = app.clock.now().toISOString();
  await app.store.transaction(async (tx) => {
    await appendEventStore(tx, app.store.eventKeys, {
      scope: SYSTEM_SCOPE,
      type: "ops.check.recorded",
      actor,
      occurredAt: now,
      subjectHash: null,
      payload: { checkId: input.checkId, result: input.result, evidenceRef: input.evidenceRef },
    });
  });
}
