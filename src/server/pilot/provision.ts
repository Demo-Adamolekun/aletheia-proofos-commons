// SPDX-License-Identifier: MPL-2.0
// Pilot provisioning (v23 Phase 7, F14).
//
// `aletheia pilot-provision <institution>` provisions ONE institution's
// pilot instance under the OWNER-approved defaults (2026-12-01, decision
// item 8): a separate database, keys and key service per institution;
// four named accounts to start (1 caseworker, 2 reviewers, 1 auditor)
// issued ONLY through Phase 5 single-use enrolment invite links; MFA
// (TOTP minimum, passkey preferred) mandatory for reviewers; the demo
// seed is the same three synthetic matters as the public demo; instance
// lifetime is the pilot charter period, after which the instance is
// exported and destroyed with a signed purge event (Phase 6 machinery);
// NO shared passwords anywhere.
//
// Advisor option (OWNER amendment, 2026-12-01): the provisioner accepts
// template (the default, unchanged behaviour) or the option presented to
// the user as "Aletheia AI (Anthropic-backed)". The internal configuration
// stays ALETHEIA_ADVISOR=anthropic and the AdvisorSource kind stays
// "anthropic" — neither is renamed — and provenance keeps showing the
// actual provider and model. An instance provisioned with that advisor
// is designated the "Aletheia AI Pilot" configuration (OWNER decision,
// 2026-12-01). The anthropic choice FAILS CLOSED at provision time when
// no key source is present: the institution's own ANTHROPIC_API_KEY, or,
// for Replit-hosted instances, the Replit AI Integrations variables
// (AI_INTEGRATIONS_ANTHROPIC_API_KEY / AI_INTEGRATIONS_ANTHROPIC_BASE_URL,
// mapped to ANTHROPIC_API_KEY / ALETHEIA_ANTHROPIC_BASE_URL). A key value
// is never written into the provisioning record, the repo, or any log.
//
// PRV-2 (closes staging gaps G1/G3): separation is CHECKED, not assumed,
// and the record states what was actually provisioned against.
// provisionPilotInstanceAsync runs a pre-flight before it creates
// anything: it refuses (fail closed, named errors below) when the
// connected database already hosts the public demo (any @demo.invalid
// account) or any OTHER institution's pilot tenant, and it refuses when
// the connected database's identity or the live signing key's
// fingerprint cannot be established. The provisioning record carries
// both captured facts (connectedDatabase / liveSigningKey) alongside
// the plan's intended database name, so a record issued for the wrong
// database is impossible without the error being visible in the record
// itself.

import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AppContext } from "../context.js";
import type { Role } from "../auth/permissions.js";
import { createUserAsync } from "../auth/users.js";
import { issueEnrolmentTokenTx } from "../auth/enrolment.js";
import { createMatterAsync } from "../domain/matters.js";

export type PilotAdvisorChoice = "template" | "anthropic";
export type PilotKeySourceKind = "institution-api-key" | "replit-ai-integrations";

export interface PilotAdvisorResolution {
  /** Internal adapter id — never renamed ("template" | "anthropic"). */
  advisor: PilotAdvisorChoice;
  /** How the provisioning record states the advisor. */
  advisorLabel: "template" | "Aletheia AI (Anthropic-backed)";
  /** Configuration name, or null for the standard configuration. */
  configurationName: "Aletheia AI Pilot" | null;
  keySourceKind: PilotKeySourceKind | null;
  /** Environment for the instance. Contains the key VALUE only when a
   *  key source was resolved; callers must never print or persist it in
   *  the provisioning record (see pilotProvisionRecord). */
  instanceEnv: Record<string, string>;
}

export const PILOT_ADVISOR_FAILURE_MESSAGE =
  "pilot-provision: the Aletheia AI (Anthropic-backed) advisor was selected but no key source is present. " +
  "Set the institution's ANTHROPIC_API_KEY (environment/secret store), or, for a Replit-hosted instance, " +
  "the Replit AI Integrations variables AI_INTEGRATIONS_ANTHROPIC_API_KEY / AI_INTEGRATIONS_ANTHROPIC_BASE_URL. " +
  "Provisioning has stopped and no instance was created.";

/**
 * Resolve the advisor choice against an environment. Pure: throws with
 * PILOT_ADVISOR_FAILURE_MESSAGE before anything is provisioned when the
 * anthropic choice has no key source (fail closed, no half-provisioned
 * instance).
 */
export function resolvePilotAdvisor(choice: PilotAdvisorChoice, env: NodeJS.ProcessEnv): PilotAdvisorResolution {
  if (choice === "template") {
    return { advisor: "template", advisorLabel: "template", configurationName: null, keySourceKind: null, instanceEnv: { ALETHEIA_ADVISOR: "template" } };
  }
  const own = env["ANTHROPIC_API_KEY"];
  if (own) {
    return {
      advisor: "anthropic",
      advisorLabel: "Aletheia AI (Anthropic-backed)",
      configurationName: "Aletheia AI Pilot",
      keySourceKind: "institution-api-key",
      instanceEnv: { ALETHEIA_ADVISOR: "anthropic", ANTHROPIC_API_KEY: own },
    };
  }
  const replitKey = env["AI_INTEGRATIONS_ANTHROPIC_API_KEY"];
  if (replitKey) {
    const instanceEnv: Record<string, string> = { ALETHEIA_ADVISOR: "anthropic", ANTHROPIC_API_KEY: replitKey };
    const base = env["AI_INTEGRATIONS_ANTHROPIC_BASE_URL"];
    if (base) instanceEnv["ALETHEIA_ANTHROPIC_BASE_URL"] = base;
    return {
      advisor: "anthropic",
      advisorLabel: "Aletheia AI (Anthropic-backed)",
      configurationName: "Aletheia AI Pilot",
      keySourceKind: "replit-ai-integrations",
      instanceEnv,
    };
  }
  throw new Error(PILOT_ADVISOR_FAILURE_MESSAGE);
}

/** PRV-2 named pre-flight failures. The provisioning CLI surfaces these
 *  verbatim; each one means nothing was created. */
export const PILOT_TARGET_HOSTS_DEMO = "PILOT_TARGET_HOSTS_DEMO";
export const PILOT_TARGET_HOSTS_OTHER_INSTITUTION = "PILOT_TARGET_HOSTS_OTHER_INSTITUTION";
export const PILOT_TARGET_IDENTITY_UNAVAILABLE = "PILOT_TARGET_IDENTITY_UNAVAILABLE";

/**
 * What a provisioning run actually provisioned against (PRV-2, gap G3):
 * the connected database's identity AS THE DATABASE ITSELF REPORTS IT
 * (Postgres `current_database()`; for the test-only SQLite store, the
 * database file from `PRAGMA database_list`) and the deployment's live
 * signing key (key id + SHA-256 fingerprint of the raw public key) from
 * the release signer's active key metadata — the same signer instance
 * that signs the deployment's events and release records.
 */
export interface PilotTargetIdentity {
  connectedDatabase: { kind: "postgres" | "sqlite"; name: string };
  liveSigningKey: { keyId: string; fingerprint: string };
}

function pilotTargetIdentityError(detail: string): Error {
  return new Error(
    `pilot-provision: ${PILOT_TARGET_IDENTITY_UNAVAILABLE}: the connected database identity or the live signing key could not be established (${detail}). ` +
      "Provisioning has stopped and no instance was created.",
  );
}

/**
 * Capture the target identity from the live connections. Fail closed:
 * any failure — the database does not answer its own identity query,
 * the SQLite store has no database file, the signer has no active key —
 * throws PILOT_TARGET_IDENTITY_UNAVAILABLE rather than letting a record
 * be issued with the identity left blank.
 */
export async function resolvePilotTargetIdentity(app: Pick<AppContext, "store" | "releaseSigner">): Promise<PilotTargetIdentity> {
  const store = app.store;
  let connectedDatabase: PilotTargetIdentity["connectedDatabase"];
  try {
    if (store.kind === "postgres") {
      const row = await store.get<{ database_name: string }>("SELECT current_database() AS database_name");
      if (!row?.database_name) throw new Error("current_database() returned no name");
      connectedDatabase = { kind: "postgres", name: row.database_name };
    } else {
      const rows = await store.all<{ name: string; file: string }>("PRAGMA database_list");
      const main = rows.find((r) => r.name === "main");
      if (!main?.file) throw new Error("the SQLite store reports no database file (in-memory database)");
      connectedDatabase = { kind: "sqlite", name: main.file };
    }
  } catch (error) {
    throw pilotTargetIdentityError(error instanceof Error ? error.message : String(error));
  }
  let meta: { keyId: string; fingerprint: string };
  try {
    meta = app.releaseSigner.activeKeyMetadata();
  } catch (error) {
    throw pilotTargetIdentityError(error instanceof Error ? error.message : String(error));
  }
  if (!meta?.keyId || !meta?.fingerprint) throw pilotTargetIdentityError("the release signer reports no active key metadata");
  return { connectedDatabase, liveSigningKey: { keyId: meta.keyId, fingerprint: meta.fingerprint } };
}

/**
 * PRV-2 pre-flight (gap G1): verify, BEFORE anything is created, that
 * the connected database is a legitimate provisioning target — it must
 * not already host the public demo or any other institution's pilot
 * tenant — and capture the target identity for the record (gap G3).
 * Returns the identity on success; throws a named error otherwise and
 * nothing has been created.
 */
export async function assertPilotProvisionTarget(app: Pick<AppContext, "store" | "releaseSigner">, plan: PilotProvisionPlan): Promise<PilotTargetIdentity> {
  const store = app.store;
  const demo = await store.get<{ n: number }>("SELECT COUNT(*) AS n FROM users WHERE email LIKE '%@demo.invalid'");
  if (Number(demo?.n ?? 0) > 0) {
    throw new Error(
      `pilot-provision: ${PILOT_TARGET_HOSTS_DEMO}: the connected database already hosts the public demo (@demo.invalid accounts are present). ` +
        "Pilot instances are provisioned only into a separate deployment with its own database. Provisioning has stopped and no instance was created.",
    );
  }
  const others = await store.all<{ id: string }>("SELECT id FROM tenants WHERE id LIKE 'pilot-%' AND id <> ?", plan.tenantId);
  if (others.length > 0) {
    throw new Error(
      `pilot-provision: ${PILOT_TARGET_HOSTS_OTHER_INSTITUTION}: the connected database already hosts another institution's pilot tenant (${others.map((o) => o.id).join(", ")}). ` +
        "Each institution is provisioned into its own deployment and database. Provisioning has stopped and no instance was created.",
    );
  }
  return resolvePilotTargetIdentity(app);
}

export function pilotSlug(institution: string): string {
  const slug = institution.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  if (!slug) throw new Error("pilot-provision: an institution name that yields a non-empty slug is required");
  return slug;
}

export interface PilotAccountSpec {
  email: string;
  displayName: string;
  roles: Role[];
  /** Reviewers: MFA is mandatory (TOTP minimum, passkey preferred). */
  mfaRequired: boolean;
  enrolment: "single-use-invite-link-only";
}

export interface PilotProvisionPlan {
  institution: string;
  slug: string;
  tenantId: string;
  /** Separate database / keys / key service per institution. */
  databaseName: string;
  keyDirName: string;
  keyService: string;
  accounts: PilotAccountSpec[];
  seedMatterTitles: string[];
  lifetime: string;
  endOfLife: string;
  advisor: PilotAdvisorResolution;
}

/** The same three synthetic matters the public demo seeds (cli.ts seed-demo). */
export const PILOT_SEED_MATTERS = [
  {
    title: "SYNTHETIC: Notice to quit — habitability dispute",
    category: "housing" as const,
    clientName: "Jordan Example",
    description:
      "SYNTHETIC DEMONSTRATION RECORD. Tenant received a 14-day notice after reporting no heat for three weeks. Lease and repair requests on file. Client phone 555-201-3344.",
  },
  {
    title: "SYNTHETIC: SNAP benefits reduction",
    category: "public_benefits" as const,
    clientName: "Taylor Sample",
    description: "SYNTHETIC DEMONSTRATION RECORD. Household benefits reduced after a reported income change that the client disputes.",
  },
  {
    title: "SYNTHETIC: Professional licensing — accommodation decision",
    category: "licensing" as const,
    clientName: "Alexandra Fictional",
    description: "SYNTHETIC DEMONSTRATION RECORD. Fictional applicant Alexandra Fictional asked the fictional Meridian State Board of Professional Licensing for extra time on its licensing examination, supported by a fictional evaluation summary (processing speed at the 2nd percentile). The board's staff must send her a written decision letter. Applicant phone 555-014-2287 (fictional).",
  },
] as const;

export function buildPilotProvisionPlan(institution: string, advisor: PilotAdvisorResolution): PilotProvisionPlan {
  const slug = pilotSlug(institution);
  const account = (local: string, displayName: string, roles: Role[]): PilotAccountSpec => ({
    email: `${local}@${slug}.pilot.invalid`,
    displayName,
    roles,
    mfaRequired: roles.includes("reviewer"),
    enrolment: "single-use-invite-link-only",
  });
  return {
    institution,
    slug,
    tenantId: `pilot-${slug}`,
    databaseName: `aletheia_pilot_${slug.replace(/-/g, "_")}`,
    keyDirName: `pilots/${slug}/keys`,
    keyService: `separate key service for pilot-${slug} (own token/keys; never the public demo's)`,
    accounts: [
      account("caseworker", "Pilot Caseworker", ["caseworker"]),
      account("reviewer1", "Pilot Reviewer One", ["reviewer"]),
      account("reviewer2", "Pilot Reviewer Two", ["reviewer"]),
      account("auditor", "Pilot Auditor", ["auditor"]),
    ],
    seedMatterTitles: PILOT_SEED_MATTERS.map((m) => m.title),
    lifetime: "pilot charter period",
    endOfLife: "export-and-destroy at the end of the charter period, with a signed purge event (Phase 6 crypto-shred machinery)",
    advisor,
  };
}

/**
 * The provisioning record. States which advisor the instance runs and,
 * for the Aletheia AI Pilot configuration, the key-source KIND — never a
 * key value, never an enrolment token. PRV-2: it also states what the
 * run actually provisioned against — the connected database identity
 * and the live signing key's fingerprint, captured at provision time
 * by the pre-flight — next to the plan's intended database name, so
 * the record cannot silently describe a different database than the
 * one the tenant was created in.
 */
export function pilotProvisionRecord(plan: PilotProvisionPlan, provisionedAt: string, target: PilotTargetIdentity) {
  return {
    format: "aletheia.pilot-provision/v1",
    institution: plan.institution,
    slug: plan.slug,
    tenantId: plan.tenantId,
    provisionedAt,
    database: plan.databaseName,
    connectedDatabase: target.connectedDatabase,
    liveSigningKey: target.liveSigningKey,
    keyDir: plan.keyDirName,
    keyService: plan.keyService,
    advisor: plan.advisor.advisorLabel,
    ...(plan.advisor.configurationName ? { configurationName: plan.advisor.configurationName } : {}),
    ...(plan.advisor.keySourceKind ? { keySourceKind: plan.advisor.keySourceKind } : {}),
    accounts: plan.accounts.map((a) => ({ email: a.email, displayName: a.displayName, roles: a.roles, mfaRequired: a.mfaRequired, enrolment: a.enrolment })),
    seedMatters: plan.seedMatterTitles,
    lifetime: plan.lifetime,
    endOfLife: plan.endOfLife,
    sharedPasswords: false,
  };
}

export interface PilotInvite {
  email: string;
  roles: Role[];
  token: string;
  expiresAt: string;
}

export interface PilotProvisionResult {
  record: ReturnType<typeof pilotProvisionRecord>;
  invites: PilotInvite[];
  matterReferences: string[];
}

/**
 * Apply a plan to a deployment: FIRST the PRV-2 pre-flight
 * (assertPilotProvisionTarget) verifies the connected database is a
 * legitimate target and captures its identity and the live signing
 * key's fingerprint — if the pre-flight refuses, nothing is created.
 * Then create the pilot tenant, the four named
 * accounts with UNUSABLE random passwords plus one single-use invite
 * token each (Phase 5 enrolment — the provisioner never knows a usable
 * credential), reviewer MFA recorded on the account and enforced by the
 * sign-in path (PRV-1), and the three
 * synthetic seed matters owned by the pilot caseworker in the pilot
 * tenant. Invite tokens are returned to the caller exactly once (the CLI
 * prints the links); they are never part of the record.
 */
export async function provisionPilotInstanceAsync(app: AppContext, plan: PilotProvisionPlan, now: Date): Promise<PilotProvisionResult> {
  const target = await assertPilotProvisionTarget(app, plan);
  const store = app.store;
  const nowIso = now.toISOString();
  await store.run("INSERT OR IGNORE INTO tenants (id, display_name, created_at) VALUES (?, ?, ?)", plan.tenantId, plan.institution, nowIso);
  const invites: PilotInvite[] = [];
  let caseworkerId = "";
  for (const spec of plan.accounts) {
    const user = await createUserAsync(
      app,
      {
        email: spec.email,
        displayName: spec.displayName,
        roles: spec.roles,
        password: randomBytes(24).toString("base64url") + randomBytes(24).toString("base64url"),
        passwordChangeRequired: true,
        // PRV-1: the plan's mfaRequired flag is now recorded on the account
        // itself, where the sign-in path enforces it (previously it existed
        // only in this plan and the provisioning record — staging gap G2).
        mfaRequired: spec.mfaRequired,
      },
      { kind: "system", userId: null },
    );
    await store.run("INSERT OR IGNORE INTO user_tenants (user_id, tenant_id, granted_at) VALUES (?, ?, ?)", user.id, plan.tenantId, nowIso);
    const issued = await store.transaction(async (tx) => issueEnrolmentTokenTx(tx, user.id, "invite", now));
    invites.push({ email: spec.email, roles: spec.roles, token: issued.token, expiresAt: issued.expiresAt });
    if (spec.roles.includes("caseworker")) caseworkerId = user.id;
  }
  const matterReferences: string[] = [];
  for (const m of PILOT_SEED_MATTERS) {
    const matter = await createMatterAsync(app, { ...m, isSynthetic: true }, { kind: "user", userId: caseworkerId });
    matterReferences.push(matter.reference);
  }
  return { record: pilotProvisionRecord(plan, nowIso, target), invites, matterReferences };
}

/** Write the provisioning record under <baseDir>/<slug>/provision-record.json. */
export function writePilotProvisionRecord(baseDir: string, result: PilotProvisionResult): string {
  const dir = join(baseDir, result.record.slug);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "provision-record.json");
  writeFileSync(path, `${JSON.stringify(result.record, null, 2)}\n`, { mode: 0o600 });
  return path;
}
