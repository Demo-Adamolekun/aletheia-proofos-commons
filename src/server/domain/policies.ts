// Versioned release policies. A version is immutable once created (database trigger). Activation
// is a separate append-only record. The gate always evaluates against the active version, and an
// approval is only valid under the exact policy version it was given under.

import { defaultPolicyDefinition, validatePolicyDefinition, type PolicyDefinition } from "../../../core/policy.js";
import { type AppContext, nowIso } from "../context.js";
import { SYSTEM_SCOPE, type Actor } from "../events.js";
import { openRecord, recordHash, sealRecord } from "../crypto/hash.js";
import { badRequest, notFound, ServiceUnavailableError } from "../util.js";
import { appendEventStore, type Store, type TxStore } from "../db/store.js";

export const RELEASE_POLICY_ID = "release-policy";

export interface PolicyVersionRecord {
  schema: "aletheia.policy-version/v1";
  policyId: string;
  version: number;
  definition: PolicyDefinition;
  definitionHash: string;
  createdBy: string | null;
  createdAt: string;
}

export interface ActivePolicy {
  policyId: string;
  version: number;
  definition: PolicyDefinition;
  definitionHash: string;
  recordHash: string;
  record: PolicyVersionRecord;
  /** Stored record is canonical, hashes to its stored hash, and its definition hashes to definitionHash. */
  integrityVerified: boolean;
  activatedAt: string;
}

interface VersionRow {
  policy_id: string;
  version: number;
  definition_hash: string;
  record_json: string;
  record_hash: string;
  created_at: string;
}

function checkVersionRow(row: VersionRow): { record: PolicyVersionRecord; integrityVerified: boolean } {
  const { record, valid } = openRecord<PolicyVersionRecord>(row.record_json, row.record_hash);
  let defOk = false;
  try {
    defOk = recordHash(record.definition) === record.definitionHash && record.definitionHash === row.definition_hash;
  } catch {
    defOk = false;
  }
  const columnsOk = record.policyId === row.policy_id && record.version === Number(row.version);
  return { record, integrityVerified: valid && defOk && columnsOk };
}

// ---------------------------------------------------------------------------
// Async-only (v21 Postgres cutover, V18-OPS-001, ADR 010): every function
// here runs on `app.store` (Postgres by default; SqliteStore fallback)
// with SERIALIZABLE transactions and the async event append
// (appendEventStore). The sync SQLite variants were deleted in v21; there
// is no sync path left in this file.
// ---------------------------------------------------------------------------
export async function createPolicyVersionAsync(app: AppContext, policyId: string, definition: unknown, actor: Actor): Promise<PolicyVersionRecord> {
  const db = app.store;
  const checked = validatePolicyDefinition(definition);
  if (!checked.ok) throw badRequest("POLICY_INVALID", "The policy definition is invalid.", { errors: checked.errors });
  const now = nowIso(app);
  return await db.transaction(async (tx) => {
    if (!await tx.get("SELECT 1 FROM policies WHERE id = ?", policyId)) {
      await tx.run("INSERT INTO policies (id, name, created_at) VALUES (?, ?, ?)", policyId, checked.value.name, now);
    }
    const max = await tx.get<{ v: number | null }>("SELECT MAX(version) AS v FROM policy_versions WHERE policy_id = ?", policyId);
    const version = Number(max?.v ?? 0) + 1;
    const record: PolicyVersionRecord = {
      schema: "aletheia.policy-version/v1",
      policyId,
      version,
      definition: checked.value,
      definitionHash: recordHash(checked.value),
      createdBy: actor.userId,
      createdAt: now,
    };
    const sealed = sealRecord(record);
    await tx.run(
      "INSERT INTO policy_versions (policy_id, version, definition_hash, record_json, record_hash, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      policyId,
      version,
      record.definitionHash,
      sealed.json,
      sealed.hash,
      actor.userId,
      now,
    );
    await appendEventStore(tx, db.eventKeys, {
      scope: SYSTEM_SCOPE,
      type: "policy.version_created",
      actor,
      occurredAt: now,
      subjectHash: sealed.hash,
      payload: { policyId, version, definitionHash: record.definitionHash, recordHash: sealed.hash },
    });
    return record;
  });
}
export async function activatePolicyVersionAsync(app: AppContext, policyId: string, version: number, actor: Actor): Promise<ActivePolicy> {
  const db = app.store;
  const now = nowIso(app);
  await db.transaction(async (tx) => {
    const row = await tx.get<VersionRow>("SELECT * FROM policy_versions WHERE policy_id = ? AND version = ?", policyId, version);
    if (!row) throw notFound("Policy version");
    if (!checkVersionRow(row).integrityVerified) throw badRequest("POLICY_INTEGRITY_FAILURE", "This policy version failed its integrity check and cannot be activated.");
    await tx.run("INSERT INTO policy_activations (policy_id, version, activated_by, activated_at) VALUES (?, ?, ?, ?)", policyId, version, actor.userId, now);
    await appendEventStore(tx, db.eventKeys, {
      scope: SYSTEM_SCOPE,
      type: "policy.activated",
      actor,
      occurredAt: now,
      subjectHash: row.record_hash,
      payload: { policyId, version, definitionHash: row.definition_hash },
    });
  });
  return await getActivePolicyAsync(db, policyId);
}
export async function getActivePolicyAsync(db: Store | TxStore, policyId = RELEASE_POLICY_ID): Promise<ActivePolicy> {
  const activation = await db.get<{ version: number; activated_at: string }>(
    "SELECT version, activated_at FROM policy_activations WHERE policy_id = ? ORDER BY seq DESC LIMIT 1",
    policyId,
  );
  if (!activation) throw new ServiceUnavailableError("POLICY_UNAVAILABLE", "No release policy is active, so no protected action can be authorized.");
  const row = await db.get<VersionRow>("SELECT * FROM policy_versions WHERE policy_id = ? AND version = ?", policyId, activation.version);
  if (!row) throw new ServiceUnavailableError("POLICY_UNAVAILABLE", "The active policy version is missing.");
  const { record, integrityVerified } = checkVersionRow(row);
  return {
    policyId,
    version: Number(row.version),
    definition: record.definition,
    definitionHash: row.definition_hash,
    recordHash: row.record_hash,
    record,
    integrityVerified,
    activatedAt: activation.activated_at,
  };
}
export async function getPolicyVersionAsync(db: Store | TxStore, policyId: string, version: number): Promise<{ record: PolicyVersionRecord; recordHash: string; integrityVerified: boolean } | null> {
  const row = await db.get<VersionRow>("SELECT * FROM policy_versions WHERE policy_id = ? AND version = ?", policyId, version);
  if (!row) return null;
  const { record, integrityVerified } = checkVersionRow(row);
  return { record, recordHash: row.record_hash, integrityVerified };
}
export async function listPolicyVersionsAsync(db: Store | TxStore, policyId = RELEASE_POLICY_ID) {
  const active = await db.get<{ version: number }>("SELECT version FROM policy_activations WHERE policy_id = ? ORDER BY seq DESC LIMIT 1", policyId);
  return (await db.all<VersionRow>("SELECT * FROM policy_versions WHERE policy_id = ? ORDER BY version DESC", policyId)).map((row) => {
    const { record, integrityVerified } = checkVersionRow(row);
    return {
      policyId,
      version: Number(row.version),
      name: record.definition?.name ?? "(unreadable)",
      definitionHash: row.definition_hash,
      recordHash: row.record_hash,
      createdBy: record.createdBy ?? null,
      createdAt: row.created_at,
      active: active ? Number(active.version) === Number(row.version) : false,
      integrityVerified,
    };
  });
}
export async function installDefaultPolicyAsync(app: AppContext, actor: Actor): Promise<ActivePolicy> {
  const db = app.store;
  await createPolicyVersionAsync(app, RELEASE_POLICY_ID, defaultPolicyDefinition(), actor);
  return await activatePolicyVersionAsync(app, RELEASE_POLICY_ID, 1, actor);
}
