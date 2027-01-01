// RFC-073 typed advisory roles: contribution and deliberation records.
//
// One deliberation run: the configured Advisor substrate produces its
// candidate path for a matter; the Advisory Orchestrator runs the six
// typed roles over the RFC-067 retrieval snapshot recorded for the
// run; each role's analysis is sealed as a contribution record
// (aletheia.advisory-contribution/v1) carrying two provenances — its
// own producer (the scripted role analysis: fixed rules, no model) and
// the substrate's full provenance for the candidate path it analysed;
// and the orchestrator's synthesis is sealed as a deliberation record
// (aletheia.deliberation/v1) citing every contribution by hash, with
// dissent preserved verbatim.
//
// Advisory only, mechanically: these records are not an input to the
// release gate, the Proof Spine dispatcher, Governed Execution
// authorization, or the Constitution Engine evaluator, and no code
// path here writes to any Proof Spine object. The only path from
// advice to action remains a human decision recorded as a human act.

import { type AppContext, nowIso } from "../context.js";
import { matterScope, type Actor } from "../events.js";
import { openRecord, sealRecord } from "../crypto/hash.js";
import { AppError, badRequest, conflict, newId } from "../util.js";
import type { AdvisorMatter, AdvisorOutput, AdvisorSource, AdvisoryRoleKey, RoleFinding, RoleStance } from "../advisor/types.js";
import { checkAdvisorSource, isDissentingOutput, ROLE_PRODUCER_SOURCE } from "../advisor/types.js";
import { getAdvisoryRole } from "../advisor/roles.js";
import { runOrchestration, type DeliberationSynthesis } from "../advisor/orchestrator.js";
import { assembleAndStoreSnapshotAsync } from "./retrieval-snapshots.js";
import { appendEventStore, type Store, type TxStore } from "../db/store.js";
import { getMatterRowAsync, type MatterRow } from "./matters.js";
import { getCurrentRiskModeAsync } from "./matter-risk-mode.js";

export interface AdvisoryContributionRecord {
  schema: "aletheia.advisory-contribution/v1";
  id: string;
  matterId: string;
  deliberationId: string;
  roleKey: AdvisoryRoleKey;
  roleName: string;
  roleVersion: number;
  advisoryOnly: true;
  /**
   * Who produced THIS contribution's text: the scripted role analysis
   * (ROLE_PRODUCER_SOURCE — fixed rules, no model). Absent on records
   * sealed before the field existed; the view supplies it for those
   * (see withProducer), because the scripted registry is the only
   * producer this code has ever had.
   */
  producer?: AdvisorSource;
  /** Full provenance of the substrate that produced the candidate path this contribution analysed. Never the provenance of the contribution's own text. */
  source: AdvisorSource;
  /** The RFC-067 snapshot every role in the run read: id and hash. */
  snapshotId: string;
  snapshotHash: string;
  stance: RoleStance;
  findings: RoleFinding[];
  dissent: boolean;
  createdAt: string;
}

export interface AdvisoryContributionView extends AdvisoryContributionRecord {
  /** Always present in a view: withProducer supplies it for records sealed before the field existed. */
  producer: AdvisorSource;
  recordHash: string;
  integrityVerified: boolean;
}

export interface DeliberationRecord {
  schema: "aletheia.deliberation/v1";
  id: string;
  matterId: string;
  advisoryOnly: true;
  /** Who produced the synthesis: the deterministic orchestrator (ROLE_PRODUCER_SOURCE). Absent on records sealed before the field existed; see withProducer. */
  producer?: AdvisorSource;
  /** Full provenance of the substrate that produced the candidate path the deliberation analysed. Never the provenance of the synthesis itself. */
  source: AdvisorSource;
  snapshotId: string;
  snapshotHash: string;
  contributionIds: string[];
  contributionHashes: string[];
  synthesis: DeliberationSynthesis;
  dissentPresent: boolean;
  requestedBy: string;
  createdAt: string;
}

export interface DeliberationView extends DeliberationRecord {
  /** Always present in a view: withProducer supplies it for records sealed before the field existed. */
  producer: AdvisorSource;
  recordHash: string;
  integrityVerified: boolean;
  contributions: AdvisoryContributionView[];
}

/**
 * Records sealed before the producer field existed carry no producer of
 * their own. Their texts were nonetheless produced by the same scripted
 * registry — the only producer this code has ever had — so the VIEW
 * (never the stored record, whose seal covers exactly what was sealed)
 * supplies ROLE_PRODUCER_SOURCE for them, and the UI labels them by it.
 */
function withProducer<T extends { producer?: AdvisorSource }>(record: T): T & { producer: AdvisorSource } {
  return { ...record, producer: record.producer ?? ROLE_PRODUCER_SOURCE };
}

function integrityFailure(message: string): AppError {
  return new AppError(500, "DELIBERATION_INTEGRITY_FAILURE", message);
}

/**
 * Load one deliberation and its contributions, verifying the seal of
 * every record and the deliberation's citations: a cited contribution
 * that is missing, whose stored hash differs from the citation, or
 * whose own seal no longer verifies fails the load closed — a
 * deliberation is never rendered from parts that do not check out.
 */
async function loadDeliberationView(db: Store | TxStore, row: { record_json: string; record_hash: string }): Promise<DeliberationView> {
  const { record, valid } = openRecord<DeliberationRecord>(row.record_json, row.record_hash);
  const contributionRows = await db.all<{ id: string; record_json: string; record_hash: string }>(
    "SELECT id, record_json, record_hash FROM advisory_contributions WHERE deliberation_id = ? ORDER BY created_at ASC, rowid ASC",
    record.id,
  );
  const byId = new Map(contributionRows.map((r) => [r.id, r]));
  const contributions: AdvisoryContributionView[] = [];
  for (const [index, contributionId] of record.contributionIds.entries()) {
    const crow = byId.get(contributionId);
    if (!crow) throw integrityFailure(`Deliberation ${record.id} cites contribution ${contributionId}, which is not in the record store.`);
    if (crow.record_hash !== record.contributionHashes[index]) {
      throw integrityFailure(`Deliberation ${record.id} cites a hash for contribution ${contributionId} that does not match the stored contribution.`);
    }
    const opened = openRecord<AdvisoryContributionRecord>(crow.record_json, crow.record_hash);
    if (!opened.valid) throw integrityFailure(`Contribution ${contributionId} no longer verifies against its record hash.`);
    contributions.push({ ...withProducer(opened.record), recordHash: crow.record_hash, integrityVerified: true });
  }
  return { ...withProducer(record), recordHash: row.record_hash, integrityVerified: valid, contributions };
}

async function storeDeliberationAsync(app: AppContext, matter: MatterRow, advisorMatter: AdvisorMatter, substrate: { output: AdvisorOutput; source: AdvisorSource }, actor: Actor & { userId: string }): Promise<DeliberationView> {
  const db = app.store;
  const now = nowIso(app);
  // Provenance is validated before anything is constructed: no path
  // seals an advisory record whose provenance is absent or malformed.
  const source = checkAdvisorSource(substrate.source);
  return await db.transaction(async (tx) => {
    const fresh = await getMatterRowAsync(tx, matter.id);
    if (fresh.status !== "open") throw conflict("MATTER_CLOSED", "This matter is closed.");
    const deliberationId = newId("delib");
    // RFC-067: record the retrieval snapshot for this run — the exact
    // input the roles analyse — keyed to the deliberation as the
    // advisory run id, and bind its hash into every record of the run.
    const snapshot = await assembleAndStoreSnapshotAsync(tx, { matter: fresh, advisorMatter, source, recommendationId: deliberationId, now });
    const orchestration = runOrchestration({
      matter: advisorMatter,
      substrateOutput: substrate.output,
      source,
      snapshotId: snapshot.snapshotId,
      snapshotHash: snapshot.snapshotHash,
      matterRecordRef: matter.id,
    });
    const contributionIds: string[] = [];
    const contributionHashes: string[] = [];
    for (const output of orchestration.contributions) {
      const role = getAdvisoryRole(output.roleKey);
      const record: AdvisoryContributionRecord = {
        schema: "aletheia.advisory-contribution/v1",
        id: newId("contrib"),
        matterId: matter.id,
        deliberationId,
        roleKey: role.key,
        roleName: role.name,
        roleVersion: role.version,
        advisoryOnly: true,
        producer: ROLE_PRODUCER_SOURCE,
        source,
        snapshotId: snapshot.snapshotId,
        snapshotHash: snapshot.snapshotHash,
        stance: output.stance,
        findings: output.findings,
        dissent: isDissentingOutput(output),
        createdAt: now,
      };
      const sealed = sealRecord(record);
      await tx.run(
        "INSERT INTO advisory_contributions (id, matter_id, deliberation_id, record_json, record_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        record.id,
        matter.id,
        deliberationId,
        sealed.json,
        sealed.hash,
        now,
      );
      contributionIds.push(record.id);
      contributionHashes.push(sealed.hash);
    }
    if (contributionIds.length === 0) throw integrityFailure("A deliberation with zero contributions cannot seal.");
    const record: DeliberationRecord = {
      schema: "aletheia.deliberation/v1",
      id: deliberationId,
      matterId: matter.id,
      advisoryOnly: true,
      producer: ROLE_PRODUCER_SOURCE,
      source,
      snapshotId: snapshot.snapshotId,
      snapshotHash: snapshot.snapshotHash,
      contributionIds,
      contributionHashes,
      synthesis: orchestration.synthesis,
      dissentPresent: orchestration.synthesis.dissent.present,
      requestedBy: actor.userId,
      createdAt: now,
    };
    const sealed = sealRecord(record);
    await tx.run("INSERT INTO advisory_deliberations (id, matter_id, record_json, record_hash, created_at) VALUES (?, ?, ?, ?, ?)", record.id, matter.id, sealed.json, sealed.hash, now);
    await appendEventStore(tx, db.eventKeys, {
      scope: matterScope(matter.id),
      type: "deliberation.recorded",
      actor,
      occurredAt: now,
      subjectHash: sealed.hash,
      payload: {
        deliberationId: record.id,
        recordHash: sealed.hash,
        contributionIds,
        contributionHashes,
        sourceKind: source.kind,
        isAiModel: source.isAiModel,
        dissentPresent: record.dissentPresent,
        snapshotId: snapshot.snapshotId,
        snapshotHash: snapshot.snapshotHash,
      },
    });
    const stored = await tx.get<{ record_json: string; record_hash: string }>("SELECT record_json, record_hash FROM advisory_deliberations WHERE id = ?", record.id);
    if (!stored) throw integrityFailure("The deliberation record could not be read back after sealing.");
    return await loadDeliberationView(tx, stored);
  });
}

/**
 * Run a deliberation on a matter with the named advisor substrate.
 * Mirrors recommendation generation: the substrate call happens
 * outside any transaction; storing is a separate transaction.
 */
export async function runDeliberationAsync(app: AppContext, matterId: string, advisorId: string, actor: Actor & { userId: string }): Promise<DeliberationView> {
  const db = app.store;
  const advisor = app.advisors.get(advisorId);
  if (!advisor) throw badRequest("ADVISOR_NOT_CONFIGURED", `The "${advisorId}" advisor is not configured on this server.`);
  const matter = await getMatterRowAsync(db, matterId);
  if (matter.status !== "open") throw conflict("MATTER_CLOSED", "This matter is closed.");
  // RFC-056 effect, as for recommendation generation: while the matter
  // is in heightened-scrutiny mode, advisory automation pauses.
  const riskMode = await getCurrentRiskModeAsync(db, matterId);
  if (riskMode?.mode === "heightened") {
    throw conflict("MATTER_IN_HEIGHTENED_SCRUTINY", "This matter is in heightened-scrutiny mode; advisory generation is held until a stabilisation review returns it to routine mode.", { modeRecordId: riskMode.id });
  }
  const advisorMatter: AdvisorMatter = {
    reference: matter.reference,
    title: matter.title,
    category: matter.category,
    clientName: matter.client_name,
    description: matter.description,
  };
  const substrate = await advisor.recommend(advisorMatter);
  return await storeDeliberationAsync(app, matter, advisorMatter, substrate, actor);
}

export async function listDeliberationsAsync(app: AppContext, matterId: string): Promise<DeliberationView[]> {
  const db = app.store;
  const rows = await db.all<{ record_json: string; record_hash: string }>("SELECT record_json, record_hash FROM advisory_deliberations WHERE matter_id = ? ORDER BY created_at DESC, rowid DESC", matterId);
  const out: DeliberationView[] = [];
  for (const row of rows) out.push(await loadDeliberationView(db, row));
  return out;
}

export async function getDeliberationAsync(app: AppContext, matterId: string, deliberationId: string): Promise<DeliberationView> {
  const db = app.store;
  const row = await db.get<{ record_json: string; record_hash: string }>("SELECT record_json, record_hash FROM advisory_deliberations WHERE id = ? AND matter_id = ?", deliberationId, matterId);
  if (!row) throw new AppError(404, "NOT_FOUND", "Deliberation was not found.");
  return await loadDeliberationView(db, row);
}

/**
 * The check the constitution proposal flow uses for an advisory
 * origin's debateRecordId: the cited deliberation must exist and must
 * belong to a matter of the caller's institution. Returns the
 * deliberation view, or null when the citation does not check out.
 * Citing a deliberation changes nothing about any decision path — it
 * only records where the proposal's advice came from.
 */
export async function validateDebateRecordAsync(app: AppContext, debateRecordId: string, tenantId: string): Promise<DeliberationView | null> {
  const db = app.store;
  const row = await db.get<{ record_json: string; record_hash: string; matter_id: string }>("SELECT record_json, record_hash, matter_id FROM advisory_deliberations WHERE id = ?", debateRecordId);
  if (!row) return null;
  const matter = await getMatterRowAsync(db, row.matter_id);
  if ((matter.tenant_id ?? "default") !== tenantId) return null;
  return await loadDeliberationView(db, row);
}
