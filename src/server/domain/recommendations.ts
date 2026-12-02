import { type AppContext, nowIso } from "../context.js";
import { matterScope, type Actor } from "../events.js";
import { openRecord, sealRecord } from "../crypto/hash.js";
import { AppError, badRequest, conflict, newId } from "../util.js";
import type { AdvisorMatter, AdvisorOutput, AdvisorSource } from "../advisor/types.js";
import { buildDeliberationTrace, fallbackTraceSteps, templateTraceSteps, type DeliberationTrace } from "../advisor/trace.js";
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
  /**
   * RFC-064: the advisor's presented reasoning, hash-bound to this
   * record. Null only for human-authored recommendations, where the
   * exemption is recorded in traceExemption — an advisor run always
   * carries a trace (its own steps, or the honest fallback that records
   * that no step-level reasoning was presented).
   */
  trace: DeliberationTrace | null;
  traceHash: string | null;
  traceExemption: "human_authored" | null;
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
async function storeAsync(app: AppContext, matterId: string, output: AdvisorOutput, source: AdvisorSource, actor: Actor & { userId: string }, advisorMatter: AdvisorMatter | null): Promise<RecommendationView> {
  const db = app.store;
  const now = nowIso(app);
  return await db.transaction(async (tx) => {
    const matter = await getMatterRowAsync(tx, matterId);
    if (matter.status !== "open") throw conflict("MATTER_CLOSED", "This matter is closed.");
    const draftContentHash = output.draftContent ? await putContentAsync(tx, output.draftContent, now) : null;
    // RFC-064: every advisor run records its presented reasoning,
    // hash-bound into the record below. The template advisor's trace is
    // built from its rule path; an AI advisor's presented steps are used
    // as presented; an advisor that presented no steps gets the honest
    // fallback trace, which records the absence rather than inventing
    // grounding. Human-authored entries carry no trace, and say why.
    let trace: DeliberationTrace | null = null;
    let traceExemption: RecommendationRecord["traceExemption"] = null;
    if (source.kind === "human") {
      traceExemption = "human_authored";
    } else {
      const steps =
        source.kind === "template" && advisorMatter ? templateTraceSteps(advisorMatter, output) : output.trace && output.trace.length > 0 ? output.trace : fallbackTraceSteps(output);
      trace = buildDeliberationTrace({ tenantId: matter.tenant_id ?? null, matterId, source, steps, createdAt: now });
    }
    const record: RecommendationRecord = {
      schema: "aletheia.recommendation/v1",
      id: newId("rec"),
      matterId,
      advisoryOnly: true,
      source,
      summary: output.summary,
      rationale: output.rationale,
      proposedActionType: output.proposedActionType,
      proposedRecipientKind: output.proposedRecipientKind,
      draftContentHash,
      risks: output.risks,
      trace,
      traceHash: trace?.traceHash ?? null,
      traceExemption,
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
      payload: { recommendationId: record.id, recordHash: sealed.hash, sourceKind: source.kind, isAiModel: source.isAiModel },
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
  const advisorMatter: AdvisorMatter = {
    reference: matter.reference,
    title: matter.title,
    category: matter.category,
    clientName: matter.client_name,
    description: matter.description,
  };
  const { output, source } = await advisor.recommend(advisorMatter);
  return await storeAsync(app, matterId, output, source, actor, advisorMatter);
}
export async function recordHumanRecommendationAsync(app: AppContext, matterId: string, output: AdvisorOutput, actor: Actor & { userId: string }): Promise<RecommendationView> {
  const db = app.store;
  return await storeAsync(app, matterId, output, { kind: "human", name: "staff-entered", version: "17.0.0", isAiModel: false, model: null, providerRequestId: null }, actor, null);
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
