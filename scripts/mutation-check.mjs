// Mutation check: do the security tests actually detect broken controls?
//
// For each mutant, this script plants ONE deliberate defect in the compiled code (or the schema),
// runs the security test suites, and expects them to FAIL. A mutant that survives means a control
// could be removed without any test noticing. Files are restored after every run.
//
// Usage: npm run build && node scripts/mutation-check.mjs [--out evidence/v19/mutation-report.md]
//
// v19 changes:
//   * 45 mutants (was 34): added canonical-JSON, scanner, password, policy-floor,
//     transparency-proof, checkpoint-note, server-verifier, revocation-list,
//     salted-commitment and key-rotation mutants, plus the v19 unit suites that
//     detect them.
//   * Baseline pre-check: every suite is run once unmutated. A suite that fails
//     at baseline is EXCLUDED from mutation runs (a mutant "killed" by an
//     already-failing suite proves nothing) and the report says so plainly.
//     A baseline-failing suite is retried once; a pass on retry counts as green
//     and the flake is recorded.
//   * Tiered runs: fast unit suites run first for every mutant; the slower
//     integration suites run only for mutants the unit suites did not kill.
//     A mutant killed in either tier counts as killed; the tier is recorded.
//
// Score = killed / applied. "NOT APPLIED" (pattern not found) mutants are
// listed but excluded from the score. Exit 0 only when every applied mutant
// was killed; otherwise exit 1 and the survivors are listed in the report.

import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const UNIT_SUITES = [
  "dist/tests/unit/gate-decision.test.js",
  "dist/tests/unit/v19-gate-redaction.test.js",
  "dist/tests/unit/v19-policy.test.js",
  "dist/tests/unit/v19-crypto.test.js",
  "dist/tests/unit/v19-verify-core.test.js",
  "dist/tests/unit/crypto-and-data.test.js",
  "dist/tests/unit/crypto-v19.test.js",
  "dist/tests/unit/redaction-performance.test.js",
  // v19 coordinator: kills the duplicated-record, non-string-scanner,
  // transparency-proof, checkpoint-note, server-non-Ed25519 and
  // admin-role-combination mutants that survived the 83% run.
  "dist/tests/unit/v19-mutation-survivors.test.js",
  // v21 testing slice: branch-gap suites for the CMS/X.509 verifier and
  // the core package verifier (verify-core.js mutants).
  "dist/tests/unit/v21-cms-branches.test.js",
  "dist/tests/unit/v21-verify-core-branches.test.js",
  // v21 mutation survivors (SQLite store): kills the snapshot, policy
  // integrity, dispatcher and SQLite-trigger mutants that survived the
  // 39/47 run — the SQLite dispatcher/snapshot code is only executed here.
  "dist/tests/unit/v21-mutation-survivors.test.js",
];
const INTEGRATION_SUITES = [
  "dist/tests/integration/acceptance-attacks.test.js",
  "dist/tests/integration/evidence-tamper.test.js",
  "dist/tests/integration/security.test.js",
  "dist/tests/integration/fail-closed.test.js",
  "dist/tests/integration/review-findings.test.js",
  // v19 coordinator: fault-injection kills the halted-receipt mutant, which
  // survived the 83% run only because this suite was not listed here.
  "dist/tests/integration/v19-fault-injection.test.js",
  // v21 mutation survivors (Postgres): kills the PG-path equivalents of the
  // SQLite mutants — snapshot-pg, dispatcher-pg and the PG PERMIT trigger.
  "dist/tests/integration/v21-mutation-survivors-pg.test.js",
  // RFC-071: kills the reveal inclusion-proof mutant. The suite's negative
  // vectors run the compiled core's verifyReveal directly (its CLI vectors
  // load the source core, which a dist-planted mutant cannot reach).
  "dist/tests/integration/selective-disclosure.test.js",
];

const GATE = "dist/core/gate-decision.js";
const SNAP = "dist/src/server/proofspine/snapshot.js";
const SNAP_PG = "dist/src/server/proofspine/snapshot-pg.js";
const DISP_PG = "dist/src/server/proofspine/dispatcher-pg.js";
const PG_TRIGGER = "migrations/pg/001_initial.sql";
const VERIFY = "dist/core/verify-core.js";
const SCAN = "dist/core/redaction-scan.js";
const MUTANTS = [
  ["Gate always permits", GATE, "const permit = reasons.length === 0 && complete;", "const permit = true;"],
  ["Gate ignores approval expiry", GATE, 'if (now >= parseTimestamp(a.expiresAt, "approval.expiresAt")) return "EXPIRED";', ""],
  ["Gate allows self-approval", GATE, 'if (a.reviewerId === s.action.proposedBy) return "SELF_APPROVAL";', ""],
  ["Gate ignores approver role", GATE, 'if (!intersects(a.reviewerRoles, rule.approverRoles)) return "REVIEWER_NOT_AUTHORIZED";', ""],
  ["Gate ignores executor role", GATE, "else if (!intersects(s.requester.roles, rule.executorRoles)) {", "else if (false) {"],
  ["Gate ignores consent scope", GATE, 'if (!c.scope.includes(s.action.type)) return "SCOPE_MISMATCH";', ""],
  ["Gate ignores blocking redaction findings", GATE, 'if (blocking.length > 0) fail("redaction", "REDACTION_BLOCKING_FINDINGS", detail);', 'if (false) fail("redaction", "REDACTION_BLOCKING_FINDINGS", detail);'],
  ["Gate ignores prior execution (duplicate guard)", GATE, 'if (s.execution.executionId !== null) fail("action.state", "ALREADY_EXECUTED"', 'if (false) fail("action.state", "ALREADY_EXECUTED"'],
  ["Gate ignores policy integrity", GATE, "if (s.policy.integrityVerified === true) pass(", "if (true) pass("],
  ["Snapshot ignores approval revocations", SNAP, 'revoked: !!(await db.get("SELECT 1 FROM approval_revocations WHERE approval_id = ?", row.id))', "revoked: false"],
  ["Snapshot ignores consent revocations", SNAP, 'revoked: !!(await db.get("SELECT 1 FROM consent_revocations WHERE consent_id = ?", row.id))', "revoked: false"],
  ["Snapshot skips chain attestation of approvals", SNAP, 'chainEventPresent: await hasAttestationAsync(db, scope, "approval.recorded", row.record_hash)', "chainEventPresent: true"],
  ["Snapshot trusts roles recorded at approval time", SNAP, "reviewerRoles: reviewer.roles,", 'reviewerRoles: ["reviewer"],'],
  ["Policy integrity check disabled", "dist/src/server/domain/policies.js", "return { record, integrityVerified: valid && defOk && columnsOk };", "return { record, integrityVerified: true };"],
  ["Validator accepts authorization assertions", "dist/src/server/http/validate.js", "if (assertions.length > 0) {", "if (false) {"],
  ["Dispatcher skips its pre-send re-check", "dist/src/server/proofspine/dispatcher.js", 'if (result.decision === "DENY") {', "if (false) {"],
  ["CSRF token not checked", "dist/src/server/http/server.js", 'if (typeof csrf !== "string" || !safeEqual(csrf, user.csrfToken)) {', "if (false) {"],
  ["Logged-out sessions still valid", "dist/src/server/auth/users.js", "if (!session || session.revoked_at) return null;", "if (!session) return null;"],
  ["Account lockout disabled", "dist/src/server/auth/users.js", "if (found.locked_until && found.locked_until > started.toISOString()) {", "if (false) {"],
  ["Verifier skips Ed25519 check", VERIFY, 'return (await ed25519Verify(key.publicKey, sig.value, message)) ? { ok: true, reason: "OK" } : { ok: false, reason: "BAD_SIGNATURE" };', 'return { ok: true, reason: "OK" };'],
  ["Verifier skips manifest hash comparison", VERIFY, "} else if (want !== h) {", "} else if (false) {"],
  ["Verifier skips chain-head check", VERIFY, "if (!manifest.chainHead || manifest.chainHead.seq !== (head ? head.seq : 0) || manifest.chainHead.eventHash !== (head ? head.eventHash : null)) {", "if (false) {"],
  ["Database trigger requiring PERMIT removed", "migrations/001_initial.sql", "CREATE TRIGGER executions_require_permit BEFORE INSERT ON executions WHEN NOT EXISTS (", "CREATE TRIGGER executions_require_permit BEFORE INSERT ON executions WHEN 0 = 1 AND NOT EXISTS ("],
  // Controls added after the independent review (docs/CLAIMS_AND_EVIDENCE.md section 12).
  ["Gate lets rejections expire or lapse", GATE, 'if (a.decision !== "approve") return "VALID";', ""],
  ["Gate ignores when the policy was last activated", GATE, 'if (createdAt < policyActivatedAt) return "PREDATES_POLICY_ACTIVATION";', ""],
  ["Gate ignores decision records that fail integrity when others are valid", GATE, "if (integrityFailures.length > 0) {", "if (false) {"],
  ["Admin role may be combined with other roles (API check removed)", "dist/src/server/auth/users.js", 'if (roles.includes("admin") && roles.some((r) => r !== "admin")) {', "if (false) {"],
  ["Administrator-set passwords need not be replaced", "dist/src/server/http/server.js", "if (user.passwordChangeRequired && !route.allowedBeforePasswordChange) {", "if (false) {"],
  ["Halted receipt always claims nothing was sent", "dist/src/server/proofspine/dispatcher.js", "code: outbox.attempts > 1 ? HALT_CODES.afterUnconfirmedAttempts : HALT_CODES.nothingSent,", "code: HALT_CODES.nothingSent,"],
  ["Replay records identified by the replayed evaluation", "dist/src/server/proofspine/export.js", 'replayVerifications: "replayId",', 'replayVerifications: "evaluationId",'],
  ["Closed matters accept approval withdrawals (API check removed)", "dist/src/server/domain/approvals.js", 'if ((await getMatterRowAsync(tx, row.matter_id)).status !== "open")', "if (false)"],
  ["Strict JSON parser accepts duplicate member names", VERIFY, "if (seen.has(key)) fail(", "if (false) fail("],
  ["Verifier accepts duplicated records", VERIFY, "if (itemHashes.has(`${c}\\u0000${id}`)) {", "if (false) {"],
  [
    "Scan pattern with competing quantifiers (the pre-review date-of-birth pattern)",
    SCAN,
    "(?:[ \\t]*[:\\-])?[ \\t]*\\d{1,2}[/.\\-]",
    "[ \\t]*[:\\-]?[ \\t]*\\d{1,2}[/.\\-]",
  ],
  // v19 additions: canonical JSON, scanner, passwords, policy floors, v2 verifier sections, crypto.
  ["Canonical JSON accepts non-integers", "dist/core/canonical.js", 'if (!Number.isSafeInteger(value)) throw new CanonicalizationError("only safe integers are permitted", path);', ""],
  ["Luhn check disabled (every card number accepted)", SCAN, "return sum % 10 === 0;", "return true;"],
  ["Scanner accepts non-string input", SCAN, 'if (typeof text !== "string") throw new TypeError("scanText expects a string");', ""],
  ["Redaction overlap merge disabled", SCAN, "if (last && span.start < last.end) {", "if (false) {"],
  ["Sync password comparison always passes", "dist/src/server/crypto/passwords.js", "return actual.length === p.expected.length && timingSafeEqual(actual, p.expected);", "return true;"],
  ["Short passwords accepted", "dist/src/server/crypto/passwords.js", 'if (password.length < 12) throw new Error("Passwords must be at least 12 characters.");', ""],
  ["Policy floor: zero approvals allowed", "dist/core/policy.js", "minimumApprovals: 1,", "minimumApprovals: 0,"],
  // The inclusion-proof condition exists TWICE in verify-core.js since
  // RFC-071: once in verifyPackage (error "transparency") and once in
  // verifyReveal (error "reveal.inclusion"). The matcher replaces only the
  // first occurrence, so each mutant anchors on its site's error line to
  // plant in exactly one copy; the unanchored pattern silently planted in
  // the reveal copy and the package-check mutant survived (PR #26 CI).
  ["Verifier skips transparency inclusion proof", VERIFY, "if (!proofOk || sn !== 0 || cur !== sth.rootHash) { r.error(\"transparency\",", "if (false) { r.error(\"transparency\","],
  ["Verifier skips transparency inclusion proof (reveal)", VERIFY, "if (!proofOk || sn !== 0 || cur !== sth.rootHash) { r.error(\"reveal.inclusion\",", "if (false) { r.error(\"reveal.inclusion\","],
  ["Verifier accepts altered checkpoint note", VERIFY, "if (p.note !== CHECKPOINT_NOTE) {", "if (false) {"],
  ["Verifier ignores revocation lists", VERIFY, 'if (revokedKeyIds && revokedKeyIds.has(sig.keyId)) return { ok: false, reason: "KEY_REVOKED_BY_LIST" };', ""],
  ["Server verifier accepts non-Ed25519 signatures", "dist/src/server/crypto/signing.js", 'if (sig.alg !== "Ed25519") return { valid: false, reason: "UNSUPPORTED_ALGORITHM" };', ""],
  ["Salted commitment check always passes", "dist/src/server/crypto/commitments.js", "return recomputed.hash === commitment.hash && recomputed.length === commitment.length;", "return true;"],
  ["Key rotation keeps the retired private key", "dist/src/server/crypto/keystore.js", "if (current) rmSync(this.privatePath(current.keyId), { force: true });", "if (false) rmSync(this.privatePath(current.keyId), { force: true });"],
  // v21 Postgres-path equivalents of the 8 survivors. The SQLite mutants
  // above are killed by tests/unit/v21-mutation-survivors.test.js; these
  // mirror them against the code the PG production gate actually executes
  // (snapshot-pg / dispatcher-pg / migrations/pg), killed by
  // tests/integration/v21-mutation-survivors-pg.test.js.
  ["PG snapshot ignores approval revocations", SNAP_PG, 'revoked: (await client.query("SELECT 1 FROM approval_revocations WHERE approval_id = $1", [row.id])).rows.length > 0,', "revoked: false,"],
  ["PG snapshot ignores consent revocations", SNAP_PG, 'revoked: (await client.query("SELECT 1 FROM consent_revocations WHERE consent_id = $1", [row.id])).rows.length > 0,', "revoked: false,"],
  ["PG snapshot skips chain attestation of approvals", SNAP_PG, 'chainEventPresent: await hasAttestationPg(client, scope, "approval.recorded", row.record_hash)', "chainEventPresent: true"],
  ["PG snapshot trusts roles recorded at approval time", SNAP_PG, "reviewerRoles: reviewer.roles,", 'reviewerRoles: ["reviewer"],'],
  ["PG policy integrity check disabled", SNAP_PG, "integrityVerified: valid && defOk && columnsOk,", "integrityVerified: true,"],
  ["PG dispatcher skips its pre-send re-check", DISP_PG, 'if (recheck.decision === "DENY") {', "if (false) {"],
  ["PG halted receipt always claims nothing was sent", DISP_PG, "code: outbox.attempts > 1 ? HALT_CODES.afterUnconfirmedAttempts : HALT_CODES.nothingSent,", "code: HALT_CODES.nothingSent,"],
  ["PG database trigger requiring PERMIT removed", PG_TRIGGER, "CREATE TRIGGER executions_require_permit BEFORE INSERT ON executions FOR EACH ROW EXECUTE FUNCTION executions_require_permit();", "CREATE TRIGGER executions_require_permit BEFORE INSERT ON executions FOR EACH ROW WHEN (false) EXECUTE FUNCTION executions_require_permit();"],
];

function runSuites(suites) {
  // TAP output so the failing-test name can be extracted for the report.
  // 120 s timeout: under CPU contention from concurrent streams, integration
  // suites (flood test, python verifier) can exceed the default 60 s.
  return spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", "--test", "--test-reporter=tap", "--test-concurrency=1", "--test-timeout=120000", ...suites], { cwd: root, encoding: "utf8" });
}
function firstFailureOf(run) {
  // TAP prints failing tests as "not ok N - <name>" at column 0.
  const lines = run.stdout.split("\n").filter((l) => /^not ok \d+ - /.test(l));
  return (/^not ok \d+ - (.*)$/.exec(lines[0] ?? "") ?? [])[1] ?? "";
}

// --- Baseline pre-check: run every suite once unmutated. ---
console.log("== baseline (unmutated) ==");
const baseline = [];
for (const suite of [...UNIT_SUITES, ...INTEGRATION_SUITES]) {
  if (!existsSync(join(root, suite))) {
    baseline.push({ suite, status: "MISSING", flaky: false });
    console.log(`-- ${suite}: file missing, excluded`);
    continue;
  }
  let run = runSuites([suite]);
  let status = run.status === 0 ? "GREEN" : "RED";
  let flaky = false;
  if (status === "RED") {
    const retry = runSuites([suite]);
    if (retry.status === 0) {
      status = "GREEN";
      flaky = true;
      console.log(`~~ ${suite}: RED then GREEN on retry (flake recorded, kept)`);
    } else {
      console.log(`-- ${suite}: RED at baseline, excluded from mutation runs`);
    }
  } else {
    console.log(`ok ${suite}`);
  }
  baseline.push({ suite, status, flaky });
}
const greenUnit = baseline.filter((b) => b.status === "GREEN" && UNIT_SUITES.includes(b.suite)).map((b) => b.suite);
const greenIntegration = baseline.filter((b) => b.status === "GREEN" && INTEGRATION_SUITES.includes(b.suite)).map((b) => b.suite);
console.log(`baseline green: ${greenUnit.length} unit, ${greenIntegration.length} integration; excluded: ${baseline.filter((b) => b.status !== "GREEN").map((b) => b.suite).join(", ") || "none"}`);

const results = [];
for (const [name, file, find, replace] of MUTANTS) {
  const path = join(root, file);
  const original = readFileSync(path, "utf8");
  // The TypeScript compiler re-wraps lines (e.g. "if (x) return y;" becomes two lines), so match
  // the pattern with any whitespace where the pattern has whitespace.
  const pattern = new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+"));
  if (!pattern.test(original)) {
    results.push({ name, file, outcome: "NOT APPLIED (pattern not found)" });
    console.log(`?? ${name}: pattern not found in ${file}`);
    continue;
  }
  writeFileSync(path, original.replace(pattern, () => replace));
  const started = Date.now();
  let killed = false;
  let tier = "";
  let firstFailure = "";
  let failing = 0;
  try {
    if (greenUnit.length > 0) {
      const run = runSuites(greenUnit);
      failing = (run.stdout.match(/^not ok \d+ - .*$/gm) ?? []).length;
      if (run.status !== 0) {
        killed = true;
        tier = "unit";
        firstFailure = firstFailureOf(run);
      }
    }
    if (!killed && greenIntegration.length > 0) {
      const run = runSuites(greenIntegration);
      failing = (run.stdout.match(/^not ok \d+ - .*$/gm) ?? []).length;
      if (run.status !== 0) {
        killed = true;
        tier = "integration";
        firstFailure = firstFailureOf(run);
      }
    }
  } finally {
    writeFileSync(path, original);
  }
  results.push({ name, file, outcome: killed ? "KILLED" : "SURVIVED", tier, failing, firstFailure, seconds: Math.round((Date.now() - started) / 1000) });
  console.log(`${killed ? "killed  " : "SURVIVED"} ${name}${killed ? `  [${tier}] (first failing test: ${firstFailure})` : ""}`);
}

const applied = results.filter((r) => !r.outcome.startsWith("NOT APPLIED"));
const killed = applied.filter((r) => r.outcome === "KILLED").length;
const score = applied.length ? Math.round((killed / applied.length) * 1000) / 10 : 0;
const lines = [
  "# Mutation check",
  "",
  `Generated by \`node scripts/mutation-check.mjs\` on ${new Date().toISOString()}.`,
  "",
  "Each row plants one deliberate defect, runs the security suites, and records whether any test failed.",
  "\"Killed\" means the tests caught the defect.",
  "",
  "## Baseline",
  "",
  "Suites run once unmutated before any mutant. A suite that failed at baseline is excluded from",
  "mutation runs, because a mutant \"killed\" by an already-failing suite proves nothing.",
  "",
  ...baseline.map((b) => `- \`${b.suite}\`: ${b.status}${b.flaky ? " (RED then GREEN on retry — flake)" : ""}`),
  "",
  `**${killed} of ${applied.length} applied mutants killed (${score}%).** ${results.length - applied.length} mutant(s) not applied (pattern not found).`,
  applied.length !== results.length ? "" : "",
  "",
  "| # | Planted defect | File | Result | Tier | Example failing test |",
  "|---|---|---|---|---|---|",
  ...results.map((r, i) => `| ${i + 1} | ${r.name} | \`${r.file}\` | ${r.outcome} | ${r.tier ?? ""} | ${(r.firstFailure ?? "").replace(/\|/g, "\\|")} |`),
  "",
  ...results.filter((r) => r.outcome === "SURVIVED").map((r) => `SURVIVED (unreported defect class): ${r.name} in \`${r.file}\`.`),
  "",
];
const outIdx = process.argv.indexOf("--out");
if (outIdx > 0) {
  const out = join(root, process.argv[outIdx + 1]);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, lines.join("\n"));
  console.log(`wrote ${out}`);
}
console.log(`${killed}/${applied.length} mutants killed (${score}%)`);
process.exit(killed === applied.length ? 0 : 1);
