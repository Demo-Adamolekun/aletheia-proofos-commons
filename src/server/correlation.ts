// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Correlation identifiers across the custody chain (RFC-066).
//
// One unit of work — a submission and everything that follows from it:
// review, approval, dispatch, delivery, export — is issued one correlation
// identifier when the work begins at the edge. The identifier is carried in
// the payload of every chain event the work touches (the payload is hash-
// committed, so the label is part of the record), by every asynchronous job
// that continues the work (by inheritance from the record it acts on), and
// by every exported evidence package (the VerificationManifest lists the
// identifiers its contents span).
//
// The identifier is a label, not a key: it grants nothing, proves nothing
// by itself, and names a unit of work, not a person. Access to the records
// it correlates stays governed by tenant scope and role, exactly as before.
// Identifiers are never reused, are tenant-scoped at issuance, and record
// their provenance: edge-issued, inherited from a named record, or supplied
// by a named internal caller.

import { AsyncLocalStorage } from "node:async_hooks";
import { newId } from "./util.js";
import type { ChainEvent } from "./events.js";
import type { TxStore } from "./db/store.js";

export type CorrelationOrigin = "edge" | "inherited" | "internal_caller";

export interface CorrelationScope {
  correlationId: string;
  origin: CorrelationOrigin;
  parentCorrelationId: string | null;
  /** The record a continuation step inherited from (event id or record id). */
  originatingRecordRef: string | null;
}

const CORRELATION_ID_PATTERN = /^corr_[A-Za-z0-9_-]{8,}$/;

export function isCorrelationId(value: unknown): value is string {
  return typeof value === "string" && CORRELATION_ID_PATTERN.test(value);
}

export function newCorrelationScope(origin: CorrelationOrigin, extra: { parentCorrelationId?: string | null; originatingRecordRef?: string | null } = {}): CorrelationScope {
  return {
    correlationId: newId("corr"),
    origin,
    parentCorrelationId: extra.parentCorrelationId ?? null,
    originatingRecordRef: extra.originatingRecordRef ?? null,
  };
}

/** Validate an untrusted correlation scope (e.g. a supplied identifier at the edge). */
export function checkCorrelationScope(value: unknown): CorrelationScope {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("correlation scope must be an object");
  const v = value as Record<string, unknown>;
  if (!isCorrelationId(v["correlationId"])) throw new Error("correlationId is malformed");
  if (v["origin"] !== "edge" && v["origin"] !== "inherited" && v["origin"] !== "internal_caller") throw new Error("correlation origin is invalid");
  const parent = v["parentCorrelationId"] ?? null;
  if (parent !== null && !isCorrelationId(parent)) throw new Error("parentCorrelationId is malformed");
  const ref = v["originatingRecordRef"] ?? null;
  if (ref !== null && (typeof ref !== "string" || ref.length === 0 || ref.length > 200)) throw new Error("originatingRecordRef is invalid");
  return { correlationId: v["correlationId"], origin: v["origin"], parentCorrelationId: parent, originatingRecordRef: ref };
}

// ---------------------------------------------------------------------------
// Ambient propagation. The HTTP edge opens a correlation context per
// request; the event writers stamp the ambient scope into every event they
// append while it is open, so request-driven work is correlated without
// threading a parameter through every domain function. Background work has
// no ambient context: it inherits explicitly from the record it acts on
// (see inheritCorrelation below), never from "the most recent identifier".
// ---------------------------------------------------------------------------

const ambient = new AsyncLocalStorage<CorrelationScope>();

export function withCorrelation<T>(scope: CorrelationScope, fn: () => Promise<T>): Promise<T> {
  return ambient.run(scope, fn);
}

export function currentCorrelation(): CorrelationScope | null {
  return ambient.getStore() ?? null;
}

/** Return a copy of `payload` carrying the correlation scope, unless it already carries one. */
export function stampCorrelation(payload: Record<string, unknown>, scope: CorrelationScope): Record<string, unknown> {
  if ("correlation" in payload) return payload;
  return { ...payload, correlation: { ...scope } };
}

/** The correlation scope an event carries, or null for pre-adoption events. */
export function eventCorrelation(event: ChainEvent): CorrelationScope | null {
  const raw = (event.payload as Record<string, unknown>)["correlation"];
  if (raw === undefined || raw === null) return null;
  try {
    return checkCorrelationScope(raw);
  } catch {
    return null;
  }
}

/**
 * Inheritance by record (RFC-066): a step acting on an existing record
 * inherits that record's originating correlation identifier. Looks for the
 * most recent event in the scope whose payload references `recordRef` in
 * `payloadFields` and carries a correlation scope. Returns a scope with
 * origin "inherited" and the originating event as the record ref, or null
 * when the record predates correlation adoption.
 */
/** Pure scan shared by the store paths: newest first, first referencing event wins. */
export function findInheritedScope(
  events: readonly { payload: Record<string, unknown>; eventId: string }[],
  recordRef: string,
  payloadFields: readonly string[],
): CorrelationScope | null {
  for (const e of events) {
    const carried = e.payload["correlation"];
    if (carried === undefined || carried === null) continue;
    if (!payloadFields.some((f) => e.payload[f] === recordRef)) continue;
    try {
      const origin = checkCorrelationScope(carried);
      return {
        correlationId: origin.correlationId,
        origin: "inherited",
        parentCorrelationId: origin.parentCorrelationId,
        originatingRecordRef: e.eventId,
      };
    } catch {
      return null;
    }
  }
  return null;
}

export async function inheritCorrelation(
  db: TxStore,
  scope: string,
  recordRef: string,
  payloadFields: readonly string[],
): Promise<CorrelationScope | null> {
  const rows = await db.all<{ payload_json: string; event_id: string }>(
    "SELECT payload_json, event_id FROM events WHERE scope = ? ORDER BY seq DESC LIMIT 500",
    scope,
  );
  const parsed: { payload: Record<string, unknown>; eventId: string }[] = [];
  for (const row of rows) {
    try {
      parsed.push({ payload: JSON.parse(row.payload_json) as Record<string, unknown>, eventId: row.event_id });
    } catch {
      continue;
    }
  }
  return findInheritedScope(parsed, recordRef, payloadFields);
}

/** Coverage report over a set of events: which carry a correlation identifier and which do not. */
export function correlationCoverage(events: readonly ChainEvent[]): {
  total: number;
  withCorrelation: number;
  withoutCorrelation: { eventId: string; type: string; seq: number }[];
  correlationIds: string[];
} {
  const ids = new Set<string>();
  const without: { eventId: string; type: string; seq: number }[] = [];
  let withCount = 0;
  for (const e of events) {
    const c = eventCorrelation(e);
    if (c) {
      withCount += 1;
      ids.add(c.correlationId);
    } else {
      without.push({ eventId: e.eventId, type: e.type, seq: e.seq });
    }
  }
  return { total: events.length, withCorrelation: withCount, withoutCorrelation: without, correlationIds: [...ids].sort() };
}
