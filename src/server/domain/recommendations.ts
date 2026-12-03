import { type AppContext, nowIso } from "../context.js";
import { matterScope, type Actor } from "../events.js";
import { openRecord, sealRecord } from "../crypto/hash.js";
import { AppError, badRequest, conflict, newId } from "../util.js";
import type { AdvisorMatter, AdvisorOutput, AdvisorSource } from "../advisor/types.js";
import { assembleAndStoreSnapshotAsync } from "./retrieval-snapshots.js";
import { storePathSetForRunAsync } from "./resolution-paths.js";
import { checkAndStoreGroundingAsync } from "./grounding.js";
import { appendEventStore, type Store, type TxStore } from "../db/store.js";
import { getContentAsync } from "./contents.js";
import { getMatterRowAsync } from "./matters.js";
import { putContentAsync } from "./contents.js";

export interface RecommendationRecord {
  schema: "aletheia.recommendation/v1";
  id: string;
  matterId: string;
  advisoryOnly: true;
  source: AdvisorSource;
  summary: string;
  rationale: string;
  proposedActionType: string | null;
  proposedRecipientKind: string | null;
  draftContentHash: string | null;
  risks: string[];
  /** RFC-067: hash of the retrieval snapshot recorded for this run. Absent on pre-RFC-067 records. */
  snapshotHash?: string;
  /** RFC-068: hash of the resolution path set recorded for this run, when the advisor produced one. */
  pathSetHash?: string;
  /** RFC-072: hash of the grounding map recorded for this run, when the output carried a claims list. */
  groundingMapHash?: string;
  requestedBy: string;
  createdAt: string;
}

export interface RecommendationView extends RecommendationRecord {
  recordHash: string;
  integrityVerified: boolean;
  draftContent: string | null;
}

// ---------------------------------------------------------------------------
// Async-only (v21 Postgres cutover, V18-OPS-001, ADR 010): every function
// here runs on `app.store` (Postgres by default; SqliteStore fallback)
// with SERIALIZABLE transactions and the async event append
// (appendEventStore). The sync SQLite variants were deleted in v21; there
// is no sync path left in this file.
// ---------------------------------------------------------------------------
async function storeAsync(app: AppContext, matterId: string, output: AdvisorOutput, source: AdvisorSource, actor: Actor & { userId: string }): Promise<RecommendationView> {
  const db = app.store;
  const now = nowIso(app);
  return await db.transaction(async (tx) => {
    const matter = await getMatterRowAsync(tx, matterId);
    if (matter.status !== "open") throw conflict("MATTER_CLOSED", "This matter is closed.");
    const draftContentHash = output.draftContent ? await putContentAsync(tx, output.draftContent, now) : null;
    const recommendationId = newId("rec");
    // RFC-067: record the retrieval snapshot for this run — the exact
    // advisor payload below is the included source — and bind its hash
    // into the recommendation record.
    const advisorMatter: AdvisorMatter = {
      reference: matter.reference,
      title: matter.title,
      category: matter.category,
      clientName: matter.client_name,
      description: matter.description,
    };
    const snapshot = await assembleAndStoreSnapshotAsync(tx, { matter, advisorMatter, source, recommendationId, now });
    // RFC-068: when the advisor produced candidate resolution paths, record
    // the path set framed against this run's snapshot, in the same
    // transaction, and cite it from the recommendation by hash.
    const pathSet = output.resolutionPaths
      ? await storePathSetForRunAsync(tx, {
          tenantId: matter.tenant_id ?? null,
          matterId,
          recommendationId,
          snapshotRef: snapshot.snapshotId,
          affectedRefs: [...new Set([matterId, ...snapshot.includedSources.map((s) => s.ref)])],
          draft: output.resolutionPaths,
          now,
        })
      : null;
    // RFC-072: when the output carries a claims list, run the deterministic
    // grounding check against this run's snapshot and store the map in the
    // same transaction. Resolution only — the check never reads claim text
    // for resemblance, and the gate never reads maps.
    const groundingMap = output.claims
      ? await checkAndStoreGroundingAsync(tx, {
          tenantId: matter.tenant_id ?? null,
          matterId,
          matterReference: matter.reference,
          recommendationId,
          snapshot,
          claims: output.claims,
          now,
        })
      : null;
    const record: RecommendationRecord = {
      schema: "aletheia.recommendation/v1",
      id: recommendationId,
      matterId,
      advisoryOnly: true,
      source,
      summary: output.summary,
      rationale: output.rationale,
      proposedActionType: output.proposedActionType,
      proposedRecipientKind: output.proposedRecipientKind,
      draftContentHash,
      risks: output.risks,
      snapshotHash: snapshot.snapshotHash,
      ...(pathSet ? { pathSetHash: pathSet.pathSetHash } : {}),
      ...(groundingMap ? { groundingMapHash: groundingMap.mapHash } : {}),
      requestedBy: actor.userId,
      createdAt: now,
    };
    const sealed = sealRecord(record);
    await tx.run("INSERT INTO recommendations (id, matter_id, record_json, record_hash, created_at) VALUES (?, ?, ?, ?, ?)", record.id, matterId, sealed.json, sealed.hash, now);
    await appendEventStore(tx, db.eventKeys, {
      scope: matterScope(matterId),
      type: "recommendation.recorded",
      actor,
      occurredAt: now,
      subjectHash: sealed.hash,
      payload: { recommendationId: record.id, recordHash: sealed.hash, sourceKind: source.kind, isAiModel: source.isAiModel, snapshotId: snapshot.snapshotId, snapshotHash: snapshot.snapshotHash, ...(pathSet ? { pathSetId: pathSet.pathSetId, pathSetHash: pathSet.pathSetHash } : {}), ...(groundingMap ? { groundingMapHash: groundingMap.mapHash } : {}) },
    });
    return { ...record, recordHash: sealed.hash, integrityVerified: true, draftContent: output.draftContent };
  });
}
export async function generateRecommendationAsync(app: AppContext, matterId: string, advisorId: string, actor: Actor & { userId: string }): Promise<RecommendationView> {
  const db = app.store;
  const advisor = app.advisors.get(advisorId);
  if (!advisor) throw badRequest("ADVISOR_NOT_CONFIGURED", `The "${advisorId}" advisor is not configured on this server.`);
  const matter = await getMatterRowAsync(db, matterId);
  if (matter.status !== "open") throw conflict("MATTER_CLOSED", "This matter is closed.");
  // The advisor call happens outside any transaction (it may take seconds); storing is a separate transaction.
  const { output, source } = await advisor.recommend({
    reference: matter.reference,
    title: matter.title,
    category: matter.category,
    clientName: matter.client_name,
    description: matter.description,
  });
  return await storeAsync(app, matterId, output, source, actor);
}
export async function recordHumanRecommendationAsync(app: AppContext, matterId: string, output: AdvisorOutput, actor: Actor & { userId: string }): Promise<RecommendationView> {
  const db = app.store;
  return await storeAsync(app, matterId, output, { kind: "human", name: "staff-entered", version: "17.0.0", isAiModel: false, model: null, providerRequestId: null }, actor);
}
export async function listRecommendationsAsync(app: AppContext, matterId: string): Promise<RecommendationView[]> {
  const db = app.store;
  const rows = await db.all<{ record_json: string; record_hash: string }>("SELECT record_json, record_hash FROM recommendations WHERE matter_id = ? ORDER BY created_at DESC, rowid DESC", matterId);
  const out: RecommendationView[] = [];
  for (const row of rows) {
    const { record, valid } = openRecord<RecommendationRecord>(row.record_json, row.record_hash);
    const draft = record.draftContentHash ? await getContentAsync(db, record.draftContentHash) : null;
    out.push({ ...record, recordHash: row.record_hash, integrityVerified: valid, draftContent: draft?.body ?? null });
  }
  return out;
}
export async function getRecommendationAsync(app: AppContext, id: string): Promise<RecommendationView> {
  const db = app.store;
  const row = await db.get<{ record_json: string; record_hash: string }>("SELECT record_json, record_hash FROM recommendations WHERE id = ?", id);
  if (!row) throw new AppError(404, "NOT_FOUND", "Recommendation was not found.");
  const { record, valid } = openRecord<RecommendationRecord>(row.record_json, row.record_hash);
  const draft = record.draftContentHash ? await getContentAsync(db, record.draftContentHash) : null;
  return { ...record, recordHash: row.record_hash, integrityVerified: valid, draftContent: draft?.body ?? null };
}
