// Test/operator fixture: seed a complete, releasable scenario directly in
// PostgreSQL, using the same sealed records and signed chain events the
// HTTP workflow creates. Used by tests/integration/postgres-gate.test.ts
// and scripts/ops-pg-gate-check.mjs. Synthetic data only.
//
// The scenario mirrors tests/helpers/harness.ts preparedNotice():
//   * caseworker proposes + submits a send_client_notice action
//   * reviewer1 clears the redaction review and approves (1 approval, the
//     default policy's requirement for client notices; consent not required)
//   * content has no redaction findings, so an empty acknowledgement list is valid
// Content is stored ENVELOPE-ONLY (no plaintext `contents` row), as in
// production-shaped config (migrations/pg/007 drops the FKs that forced one).

import { defaultPolicyDefinition } from "../../../core/policy.js";
import type { PgTxClient } from "../db/postgres.js";
import type { PostgresDatabase } from "../db/postgres.js";
import type { KeyStore } from "../crypto/keystore.js";
import { encryptContent, type ContentKek } from "../crypto/envelope.js";
import { sealRecord } from "../crypto/hash.js";
import { sha256Hex } from "../crypto/hash.js";
import { newId } from "../util.js";
import { appendEventPg } from "./events-pg.js";
import type { ApprovalRecord } from "../domain/approvals.js";
import type { RedactionReviewRecord } from "../domain/redaction-reviews.js";
import type { PolicyVersionRecord } from "../domain/policies.js";

export const PG_FIXTURE_CONTENT =
  "Dear Jordan Example,\n\nWe reviewed the notice you received.\n\nPlease keep all documents. This is synthetic demonstration text.";

export interface PgGateFixture {
  caseworkerId: string;
  reviewerId: string;
  matterId: string;
  actionId: string;
  contentHash: string;
}

export interface PgFixtureDeps {
  pg: PostgresDatabase;
  /** Event-attestation keystore. */
  eventKeys: KeyStore;
  contentKek: ContentKek;
}

export async function seedPgGateFixture(deps: PgFixtureDeps, opts: { approve?: boolean; review?: boolean } = {}): Promise<PgGateFixture> {
  const { pg, eventKeys, contentKek } = deps;
  const t0 = Date.now();
  const iso = (ms: number) => new Date(ms).toISOString();
  const caseworkerId = newId("usr");
  const reviewerId = newId("usr");
  const matterId = newId("mat");
  const actionId = newId("act");
  // Content is unique per fixture (same base text, distinct letters-only
  // suffix) so the envelope row's sha256 primary key never collides
  // between fixtures in one database. Letters only: no redaction findings.
  const suffix = Array.from({ length: 12 }, () => "ABCDEFGHIJKLMNOPQRSTUVWXYZ"[Math.floor(Math.random() * 26)]).join("");
  const content = `${PG_FIXTURE_CONTENT}\nFixture ${suffix}.`;
  const contentHash = sha256Hex(content);
  const sys = { kind: "system" as const, userId: null };

  await pg.transaction(async (client: PgTxClient) => {
    // Users + roles (emails are unique per fixture: the test DB is shared and append-only).
    for (const [id, email, name, role] of [
      [caseworkerId, `caseworker-pg-${caseworkerId.slice(4, 12)}@test.invalid`, "Casey Caseworker", "caseworker"],
      [reviewerId, `reviewer-pg-${reviewerId.slice(4, 12)}@test.invalid`, "Riley Reviewer", "reviewer"],
    ] as const) {
      await client.query(
        "INSERT INTO users (id, email, display_name, password_hash, status, created_at, updated_at) VALUES ($1,$2,$3,'x','active',$4,$4)",
        [id, email, name, iso(t0)],
      );
      await client.query("INSERT INTO user_roles (user_id, role, granted_by, granted_at) VALUES ($1,$2,$3,$4)", [id, role, null, iso(t0)]);
    }

    // Default policy v1 + activation, with system-chain attestations.
    // Idempotent: the policy is a singleton per database, and later fixtures
    // in the same run (or re-run) reuse the already-active version. The
    // activation timestamp stays the first seed's, which is still before
    // every approval this fixture creates.
    const policyExists = (await client.query("SELECT 1 FROM policies WHERE id = $1", ["release-policy"])).rows.length > 0;
    if (!policyExists) {
      const definition = defaultPolicyDefinition();
      const policyRecord: PolicyVersionRecord = {
        schema: "aletheia.policy-version/v1",
        policyId: "release-policy",
        version: 1,
        definition,
        definitionHash: sealRecord(definition).hash,
        createdBy: null,
        createdAt: iso(t0),
      };
      const policySealed = sealRecord(policyRecord);
      await client.query("INSERT INTO policies (id, name, created_at) VALUES ($1,$2,$3)", ["release-policy", definition.name, iso(t0)]);
      await client.query(
        "INSERT INTO policy_versions (policy_id, version, definition_hash, record_json, record_hash, created_by, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)",
        ["release-policy", 1, policyRecord.definitionHash, policySealed.json, policySealed.hash, null, iso(t0)],
      );
      await appendEventPg(client, eventKeys, {
        scope: "system", type: "policy.version_created", actor: sys, occurredAt: iso(t0),
        subjectHash: policySealed.hash,
        payload: { policyId: "release-policy", version: 1, definitionHash: policyRecord.definitionHash, recordHash: policySealed.hash },
      });
      await client.query("INSERT INTO policy_activations (policy_id, version, activated_by, activated_at) VALUES ($1,$2,$3,$4)", ["release-policy", 1, null, iso(t0)]);
      await appendEventPg(client, eventKeys, {
        scope: "system", type: "policy.activated", actor: sys, occurredAt: iso(t0),
        subjectHash: policySealed.hash,
        payload: { policyId: "release-policy", version: 1, definitionHash: policyRecord.definitionHash },
      });
    }

    // Matter.
    await client.query(
      "INSERT INTO matters (id, reference, title, category, client_name, description, status, is_synthetic, created_by, created_at, updated_at) VALUES ($1,$2,$3,'housing','Jordan Example','Synthetic test.','open',1,$4,$5,$5)",
      [matterId, `REF-${matterId.slice(4, 12)}`, "SYNTHETIC test matter", caseworkerId, iso(t0)],
    );
    await appendEventPg(client, eventKeys, {
      scope: `matter:${matterId}`, type: "matter.created", actor: { kind: "user", userId: caseworkerId }, occurredAt: iso(t0),
      payload: { matterId, reference: `REF-${matterId.slice(4, 12)}` },
    });

    // Content, envelope-only: no plaintext `contents` row (pg 007).
    const envelope = encryptContent(content, contentKek);
    await client.query(
      "INSERT INTO content_envelopes (sha256, envelope_json, kek_id, created_at) VALUES ($1,$2,$3,$4)",
      [contentHash, JSON.stringify(envelope), contentKek.id, iso(t0)],
    );

    // Action, submitted.
    await client.query(
      `INSERT INTO actions (id, matter_id, action_type, title, status, revision, payload_hash, recipient_json, proposed_by, created_at, updated_at)
       VALUES ($1,$2,'send_client_notice','Advice letter','submitted',1,$3,$4,$5,$6,$6)`,
      [actionId, matterId, contentHash, JSON.stringify({ kind: "client", name: "Jordan Example", address: "jordan@example.invalid" }), caseworkerId, iso(t0)],
    );
    await appendEventPg(client, eventKeys, {
      scope: `matter:${matterId}`, type: "action.submitted", actor: { kind: "user", userId: caseworkerId }, occurredAt: iso(t0),
      payload: { actionId, revision: 1 },
    });

    if (opts.review !== false) {
      const reviewRecord: RedactionReviewRecord = {
        schema: "aletheia.redaction-review/v1",
        id: newId("rrv"),
        matterId,
        actionId,
        actionRevision: 1,
        payloadHash: contentHash,
        reviewerId,
        reviewerRolesAtDecision: ["reviewer"],
        decision: "cleared",
        findingsAtReview: [],
        acknowledgedFingerprints: [],
        notes: "No findings in the payload.",
        // Created at the seed instant (== policy activation): the gate
        // requires createdAt >= activatedAt and now >= createdAt, and the
        // gate can evaluate within a second of seeding, so stamping
        // createdAt in the future (t0 + 1s) made the approval NOT_YET_VALID.
        createdAt: iso(t0),
      };
      const sealed = sealRecord(reviewRecord);
      await client.query(
        `INSERT INTO redaction_reviews (id, matter_id, action_id, action_revision, payload_hash, reviewer_id, decision, record_json, record_hash, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [reviewRecord.id, matterId, actionId, 1, contentHash, reviewerId, "cleared", sealed.json, sealed.hash, reviewRecord.createdAt],
      );
      await appendEventPg(client, eventKeys, {
        scope: `matter:${matterId}`, type: "redaction_review.recorded", actor: { kind: "user", userId: reviewerId }, occurredAt: reviewRecord.createdAt,
        subjectHash: sealed.hash,
        payload: { reviewId: reviewRecord.id, actionId, revision: 1, decision: "cleared", recordHash: sealed.hash },
      });
    }

    if (opts.approve !== false) {
      const approvalRecord: ApprovalRecord = {
        schema: "aletheia.approval/v1",
        id: newId("apr"),
        matterId,
        actionId,
        actionRevision: 1,
        payloadHash: contentHash,
        policyId: "release-policy",
        policyVersion: 1,
        reviewerId,
        reviewerName: "Riley Reviewer",
        reviewerRolesAtDecision: ["reviewer"],
        decision: "approve",
        rationale: "Accurate and appropriate.",
        createdAt: iso(t0),
        expiresAt: iso(t0 + 72 * 3600 * 1000),
      };
      const sealed = sealRecord(approvalRecord);
      await client.query(
        `INSERT INTO approvals (id, matter_id, action_id, action_revision, payload_hash, policy_id, policy_version, reviewer_id, decision, record_json, record_hash, created_at, expires_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [approvalRecord.id, matterId, actionId, 1, contentHash, "release-policy", 1, reviewerId, "approve", sealed.json, sealed.hash, approvalRecord.createdAt, approvalRecord.expiresAt],
      );
      await appendEventPg(client, eventKeys, {
        scope: `matter:${matterId}`, type: "approval.recorded", actor: { kind: "user", userId: reviewerId }, occurredAt: approvalRecord.createdAt,
        subjectHash: sealed.hash,
        payload: { approvalId: approvalRecord.id, actionId, revision: 1, decision: "approve", recordHash: sealed.hash },
      });
    }
  });

  return { caseworkerId, reviewerId, matterId, actionId, contentHash };
}
