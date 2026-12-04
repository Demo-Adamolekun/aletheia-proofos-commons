// Advisor-generation rate limit: configuration surface and limiter behaviour.
//
// The limiter guards the one route that can spend money (advisor
// generation). These tests pin the contract: env-driven caps with safe
// defaults, a production gate that refuses a disabled limiter, per-user and
// per-IP fixed windows counted in the shared store, a window that resets,
// and fail-closed behaviour when the counter store cannot be reached.

import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadConfig, productionSecurityViolations, type AppConfig } from "../../src/server/config.js";
import type { AppContext } from "../../src/server/context.js";
import { Database, migrate } from "../../src/server/db/database.js";
import { SqliteStore, type Store } from "../../src/server/db/store.js";
import { checkAdvisorGenerationLimitAsync } from "../../src/server/http/advisor-rate-limit.js";
import { AppError, ManualClock } from "../../src/server/util.js";

function findRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "package.json"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("repo root not found");
}
const ROOT = findRoot();
const NOW = "2026-11-20T15:00:00.000Z";

function tempConfig(overrides: Partial<AppConfig> = {}): { config: AppConfig; dir: string } {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-advlimit-config-"));
  const config = loadConfig({ ALETHEIA_DATA_DIR: dir, NODE_ENV: "test" }, overrides);
  return { config, dir };
}

interface LimiterRig {
  app: Pick<AppContext, "store" | "clock" | "config">;
  clock: ManualClock;
  cleanup(): Promise<void>;
}

function limiterRig(overrides: Partial<AppConfig> = {}): LimiterRig {
  const { config, dir } = tempConfig(overrides);
  const db = new Database(config.dbPath, config.dbBusyTimeoutMs);
  migrate(db, join(ROOT, "migrations"), NOW);
  const store = new SqliteStore(db);
  const clock = new ManualClock(NOW);
  return {
    app: { store, clock, config },
    clock,
    cleanup: async () => {
      await store.close().catch(() => undefined);
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

test("config: advisor rate limit defaults are on, 10 per user and 30 per IP per hour", () => {
  const { config, dir } = tempConfig();
  try {
    assert.equal(config.advisorRateLimitEnabled, true);
    assert.equal(config.advisorRateLimitPerUser, 10);
    assert.equal(config.advisorRateLimitPerIp, 30);
    assert.equal(config.advisorRateLimitWindowMinutes, 60);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("config: advisor rate limit values come from the environment and are validated", () => {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-advlimit-env-"));
  try {
    const config = loadConfig({
      ALETHEIA_DATA_DIR: dir,
      NODE_ENV: "test",
      ALETHEIA_ADVISOR_RATE_LIMIT_PER_USER: "4",
      ALETHEIA_ADVISOR_RATE_LIMIT_PER_IP: "9",
      ALETHEIA_ADVISOR_RATE_LIMIT_WINDOW_MINUTES: "15",
    });
    assert.equal(config.advisorRateLimitPerUser, 4);
    assert.equal(config.advisorRateLimitPerIp, 9);
    assert.equal(config.advisorRateLimitWindowMinutes, 15);
    assert.throws(() => loadConfig({ ALETHEIA_DATA_DIR: dir, NODE_ENV: "test", ALETHEIA_ADVISOR_RATE_LIMIT_PER_USER: "0" }), /ALETHEIA_ADVISOR_RATE_LIMIT_PER_USER/);
    assert.throws(() => loadConfig({ ALETHEIA_DATA_DIR: dir, NODE_ENV: "test", ALETHEIA_ADVISOR_RATE_LIMIT_PER_IP: "many" }), /ALETHEIA_ADVISOR_RATE_LIMIT_PER_IP/);
    assert.throws(() => loadConfig({ ALETHEIA_DATA_DIR: dir, NODE_ENV: "test", ALETHEIA_ADVISOR_RATE_LIMIT: "sometimes" }), /ALETHEIA_ADVISOR_RATE_LIMIT/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("config: production gate refuses a disabled advisor rate limit", () => {
  const prodEnv = { ALETHEIA_POSTGRES_URL: "postgres://aletheia_app:x@127.0.0.1:5432/aletheia", KEY_SERVICE_URL: "http://127.0.0.1:8791" };
  const { config: off, dir: dirOff } = tempConfig({ advisorRateLimitEnabled: false });
  const { config: on, dir: dirOn } = tempConfig();
  try {
    const offProblems = productionSecurityViolations(off, prodEnv);
    assert.ok(offProblems.some((p) => p.includes("ALETHEIA_ADVISOR_RATE_LIMIT")), offProblems.join("; "));
    const onProblems = productionSecurityViolations(on, prodEnv);
    assert.ok(!onProblems.some((p) => p.includes("ADVISOR_RATE_LIMIT")), onProblems.join("; "));
  } finally {
    rmSync(dirOff, { recursive: true, force: true });
    rmSync(dirOn, { recursive: true, force: true });
  }
});

test("limiter: allows up to the per-user cap, then refuses with scope 'user' and a retry delay", async () => {
  const rig = limiterRig({ advisorRateLimitPerUser: 3, advisorRateLimitPerIp: 1000, advisorRateLimitWindowMinutes: 60 });
  try {
    for (let i = 0; i < 3; i += 1) {
      const d = await checkAdvisorGenerationLimitAsync(rig.app, "user-1", "203.0.113.7");
      assert.equal(d.allowed, true, `attempt ${i + 1} should be allowed`);
    }
    const refused = await checkAdvisorGenerationLimitAsync(rig.app, "user-1", "203.0.113.7");
    assert.equal(refused.allowed, false);
    assert.equal(refused.scope, "user");
    assert.equal(refused.limit, 3);
    assert.ok(refused.retryAfterSeconds > 0 && refused.retryAfterSeconds <= 3600, `retryAfterSeconds=${refused.retryAfterSeconds}`);
    // A different user from a different address is unaffected.
    const other = await checkAdvisorGenerationLimitAsync(rig.app, "user-2", "198.51.100.9");
    assert.equal(other.allowed, true);
  } finally {
    await rig.cleanup();
  }
});

test("limiter: the window resets — generation is allowed again after the window passes", async () => {
  const rig = limiterRig({ advisorRateLimitPerUser: 2, advisorRateLimitPerIp: 1000, advisorRateLimitWindowMinutes: 60 });
  try {
    assert.equal((await checkAdvisorGenerationLimitAsync(rig.app, "user-1", "203.0.113.7")).allowed, true);
    assert.equal((await checkAdvisorGenerationLimitAsync(rig.app, "user-1", "203.0.113.7")).allowed, true);
    assert.equal((await checkAdvisorGenerationLimitAsync(rig.app, "user-1", "203.0.113.7")).allowed, false);
    rig.clock.advanceSeconds(30 * 60);
    assert.equal((await checkAdvisorGenerationLimitAsync(rig.app, "user-1", "203.0.113.7")).allowed, false, "still inside the fixed window");
    rig.clock.advanceSeconds(31 * 60);
    assert.equal((await checkAdvisorGenerationLimitAsync(rig.app, "user-1", "203.0.113.7")).allowed, true, "window has reset");
  } finally {
    await rig.cleanup();
  }
});

test("limiter: the per-IP cap is shared across users of one address", async () => {
  const rig = limiterRig({ advisorRateLimitPerUser: 1000, advisorRateLimitPerIp: 2, advisorRateLimitWindowMinutes: 60 });
  try {
    assert.equal((await checkAdvisorGenerationLimitAsync(rig.app, "user-1", "203.0.113.7")).allowed, true);
    assert.equal((await checkAdvisorGenerationLimitAsync(rig.app, "user-2", "203.0.113.7")).allowed, true);
    const refused = await checkAdvisorGenerationLimitAsync(rig.app, "user-3", "203.0.113.7");
    assert.equal(refused.allowed, false);
    assert.equal(refused.scope, "ip");
    assert.equal(refused.limit, 2);
    // The same user from another address still has budget.
    assert.equal((await checkAdvisorGenerationLimitAsync(rig.app, "user-3", "198.51.100.9")).allowed, true);
  } finally {
    await rig.cleanup();
  }
});

test("limiter: a disabled limiter always allows (operator's explicit choice, production-gated)", async () => {
  const rig = limiterRig({ advisorRateLimitEnabled: false, advisorRateLimitPerUser: 1, advisorRateLimitPerIp: 1 });
  try {
    for (let i = 0; i < 5; i += 1) {
      assert.equal((await checkAdvisorGenerationLimitAsync(rig.app, "user-1", "203.0.113.7")).allowed, true);
    }
  } finally {
    await rig.cleanup();
  }
});

test("limiter: fails closed — an unreachable counter store refuses generation with 429", async () => {
  const { config, dir } = tempConfig({ advisorRateLimitPerUser: 5 });
  const brokenStore = {
    transaction: async () => {
      throw new Error("connection to the counter store was lost");
    },
  } as unknown as Store;
  try {
    await assert.rejects(
      () => checkAdvisorGenerationLimitAsync({ store: brokenStore, clock: new ManualClock(NOW), config }, "user-1", "203.0.113.7"),
      (error: unknown) => {
        assert.ok(error instanceof AppError, "refusal is a client-safe AppError");
        assert.equal(error.status, 429);
        assert.equal(error.code, "ADVISOR_RATE_LIMIT_UNAVAILABLE");
        return true;
      },
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
