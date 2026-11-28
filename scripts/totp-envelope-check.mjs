// TOTP envelope-at-rest check (v20, V19-TOTP-001).
//
// Boots a real HTTP server (startTestEnv) with a fresh TOTP KEK, enrolls
// TOTP for reviewer3 over HTTP, and verifies the stored row directly:
//   1. POST /api/auth/totp/setup returns encryptedAtRest=true.
//   2. The SQLite user_totp row has secret_envelope set (AES-256-GCM
//      envelope: format/kekId/dekWrapped/iv/ciphertext/tag) and the
//      plaintext `secret` column empty, and the envelope text does not
//      contain the plaintext secret.
//   3. The enrolled secret still verifies (POST /api/auth/totp/verify
//      200, status enrolled+enabled) — encryption did not break login.
//   4. Postgres: migrations 006/007 applied and user_totp has a
//      secret_envelope column on aletheia_test (requires
//      ALETHEIA_TEST_POSTGRES_URL; skipped cleanly without it).
// Exit 0 when every check passes. Requires a built dist/.

import { randomBytes } from "node:crypto";
import { Client } from "pg";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const { startTestEnv } = await import(join(root, "dist/tests/helpers/harness.js"));
const { totpCode } = await import(join(root, "dist/src/server/auth/totp.js"));
const { loadTotpSecretAsync } = await import(join(root, "dist/src/server/auth/totp-store.js"));

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};

const kek = randomBytes(32).toString("base64");
const env = await startTestEnv({ configOverrides: { totpKekBase64: kek } });
try {
  const c = await env.as("reviewer3");
  const setup = await c.post("/api/auth/totp/setup", {});
  check("setup 200", setup.status === 200, `status=${setup.status}`);
  check("setup reports encryptedAtRest=true", setup.body.encryptedAtRest === true);
  const secret = String(setup.body.secret);
  check("setup returned a secret", secret.length >= 16);

  const user = env.app.context.db.get("SELECT id FROM users WHERE email = ?", "reviewer3@test.invalid");
  const row = env.app.context.db.get(
    "SELECT secret, secret_envelope, enabled FROM user_totp WHERE user_id = ?",
    user.id,
  );
  check("user_totp row exists", row !== undefined);
  check("plaintext secret column is empty", row.secret === "", `secret=${JSON.stringify(row.secret)}`);
  check("secret_envelope is set", typeof row.secret_envelope === "string" && row.secret_envelope.length > 0);
  let envelopeOk = false;
  let parsed = null;
  try {
    parsed = JSON.parse(row.secret_envelope ?? "");
    envelopeOk =
      typeof parsed.format === "string" &&
      typeof parsed.kekId === "string" &&
      typeof parsed.dekWrapped === "string" &&
      typeof parsed.iv === "string" &&
      typeof parsed.ciphertext === "string" &&
      typeof parsed.tag === "string";
  } catch { /* envelopeOk stays false */ }
  check("secret_envelope parses as a KEK envelope", envelopeOk, parsed ? `format=${parsed.format}` : "not JSON");
  check("envelope text does not contain the plaintext secret", !(row.secret_envelope ?? "").includes(secret));

  const stored = await loadTotpSecretAsync(env.app.context, user.id);
  check("loadTotpSecretAsync decrypts back to the same secret", stored?.secret === secret);
  check("loadTotpSecretAsync reports encrypted=true, legacy=false", stored?.encrypted === true && stored?.legacy === false);

  const code = totpCode(secret, env.clock.now().getTime());
  check("verify wrong code 401", (await c.post("/api/auth/totp/verify", { code: "000000" })).status === 401);
  check("verify correct code 200", (await c.post("/api/auth/totp/verify", { code })).status === 200);
  const status = (await c.get("/api/auth/totp/status")).body;
  check("status enrolled+enabled after verify", status.enrolled === true && status.enabled === true);
} finally {
  await env.close();
}

const pgUrl = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";
if (pgUrl) {
  const pg = new Client({ connectionString: pgUrl });
  try {
    await pg.connect();
    const vers = (await pg.query("SELECT version FROM schema_migrations ORDER BY version")).rows.map((r) => r.version);
    check("pg migrations 006 and 007 applied", vers.includes(6) && vers.includes(7), `versions=${vers.join(",")}`);
    const col = await pg.query(
      "SELECT data_type FROM information_schema.columns WHERE table_name = 'user_totp' AND column_name = 'secret_envelope'",
    );
    check("pg user_totp.secret_envelope column exists", col.rowCount === 1, col.rowCount === 1 ? `type=${col.rows[0].data_type}` : "missing");
  } finally {
    await pg.end();
  }
} else {
  console.log("SKIP pg migration/envelope-column checks (ALETHEIA_TEST_POSTGRES_URL not set)");
}

const pass = results.every((r) => r.ok);
console.log(`RESULT: TOTP ENVELOPE ${pass ? "PASS" : "FAIL"} (${results.filter((r) => r.ok).length}/${results.length} checks)`);
process.exit(pass ? 0 : 1);
