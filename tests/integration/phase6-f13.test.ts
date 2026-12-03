// SPDX-License-Identifier: MPL-2.0
// v23 Phase 6 (F13) attack tests — written as attacks first:
//  (a) ROUTE SWEEP: enumerate every route in the router; for every route
//      that names a tenant-A object (matter / action / evaluation /
//      consent / approval / job), a tenant-B principal (an ADMIN of
//      tenant B — the strongest cross-tenant attacker) must get 403/404,
//      never the object. Pre-fix, canAccessMatterAsync had no tenant
//      check, so a tenant-B admin reads tenant-A matters.
//  (b) canAccessMatterAsync tenant check at the domain layer.
//  (c) Production refuses to start without mandatory envelope encryption
//      (per-matter keys under a KEK).
//  (d) Plaintext-row report: lists plaintext contents rows per matter,
//      deletes NOTHING (OWNER decision 7: report-only).
//  (e) Crypto-shred purge (done criterion): a purged matter's evidence
//      still verifies in BOTH verifiers, with its content shown as
//      purged; hashes/commitments are kept; the purge event is signed
//      (system chain) and anchored in the Phase 2 transparency log; a
//      legal hold BLOCKS the purge.
// Postgres RLS parts (app role with NO tenant context reads ZERO rows;
// FORCE RLS on every tenant-scoped table) live in
// tests/integration/phase6-f13-pg.test.ts — CI route, not run locally
// (no local Postgres server exists in this environment).

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { verifyPackage } from "../../core/verify-core.js";
import { packageRoot } from "../../src/server/app.js";
import { loadConfig, productionSecurityViolations } from "../../src/server/config.js";
import { createUserAsync } from "../../src/server/auth/users.js";
import { canAccessMatterAsync } from "../../src/server/domain/matters.js";
import { buildRouter } from "../../src/server/routes.js";
import { plaintextContentReportAsync } from "../../src/server/domain/matter-keys.js";
import { purgeMatterContentAsync } from "../../src/server/domain/retention.js";
import { preparedNotice, startTestEnv, PASSWORD, type TestEnv } from "../helpers/harness.js";

const TENANT_A = "tenant-a";
const TENANT_B = "tenant-b";
const KEK_B64 = randomBytes(32).toString("base64");

async function seedTenants(env: TestEnv): Promise<void> {
  const store = env.app.context.store;
  const now = new Date().toISOString();
  for (const [id, name] of [[TENANT_A, "Tenant A"], [TENANT_B, "Tenant B"]] as const) {
    await store.run("INSERT OR IGNORE INTO tenants (id, display_name, created_at) VALUES (?, ?, ?)", id, name, now);
  }
}

/** Move a matter into tenant A and make `userId` a member of tenant A only. */
async function moveMatterToTenantA(env: TestEnv, matterId: string, memberUserIds: string[]): Promise<void> {
  const store = env.app.context.store;
  const now = new Date().toISOString();
  await store.run("UPDATE matters SET tenant_id = ? WHERE id = ?", TENANT_A, matterId);
  for (const userId of memberUserIds) {
    await store.run("INSERT OR IGNORE INTO user_tenants (user_id, tenant_id, granted_at) VALUES (?, ?, ?)", userId, TENANT_A, now);
  }
}

async function makeTenantBAdmin(env: TestEnv) {
  const ctx = env.app.context;
  const u = await createUserAsync(ctx, { email: "b-admin@test.invalid", displayName: "Tenant B Admin", roles: ["admin"], password: PASSWORD }, { kind: "system", userId: null });
  await ctx.store.run("INSERT OR IGNORE INTO user_tenants (user_id, tenant_id, granted_at) VALUES (?, ?, ?)", u.id, TENANT_B, new Date().toISOString());
  const client = env.client();
  const res = await client.login("b-admin@test.invalid");
  assert.equal(res.status, 200, `tenant-B admin login: ${res.text}`);
  return client;
}

describe("F13 route sweep: tenant-B principal vs tenant-A objects", () => {
  test("every route naming a tenant-A object answers 403/404 to a tenant-B admin", async () => {
    const env = await startTestEnv();
    try {
      await seedTenants(env);
      const { matterId, actionId } = await preparedNotice(env);
      await moveMatterToTenantA(env, matterId, [env.users.caseworker.id, env.users.reviewer1.id]);
      const store = env.app.context.store;
      const evalRow = await store.get<{ id: string }>("SELECT id FROM gate_evaluations WHERE matter_id = ? LIMIT 1", matterId);
      const consentRow = await store.get<{ id: string }>("SELECT id FROM consents WHERE matter_id = ? LIMIT 1", matterId);
      const approvalRow = await store.get<{ id: string }>("SELECT id FROM approvals WHERE matter_id = ? LIMIT 1", matterId);
      const bAdmin = await makeTenantBAdmin(env);

      const ids: Record<string, string> = {
        matterId,
        actionId,
        evaluationId: evalRow?.id ?? "gev_missing",
        consentId: consentRow?.id ?? "con_missing",
        approvalId: approvalRow?.id ?? "apr_missing",
        jobId: "job_missing",
      };
      const router = buildRouter();
      const swept: string[] = [];
      const failures: string[] = [];
      for (const route of router.list()) {
        if (!/:(matterId|actionId|evaluationId|consentId|approvalId|jobId)\b/.test(route.path)) continue;
        const path = route.path.replace(/:([A-Za-z]+)/g, (_m, name: string) => ids[name] ?? "missing_id");
        const res = route.method === "GET" ? await bAdmin.get(path) : await bAdmin.request(route.method, path, {});
        swept.push(`${route.method} ${route.path}`);
        if (res.status !== 403 && res.status !== 404) failures.push(`${route.method} ${route.path} -> ${res.status}`);
      }
      assert.ok(swept.length >= 25, `sweep must enumerate the object routes (got ${swept.length})`);
      assert.deepEqual(failures, [], `tenant-B admin reached tenant-A objects:\n${failures.join("\n")}`);

      // The tenant-A members still reach their own matter.
      const cw = await env.as("caseworker");
      const own = await cw.get(`/api/matters/${matterId}`);
      assert.equal(own.status, 200, `tenant-A member reads own matter: ${own.text}`);
      const list = await cw.get("/api/matters");
      assert.ok((list.body.matters as { id: string }[]).some((m) => m.id === matterId), "tenant-A matter listed for its member");
      const bList = await bAdmin.get("/api/matters");
      assert.ok(!(bList.body.matters as { id: string }[]).some((m) => m.id === matterId), "tenant-A matter NOT listed for tenant-B admin");
    } finally {
      await env.close();
    }
  });

  test("canAccessMatterAsync denies a non-member even with the ethical wall off", async () => {
    const env = await startTestEnv();
    try {
      await seedTenants(env);
      const { matterId } = await preparedNotice(env);
      await moveMatterToTenantA(env, matterId, [env.users.caseworker.id]);
      const db = env.app.context.store;
      assert.equal(await canAccessMatterAsync(db, env.users.caseworker.id, ["caseworker"], matterId), true, "member passes");
      assert.equal(await canAccessMatterAsync(db, env.users.reviewer2.id, ["reviewer"], matterId), false, "non-member denied (tenant check)");
      assert.equal(await canAccessMatterAsync(db, env.users.admin.id, ["admin"], matterId), false, "admin of another tenant denied");
    } finally {
      await env.close();
    }
  });
});

describe("F13 mandatory envelope encryption in production", () => {
  test("production config without envelope encryption (or without a KEK) is refused", () => {
    const base: NodeJS.ProcessEnv = {
      NODE_ENV: "production",
      ALETHEIA_POSTGRES_URL: "postgres://db.invalid/aletheia",
      KEY_SERVICE_URL: "http://127.0.0.1:9100",
      ALETHEIA_TSA_URLS: "https://timestamp.digicert.com,https://timestamp.sectigo.com",
      ALETHEIA_TSA_PINNED_ROOTS: "AA:BB,CC:DD",
      ALETHEIA_TOTP_KEK_BASE64: Buffer.alloc(32, 7).toString("base64"),
    };
    const off = productionSecurityViolations(loadConfig({ ...base, NODE_ENV: "test" }), base);
    assert.ok(off.some((p) => /content encryption/i.test(p)), `encryption-off must be a production violation: ${JSON.stringify(off)}`);
    const noKekEnv = { ...base, ALETHEIA_CONTENT_ENCRYPTION: "envelope" };
    const noKek = productionSecurityViolations(loadConfig({ ...noKekEnv, NODE_ENV: "test" }), noKekEnv);
    assert.ok(noKek.some((p) => /KEK/.test(p)), `envelope without KEK must be refused: ${JSON.stringify(noKek)}`);
    const okEnv = { ...base, ALETHEIA_CONTENT_ENCRYPTION: "envelope", ALETHEIA_CONTENT_KEK_BASE64: KEK_B64 };
    const ok = productionSecurityViolations(loadConfig({ ...okEnv, NODE_ENV: "test" }), okEnv);
    assert.deepEqual(ok, [], `complete production config passes: ${JSON.stringify(ok)}`);
  });
});

describe("F13 plaintext report (OWNER decision 7: report-only, delete nothing)", () => {
  test("report lists plaintext rows per matter and the rows remain", async () => {
    const env = await startTestEnv();
    try {
      const { matterId, actionId } = await preparedNotice(env);
      const store = env.app.context.store;
      const hash = (await store.get<{ payload_hash: string }>("SELECT payload_hash FROM actions WHERE id = ?", actionId))?.payload_hash ?? "";
      assert.ok(hash.length === 64);
      const before = await store.get<{ n: number }>("SELECT COUNT(*) AS n FROM contents");
      const report = await plaintextContentReportAsync(store);
      const entry = report.matters.find((m) => m.matterId === matterId);
      assert.ok(entry, "report covers the matter");
      assert.ok(entry.plaintextHashes.includes(hash), `payload hash reported as plaintext: ${JSON.stringify(entry)}`);
      assert.ok(report.totals.plaintextRows >= 1);
      const after = await store.get<{ n: number }>("SELECT COUNT(*) AS n FROM contents");
      assert.equal(Number(after?.n), Number(before?.n), "report-only: no contents row was deleted");
      const still = await store.get("SELECT 1 FROM contents WHERE sha256 = ?", hash);
      assert.ok(still, "the plaintext row itself is untouched");
    } finally {
      await env.close();
    }
  });
});

describe("F13 crypto-shred purge (done criterion)", () => {
  const scratch = mkdtempSync(join(tmpdir(), "aletheia-phase6-"));
  let counter = 0;
  function pyVerify(pkg: unknown, trusted: unknown): { valid: boolean; checks: { severity: string; id: string; message: string }[] } {
    counter += 1;
    const pkgPath = join(scratch, `pkg-${counter}.json`);
    const keysPath = join(scratch, `keys-${counter}.json`);
    writeFileSync(pkgPath, JSON.stringify(pkg));
    writeFileSync(keysPath, JSON.stringify(trusted));
    const res = spawnSync("python3", ["-I", join(packageRoot(), "verifier", "python", "aletheia_verify.py"), pkgPath, "--json", "--trusted-keys", keysPath], { encoding: "utf8", env: {} });
    if (res.status !== 0 && res.status !== 1) throw new Error(`python verifier failed to run: ${res.stderr}`);
    return JSON.parse(res.stdout) as { valid: boolean; checks: { severity: string; id: string; message: string }[] };
  }

  test("purged matter's evidence still verifies (both verifiers), content shown as purged; legal hold blocks", async () => {
    const env = await startTestEnv({ configOverrides: { contentEncryption: "envelope", contentKekBase64: KEK_B64 } });
    try {
      const { matterId, actionId } = await preparedNotice(env);
      const ctx = env.app.context;
      const store = ctx.store;
      const hash = (await store.get<{ payload_hash: string }>("SELECT payload_hash FROM actions WHERE id = ?", actionId))?.payload_hash ?? "";
      const auditor = await env.as("auditor");
      const trusted = (await auditor.get("/api/keys/trusted")).body;

      // Pre-purge package verifies in both verifiers.
      const pre = await auditor.get(`/api/matters/${matterId}/evidence-package?mode=full`);
      assert.equal(pre.status, 200, pre.text);
      assert.equal((await verifyPackage(structuredClone(pre.body), { trustedKeys: trusted })).valid, true, "pre-purge JS verify");
      assert.equal(pyVerify(pre.body, trusted).valid, true, "pre-purge Python verify");

      // Close the matter: cancel the action, finalize, retention = 0 years.
      const cw = await env.as("caseworker");
      const cancel = await cw.post(`/api/actions/${actionId}/cancel`, { reason: "Closing for the purge test." });
      assert.equal(cancel.status, 200, cancel.text);
      const rv1 = await env.as("reviewer1");
      const fin = await rv1.post(`/api/matters/${matterId}/finalize`, { closingNote: "Closed for the F13 purge test." });
      assert.equal(fin.status, 201, fin.text);
      const admin = await env.as("admin");
      const pol = await admin.post("/api/admin/retention/policy", { retainYears: 0, note: "F13 purge test" });
      assert.equal(pol.status, 200, pol.text);
      env.clock.advanceSeconds(2);

      // Legal hold BLOCKS the purge.
      const hold = await admin.post(`/api/admin/matters/${matterId}/legal-hold`, { reason: "F13 hold test" });
      assert.equal(hold.status, 201, hold.text);
      await assert.rejects(
        () => purgeMatterContentAsync(store, matterId, { kind: "user", userId: env.users.admin.id }),
        (e: unknown) => (e as { code?: string }).code === "LEGAL_HOLD_ACTIVE",
      );
      const rel = await admin.post(`/api/admin/matters/${matterId}/legal-hold/release`, {});
      assert.equal(rel.status, 200, rel.text);

      // Purge by crypto-shredding: the matter's data key is destroyed.
      const purged = await purgeMatterContentAsync(store, matterId, { kind: "user", userId: env.users.admin.id });
      assert.ok(purged.purgedHashes.includes(hash), `purge covers the payload hash: ${JSON.stringify(purged)}`);
      assert.ok(purged.purgeEventHash && purged.purgeEventHash.length === 64, "signed purge event recorded");
      assert.ok(purged.logLeafIndex !== null && purged.logLeafIndex >= 0, "purge event anchored in the transparency log");
      const keyRow = await store.get<{ destroyed_at: string | null; wrapped_key: string }>("SELECT destroyed_at, wrapped_key FROM matter_data_keys WHERE matter_id = ?", matterId);
      assert.ok(keyRow?.destroyed_at, "matter data key marked destroyed");
      assert.equal(keyRow?.wrapped_key, "", "wrapped per-matter key material is gone (crypto-shredded)");
      // Hashes and commitments are KEPT.
      const actionRow = await store.get<{ payload_hash: string }>("SELECT payload_hash FROM actions WHERE id = ?", actionId);
      assert.equal(actionRow?.payload_hash, hash, "action payload hash kept");
      // The pre-purge package still verifies (it carries its own copy).
      assert.equal((await verifyPackage(structuredClone(pre.body), { trustedKeys: trusted })).valid, true, "pre-purge package still verifies after purge");

      // Post-purge export: verifies in BOTH verifiers, content shown as purged.
      const post = await auditor.get(`/api/matters/${matterId}/evidence-package?mode=full`);
      assert.equal(post.status, 200, post.text);
      assert.equal(post.body.contents[hash], undefined, "purged body is not exported");
      assert.equal(post.body.purgedContents?.[hash]?.status, "purged", "content shown as purged in the package");
      const jsReport = await verifyPackage(structuredClone(post.body), { trustedKeys: trusted });
      assert.equal(jsReport.valid, true, `post-purge JS verify: ${JSON.stringify(jsReport.checks?.filter((c: { severity: string }) => c.severity === "error"))}`);
      assert.ok(JSON.stringify(jsReport).includes("purged"), "JS verifier reports the purged content");
      const pyReport = pyVerify(post.body, trusted);
      assert.equal(pyReport.valid, true, `post-purge Python verify: ${JSON.stringify(pyReport.checks.filter((c) => c.severity === "error"))}`);
      assert.ok(JSON.stringify(pyReport).includes("purged"), "Python verifier reports the purged content");
    } finally {
      await env.close();
    }
  });
});
