// Proof-object completeness tests (WP1: A1 ContradictionRecord, A2
// ManualPathSelection, A3 dissent + override rationale).
//
// Acceptance bar: Pilot 001 tests T14 (an advisor dissent or flag can be
// overridden only through an attributable human record naming who accepted
// the risk and why) and T15 (a manual path without source references fails),
// plus the A1 gate rule — a material undisposed contradiction blocks
// release. Driven against both store trees like v21-proofspine-async.test.ts:
// a fresh SqliteStore per test, and Postgres when ALETHEIA_TEST_POSTGRES_URL
// is set. Synthetic data only.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { decide } from "../../core/gate-decision.js";
import { verifyPackage } from "../../core/verify-core.js";
import { loadConfig, type AppConfig } from "../../src/server/config.js";
import { jsonLogger, type AppContext } from "../../src/server/context.js";
import { Database, migrate } from "../../src/server/db/database.js";
import { PostgresDatabase, migratePostgres } from "../../src/server/db/postgres.js";
import { PostgresStore, SqliteStore, type Store } from "../../src/server/db/store.js";
import { KeyStore, publishedTrustedKeys } from "../../src/server/crypto/keystore.js";
import { FileKeyStoreAsyncSigner } from "../../src/server/crypto/signer.js";
import { sealRecord } from "../../src/server/crypto/hash.js";
import { FileTransport } from "../../src/server/transports/transports.js";
import { ManualClock } from "../../src/server/util.js";
import type { SessionUser } from "../../src/server/auth/users.js";
import { installDefaultPolicyAsync } from "../../src/server/domain/policies.js";
import { createMatterAsync } from "../../src/server/domain/matters.js";
import { createActionAsync, submitActionAsync } from "../../src/server/domain/actions.js";
import { recordRedactionReviewAsync } from "../../src/server/domain/redaction-reviews.js";
import { recordApprovalAsync } from "../../src/server/domain/approvals.js";
import { recordHumanRecommendationAsync } from "../../src/server/domain/recommendations.js";
import { disposeContradictionAsync, listContradictionsAsync, raiseContradictionAsync } from "../../src/server/domain/contradictions.js";
import { listManualPathSelectionsAsync, recordManualPathSelectionAsync } from "../../src/server/domain/manual-path.js";
import { listDissentOverridesAsync, recordDissentOverrideAsync } from "../../src/server/domain/dissent-overrides.js";
import { buildSnapshotAsync } from "../../src/server/proofspine/snapshot.js";
import { persistEvaluationAsync } from "../../src/server/proofspine/records.js";
import { buildEvidencePackageAsync } from "../../src/server/proofspine/export.js";
import { appendEventAsync, matterScope } from "../../src/server/events.js";
import { packageRoot } from "../../src/server/app.js";

const PG_URL = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";
const CONTENT =
  "Hello Jordan Example. This is a routine case update about your housing matter. No sensitive identifiers are included.";
const NOW = "2026-11-20T15:00:00.000Z";

function findRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "package.json"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("repo root not found");
}

const ROOT = findRoot();

function testConfig(dir: string): AppConfig {
  return loadConfig(
    { ALETHEIA_DATA_DIR: dir, NODE_ENV: "test" },
    {
      passwordHash: { N: 1024, r: 8, p: 1 },
      cookieSecure: false,
      runWorkerInProcess: false,
      dbBusyTimeoutMs: 2000,
      sessionTtlMinutes: 7 * 24 * 60,
      sessionIdleMinutes: 24 * 60,
      institutionName: "Test Legal Aid (synthetic)",
    },
  );
}

interface StoreApp {
  app: AppContext;
  store: Store;
  cleanup: () => Promise<void>;
}

async function makeSqliteApp(): Promise<StoreApp> {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-proof-objects-"));
  const config = testConfig(dir);
  const clock = new ManualClock(NOW);
  const db = new Database(config.dbPath, config.dbBusyTimeoutMs);
  migrate(db, join(ROOT, "migrations"), NOW);
  const keystore = KeyStore.initialize(join(dir, "keys"), null, NOW).store;
  const eventKeys = KeyStore.initialize(join(dir, "matter-events"), null, NOW).store;
  const store = new SqliteStore(db);
  store.bindMatterEventSigner(eventKeys);
  const app = {
    config,
    db,
    store,
    keystore,
    releaseSigner: new FileKeyStoreAsyncSigner(keystore),
    clock,
    log: jsonLogger(process.stdout, true),
    advisors: new Map(),
    transport: new FileTransport(join(dir, "deliveries")),
    wakeDispatcher: () => {},
  } as unknown as AppContext;
  return {
    app,
    store,
    cleanup: async () => {
      await store.close().catch(() => undefined);
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

let pgShared: { store: Store; dir: string; keystore: KeyStore; eventKeys: KeyStore } | null = null;

async function makePgApp(t: { skip: (msg: string) => void }): Promise<StoreApp | null> {
  if (!PG_URL) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return null;
  }
  if (!pgShared) {
    const dir = mkdtempSync(join(tmpdir(), "aletheia-proof-objects-pg-"));
    const pg = new PostgresDatabase({ connectionString: PG_URL, max: 12 });
    await pg.connect();
    await pg.exec("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
    await migratePostgres(pg, join(ROOT, "migrations", "pg"), new Date().toISOString());
    await pg.close();
    const keystore = KeyStore.initialize(join(dir, "keys"), null, NOW).store;
    const eventKeys = KeyStore.initialize(join(dir, "matter-events"), null, NOW).store;
    const store = new PostgresStore(PG_URL);
    await store.connect();
    store.bindMatterEventSigner(eventKeys);
    pgShared = { store, dir, keystore, eventKeys };
  }
  const shared = pgShared;
  const config = testConfig(shared.dir);
  const clock = new ManualClock(NOW);
  const dummyDb = new Database(join(shared.dir, `unused-${Date.now()}.db`), 2000);
  const app = {
    config,
    db: dummyDb,
    store: shared.store,
    keystore: shared.keystore,
    releaseSigner: new FileKeyStoreAsyncSigner(shared.keystore),
    clock,
    log: jsonLogger(process.stdout, true),
    advisors: new Map(),
    transport: new FileTransport(join(shared.dir, "deliveries")),
    wakeDispatcher: () => {},
  } as unknown as AppContext;
  return {
    app,
    store: shared.store,
    cleanup: async () => {
      dummyDb.close();
    },
  };
}

function asUser(id: string, displayName: string, roles: string[]): SessionUser {
  return { id, displayName, roles } as unknown as SessionUser;
}

interface Fixture {
  matterId: string;
  actionId: string;
  caseworker: string;
  reviewer: string;
  caseworkerUser: SessionUser;
  reviewerUser: SessionUser;
  approvalId: string;
}

async function seedPrepared(app: AppContext, suffix: string): Promise<Fixture> {
  const cw = `usr_cw_${suffix}`;
  const rv = `usr_rv_${suffix}`;
  for (const [id, email, name, role] of [
    [cw, `cw-${suffix}@test.invalid`, "Case Worker", "caseworker"],
    [rv, `rv-${suffix}@test.invalid`, "Rev One", "reviewer"],
  ] as const) {
    await app.store.run("INSERT INTO users (id, email, display_name, password_hash, status, created_at, updated_at) VALUES (?, ?, ?, 'synthetic', 'active', ?, ?)", id, email, name, NOW, NOW);
    await app.store.run("INSERT INTO user_roles (user_id, role, granted_by, granted_at) VALUES (?, ?, ?, ?)", id, role, id, NOW);
  }
  const actor = { kind: "user" as const, userId: cw };
  await installDefaultPolicyAsync(app, { kind: "system", userId: null });
  const matter = await createMatterAsync(
    app,
    { title: `Proof objects matter ${suffix}`, category: "housing", clientName: "Jordan Example", description: "Synthetic proof-objects matter.", isSynthetic: true },
    actor,
  );
  const action = await createActionAsync(
    app,
    matter.id,
    { type: "send_client_notice", title: "Client notice", recipient: { kind: "client", name: "Jordan Example", address: "jordan@example.invalid" }, content: CONTENT, recommendationId: null },
    actor,
  );
  await submitActionAsync(app, action.id, { expectedRevision: 1 }, actor);
  const reviewerUser = asUser(rv, "Rev One", ["reviewer"]);
  await recordRedactionReviewAsync(app, action.id, { expectedRevision: 1, decision: "cleared", acknowledgedFingerprints: [], notes: "No findings." }, reviewerUser);
  const approval = await recordApprovalAsync(app, action.id, { expectedRevision: 1, decision: "approve", rationale: "Looks correct." }, reviewerUser);
  return {
    matterId: matter.id,
    actionId: action.id,
    caseworker: cw,
    reviewer: rv,
    caseworkerUser: asUser(cw, "Case Worker", ["caseworker"]),
    reviewerUser,
    approvalId: approval.id,
  };
}

async function gateDecision(app: AppContext, fx: Fixture) {
  const { snapshot, policy } = await buildSnapshotAsync(app, { actionId: fx.actionId, phase: "execute", requesterId: fx.caseworker });
  return { snapshot, result: decide(snapshot, policy.definition) };
}

for (const kind of ["sqlite", "postgres"] as const) {
  test(`A1 (${kind}): a material undisposed contradiction blocks release; an override disposition restores PERMIT`, async (t) => {
    const made = kind === "sqlite" ? await makeSqliteApp() : await makePgApp(t);
    if (!made) return;
    const { app } = made;
    try {
      const fx = await seedPrepared(app, `${kind}-a1-${Date.now()}`);
      const baseline = await gateDecision(app, fx);
      assert.equal(baseline.result.decision, "PERMIT", `baseline must PERMIT: ${baseline.result.reasons.join(",")}`);
      assert.equal(baseline.snapshot.contradictions?.length, 0);
      assert.deepEqual(
        baseline.result.checks.map((c) => c.id).slice(-2),
        ["contradictions", "manual.path"],
      );

      const raised = await raiseContradictionAsync(
        app,
        fx.matterId,
        {
          actionId: fx.actionId,
          kind: "chronology_conflict",
          materiality: "material",
          statement: "The notice is dated 3 November but the ledger entry for it is dated 28 October.",
          references: [{ kind: "document", id: "notice-to-quit" }],
        },
        fx.reviewerUser,
      );
      const blocked = await gateDecision(app, fx);
      assert.equal(blocked.result.decision, "DENY");
      assert.ok(blocked.result.reasons.includes("CONTRADICTION_UNDISPOSED"), `reasons: ${blocked.result.reasons.join(",")}`);
      assert.equal(blocked.snapshot.contradictions?.[0]?.status, "open");

      // A disposition without a rationale is refused at the write path.
      await assert.rejects(
        disposeContradictionAsync(app, raised.id, { disposition: "overridden", rationale: " " }, fx.reviewerUser),
        (e: unknown) => (e as { code?: string }).code === "DISPOSITION_RATIONALE_REQUIRED",
      );

      const disposed = await disposeContradictionAsync(
        app,
        raised.id,
        { disposition: "overridden", rationale: "The ledger entry is the system of record; the notice date is a clerical error, verified against the receipt." },
        fx.reviewerUser,
      );
      // T14's shape: the record names who accepted the risk, and the dissent survives verbatim.
      assert.equal(disposed.decidedBy, fx.reviewer);
      assert.equal(disposed.dissentText, raised.statement);

      const restored = await gateDecision(app, fx);
      assert.equal(restored.result.decision, "PERMIT", `after disposition: ${restored.result.reasons.join(",")}`);
      const entry = restored.snapshot.contradictions?.[0];
      assert.equal(entry?.status, "overridden");
      assert.equal(entry?.disposition?.dissentPreserved, true);
      assert.equal(entry?.disposition?.decidedBy, fx.reviewer);

      // Dispositions are append-only: a second one is refused.
      await assert.rejects(
        disposeContradictionAsync(app, raised.id, { disposition: "resolved", rationale: "Changed my mind." }, fx.reviewerUser),
        (e: unknown) => (e as { code?: string }).code === "ALREADY_DISPOSED",
      );
      const views = await listContradictionsAsync(app.store, fx.matterId);
      assert.equal(views.length, 1);
      assert.equal(views[0]?.status, "overridden");
    } finally {
      await made.cleanup();
    }
  });

  test(`A1 (${kind}): minor contradictions never block; a resolved material contradiction does not block`, async (t) => {
    const made = kind === "sqlite" ? await makeSqliteApp() : await makePgApp(t);
    if (!made) return;
    const { app } = made;
    try {
      const fx = await seedPrepared(app, `${kind}-a1b-${Date.now()}`);
      await raiseContradictionAsync(
        app,
        fx.matterId,
        { kind: "source_gap", materiality: "minor", statement: "The intake form lists two phone numbers; only one is on the notice.", references: [] },
        fx.caseworkerUser,
      );
      const withMinor = await gateDecision(app, fx);
      assert.equal(withMinor.result.decision, "PERMIT", `minor must not block: ${withMinor.result.reasons.join(",")}`);

      const material = await raiseContradictionAsync(
        app,
        fx.matterId,
        { kind: "rule_conflict", materiality: "material", statement: "The draft cites a 30-day cure period; the governing rule for this tenancy is 10 days.", references: [] },
        fx.reviewerUser,
      );
      const blocked = await gateDecision(app, fx);
      assert.equal(blocked.result.decision, "DENY");
      await disposeContradictionAsync(app, material.id, { disposition: "resolved", rationale: "Draft corrected to the 10-day period and re-checked." }, fx.reviewerUser);
      const resolved = await gateDecision(app, fx);
      assert.equal(resolved.result.decision, "PERMIT", `resolved must not block: ${resolved.result.reasons.join(",")}`);
    } finally {
      await made.cleanup();
    }
  });

  test(`A3/T14 (${kind}): a dissent override derives the dissent verbatim from the stored subject record`, async (t) => {
    const made = kind === "sqlite" ? await makeSqliteApp() : await makePgApp(t);
    if (!made) return;
    const { app } = made;
    try {
      const fx = await seedPrepared(app, `${kind}-a3-${Date.now()}`);
      const recommendation = await recordHumanRecommendationAsync(
        app,
        fx.matterId,
        {
          summary: "Do not send this notice yet.",
          rationale: "The cure period in the draft does not match the lease.",
          proposedActionType: null,
          proposedRecipientKind: null,
          draftContent: null,
          risks: ["Wrong cure period exposes the clinic to a defective-notice claim."],
        },
        { kind: "user", userId: fx.caseworker },
      );
      const override = await recordDissentOverrideAsync(
        app,
        fx.matterId,
        { subjectKind: "recommendation", subjectId: recommendation.id, rationale: "The lease was re-read with the reviewer; the draft's period is the lease's own term." },
        fx.reviewerUser,
      );
      assert.equal(override.overriddenBy, fx.reviewer);
      assert.equal(override.subjectHash, recommendation.recordHash);
      // Verbatim by construction: summary, rationale and risks from the stored record.
      assert.ok(override.dissentText.includes("Do not send this notice yet."));
      assert.ok(override.dissentText.includes("The cure period in the draft does not match the lease."));
      assert.ok(override.dissentText.includes("Wrong cure period exposes the clinic to a defective-notice claim."));

      const contradiction = await raiseContradictionAsync(
        app,
        fx.matterId,
        { kind: "draft_overclaim", materiality: "material", statement: "The draft states the tenant was served on 1 November; no proof of service is on file.", references: [] },
        fx.reviewerUser,
      );
      const cOverride = await recordDissentOverrideAsync(
        app,
        fx.matterId,
        { subjectKind: "contradiction", subjectId: contradiction.id, rationale: "Service was by posting; the certificate is being scanned in today." },
        fx.reviewerUser,
      );
      assert.equal(cOverride.dissentText, contradiction.statement);
      const listed = await listDissentOverridesAsync(app.store, fx.matterId);
      assert.equal(listed.length, 2);
    } finally {
      await made.cleanup();
    }
  });

  test(`A2/T15 (${kind}): a manual path without source references fails — at write time and at the gate`, async (t) => {
    const made = kind === "sqlite" ? await makeSqliteApp() : await makePgApp(t);
    if (!made) return;
    const { app } = made;
    try {
      const fx = await seedPrepared(app, `${kind}-a2-${Date.now()}`);
      // Write path: no sources, no record.
      await assert.rejects(
        recordManualPathSelectionAsync(app, fx.matterId, { rationale: "Advisor is down; proceeding manually.", sourceReferences: [], advisorState: "unavailable" }, fx.caseworkerUser),
        (e: unknown) => (e as { code?: string }).code === "MANUAL_PATH_SOURCES_REQUIRED",
      );
      assert.equal((await listManualPathSelectionsAsync(app.store, fx.matterId)).length, 0);

      const selection = await recordManualPathSelectionAsync(
        app,
        fx.matterId,
        {
          rationale: "Advisor service unavailable; proceeding on staff review of the file.",
          sourceReferences: [{ kind: "document", ref: "intake-form.pdf" }],
          advisorState: "unavailable",
        },
        fx.caseworkerUser,
      );
      assert.equal(selection.selectedBy, fx.caseworker);
      const okGate = await gateDecision(app, fx);
      assert.equal(okGate.result.decision, "PERMIT", `valid selection must not block: ${okGate.result.reasons.join(",")}`);
      assert.equal(okGate.snapshot.manualPath?.selections.length, 1);

      // Gate re-check: a sourceless selection row that somehow exists in the
      // store (legacy import, tampering) still fails the gate.
      const rogue = {
        schema: "aletheia.manual-path-selection/v1" as const,
        id: "mps_rogue",
        matterId: fx.matterId,
        selectedBy: fx.caseworker,
        selectedByName: "Case Worker",
        rationale: "Rogue row without sources.",
        sourceReferences: [],
        advisorState: "unavailable" as const,
        createdAt: NOW,
      };
      const sealed = sealRecord(rogue);
      await app.store.run(
        "INSERT INTO manual_path_selections (id, matter_id, selected_by, record_json, record_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        rogue.id,
        rogue.matterId,
        rogue.selectedBy,
        sealed.json,
        sealed.hash,
        rogue.createdAt,
      );
      await appendEventAsync(app.store, {
        scope: matterScope(fx.matterId),
        type: "manual_path.selected",
        actor: { kind: "user", userId: fx.caseworker },
        occurredAt: NOW,
        subjectHash: sealed.hash,
        payload: { selectionId: rogue.id, advisorState: "unavailable", recordHash: sealed.hash },
      });
      const rogueGate = await gateDecision(app, fx);
      assert.equal(rogueGate.result.decision, "DENY");
      assert.ok(rogueGate.result.reasons.includes("MANUAL_PATH_NO_SOURCE_REFERENCES"), `reasons: ${rogueGate.result.reasons.join(",")}`);
    } finally {
      await made.cleanup();
    }
  });
}

test("verifiers: an evaluation over proof objects verifies; stripping its attestation event fails in the JS verifier", async () => {
  const made = await makeSqliteApp();
  const { app } = made;
  try {
    const fx = await seedPrepared(app, `verify-${Date.now()}`);
    const raised = await raiseContradictionAsync(
      app,
      fx.matterId,
      { kind: "chronology_conflict", materiality: "material", statement: "Two dates disagree.", references: [] },
      fx.reviewerUser,
    );
    await disposeContradictionAsync(app, raised.id, { disposition: "overridden", rationale: "The earlier date is the operative one." }, fx.reviewerUser);
    await recordManualPathSelectionAsync(
      app,
      fx.matterId,
      { rationale: "Advisor declined; staff review instead.", sourceReferences: [{ kind: "document", ref: "lease.pdf" }], advisorState: "declined" },
      fx.caseworkerUser,
    );
    const { snapshot, policy } = await buildSnapshotAsync(app, { actionId: fx.actionId, phase: "execute", requesterId: fx.caseworker });
    const result = decide(snapshot, policy.definition);
    assert.equal(result.decision, "PERMIT");
    await app.store.transaction(async (tx) => {
      await persistEvaluationAsync(tx, app.releaseSigner, app.store.eventKeys, { snapshot, result, origin: "api", requestId: "test:proof-objects" });
    });
    const pkg = await buildEvidencePackageAsync(app, fx.matterId, "full", fx.caseworker);
    const trusted = publishedTrustedKeys(app.keystore, app.store.eventKeys, app.config.institutionName, NOW);
    const good = await verifyPackage(structuredClone(pkg), { trustedKeys: trusted });
    assert.equal(good.valid, true, good.checks.filter((c) => c.severity === "error").map((c) => `${c.id}: ${c.message}`).join("\n"));

    // Remove the contradiction.raised attestation event: the snapshot entry
    // now claims a record the chain never attested. The package must be
    // rejected, and the evaluations check must name the unattested
    // contradiction (the chain check fires too — defence in depth).
    const stripped = structuredClone(pkg);
    const records = stripped.records as unknown as Record<string, { type: string }[]>;
    records["events"] = (records["events"] ?? []).filter((e) => e.type !== "contradiction.raised");
    const bad = await verifyPackage(structuredClone(stripped), { trustedKeys: trusted });
    assert.equal(bad.valid, false, "JS verifier must reject a package whose snapshot cites an unattested contradiction");
    assert.ok(
      bad.checks.some((c) => c.severity === "error" && c.message.includes("contradiction") && c.message.includes("not attested")),
      `expected an unattested-contradiction error, got: ${bad.checks.filter((c) => c.severity === "error").map((c) => `${c.id}: ${c.message}`).join(" | ")}`,
    );

    // The Python verifier must agree on both packages.
    const scratch = mkdtempSync(join(tmpdir(), "aletheia-proof-objects-py-"));
    try {
      const runPython = (candidate: unknown, name: string) => {
        const pkgPath = join(scratch, `${name}.json`);
        const keysPath = join(scratch, `${name}-keys.json`);
        writeFileSync(pkgPath, JSON.stringify(candidate));
        writeFileSync(keysPath, JSON.stringify(trusted));
        const res = spawnSync("python3", ["-I", join(packageRoot(), "verifier", "python", "aletheia_verify.py"), pkgPath, "--json", "--trusted-keys", keysPath], {
          encoding: "utf8",
          env: {},
        });
        if (res.status !== 0 && res.status !== 1) throw new Error(`python verifier failed to run: ${res.stderr}`);
        return JSON.parse(res.stdout) as { valid: boolean; checks: { severity: string; id: string; message: string }[] };
      };
      const pyGood = runPython(pkg, "good");
      assert.equal(pyGood.valid, true, pyGood.checks.filter((c) => c.severity === "error").map((c) => `${c.id}: ${c.message}`).join("\n"));
      const pyBad = runPython(stripped, "stripped");
      assert.equal(pyBad.valid, false, "Python verifier must reject a package whose snapshot cites an unattested contradiction");
      assert.ok(
        pyBad.checks.some((c) => c.severity === "error" && c.message.includes("contradiction") && c.message.includes("not attested")),
        `expected an unattested-contradiction error from Python, got: ${pyBad.checks.filter((c) => c.severity === "error").map((c) => `${c.id}: ${c.message}`).join(" | ")}`,
      );
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  } finally {
    await made.cleanup();
  }
});
