// RFC-062 — Rule Template Registry (server domain).
//
// One register for every reusable rule template version: workflow
// definitions, threshold sets, burden tables, draft profiles and prompt
// templates. The pure discipline (validation, class-derived lifecycle
// routing, citation resolution) lives in core/rule-templates.js; this
// module is its storage: registrations are sealed records in
// rule_template_registrations, every lifecycle step appends a history
// row and a signed system-chain event, and history is never deleted or
// edited — supersession, retirement and reclassification are new states
// recorded against the version.
//
// The registry decides nothing and authorises nothing: a template is
// what work is checked against, and the release gate decides. The gate
// does not read this registry.

import {
  activateRegistration,
  buildRegistration,
  reclassifyRegistration,
  resolveCitations,
  transitionRegistration,
  validateRegistration,
  type RuleTemplateRegistration,
  type TemplateCitation,
} from "../../../core/rule-templates.js";
import { type AppContext, nowIso } from "../context.js";
import { SYSTEM_SCOPE, type Actor } from "../events.js";
import { openRecord, sealRecord } from "../crypto/hash.js";
import { badRequest, conflict, notFound } from "../util.js";
import { newId } from "../util.js";
import { appendEventStore, type Store, type TxStore } from "../db/store.js";
import { getMatterRowAsync } from "./matters.js";

export type { RuleTemplateRegistration, TemplateCitation };

interface RegistrationRow {
  template_id: string;
  version: string;
  kind: string;
  canonical_hash: string;
  template_class: string;
  lifecycle_route: string;
  adoption_ref: string | null;
  supersedes_ref: string | null;
  status: string;
  registered_by: string;
  registered_at: string;
  updated_at: string;
  record_json: string;
  record_hash: string;
}

export interface RegistrationView extends RuleTemplateRegistration {
  recordHash: string;
  integrityVerified: boolean;
}

export interface RuleTemplateHistoryEntry {
  id: string;
  templateId: string;
  version: string;
  eventType: string;
  templateClass: string;
  adoptionRef: string | null;
  actorId: string | null;
  occurredAt: string;
  recordHash: string;
}

interface HistoryRow {
  id: string;
  template_id: string;
  version: string;
  event_type: string;
  template_class: string;
  adoption_ref: string | null;
  actor_id: string | null;
  occurred_at: string;
  record_hash: string;
}

function checkRow(row: RegistrationRow): RegistrationView {
  const { record, valid } = openRecord<RuleTemplateRegistration>(row.record_json, row.record_hash);
  const checked = validateRegistration(record);
  const columnsOk =
    record.templateId === row.template_id &&
    record.version === row.version &&
    record.kind === row.kind &&
    record.canonicalHash === row.canonical_hash &&
    record.templateClass === row.template_class &&
    record.lifecycleRoute === row.lifecycle_route &&
    record.adoptionRef === row.adoption_ref &&
    record.status === row.status;
  return { ...record, recordHash: row.record_hash, integrityVerified: valid && checked.ok && columnsOk };
}

function historyView(row: HistoryRow): RuleTemplateHistoryEntry {
  return {
    id: row.id,
    templateId: row.template_id,
    version: row.version,
    eventType: row.event_type,
    templateClass: row.template_class,
    adoptionRef: row.adoption_ref,
    actorId: row.actor_id,
    occurredAt: row.occurred_at,
    recordHash: row.record_hash,
  };
}

async function appendHistory(tx: TxStore, record: RuleTemplateRegistration, recordHash: string, eventType: string, actor: Actor, now: string): Promise<void> {
  await tx.run(
    "INSERT INTO rule_template_history (id, template_id, version, event_type, template_class, adoption_ref, actor_id, occurred_at, record_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    newId("rth"),
    record.templateId,
    record.version,
    eventType,
    record.templateClass,
    record.adoptionRef,
    actor.userId,
    now,
    recordHash,
  );
}

async function storeRecord(tx: TxStore, record: RuleTemplateRegistration, now: string): Promise<string> {
  const sealed = sealRecord(record);
  await tx.run(
    "UPDATE rule_template_registrations SET kind = ?, canonical_hash = ?, template_class = ?, lifecycle_route = ?, adoption_ref = ?, supersedes_ref = ?, status = ?, record_json = ?, record_hash = ?, updated_at = ? WHERE template_id = ? AND version = ?",
    record.kind,
    record.canonicalHash,
    record.templateClass,
    record.lifecycleRoute,
    record.adoptionRef,
    record.supersedesRef,
    record.status,
    sealed.json,
    sealed.hash,
    now,
    record.templateId,
    record.version,
  );
  return sealed.hash;
}

async function getRow(tx: Store | TxStore, templateId: string, version: string): Promise<RegistrationRow | undefined> {
  return await tx.get<RegistrationRow>("SELECT * FROM rule_template_registrations WHERE template_id = ? AND version = ?", templateId, version);
}

async function allRecords(db: Store | TxStore): Promise<RuleTemplateRegistration[]> {
  const rows = await db.all<RegistrationRow>("SELECT * FROM rule_template_registrations ORDER BY template_id, version");
  return rows.map((row) => checkRow(row));
}

export async function registerRuleTemplateAsync(app: AppContext, input: unknown, actor: Actor): Promise<RegistrationView> {
  const now = nowIso(app);
  const built = buildRegistration(input, { registeredBy: actor.userId ?? "system", registeredAt: now });
  if (!built.ok || !built.value) throw badRequest("RULE_TEMPLATE_INVALID", "The rule template registration is invalid.", { errors: built.errors });
  const record = built.value;
  const db = app.store;
  let recordHash = "";
  await db.transaction(async (tx) => {
    if (await getRow(tx, record.templateId, record.version)) {
      throw conflict("RULE_TEMPLATE_EXISTS", "That template version is already registered; registrations are never edited — register a new version instead.");
    }
    const sealed = sealRecord(record);
    recordHash = sealed.hash;
    await tx.run(
      "INSERT INTO rule_template_registrations (template_id, version, kind, canonical_hash, template_class, lifecycle_route, adoption_ref, supersedes_ref, status, registered_by, registered_at, updated_at, record_json, record_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      record.templateId,
      record.version,
      record.kind,
      record.canonicalHash,
      record.templateClass,
      record.lifecycleRoute,
      record.adoptionRef,
      record.supersedesRef,
      record.status,
      record.registeredBy,
      record.registeredAt,
      now,
      sealed.json,
      sealed.hash,
    );
    await appendHistory(tx, record, sealed.hash, "registered", actor, now);
    await appendEventStore(tx, db.eventKeys, {
      scope: SYSTEM_SCOPE,
      type: "rule_template.registered",
      actor,
      occurredAt: now,
      subjectHash: sealed.hash,
      payload: { templateId: record.templateId, version: record.version, kind: record.kind, templateClass: record.templateClass, lifecycleRoute: record.lifecycleRoute, canonicalHash: record.canonicalHash },
    });
  });
  return { ...record, recordHash, integrityVerified: true };
}

export async function activateRuleTemplateAsync(app: AppContext, templateId: string, version: string, adoptionRef: unknown, actor: Actor): Promise<RegistrationView> {
  const db = app.store;
  const now = nowIso(app);
  let result: RegistrationView | null = null;
  await db.transaction(async (tx) => {
    const row = await getRow(tx, templateId, version);
    if (!row) throw notFound("Rule template version");
    const current = checkRow(row);
    if (!current.integrityVerified) throw badRequest("RULE_TEMPLATE_INTEGRITY_FAILURE", "This registration failed its integrity check and cannot be activated.");
    const activated = activateRegistration(current, adoptionRef);
    if (!activated.ok || !activated.value) throw badRequest("RULE_TEMPLATE_ACTIVATION_REFUSED", "The activation was refused by the registry's lifecycle routing.", { errors: activated.errors });
    // Activating a version supersedes the version of the same template
    // that was in force until now (a recorded state, never a deletion).
    const previous = await tx.get<RegistrationRow>("SELECT * FROM rule_template_registrations WHERE template_id = ? AND status = 'active' AND version <> ?", templateId, version);
    if (previous) {
      const prevRecord = checkRow(previous);
      const superseded = transitionRegistration(prevRecord, "superseded");
      if (superseded.ok && superseded.value) {
        const hash = await storeRecord(tx, superseded.value, now);
        await appendHistory(tx, superseded.value, hash, "superseded", actor, now);
      }
    }
    const hash = await storeRecord(tx, activated.value, now);
    await appendHistory(tx, activated.value, hash, "activated", actor, now);
    await appendEventStore(tx, db.eventKeys, {
      scope: SYSTEM_SCOPE,
      type: "rule_template.activated",
      actor,
      occurredAt: now,
      subjectHash: hash,
      payload: { templateId, version, adoptionRef: activated.value.adoptionRef, lifecycleRoute: activated.value.lifecycleRoute },
    });
    result = { ...activated.value, recordHash: hash, integrityVerified: true };
  });
  if (!result) throw notFound("Rule template version");
  return result;
}

export async function retireRuleTemplateAsync(app: AppContext, templateId: string, version: string, actor: Actor): Promise<RegistrationView> {
  return await transitionRuleTemplateAsync(app, templateId, version, "retired", actor);
}

async function transitionRuleTemplateAsync(app: AppContext, templateId: string, version: string, toStatus: "retired", actor: Actor): Promise<RegistrationView> {
  const db = app.store;
  const now = nowIso(app);
  let result: RegistrationView | null = null;
  await db.transaction(async (tx) => {
    const row = await getRow(tx, templateId, version);
    if (!row) throw notFound("Rule template version");
    const current = checkRow(row);
    if (!current.integrityVerified) throw badRequest("RULE_TEMPLATE_INTEGRITY_FAILURE", "This registration failed its integrity check.");
    const moved = transitionRegistration(current, toStatus);
    if (!moved.ok || !moved.value) throw badRequest("RULE_TEMPLATE_TRANSITION_REFUSED", "That lifecycle transition is not available for this registration.", { errors: moved.errors });
    const hash = await storeRecord(tx, moved.value, now);
    await appendHistory(tx, moved.value, hash, toStatus, actor, now);
    await appendEventStore(tx, db.eventKeys, {
      scope: SYSTEM_SCOPE,
      type: `rule_template.${toStatus}`,
      actor,
      occurredAt: now,
      subjectHash: hash,
      payload: { templateId, version, status: toStatus },
    });
    result = { ...moved.value, recordHash: hash, integrityVerified: true };
  });
  if (!result) throw notFound("Rule template version");
  return result;
}

export async function reclassifyRuleTemplateAsync(app: AppContext, templateId: string, version: string, newClass: unknown, adoptionRef: unknown, actor: Actor): Promise<RegistrationView> {
  const db = app.store;
  const now = nowIso(app);
  let result: RegistrationView | null = null;
  await db.transaction(async (tx) => {
    const row = await getRow(tx, templateId, version);
    if (!row) throw notFound("Rule template version");
    const current = checkRow(row);
    if (!current.integrityVerified) throw badRequest("RULE_TEMPLATE_INTEGRITY_FAILURE", "This registration failed its integrity check.");
    const changed = reclassifyRegistration(current, newClass, adoptionRef);
    if (!changed.ok || !changed.value) throw badRequest("RULE_TEMPLATE_RECLASSIFICATION_REFUSED", "The reclassification was refused: a class change is an RFC-028 act.", { errors: changed.errors });
    const hash = await storeRecord(tx, changed.value, now);
    await appendHistory(tx, changed.value, hash, "reclassified", actor, now);
    await appendEventStore(tx, db.eventKeys, {
      scope: SYSTEM_SCOPE,
      type: "rule_template.reclassified",
      actor,
      occurredAt: now,
      subjectHash: hash,
      payload: { templateId, version, fromClass: current.templateClass, toClass: changed.value.templateClass, adoptionRef },
    });
    result = { ...changed.value, recordHash: hash, integrityVerified: true };
  });
  if (!result) throw notFound("Rule template version");
  return result;
}

export async function getRuleTemplateAsync(db: Store, templateId: string): Promise<{ templateId: string; versions: RegistrationView[]; history: RuleTemplateHistoryEntry[] } | null> {
  const rows = await db.all<RegistrationRow>("SELECT * FROM rule_template_registrations WHERE template_id = ? ORDER BY registered_at, version", templateId);
  if (rows.length === 0) return null;
  const history = await db.all<HistoryRow>("SELECT * FROM rule_template_history WHERE template_id = ? ORDER BY occurred_at, id", templateId);
  return { templateId, versions: rows.map((row) => checkRow(row)), history: history.map(historyView) };
}

export async function listRuleTemplatesAsync(db: Store, filters: { kind?: string; status?: string }): Promise<RegistrationView[]> {
  const clauses: string[] = [];
  const params: string[] = [];
  if (filters.kind) {
    clauses.push("kind = ?");
    params.push(filters.kind);
  }
  if (filters.status) {
    clauses.push("status = ?");
    params.push(filters.status);
  }
  const where = clauses.length > 0 ? ` WHERE ${clauses.join(" AND ")}` : "";
  const rows = await db.all<RegistrationRow>(`SELECT * FROM rule_template_registrations${where} ORDER BY template_id, version`, ...params);
  return rows.map((row) => checkRow(row));
}

export async function resolveRuleTemplateCitationsAsync(db: Store, citations: unknown) {
  const records = await allRecords(db);
  return resolveCitations(citations, records);
}

interface MatterCitationRow {
  template_id: string;
  version: string;
  canonical_hash: string;
  cited_by: string | null;
  cited_at: string;
}

export async function recordMatterRuleCitationsAsync(app: AppContext, matterId: string, citations: unknown, actor: Actor): Promise<{ citations: TemplateCitation[] }> {
  const db = app.store;
  await getMatterRowAsync(db, matterId);
  if (!Array.isArray(citations) || citations.length === 0) throw badRequest("CITATIONS_REQUIRED", "Send at least one template citation to record.");
  const records = await allRecords(db);
  const report = resolveCitations(citations, records);
  if (!report.conformant) throw badRequest("CITATION_NON_CONFORMANT", "A citation does not resolve to a registered template version.", { problems: report.problems });
  const notInForce = report.results.filter((r) => !r.inForce).map((r) => `citation ${r.citation.templateId}@${r.citation.version}: template version is not in force`);
  if (notInForce.length > 0) throw badRequest("CITATION_NON_CONFORMANT", "A citation names a template version that is not in force.", { problems: notInForce });
  const now = nowIso(app);
  const recorded: TemplateCitation[] = [];
  await db.transaction(async (tx) => {
    for (const citation of citations as TemplateCitation[]) {
      const existing = await tx.get("SELECT 1 FROM matter_rule_citations WHERE matter_id = ? AND template_id = ? AND version = ?", matterId, citation.templateId, citation.version);
      if (existing) continue;
      await tx.run(
        "INSERT INTO matter_rule_citations (id, matter_id, template_id, version, canonical_hash, cited_by, cited_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        newId("rtc"),
        matterId,
        citation.templateId,
        citation.version,
        citation.canonicalHash,
        actor.userId,
        now,
      );
      recorded.push(citation);
    }
  });
  void recorded;
  const set = await listMatterRuleCitationsAsync(db, matterId);
  return { citations: set.citations };
}

export async function listMatterRuleCitationsAsync(db: Store, matterId: string) {
  await getMatterRowAsync(db, matterId);
  const rows = await db.all<MatterCitationRow>("SELECT * FROM matter_rule_citations WHERE matter_id = ? ORDER BY cited_at, id", matterId);
  const citations: TemplateCitation[] = rows.map((row) => ({ templateId: row.template_id, version: row.version, canonicalHash: row.canonical_hash }));
  const records = await allRecords(db);
  const report = resolveCitations(citations, records);
  return { matterId, citations, report };
}
