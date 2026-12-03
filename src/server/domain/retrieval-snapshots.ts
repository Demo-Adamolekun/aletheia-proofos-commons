// RFC-067 — Retrieval Snapshot: the recorded inputs of an advisory run.
//
// When an advisor (template, AI model, or a human entering a recommendation)
// produces a recommendation, the run is handed a bounded set of material
// about the matter. Until now that set was assembled at request time and
// never recorded: the recommendation survived, the reading list did not.
// This module records it. For every advisory run it assembles the retrieval
// set from the store, marks what was included, what was considered and left
// out (with a reason from a closed set), and how duplicates were folded,
// seals the result with a hash, and binds that hash into the recommendation
// record. The snapshot decides nothing and approves nothing; the release
// gate never reads it. It is the input-side companion to RFC-064's
// Deliberation Trace: the trace shows the working, the snapshot shows the
// reading.

import { openRecord, recordHash, sealRecord } from "../crypto/hash.js";
import { newId } from "../util.js";
import type { Store, TxStore } from "../db/store.js";
import type { MatterRow } from "./matters.js";
import type { AdvisorMatter, AdvisorSource } from "../advisor/types.js";

export const EXCLUSION_REASONS = ["out_of_scope", "superseded", "duplicate_of", "privilege_excluded", "stale", "over_limit"] as const;
export type ExclusionReason = (typeof EXCLUSION_REASONS)[number];

/** The reason reference recorded for material the current advisor contract does not pass to the advisor. */
export const ADVISOR_CONTRACT_SCOPE_REF = "advisor-contract-v1-scope";

export interface SnapshotIncludedSource {
  ref: string;
  contentHash: string;
  anchorRanges: string[];
}

export interface SnapshotExcludedSource {
  ref: string;
  reason: ExclusionReason;
  reasonRef: string | null;
}

export interface SnapshotDedupGroup {
  survivingRef: string;
  foldedRefs: string[];
}

export interface RetrievalSnapshot {
  schema: "aletheia.retrieval-snapshot/v1";
  type: "retrieval_snapshot";
  id: string;
  snapshotId: string;
  tenantId: string | null;
  matterId: string;
  recommendationId: string;
  advisorKind: AdvisorSource["kind"];
  provenanceRef: string;
  includedSources: SnapshotIncludedSource[];
  excludedSources: SnapshotExcludedSource[];
  dedupGroups: SnapshotDedupGroup[];
  snapshotHash: string;
  createdAt: string;
}

export interface RetrievalSnapshotView extends RetrievalSnapshot {
  recordHash: string;
  integrityVerified: boolean;
}

export type SnapshotInput = Omit<RetrievalSnapshot, "schema" | "type" | "id" | "snapshotHash"> & { snapshotId: string };

const HEX64 = /^[0-9a-f]{64}$/;

/** The hash commitment: SHA-256 over the canonical form of the snapshot without its hash field. */
export function computeSnapshotHash(snapshot: Omit<RetrievalSnapshot, "snapshotHash"> | RetrievalSnapshot): string {
  const { snapshotHash: _ignored, ...rest } = snapshot as RetrievalSnapshot;
  return recordHash(rest);
}

function checkInvariants(s: {
  includedSources: SnapshotIncludedSource[];
  excludedSources: SnapshotExcludedSource[];
  dedupGroups: SnapshotDedupGroup[];
}): string[] {
  const errors: string[] = [];
  for (const inc of s.includedSources) {
    if (!inc.ref) errors.push("included source has no ref");
    if (!HEX64.test(inc.contentHash)) errors.push(`included source ${inc.ref} has a malformed content hash`);
  }
  const surviving = new Set<string>([...s.includedSources.map((i) => i.ref), ...s.dedupGroups.map((g) => g.survivingRef)]);
  for (const exc of s.excludedSources) {
    if (!exc.ref) errors.push("excluded source has no ref");
    if (!EXCLUSION_REASONS.includes(exc.reason)) {
      errors.push(`excluded source ${exc.ref} has no reason from the closed set (got ${JSON.stringify(exc.reason)})`);
      continue;
    }
    if (exc.reason === "duplicate_of") {
      if (!exc.reasonRef || !surviving.has(exc.reasonRef)) {
        errors.push(`excluded source ${exc.ref} is duplicate_of but names no surviving item`);
      }
    }
    if (exc.reason === "stale" && !exc.reasonRef) errors.push(`excluded source ${exc.ref} is stale but names no staleness rule`);
    if (exc.reason === "over_limit" && !exc.reasonRef) errors.push(`excluded source ${exc.ref} is over_limit but names no limit`);
  }
  for (const g of s.dedupGroups) {
    if (!g.survivingRef || g.foldedRefs.length === 0) errors.push("deduplication group must name a survivor and at least one folded item");
  }
  return errors;
}

/** Build a snapshot, enforcing the spec's invariants. Throws on any violation. */
export function buildRetrievalSnapshot(input: SnapshotInput): RetrievalSnapshot {
  const errors = checkInvariants(input);
  if (errors.length > 0) throw new Error(`retrieval snapshot is non-conformant: ${errors.join("; ")}`);
  const body: Omit<RetrievalSnapshot, "snapshotHash"> = {
    schema: "aletheia.retrieval-snapshot/v1",
    type: "retrieval_snapshot",
    id: input.snapshotId,
    snapshotId: input.snapshotId,
    tenantId: input.tenantId,
    matterId: input.matterId,
    recommendationId: input.recommendationId,
    advisorKind: input.advisorKind,
    provenanceRef: input.provenanceRef,
    includedSources: input.includedSources,
    excludedSources: input.excludedSources,
    dedupGroups: input.dedupGroups,
    createdAt: input.createdAt,
  };
  return { ...body, snapshotHash: computeSnapshotHash(body) };
}

/** Conformance check used by tests, the API surface and (in mirror form) both offline verifiers. */
export function validateRetrievalSnapshot(value: unknown): { ok: boolean; errors: string[] } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return { ok: false, errors: ["snapshot is not an object"] };
  const s = value as RetrievalSnapshot;
  const errors: string[] = [];
  if (s.type !== "retrieval_snapshot") errors.push("snapshot type is not retrieval_snapshot");
  if (!s.snapshotId) errors.push("snapshot has no snapshotId");
  if (!Array.isArray(s.includedSources) || !Array.isArray(s.excludedSources) || !Array.isArray(s.dedupGroups)) {
    errors.push("snapshot source lists are malformed");
    return { ok: false, errors };
  }
  errors.push(...checkInvariants(s));
  if (!HEX64.test(s.snapshotHash ?? "")) errors.push("snapshot hash is malformed");
  else if (computeSnapshotHash(s) !== s.snapshotHash) errors.push("snapshot hash does not recompute over the recorded sources");
  return { ok: errors.length === 0, errors };
}

/**
 * Assemble the retrieval set for one advisory run from the store and persist
 * the sealed snapshot. Runs inside the caller's transaction, alongside the
 * recommendation insert, so the pair is atomic.
 *
 * What the current advisor contract (v1) hands the advisor is exactly the
 * matter summary — that is the included source, hashed over the exact
 * payload. Everything else the matter holds at run time (earlier
 * recommendations, actions, consents, approvals, redaction reviews) was
 * considered by the retrieval step and left out; each is recorded as
 * excluded, out of scope for the contract. Actions sharing one payload hash
 * are folded: the first survives, the rest are recorded as duplicates of it.
 */
export async function assembleAndStoreSnapshotAsync(
  tx: TxStore,
  args: {
    matter: MatterRow;
    advisorMatter: AdvisorMatter;
    source: AdvisorSource;
    recommendationId: string;
    now: string;
  },
): Promise<RetrievalSnapshot> {
  const { matter, advisorMatter, source, recommendationId, now } = args;
  const matterId = matter.id;

  const priorRecs = await tx.all<{ id: string }>("SELECT id FROM recommendations WHERE matter_id = ? ORDER BY created_at, rowid", matterId);
  const actions = await tx.all<{ id: string; payload_hash: string }>("SELECT id, payload_hash FROM actions WHERE matter_id = ? ORDER BY created_at, rowid", matterId);
  const consents = await tx.all<{ id: string }>("SELECT id FROM consents WHERE matter_id = ? ORDER BY created_at, rowid", matterId);
  const approvals = await tx.all<{ id: string }>("SELECT id FROM approvals WHERE matter_id = ? ORDER BY created_at, rowid", matterId);
  const reviews = await tx.all<{ id: string }>("SELECT id FROM redaction_reviews WHERE matter_id = ? ORDER BY created_at, rowid", matterId);

  const excluded: SnapshotExcludedSource[] = [];
  const dedupGroups: SnapshotDedupGroup[] = [];
  const outOfScope = (ref: string): SnapshotExcludedSource => ({ ref, reason: "out_of_scope", reasonRef: ADVISOR_CONTRACT_SCOPE_REF });
  for (const r of priorRecs) excluded.push(outOfScope(r.id));
  const byPayload = new Map<string, string[]>();
  for (const a of actions) {
    const group = byPayload.get(a.payload_hash) ?? [];
    group.push(a.id);
    byPayload.set(a.payload_hash, group);
  }
  for (const ids of byPayload.values()) {
    const [survivor, ...folded] = ids as [string, ...string[]];
    excluded.push(outOfScope(survivor));
    if (folded.length > 0) {
      dedupGroups.push({ survivingRef: survivor, foldedRefs: folded });
      for (const f of folded) excluded.push({ ref: f, reason: "duplicate_of", reasonRef: survivor });
    }
  }
  for (const c of consents) excluded.push(outOfScope(c.id));
  for (const a of approvals) excluded.push(outOfScope(a.id));
  for (const r of reviews) excluded.push(outOfScope(r.id));

  const snapshot = buildRetrievalSnapshot({
    snapshotId: newId("snapshot"),
    tenantId: matter.tenant_id ?? null,
    matterId,
    recommendationId,
    advisorKind: source.kind,
    provenanceRef: source.providerRequestId ?? `${source.kind}:${source.name}@${source.version}`,
    includedSources: [{ ref: matterId, contentHash: recordHash(advisorMatter), anchorRanges: [] }],
    excludedSources: excluded,
    dedupGroups,
    createdAt: now,
  });

  const sealed = sealRecord(snapshot);
  await tx.run(
    "INSERT INTO retrieval_snapshots (id, matter_id, recommendation_id, record_json, record_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    snapshot.snapshotId,
    matterId,
    recommendationId,
    sealed.json,
    sealed.hash,
    now,
  );
  return snapshot;
}

function viewFromRow(row: { record_json: string; record_hash: string }): RetrievalSnapshotView {
  const { record, valid } = openRecord<RetrievalSnapshot>(row.record_json, row.record_hash);
  return { ...record, recordHash: row.record_hash, integrityVerified: valid };
}

export async function getSnapshotForRecommendationAsync(store: Store, recommendationId: string): Promise<RetrievalSnapshotView | null> {
  const row = await store.get<{ record_json: string; record_hash: string }>(
    "SELECT record_json, record_hash FROM retrieval_snapshots WHERE recommendation_id = ? ORDER BY created_at DESC, rowid DESC",
    recommendationId,
  );
  return row ? viewFromRow(row) : null;
}

export async function getSnapshotByIdAsync(store: Store, snapshotId: string): Promise<RetrievalSnapshotView | null> {
  const row = await store.get<{ record_json: string; record_hash: string }>("SELECT record_json, record_hash FROM retrieval_snapshots WHERE id = ?", snapshotId);
  return row ? viewFromRow(row) : null;
}
