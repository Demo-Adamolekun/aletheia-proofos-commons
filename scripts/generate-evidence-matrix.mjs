// scripts/generate-evidence-matrix.mjs
//
// Regenerates docs/V20_EVIDENCE_MATRIX.md from the test-run evidence files
// under evidence/v20/. The matrix is CI-GENERATED: the result values in it
// are parsed out of the evidence files listed per row, never asserted here.
//
//   node scripts/generate-evidence-matrix.mjs [--check] [--out <path>] [--v21]
//
//   --check   regenerate in memory and exit 1 if the committed matrix differs
//             (CI drift gate). No file is written.
//   --out     destination path (default: docs/V20_EVIDENCE_MATRIX.md).
//   --v21     v21 mode: regenerate docs/archive/V21_EVIDENCE_MATRIX.md from the v21
//             evidence files. Rows not listed in V21_OVERRIDES are NOT RUN
//             (the v20 result stands only as v20 evidence); a row is PARTIAL
//             only when a dated v21 evidence file proves partial progress.
//             The v20 mode (no flag) is unchanged.
//
// Status vocabulary (same as docs/GAP_ANALYSIS.md):
//   DONE    — implemented and verified by the cited run.
//   PARTIAL — implemented with a stated limit, verified only in part, or the
//             cited run was RED (the RED detail is in the evidence column).
//   NOT RUN — unverified in v20, even if code exists or a v19 result stands.
//
// Fail-closed rules:
//   * an evidence file that is missing, unparsable, or lacks its expected
//     marker makes its row UNKNOWN and the script exits 1 without writing.
//   * a row with no evidence files is NOT RUN, never DONE.
//   * `cap` limits the best status a row's evidence can support (e.g. a
//     passing Keycloak login proves the OIDC half of V18-ID-001, not the
//     hardware-WebAuthn half, so the row caps at PARTIAL).
//   * `notRunReason` forces NOT RUN even when a preparatory file (e.g. a
//     check script) exists: preparing a check is not running it.
//
// The output is deterministic (no timestamps, no absolute paths) so that
// --check is stable across machines.

import { readFileSync, writeFileSync, existsSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const EVIDENCE_DIR = join(ROOT, "evidence", "v20");
const DEFAULT_OUT = join(ROOT, "docs", "V20_EVIDENCE_MATRIX.md");
const V21_OUT = join(ROOT, "docs", "archive", "V21_EVIDENCE_MATRIX.md");

// ---------------------------------------------------------------------------
// v21 mode (`node scripts/generate-evidence-matrix.mjs --v21`).
//
// v21 is a vertical-slice increment: each slice re-verifies only its own
// rows. In v21 mode every row NOT listed in V21_OVERRIDES is NOT RUN with
// the standard reason below — the v20 result stands only as v20 evidence,
// never as a v21 verification. A row is PARTIAL in v21 only when a dated
// v21 evidence file proves partial progress; the override names the slice
// and the remaining step. The v20 mode (default) is unchanged.
// ---------------------------------------------------------------------------

const EV = (file, parse, marker, extra = {}) => ({ file, parse, marker, ...extra });

const V21_NOT_RUN_REASON =
  "NOT RUN in v21 — not re-verified by the v21 interface/docs slice; the v20 result stands only as v20 evidence (docs/V20_EVIDENCE_MATRIX.md), not as a v21 verification.";

const V21_OVERRIDES = {
  "V18-UI-001": {
    evidence: [EV("evidence/v21/interface-a11y-v21.log", "marker", "\\[a11y\\] PASS: 0 axe violations on every page at 1280px and 360px")],
    cap: "PARTIAL",
    note: "Axe WCAG 2.2 AA re-verified in v21 on the final (post-refactor) build: 0 violations on every page at 1280px and 360px (50 axe runs incl. 4 Spanish), keyboard-only walkthrough PASS, 0px overflow at 360px (evidence/v21/interface-a11y-v21.log). No a11y defect found, so no web/src fix was needed. Human screen-reader audit NOT RUN (checklist prepared, docs/ACCESSIBILITY_AUDIT_CHECKLIST.md).",
  },
  "V18-UI-003": {
    evidence: [EV("evidence/v21/interface-targeted-tests-v21.log", "tap")],
    cap: "DONE",
    note: "Interface-coverage 3/3 re-run in v21 (5/5 incl. i18n 2/2; evidence/v21/interface-targeted-tests-v21.log). 7 documented exceptions unchanged.",
  },
  "V18-UI-004": {
    evidence: [EV("evidence/v21/interface-targeted-tests-v21.log", "tap")],
    cap: "DONE",
    note: "i18n parity 2/2 re-run in v21, plus a live Spanish browser pass (login 'Iniciar sesión', matters 'Casos', notice template 'Carta al cliente', no English leaks; evidence/v21/interface-a11y-v21.log).",
  },
  "V18-UI-005": {
    evidence: [EV("evidence/v21/walkthrough/interface-walkthrough-v21.log", "marker", "\\[walkthrough\\] PASS")],
    cap: "DONE",
    note: "Walkthrough re-run in v21: 14/14 checks (the 13 v20 checks plus reviewer and auditor role screenshots) at 360px (evidence/v21/walkthrough/interface-walkthrough-v21.log).",
  },
  "V18-TEST-001": {
    evidence: [EV("evidence/v21/full-suite-final-pg.log", "marker", "# pass 536"), EV("evidence/v21/coverage-server-rerun.log", "marker", "95.32")],
    cap: "PARTIAL",
    note: "Final tree, 2026-11-24: full suite 536 tests, 536 pass / 0 fail / 0 skipped on Postgres (evidence/v21/full-suite-final-pg.log). Server/shared coverage PASSES both tools: Node 95.32% line / 85.45% branch / 91.64% funcs; c8 95.58% line / 83.81% branch / 92.3% funcs (targets line >=90, branch >=80). Client coverage NOT met: web/src line 73.0%, branch 65.8% deduped (target 80%; evidence/v21/client-coverage-branch-summary.json). The client branch gap is what holds this row at PARTIAL.",
  },
  "V18-EVID-004": {
    evidence: [EV("evidence/v21/tsa-live-verify.json", "marker", "\"pythonVerifiedPinned\": true")],
    cap: "PARTIAL",
    note: "Live TSA 16/16 in v21: a token from a live (local openssl) TSA over HTTP verified by the JS client and the Python verifier against its pinned root; CRL revocation checked, revoked control rejected (evidence/v21/tsa-live-verify.json, generatedAt 2026-11-23T19:57:29Z). LIMIT: local test TSA only — NOT a public production TSA; OCSP NOT RUN (no responder, no OCSP client). Remaining: verify a token from a real public production TSA + OCSP.",
  },
  "V18-OPS-001": {
    evidence: [EV("evidence/v21/full-suite-final-pg.log", "marker", "# pass 536"), EV("evidence/v21/gate-invariant-pg.json", "marker", "\"violations\": \\[\\]"), EV("evidence/v21/sqlite-to-pg.json", "marker", "\"ok\": true")],
    cap: "DONE",
    note: "Postgres 16 is the system of record in v21 (full cutover, ADR 020): 0 real app.db call sites in src/server, sync openApp() deleted, no SQLite runtime path; architecture tests enforce the boundary (15/15). Gate invariant re-run 11,877 ops / 0 violations on Postgres (evidence/v21/gate-invariant-pg.json). Migration tool v20 SQLite -> v21 Postgres: 41 tables hash-verified + idempotent re-run + dry-run (evidence/v21/sqlite-to-pg.json). Roles aletheia_app/migrator/auditor enforced (app-role UPDATE/DELETE on append-only tables -> 42501).",
  },
  "V18-DOC-001": {
    evidence: [EV("scripts/generate-evidence-matrix.mjs", "exists"), EV(".github/workflows/production-ci.yml", "marker", "evidence-matrix")],
    cap: "PARTIAL",
    note: "Generator extended with a --v21 mode in v21; this file is its v21 output. Full production CI still NOT RUN (see DEP-003).",
  },
  "V19-UI-006": {
    evidence: [EV("evidence/v21/interface-targeted-tests-v21.log", "tap")],
    cap: "DONE",
    note: "Password-reset routes covered by interface-coverage 3/3 re-run in v21.",
  },
  "V19-UI-007": {
    evidence: [EV("evidence/v21/interface-targeted-tests-v21.log", "tap")],
    cap: "DONE",
    note: "Covered by interface-coverage 3/3 re-run in v21.",
  },
  "V19-UI-008": {
    evidence: [EV("evidence/v21/interface-targeted-tests-v21.log", "tap")],
    cap: "DONE",
    note: "Covered by interface-coverage 3/3 re-run in v21.",
  },
  "V20-UI-009": {
    evidence: [EV("evidence/v21/interface-targeted-tests-v21.log", "tap")],
    cap: "DONE",
    note: "i18n parity 2/2 re-run in v21, plus a live Spanish browser pass on every page family (evidence/v21/interface-a11y-v21.log).",
  },
  "V20-UI-010": {
    evidence: [EV("evidence/v21/interface-targeted-tests-v21.log", "tap")],
    cap: "DONE",
    note: "Security page (step-up, OIDC, TOTP, WebAuthn), Matter Access tab (ACL), Admin key rotate/revoke requests covered by interface-coverage 3/3 re-run in v21; live browser walkthrough 14/14 in v21. Three documented exceptions remain (OIDC callback, login-page OIDC button visibility, non-discoverable WebAuthn credentials).",
  },
  "V20-UI-011": {
    evidence: [EV("evidence/v21/interface-a11y-v21.log", "marker", "\\[a11y\\] PASS: 0 axe violations on every page at 1280px and 360px")],
    cap: "PARTIAL",
    note: "0 violations on every page at 1280px and 360px; keyboard walkthrough + overflow clean in v21 (evidence/v21/interface-a11y-v21.log). Human screen-reader audit NOT RUN (checklist prepared).",
  },
  "V20-UI-012": {
    evidence: [EV("evidence/v21/walkthrough/interface-walkthrough-v21.log", "marker", "\\[walkthrough\\] PASS")],
    cap: "DONE",
    note: "14/14 checks pass in v21 with screenshots for caseworker, admin, reviewer and auditor roles at 360px (evidence/v21/walkthrough/interface-walkthrough-v21.log). Script: scripts/walkthrough-v21.mjs.",
  },
  "V20-DOC-004": {
    evidence: [EV("scripts/generate-evidence-matrix.mjs", "exists"), EV(".github/workflows/production-ci.yml", "marker", "evidence-matrix")],
    cap: "PARTIAL",
    note: "Generator + --v21 mode delivered; matrix regenerated for v21 (this file, with the full-slice overrides added 2026-11-24). The v21 matrix is not yet wired into the CI drift job; full production CI still NOT RUN.",
  },
  "V18-DEP-002": {
    evidence: [EV("evidence/v21/docker-deployment-test.log", "marker", "DOCKER DEPLOYMENT TEST PASSED")],
    cap: "PARTIAL",
    note: "Docker image aletheia-proofos:21.0.0 built from the final tree (id 38e24bc61497, 240 MB; evidence/v21/docker-build.log) and the deployment test PASSED end to end, 55 checks / 0 failures, via the standalone containerd (evidence/v21/docker-deployment-test.log). docker compose up itself did NOT run in the validation environment (libnetwork setns blocked by the cell seccomp filter); the compose file is validated (docker-compose config rc=0) and updated for Postgres + the key service. Needs a host where setns(2) is allowed.",
  },
  "V18-DEP-005": {
    evidence: [EV("evidence/v21/trivy-carryforward.log", "marker", "48 findings"), EV("evidence/v21/npm-audit.log", "marker", "0 vulnerabilities")],
    cap: "PARTIAL",
    note: "Trivy 0.76.2 on the pinned base: HIGH 47 + CRITICAL 1 (CVE-2023-45853 zlib, no bookworm fix) — NOT zero unresolved critical/high. A fresh Trivy scan of the final image did not run here (binary download stalls; ghcr.io DB pull timed out; container egress denied), but the 48 findings were re-verified package-by-package against the new image (same base digest, same lockfile, 0 version mismatches; evidence/v21/trivy-carryforward.log). SBOM (305 components) carried forward on the same basis. npm audit 0 vulnerabilities and osv-scanner 0 (re-verified 2026-11-24).",
  },
  "V18-DEP-006": {
    evidence: [EV("evidence/v21/sqlite-to-pg.json", "marker", "\"ok\": true")],
    cap: "DONE",
    note: "Migration tool v20 SQLite -> v21 Postgres re-run on the final tree: 41 tables hash-verified, idempotent re-run ok, dry-run ok (evidence/v21/sqlite-to-pg.json, sqlite-to-pg-rerun.json, sqlite-to-pg-dryrun.json).",
  },
  "V18-EVID-003": {
    evidence: [EV("evidence/v21/tsa-keyservice.log", "marker", "5/5 pass"), EV("evidence/v21/docker-deployment-test.log", "marker", "key service started on the host")],
    cap: "PARTIAL",
    note: "Separate key service DONE at runtime in v21: SoftHSM2 9/9 re-run, key-service tests 5/5 on a real SoftHSM2 token (tamper rejected, export refused 403, rotation + revocation end to end), openAppAsync + Postgres gate + CLI init all sign via the service (ADR 020, ADR 021), deployment test 55/55 with the host key service. LIMIT: cloud KMS adapter NOT BUILT (SoftHSM2-only); gate attestations are signed inside the SERIALIZABLE gate transaction (ADR 020 residual).",
  },
  "V18-TEST-003": {
    evidence: [EV("evidence/v21/mutation-report.md", "marker", "55 of 55 applied mutants killed")],
    cap: "DONE",
    note: "Valid mutation re-run on the final tree: 55/55 killed (100%), rc=0, including 8 new PG-path mutants added after the cutover moved live execution to Postgres (the pre-cutover 47/47 report had 8 survivors on the SQLite paths; evidence/v21/mutation-report.md, mutation-run.log).",
  },
  "V18-TEST-004": {
    evidence: [EV("evidence/v21/fuzz-report.json", "marker", "\"cases\": 10000")],
    cap: "PARTIAL",
    note: "Fuzz 10,000 cases, 0 violations; differential 10,000 cases PASS (evidence/v21/fuzz-report.json, differential-report.json). 20-repeat full-suite run NOT RUN (each run ~3.5 min, 20x is ~70 min; recorded honestly, not claimed).",
  },
  "V18-TEST-005": {
    evidence: [EV("evidence/v21/load-report-pg.json", "marker", "\"pass\": true")],
    cap: "PARTIAL",
    note: "Load on Postgres, 3 runs, all pass: Phase A 0 errors (p50 83-109ms, p95 473-632ms), Phase B 0 errors (p50 22-27ms, p95 30-72ms), Phase C exactly 1 permit / 9 denies (evidence/v21/load-report-pg.json + load-report-pg-run{1,2,3}.json). Multibrowser 14/14 and fail-closed suite green on Postgres (full suite 536/536). The PG load needed a real fix first: SERIALIZABLE retries exhausted under 10-way contention until the retry budget went 3 -> 8 with jittered backoff (ADR 022).",
  },
  "V18-OPS-002": {
    evidence: [EV("evidence/v21/prodops.log", "marker", "SKIP LOCKED lease drill PASSED")],
    cap: "DONE",
    note: "Two-instance SKIP LOCKED lease drill PASSED (run 1): two worker processes, 20 pending outbox rows raced twice, 20 unique claims both rounds, 0 double-claims, every claim attempts == 1 (evidence/v21/prodops.log, prodops/lease-drill/).",
  },
  "V18-OPS-004": {
    evidence: [EV("evidence/v21/prodops.log", "marker", "PITR restore drill PASSED")],
    cap: "DONE",
    note: "PITR restore drill PASSED (run 13, exit 0): genuine PITR with WAL archiving, pg_basebackup + WAL archive, DB destroyed and restored to a recovery target time; identical row counts on all 10 tables, gate decision intact, matter chain 4/4 + system chain 2/2 valid with attestations; pre-backup package verified by both verifiers (evidence/v21/prodops.log, prodops/restore-drill/).",
  },
  "V18-OPS-005": {
    evidence: [EV("evidence/v21/prodops.log", "marker", "observability check PASSED")],
    cap: "DONE",
    note: "Observability check PASSED (run 2): health 200, metrics 200 as auditor, 403 as caseworker, all 5 ALERT_RULES match deploy/alerts.yml, forced failure -> health 503 degraded and AletheiaHttp5xx fires; metrics-disabled env -> 503 (evidence/v21/prodops.log, prodops/observability/).",
  },
  "V18-OPS-006": {
    evidence: [EV("evidence/v21/prodops.log", "marker", "retention / legal-hold / crypto-shredding drill PASSED")],
    cap: "DONE",
    note: "Retention / legal-hold / crypto-shredding drill PASSED (run 12): hold -> purge refused LEGAL_HOLD_ACTIVE 409; release + finalize + retainYears=0 -> purge deleted content + envelope rows (wrapped DEK gone), payload_hash kept, chain 12/12 valid, pre-purge package verifies with both verifiers; app-role purge refused 42501 (evidence/v21/prodops.log, prodops/retention-drill/).",
  },
  "V19-OPS-016": {
    evidence: [EV("evidence/v21/prodops.log", "marker", "observability check PASSED")],
    cap: "DONE",
    note: "Metrics endpoint is Prometheus text, auditor-only (200 as auditor, 403 as caseworker; observability drill, evidence/v21/prodops.log).",
  },
  "V19-OPS-017": {
    evidence: [EV("evidence/v21/prodops.log", "marker", "observability check PASSED")],
    cap: "DONE",
    note: "Alert rules file deploy/alerts.yml matches all 5 ALERT_RULES the endpoint exports; a forced failure fires AletheiaHttp5xx (observability drill, evidence/v21/prodops.log).",
  },
  "V19-OPS-018": {
    evidence: [EV("evidence/v21/load-report-pg.json", "marker", "\"pass\": true")],
    cap: "DONE",
    note: "Measured SLOs from a real load run on Postgres: Phase A p50 83-109ms / p95 473-632ms, Phase B p50 22-27ms / p95 30-72ms, Phase C p50 354-499ms / p95 605-812ms, 0 errors in all three runs (evidence/v21/load-report-pg.json).",
  },
  "V19-OPS-019": {
    evidence: [EV("docker-compose.yml", "marker", "ALETHEIA_POSTGRES_URL")],
    cap: "PARTIAL",
    note: "Compose file updated for v21: Postgres is the system of record (ALETHEIA_POSTGRES_URL, app role), key service documented as a host-side process (it binds 127.0.0.1 only), image 21.0.0 (docker-compose.yml). docker compose up itself NOT RUN in the validation environment (libnetwork setns blocked); the deployment test via containerd passed 55/55 instead.",
  },
  "V20-TEST-006": {
    evidence: [EV("evidence/v21/mutation-report.md", "marker", "55 of 55 applied mutants killed")],
    cap: "DONE",
    note: "Mutation re-run to completion on the final tree: 55/55 killed (100%), rc=0 (evidence/v21/mutation-report.md, mutation-run.log). The 8 survivors from the first post-cutover run (39/47) are all killed by the new PG-path mutants and their regression tests.",
  },
};

// Static v21 blockers (rendered verbatim in v21 mode; the v20 BLOCKERS
// below are evaluated from v20 files only in v20 mode).
const V21_BLOCKERS = [
  { title: "docker compose up cannot run in the validation environment (libnetwork setns blocked)",
    file: "evidence/v21/docker-deployment-test.log",
    quote: "DOCKER DEPLOYMENT TEST PASSED",
    consequence: "Updated 2026-11-24: containers DO run in the validation environment now (Docker 29.1.3 + crun via the crun-cell wrapper, vfs storage driver, standalone containerd with the native snapshotter). The image aletheia-proofos:21.0.0 was built and the deployment test passed 55/55 end to end through containerd. What still cannot run here is `docker compose up` itself: the daemon's libnetwork calls setns(2), which the cell's seccomp filter blocks ('failed to create default sandbox ... operation not permitted'). Needs a host where setns(2) is allowed for compose-managed networking." },
  { title: "Concurrent-slice build breakage (transient, 2026-11-23 19:48–19:52 UTC)",
    file: "evidence/v21/interface-docs.log",
    quote: "another v21 slice was mid-edit of src/server/domain/actions.ts",
    consequence: "One axe run aborted (SyntaxError in dist) and one build failed on tsc errors; repaired by that slice, build green again ~19:55 UTC. The final v21 axe PASS and walkthrough PASS runs are on the green post-refactor build. No file of another slice was edited by the interface/docs slice." },
  { title: "Full production CI never run on GitHub (no git remote)",
    file: ".github/workflows/production-ci.yml",
    quote: "NEVER run on GitHub",
    consequence: "Validated locally in v21 with actionlint 1.7.7 exit 0 and yamllint exit 0 (line-length warnings only; evidence/v21/workflow-actionlint-v21.log, workflow-yamllint-v21.log). Local lint is not a CI run." },
];

const STATUS_RANK = { "NOT RUN": 0, PARTIAL: 1, DONE: 2 };
const rank = (s) => STATUS_RANK[s] ?? -1;
const minStatus = (a, b) => (rank(a) <= rank(b) ? a : b);

// ---------------------------------------------------------------------------
// Evidence parsers. Each returns { ok: boolean, detail: string } or throws
// on an unparsable file (fail closed: the caller turns that into UNKNOWN).
// ---------------------------------------------------------------------------

function readText(rel) {
  const p = join(ROOT, rel);
  if (!existsSync(p)) throw new Error(`missing evidence file: ${rel}`);
  return readFileSync(p, "utf8");
}

function lastMatch(text, re) {
  let m = null;
  for (const hit of text.matchAll(new RegExp(re.source, re.flags + "g"))) m = hit;
  return m;
}

const parsers = {
  // Node --test summary block, in either of its two spellings:
  //   TAP:    "# tests N / # pass P / # fail F / # skipped S"
  //   runner: "ℹ tests N / ℹ pass P / ℹ fail F / ℹ skipped S"
  tap(rel) {
    const text = readText(rel);
    const pick = (name) => {
      const tap = lastMatch(text, new RegExp(`^# ${name} (\\d+)$`, "m"));
      if (tap) return Number(tap[1]);
      const run = lastMatch(text, new RegExp(`^\u2139 ${name} (\\d+)$`, "m"));
      if (run) return Number(run[1]);
      return null;
    };
    const tests = pick("tests");
    const pass = pick("pass");
    const fail = pick("fail");
    const skipped = pick("skipped");
    if (tests === null || pass === null || fail === null)
      throw new Error(`no TAP summary in ${rel}`);
    const detail =
      `${tests} tests, ${pass} pass, ${fail} fail` +
      (skipped !== null ? `, ${skipped} skipped` : "");
    return { ok: fail === 0, detail: fail === 0 ? detail : `${detail} — RUN RED` };
  },

  // JSON with "status": "PASS", "pass": true, or "ok": true; also the
  // conformance shape { vectors, js: {pass}, py: {pass}, mismatches }.
  json(rel) {
    const text = readText(rel);
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(`not valid JSON: ${rel}`);
    }
    if (
      typeof data.vectors === "number" &&
      data.js && typeof data.js.pass === "number" &&
      data.py && typeof data.py.pass === "number"
    ) {
      const ok =
        data.js.pass === data.vectors &&
        data.py.pass === data.vectors &&
        (data.mismatches === 0 || data.mismatches === undefined);
      return {
        ok,
        detail: ok
          ? `JS ${data.js.pass}/${data.vectors}, Python ${data.py.pass}/${data.vectors}, ${data.mismatches ?? 0} mismatches`
          : `RUN RED: JS ${data.js.pass}/${data.vectors}, Python ${data.py.pass}/${data.vectors}`,
      };
    }
    if (data.status === "PASS" || data.pass === true || data.ok === true) {
      const extra = [];
      if (typeof data.states === "number") extra.push(`${data.states} states`);
      if (typeof data.edges === "number") extra.push(`${data.edges} edges`);
      if (typeof data.total === "number") extra.push(`${data.total} cases`);
      if (typeof data.violationCount === "number")
        extra.push(`${data.violationCount} violations`);
      return { ok: true, detail: extra.length ? extra.join(", ") : "PASS" };
    }
    if (data.status === "FAIL" || data.pass === false || data.ok === false)
      return { ok: false, detail: "RUN RED" };
    throw new Error(`no PASS/FAIL status in ${rel}`);
  },

  // A literal marker line must be present in the file.
  marker(rel, pattern) {
    const text = readText(rel);
    const re = new RegExp(pattern);
    const hit = text.match(re);
    if (!hit) throw new Error(`marker /${pattern}/ not found in ${rel}`);
    return { ok: true, detail: hit[0].trim() };
  },

  // npm audit JSON (auditReportVersion 2): 0 high and 0 critical.
  audit(rel) {
    const text = readText(rel);
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(`not valid JSON: ${rel}`);
    }
    const v = data?.metadata?.vulnerabilities;
    if (!v || typeof v.high !== "number" || typeof v.critical !== "number")
      throw new Error(`no vulnerability metadata in ${rel}`);
    const ok = v.high === 0 && v.critical === 0;
    return {
      ok,
      detail: `0 high / 0 critical (info ${v.info}, low ${v.low}, moderate ${v.moderate}, total ${v.total})`,
    };
  },

  // Byte-identical deterministic double build: both hash lists identical and
  // the diff file empty.
  hashdiff(relA, relB, relDiff) {
    const a = readText(relA);
    const b = readText(relB);
    const d = readText(relDiff);
    if (a.length === 0 || b.length === 0)
      throw new Error(`empty hash list: ${relA} / ${relB}`);
    const ok = a === b && d.trim() === "";
    const lines = a.trim().split("\n").length;
    return {
      ok,
      detail: ok
        ? `two clean builds, ${lines} files, byte-identical hashes`
        : "hash lists differ or diff non-empty — RUN RED",
    };
  },

  // File exists and is non-empty (used only for static artefacts whose
  // presence IS the evidence: a written SBOM, a rules file, a waiver).
  exists(rel) {
    const p = join(ROOT, rel);
    if (!existsSync(p)) throw new Error(`missing evidence file: ${rel}`);
    const size = statSync(p).size;
    if (size === 0) throw new Error(`empty evidence file: ${rel}`);
    return { ok: true, detail: `file present (${size} bytes)` };
  },

  // Human-review placeholder: NOT RUN unless a real report file exists.
  // `rel` is the placeholder; `reportGlob` is a prefix to look for.
  placeholder(rel, reportPrefix) {
    const text = readText(rel);
    if (!/NOT RUN/.test(text))
      throw new Error(`placeholder ${rel} does not state NOT RUN`);
    return {
      ok: false,
      detail: `placeholder only (${reportPrefix} report not filed)`,
      notRun: true,
    };
  },
};

function parseEvidence(spec) {
  const { file, parse, marker, file2, file3 } = spec;
  switch (parse) {
    case "tap":
      return parsers.tap(file);
    case "json":
      return parsers.json(file);
    case "marker":
      return parsers.marker(file, marker);
    case "audit":
      return parsers.audit(file);
    case "hashdiff":
      return parsers.hashdiff(file, file2, file3);
    case "exists":
      return parsers.exists(file);
    case "placeholder":
      return parsers.placeholder(file, marker);
    default:
      throw new Error(`unknown parser: ${parse}`);
  }
}

// ---------------------------------------------------------------------------
// Row table. `evidence` lists the files whose contents prove the status;
// `cap` is the best status that evidence can support; `note` is the
// human-written limit or carry-forward that the parsed result does not
// itself state. Nothing here asserts a result: every DONE/PARTIAL comes
// from a parser reading a file. Rows with no evidence are NOT RUN.
// ---------------------------------------------------------------------------

const E = (file, parse, marker, extra = {}) => ({ file, parse, marker, ...extra });

const ROWS = [
  // Deployability (V18-DEP)
  { id: "V18-DEP-001", section: "Deployability", req: "Pinned toolchain, committed lockfile, clean `npm ci` build",
    evidence: [E("evidence/v20/interface-npm-ci.log", "marker", "npm ci exit=0")], cap: "DONE",
    note: "Lockfile committed in v19; `npm ci` exit 0 in v20 (27 packages in the first-run log; re-verified exit 0 at the continuation baseline, 91 packages, evidence/v20/baseline-npm-ci.log). No new lockfile change in v20." },
  { id: "V18-DEP-002", section: "Deployability", req: "Docker image built, compose stack run",
    evidence: [E("evidence/v20/docker-status-v20-continue2.log", "marker", "Docker: NOT RUN")], cap: "NOT RUN",
    notRunReason: "No container can execute in the validation environment: namespace checks fail (unshare --user --mount --pid --fork --mount-proc: mount /proc failed: Operation not permitted; cgroup delegation denied even as uid 0). docker.io NOT installed; dockerd never started; no `docker build` / `compose up` / `run` attempted; no image unpacked. Needs a host with real namespace/cgroup privileges.",
    note: "Privilege checks re-run 2026-11-23 (evidence/v20/docker-status-v20-continue2.log). See also V19-OPS-019." },
  { id: "V18-DEP-003", section: "Deployability", req: "Full per-push and nightly CI green",
    evidence: [E(".github/workflows/production-ci.yml", "marker", "NEVER run on GitHub")], cap: "NOT RUN",
    notRunReason: "Full production CI workflow exists but has NEVER run on GitHub (no git remote in this checkout). Validated locally with actionlint + yamllint only.",
    note: "Zero-dependency partial workflow (offline-security-checks.yml) is not full CI." },
  { id: "V18-DEP-004", section: "Deployability", req: "Recorded deterministic double build",
    evidence: [E("evidence/v20/deploy-build-1-hashes.txt", "hashdiff", null, { file2: "evidence/v20/deploy-build-2-hashes.txt", file3: "evidence/v20/deploy-double-build-diff.txt" })], cap: "DONE",
    note: "Both builds exit 0 (deploy-build-1.log, deploy-build-2.log); hash lists identical, diff empty." },
  { id: "V18-DEP-005", section: "Deployability", req: "CI image vulnerability scan + CycloneDX SBOM, zero unresolved critical/high",
    evidence: [E("evidence/v20/deploy-npm-audit-yarnpkg-v2.json", "audit"), E("evidence/v20/sbom.cdx.json", "exists")], cap: "PARTIAL",
    note: "Audit 0 high/critical via the yarnpkg mirror (default registry audit endpoint still returns 403 policy_denied). No container image scan: no image exists (see DEP-002)." },
  { id: "V18-DEP-006", section: "Deployability", req: "Tested legacy DB to v20 migration (trusted checkpoint)",
    evidence: [E("evidence/v20/testing-notes.md", "marker", "checkpoint test now uses conformance vector v2-092")], cap: "PARTIAL",
    note: "Survivor tests strengthened in v20 (scanner message, checkpoint note). Legacy-migration checkpoint still records the observed head and does not re-sign history; imported v17 matters still need the checkpoint before release. Duplicate migration version 5 resolved 2026-11-22 (renumbered to 007; see Blockers). Mutation re-run 47/47 killed in v20 (see V18-TEST-003)." },

  // Identity and release gate (V18-ID)
  { id: "V18-ID-001", section: "Identity and release gate", req: "External OIDC, WebAuthn, MFA, identity-admin separation",
    evidence: [E("evidence/v20/identity-keycloak-reverify.log", "marker", "RESULT: REAL KEYCLOAK LOGIN FLOW PASS")], cap: "PARTIAL",
    note: "Real Keycloak 26.4.7 login flow PASS 25/25 in v20 (discovery, RS256 token, negatives rejected). TOTP secrets now encrypted at rest via envelope (15/15 checks, evidence/v20/crypto-reverify.log). WebAuthn still software P-256 only, no hardware authenticator; no human auth review." },
  { id: "V18-ID-002", section: "Identity and release gate", req: "Two-person administrative actions through the gate",
    evidence: [E("evidence/v20/final-verification-interface.log", "tap")], cap: "PARTIAL",
    note: "Two-person UI (pending-approvals tab, key rotate/revoke requests) covered by interface-coverage 3/3 in v20 (final-verification-interface.log, 5/5 pass incl. i18n 2/2). PG gate invariant 11,877 ops, 0 violations (see V18-ID-006) exercises two-person enforcement at the gate." },
  { id: "V18-ID-003", section: "Identity and release gate", req: "Step-up authentication, server-checked age < 5 min",
    evidence: [E("evidence/v20/final-verification-interface.log", "tap")], cap: "PARTIAL",
    note: "Step-up UI built in v20 (Security page) and its routes covered by interface-coverage 3/3. Stale step-up blocked with 403 in the walkthrough (evidence/v20/interface-walkthrough-v20-final3.log, 13/13 checks). Server-enforcement invariant re-run on the PG gate (see V18-ID-006)." },
  { id: "V18-ID-004", section: "Identity and release gate", req: "Per-matter ethical walls (ACLs)",
    evidence: [E("evidence/v20/final-verification-interface.log", "tap")], cap: "PARTIAL",
    note: "ACL UI built in v20 (Matter Access tab: wall on/off, grant, revoke; creator revoke refused server-side) and ACL routes covered by interface-coverage 3/3. Live ACL walkthrough done (see V20-UI-012): a fresh matter's ACL lists its creator, who cannot be revoked, so the 'No one is listed.' empty state is unreachable via the UI. 10k-op ACL invariant NOT re-run in v20." },
  { id: "V18-ID-005", section: "Identity and release gate", req: "Executable gate transition model",
    evidence: [E("evidence/v20/testing-model-gate.log", "json"), E("evidence/v20/testing-model-identity.log", "json")], cap: "PARTIAL",
    note: "Both bounded abstract models PASS in v20 (gate 490 states / 1,665 edges; identity 13,440 states / 116,152 edges). Not API/concurrency proofs." },
  { id: "V18-ID-006", section: "Identity and release gate", req: "Stateful 10k live API operations with invariant checking",
    evidence: [E("evidence/v20/gate-invariant-pg.json", "json"), E("evidence/v20/gate-wiring.log", "marker", "pg gate fixture tests: 5/5 PASS against real Postgres 16.15")], cap: "PARTIAL",
    note: "PG-direct invariant: 11,877 ops (10,000 requested), 0 violations, 0 unexpected errors, 439 permits / 8,513 denies / 234 races (234 PERMIT / 2,106 DENY) / 61 revoked denies. HTTP invariant on Postgres NOT claimed: domain writes still SQLite, so the 10k-op HTTP invariant and load phases A/C over HTTP remain blocked. SQLite api-invariant-10000: 10,000 ops, 0 violations." },
  { id: "V18-ID-007", section: "Identity and release gate", req: "ASVS and independent human penetration test",
    evidence: [E("evidence/v20/interface-pen-test-PLACEHOLDER.md", "placeholder", "pen-test")], cap: "NOT RUN",
    notRunReason: "No independent pen test commissioned; placeholder only. Review pack ready (docs/SECURITY_REVIEW_PACK.md).",
    note: "A placeholder is not a report." },

  // Evidence and verification (V18-EVID)
  { id: "V18-EVID-001", section: "Evidence and verification", req: "Cryptographically signed matter + system event provenance",
    evidence: [E("evidence/v20/final-verification2-suite.log", "tap")], cap: "DONE",
    note: "Full suite green on the final tree (325 tests, 314 pass, 0 fail, 11 skipped — the 11 are Postgres-gated tests that skip without ALETHEIA_TEST_POSTGRES_URL). Keys still file-based by default (see EVID-003)." },
  { id: "V18-EVID-002", section: "Evidence and verification", req: "RFC 9162-style log with inclusion/consistency proofs",
    evidence: [E("evidence/v20/testing-conformance.log", "json")], cap: "PARTIAL",
    note: "Signed Merkle log with proofs; conformance 100/100 in both verifiers. No external anchoring beyond the log itself." },
  { id: "V18-EVID-003", section: "Evidence and verification", req: "PKCS#11/SoftHSM2 and cloud KMS for signing keys",
    evidence: [E("evidence/v20/crypto-reverify.log", "marker", "RESULT: SOFTHSM RE-VERIFY PASS")], cap: "PARTIAL",
    note: "SoftHSM2 2.6.1 re-verified end-to-end via the real Pkcs11Signer + pkcs11-cli-provider: 9/9 (Ed25519 sign/verify, tampered message rejected). The pkcs11 backend is available when the operator configures it; file keystores remain the default production backend. No cloud KMS." },
  { id: "V18-EVID-004", section: "Evidence and verification", req: "RFC 3161 TSA on export/seal/hourly",
    evidence: [E("evidence/v20/tsa-cms-finish.log", "marker", "JS targeted TSA tests: 12 pass / 0 fail"), E("evidence/v20/tsa-cms-finish.log", "marker", "13/13 JS, 13/13 Python, 0 mismatches")], cap: "PARTIAL",
    note: "Native CMS SignedData/X.509 verification in core/cms.js + src/server/crypto/tsa.ts + Python mirror: 12 JS tests + 4 Python tests pass (valid RSA/ECDSA, 11 negative cases with exact reasons); conformance 13/13 JS + Python, 0 mismatches. LIMIT: only tokens minted by the local openssl test TSA were verified — no live production-TSA token; no OCSP/CRL revocation checking." },
  { id: "V18-EVID-005", section: "Evidence and verification", req: "Per-item salted commitments",
    evidence: [E("evidence/v20/final-verification2-suite.log", "tap")], cap: "DONE",
    note: "Covered by the green v20 full suite; commitment-check mutant killed in v19." },
  { id: "V18-EVID-006", section: "Evidence and verification", req: "Evidence format v2 schema + 100-vector conformance corpus, both verifiers",
    evidence: [E("evidence/v20/testing-conformance.log", "json")], cap: "DONE",
    note: "100 vectors, JS 100/100, Python 100/100, 0 mismatches." },
  { id: "V18-EVID-007", section: "Evidence and verification", req: "Offline verifier distribution independently signed",
    evidence: [E("evidence/v20/final-verification2-suite.log", "tap")], cap: "PARTIAL",
    note: "Revocation-list handling covered by the green suite. No independent distribution signatures for the verifier files in v20." },

  // Testing (V18-TEST)
  { id: "V18-TEST-001", section: "Testing", req: "Coverage >= 90% server/core line, >= 80% branch, >= 80% client",
    evidence: [E("evidence/v20/coverage/coverage-summary.md", "marker", "88.52%")], cap: "PARTIAL",
    note: "Server/core on the final green suite: Node 88.52% line / 80.39% branch, c8 88.57% / 78.60% — line MISSES the 90% target under both tools; branch borderline (passes Node, misses c8). Core alone passes both (91.24% / 83.92%). Client (web/src, e2e happy path): 60.5% line vs 80% target. Drags: src/server/db (new PG gate code, barely exercised without a live Postgres URL) and src/server/proofspine." },
  { id: "V18-TEST-002", section: "Testing", req: ">= 10k differential cases and independent review",
    evidence: [E("evidence/v20/testing-differential.log", "json")], cap: "PARTIAL",
    note: "10,000 seeded primitive cases PASS in v20 (4,000 decision / 4,000 canonical / 2,000 scan). Primitives only, not 10,000 full evidence packages; no independent agent review." },
  { id: "V18-TEST-003", section: "Testing", req: "Mutation score >= 85%, curated mutants retained",
    evidence: [E("evidence/v20/mutation-report.md", "marker", "47 of 47 applied mutants killed")], cap: "DONE",
    note: "47/47 killed (100%), 0 survived, 0 not applied. Both v19 survivors (#37 scanner non-string, #43 checkpoint note) verified killed by strengthened tests. Run executed in an isolated copy (dist byte-identical to the real tree) because sibling rebuilds crashed two in-place attempts by deleting dist/ mid-run." },
  { id: "V18-TEST-004", section: "Testing", req: "Fuzzing and 20 full nightly repeats",
    evidence: [E("evidence/v20/testing-fuzz-report.json", "json")], cap: "PARTIAL",
    note: "Fuzz 10,000 cases, 0 violations in v20 (re-run in the continuation, see gate-wiring.log). No 20-nightly-repeat run, no soak." },
  { id: "V18-TEST-005", section: "Testing", req: "Multibrowser, mobile, load, fault injection",
    evidence: [E("evidence/v20/e2e-final-chromium.log", "marker", "E2E PASSED"), E("evidence/v20/e2e-final-firefox.log", "marker", "E2E PASSED"), E("evidence/v20/e2e-final-webkit-rerun1.log", "marker", "E2E PASSED")], cap: "PARTIAL",
    note: "Multibrowser e2e 14/14 on the final tree in Chromium, Firefox and WebKit. WebKit console gate: 1 of 3 runs had a single flaky error (in-flight /api/auth/session fetch cancelled by the sign-in navigation, 'due to access control checks'); 2 re-runs clean; the gate was not weakened. Load re-ran on SQLite exit 0 (phase A p50 190 ms / p95 415 ms; phase C 10-way race exactly 1 PERMIT / 9 DENY). Load over HTTP on Postgres blocked (domain still SQLite). Fault-injection suite green in the final suite (see V18-OPS-010)." },

  // Code quality (V18-QUALITY)
  { id: "V18-QUALITY-001", section: "Code quality", req: "Strict TS server/core/client and security lint",
    evidence: [E("evidence/v20/tsa-cms-finish.log", "marker", "no violations"), E("evidence/v20/final-verification2-build.log", "marker", "build\\] done")], cap: "DONE",
    note: "Security lint exit 0: 94 shipped files, 25 scripts checked, no violations — with one named rule-2 exception (src/server/crypto/pkcs11-cli-provider.ts child_process use, justified in the script: the provider's purpose is shelling out to pkcs11-tool; PIN-on-argv limitation documented). Full build exit 0 incl. strict web-client typecheck." },
  { id: "V18-QUALITY-002", section: "Code quality", req: "Pin, audit, license allowlist",
    evidence: [E("evidence/v20/deploy-npm-audit-yarnpkg-v2.json", "audit"), E("evidence/v20/quality-licenses.txt", "marker", "License review 2026-11-22")], cap: "DONE",
    note: "Audit 0 vulnerabilities (yarnpkg mirror). License review: 156 packages, MIT/ISC/Apache-2.0/BlueOak-1.0.0/BSD-3-Clause/0BSD only." },
  { id: "V18-QUALITY-003", section: "Code quality", req: "Enforced module boundaries and dead-code check",
    evidence: [E("evidence/v20/quality-boundaries.log", "marker", "6 dependency violations"), E("evidence/v20/quality-dead-code-waiver.md", "marker", "Knip exit code 0")], cap: "PARTIAL",
    note: "Boundaries: 6 circular-dependency warnings (0 errors), 112 modules cruised. Dead code: knip exit 0; 139 flagged exports triaged in the waiver (44 false positives, 69 over-exported-but-live, 26 justified). Enforced as a reporting gate." },

  // Interface (V18-UI)
  { id: "V18-UI-001", section: "Interface", req: "WCAG 2.2 AA: axe, keyboard, screen reader",
    evidence: [E("evidence/v20/interface-a11y-v20-final2.log", "marker", "\\[a11y\\] PASS: 0 axe violations on every page at 1280px and 360px")], cap: "PARTIAL",
    note: "Axe WCAG 2.2 AA: 0 violations on EVERY page at 1280px and 360px, keyboard walkthrough + 0px overflow clean (interface-a11y-v20-final2.log). 7 issues found in the first run and fixed in-session (5 scrollable-region-focusable tables given tabIndex=0, 1 target-size link button given a 24px minimum). Human screen-reader audit NOT RUN (checklist prepared, docs/ACCESSIBILITY_AUDIT_CHECKLIST.md)." },
  { id: "V18-UI-002", section: "Interface", req: "Browser coverage Chromium, Firefox, WebKit desktop/mobile",
    evidence: [E("evidence/v20/e2e-final-webkit-rerun1.log", "marker", "E2E PASSED")], cap: "DONE",
    note: "Chromium + Firefox + WebKit e2e 14/14 on the final tree, incl. the mobile-layout step. WebKit console gate flaked once in 3 runs (see V18-TEST-005); 2 re-runs clean." },
  { id: "V18-UI-003", section: "Interface", req: "Every operation available in the interface",
    evidence: [E("evidence/v20/final-verification-interface.log", "tap")], cap: "DONE",
    note: "Interface-coverage 3/3 pass in v20 with 7 documented exceptions (health; OIDC callback; recommendations/consents lists embedded in matter detail; per-matter retention; single pending-change read). Closed in v20: OIDC/TOTP/WebAuthn/step-up, OIDC links, key rotate/revoke, ACL routes. Step-up prompt gap closed in v20 (protected changes failing 403 STEP_UP_REQUIRED now link to #/security)." },
  { id: "V18-UI-004", section: "Interface", req: "Externalized strings, English/Spanish templates",
    evidence: [E("evidence/v20/final-verification-interface.log", "tap")], cap: "DONE",
    note: "i18n parity 2/2 pass in v20: every page (shell, sign-in, matters, matter, action, admin, audit, policy, verify, security) has en+es strings with matching placeholders." },
  { id: "V18-UI-005", section: "Interface", req: "Responsive complete role walkthroughs (360px, empty/error/loading)",
    evidence: [E("evidence/v20/interface-walkthrough-v20-final3.log", "marker", "\\[walkthrough\\] PASS")], cap: "DONE",
    note: "13/13 checks pass: empty/error/loading states at 360px with screenshots (interface-walkthrough-v20-final3.log). Script fixes recorded in-session: tab-content waits now poll via textContent because Playwright waitForFunction re-evaluates with in-page eval, which the app CSP refuses; the evidence-tab expectation was corrected to the evaluations empty state; the ACL empty state is unreachable via the UI (creator always listed)." },

  // Ops (V18-OPS)
  { id: "V18-OPS-001", section: "Production operations", req: "PostgreSQL 16+, SERIALIZABLE, separate DB roles; gate cutover",
    evidence: [E("evidence/v20/gate-invariant-pg.json", "json"), E("evidence/v20/gate-wiring.log", "marker", "pg gate fixture tests: 5/5 PASS against real Postgres 16.15")], cap: "PARTIAL",
    note: "Postgres 16.15 on 127.0.0.1:5432, roles app/migrator/auditor, migrations 001-004 + 006-007 applied (no 005 in the pg tree). The release gate — execute / gate-preview / scheduled-job execution / dispatch recheck — runs on Postgres when attachPostgresGate is used (HTTP gate test 5/5, PG invariant 0 violations). NOT a full cutover: 336 app.db call sites remain; all other domain writes/reads still run on SQLite (dev/test fallback). HTTP-on-Postgres invariant/load blocked on domain dual-write." },
  { id: "V18-OPS-002", section: "Production operations", req: "Two app instances, distinct workers, locks",
    evidence: [], cap: "NOT RUN",
    notRunReason: "NOT RUN with PostgreSQL in v20. v17 multi-process SQLite test inherited, not re-run.",
    note: "No v20 evidence file." },
  { id: "V18-OPS-003", section: "Production operations", req: "TLS everywhere, encrypted content/backups",
    evidence: [E("evidence/v20/testing-notes.md", "marker", "shares version number 5")], cap: "PARTIAL",
    note: "Envelope-encryption cutover migration renumbered 2026-11-22 from 005_v20 to 007_v20_envelope_cutover.sql (it had shared version 5 with 005_v19 and broke startup); startup fixed, see evidence/v20/migration-005-fix.log. Plaintext contents row still written. TLS termination remains the reverse proxy's job." },
  { id: "V18-OPS-004", section: "Production operations", req: "PITR / restore drill",
    evidence: [], cap: "NOT RUN",
    notRunReason: "NOT RUN in v20. No evidence file.",
    note: "No v20 evidence file." },
  { id: "V18-OPS-005", section: "Production operations", req: "Logs, tracing, metrics, alerting, SLOs",
    evidence: [E("evidence/v20/testing-notes.md", "marker", "Load \\+ invariant re-run")], cap: "PARTIAL",
    note: "Metrics endpoint + alert rules exist (v19). Load re-ran on SQLite in v20 (exit 0; phase A p50 190 ms / p95 415 ms) but SLOs NOT re-measured. No Alertmanager pipeline exercised; no tracing." },
  { id: "V18-OPS-006", section: "Production operations", req: "Legal retention / deletion, holds",
    evidence: [E("evidence/v20/interface-targeted-tests.log", "tap")], cap: "PARTIAL",
    note: "Retention + holds UI covered by interface-coverage 3/3 in v20. No delete/purge path exists, so deletion itself is not implemented." },
  { id: "V18-OPS-007", section: "Production operations", req: "TLS SMTP tested with Mailpit",
    evidence: [], cap: "NOT RUN",
    notRunReason: "No v20 Mailpit delivery run. v19 result stands (live delivery verified, Mailpit v1.21.1).",
    note: "No v20 evidence file." },
  { id: "V18-OPS-008", section: "Production operations", req: "Real Anthropic contract test",
    evidence: [], cap: "NOT RUN",
    notRunReason: "No credentials; adapter tested against a stub only. No v20 evidence file.",
    note: "No v20 evidence file." },
  { id: "V18-OPS-009", section: "Production operations", req: "Distributed safe rate limiting",
    evidence: [], cap: "NOT RUN",
    notRunReason: "NOT IMPLEMENTED in v20: per-process limits only. No v20 evidence file.",
    note: "No v20 evidence file." },
  { id: "V18-OPS-010", section: "Production operations", req: "Explicit idempotence, fault tests, bounded dispatch risk",
    evidence: [E("evidence/v20/final-verification2-suite.log", "tap")], cap: "PARTIAL",
    note: "Fault-injection suite green in the final green suite (325 tests). No exactly-once guarantee proven; HTTP-on-Postgres fault drills blocked (domain still SQLite)." },
  { id: "V18-OPS-011", section: "Production operations", req: "Human clearance, comprehensive scanner tests",
    evidence: [E("evidence/v20/final-verification2-suite.log", "tap")], cap: "PARTIAL",
    note: "Scanner tests pass in the green v20 suite; cross-language agreement verified in v19. No guarantee against adversarial leaks." },
  { id: "V18-OPS-012", section: "Production operations", req: "Safe write semantics for audit mutations",
    evidence: [], cap: "NOT RUN",
    notRunReason: "Unchanged from v19; no v20 evidence file.",
    note: "No v20 evidence file." },
  { id: "V18-OPS-013", section: "Production operations", req: "Client consent verification",
    evidence: [], cap: "NOT RUN",
    notRunReason: "OUT OF SCOPE for the requested feature list (v18 decision, unchanged); no work attempted in any version.",
    note: "Documented residual, not a gap to close." },
  { id: "V18-OPS-014", section: "Production operations", req: "Attachments and rich document workflow",
    evidence: [], cap: "NOT RUN",
    notRunReason: "OUT OF SCOPE (v18 decision, unchanged); no work attempted.",
    note: "Documented residual, not a gap to close." },
  { id: "V18-OPS-015", section: "Production operations", req: "Reviewer notifications",
    evidence: [], cap: "NOT RUN",
    notRunReason: "OUT OF SCOPE (v18 decision, unchanged); no work attempted.",
    note: "Documented residual, not a gap to close." },

  // Docs (V18-DOC)
  { id: "V18-DOC-001", section: "Documentation", req: "Requirement IDs and CI-generated evidence matrix",
    evidence: [E("scripts/generate-evidence-matrix.mjs", "exists"), E(".github/workflows/production-ci.yml", "marker", "evidence-matrix")], cap: "PARTIAL",
    note: "Generator script + CI drift-check step delivered in v20; this file is its output. Regenerated 2026-11-23 from the final green run (suite 325/314, mutation 47/47, axe PASS, walkthrough PASS, multibrowser e2e PASS). Full production CI still NOT RUN (see DEP-003)." },
  { id: "V18-DOC-002", section: "Documentation", req: "Reproducible development environment record",
    evidence: [E("docs/ENVIRONMENT.md", "marker", "v20 Workstream E environment record")], cap: "DONE",
    note: "ENVIRONMENT.md updated to v20 (Workstream D environment record + Workstream E interface record). Full production CI still NOT RUN (see DEP-003)." },
  { id: "V18-COMPAT-001", section: "Documentation", req: "v17 evidence package compatibility (both verifiers accept v17 packages)",
    evidence: [], cap: "NOT RUN",
    notRunReason: "NOT re-run in v20. v19 result stands (synthetic v17 package verified by both verifiers).",
    note: "No v20 evidence file." },

  // New v19 IDs (Workstream 5)
  { id: "V19-UI-006", section: "Interface (v19)", req: "Self-service password reset UI",
    evidence: [E("evidence/v20/final-verification-interface.log", "tap")], cap: "DONE",
    note: "Password-reset routes covered by interface-coverage 3/3 in v20; v19 flow tests (8/8) not re-run in v20." },
  { id: "V19-UI-007", section: "Interface (v19)", req: "Admin pending-approvals UI (two-person rule visible)",
    evidence: [E("evidence/v20/final-verification-interface.log", "tap")], cap: "DONE",
    note: "Covered by interface-coverage 3/3 in v20." },
  { id: "V19-UI-008", section: "Interface (v19)", req: "Retention + legal-hold UI",
    evidence: [E("evidence/v20/final-verification-interface.log", "tap")], cap: "DONE",
    note: "Covered by interface-coverage 3/3 in v20." },
  { id: "V19-OPS-016", section: "Production operations (v19)", req: "Metrics endpoint as Prometheus text, auditor-only",
    evidence: [], cap: "NOT RUN",
    notRunReason: "Metrics tests NOT re-run in v20. v19 result stands (4/4 pass).",
    note: "No v20 evidence file." },
  { id: "V19-OPS-017", section: "Production operations (v19)", req: "Alert rules file for the metrics the endpoint exports",
    evidence: [E("deploy/alerts.yml", "exists")], cap: "DONE",
    note: "Rules written; not wired to any Alertmanager." },
  { id: "V19-OPS-018", section: "Production operations (v19)", req: "Measured SLOs from a real load run, or 'not measured'",
    evidence: [], cap: "NOT RUN",
    notRunReason: "Load re-ran on SQLite in v20 (exit 0) but SLOs were not re-measured. v19 measurement stands.",
    note: "No v20 evidence file." },
  { id: "V19-OPS-019", section: "Production operations (v19)", req: "Compose services for Postgres + Mailpit proposed",
    evidence: [E("evidence/v20/docker-status-v20-continue2.log", "marker", "Docker: NOT RUN")], cap: "NOT RUN",
    notRunReason: "Compose file defines postgres/mailpit/keycloak profiles but was NOT run (no working container runtime in the validation environment).",
    note: "File reference only; never executed." },
  { id: "V19-DOC-003", section: "Documentation (v19)", req: "v19 docs match what was actually built",
    evidence: [E("docs/archive/V19_EVIDENCE_MATRIX.md", "exists")], cap: "DONE",
    note: "v19 docs delivered. Superseded in v20 by the updated GAP_ANALYSIS.md, KNOWN_LIMITATIONS.md, ENVIRONMENT.md and this generated matrix." },

  // New v20 IDs (Workstream E / cross-stream)
  { id: "V20-UI-009", section: "Interface (v20)", req: "Full Spanish translation of ALL pages incl. deep workflow pages",
    evidence: [E("evidence/v20/final-verification-interface.log", "tap")], cap: "DONE",
    note: "i18n parity 2/2 pass: every English key has a Spanish translation with the same placeholders; no empty values, no key-name leaks." },
  { id: "V20-UI-010", section: "Interface (v20)", req: "UI for OIDC/TOTP/WebAuthn/step-up flows, ACL management, key rotate/revoke",
    evidence: [E("evidence/v20/final-verification-interface.log", "tap")], cap: "DONE",
    note: "Security page (step-up, OIDC, TOTP, WebAuthn, OIDC links), Matter Access tab (ACL), Admin key rotate/revoke requests (two-person). Built against the real v19 route contract; no Workstream B block. Live browser walkthrough done (see V20-UI-012). Three documented exceptions remain (OIDC callback, login-page OIDC button visibility, non-discoverable WebAuthn credentials) — see docs/KNOWN_LIMITATIONS.md." },
  { id: "V20-UI-011", section: "Interface (v20)", req: "axe WCAG 2.2 AA 0 violations on EVERY page at 1280px and 360px + keyboard walkthrough",
    evidence: [E("evidence/v20/interface-a11y-v20-final2.log", "marker", "\\[a11y\\] PASS: 0 axe violations on every page at 1280px and 360px")], cap: "PARTIAL",
    note: "0 violations on every page at 1280px and 360px; keyboard walkthrough + overflow clean. Human screen-reader audit NOT RUN (checklist prepared)." },
  { id: "V20-UI-012", section: "Interface (v20)", req: "360px + dedicated empty/error/loading walkthroughs with screenshots",
    evidence: [E("evidence/v20/interface-walkthrough-v20-final3.log", "marker", "\\[walkthrough\\] PASS")], cap: "DONE",
    note: "13/13 checks pass with screenshots (empty/error/loading states at 360px). Script: scripts/walkthrough-v20.mjs." },
  { id: "V20-DOC-004", section: "Documentation (v20)", req: "CI-generated evidence matrix with drift enforcement",
    evidence: [E("scripts/generate-evidence-matrix.mjs", "exists"), E(".github/workflows/production-ci.yml", "marker", "evidence-matrix")], cap: "PARTIAL",
    note: "This file is generated by scripts/generate-evidence-matrix.mjs; the production-ci.yml docs job fails on drift. Regenerated 2026-11-23 from the final green run." },
  { id: "V20-DEP-007", section: "Deployability (v20)", req: "Deterministic double build recorded",
    evidence: [E("evidence/v20/deploy-build-1-hashes.txt", "hashdiff", null, { file2: "evidence/v20/deploy-build-2-hashes.txt", file3: "evidence/v20/deploy-double-build-diff.txt" })], cap: "DONE",
    note: "Same evidence as V18-DEP-004 (one requirement, one proof); listed separately so the v20 close-out is explicit." },
  { id: "V20-ID-009", section: "Identity and release gate (v20)", req: "OIDC login against a REAL Keycloak (not a mock issuer)",
    evidence: [E("evidence/v20/identity-keycloak-reverify.log", "marker", "RESULT: REAL KEYCLOAK LOGIN FLOW PASS")], cap: "DONE",
    note: "Full flow incl. RS256 token verification and tampered-signature / wrong-audience / wrong-nonce negatives rejected." },
  { id: "V20-TEST-006", section: "Testing (v20)", req: "Mutation re-run to completion on the final tree",
    evidence: [E("evidence/v20/mutation-report.md", "marker", "47 of 47 applied mutants killed")], cap: "DONE",
    note: "47/47 killed (100%), 0 survived; both v19 survivors verified killed by strengthened tests. Run in an isolated copy (dist byte-identical) — see V18-TEST-003." },
];

// ---------------------------------------------------------------------------
// Known v20 blockers. Each entry quotes, verbatim, the first line matching
// its pattern in the cited file. A missing pattern is UNKNOWN (fail closed).
// ---------------------------------------------------------------------------

const BLOCKERS = [
  { file: "evidence/v20/testing-notes.md", pattern: "shares version number 5 with the existing",
    title: "Duplicate migration version 5 — RESOLVED 2026-11-22 (renumbered to 007)",
    consequence: "RESOLVED 2026-11-22: envelope-cutover migration renumbered to 007_v20_envelope_cutover.sql in both trees; duplicate secret_envelope ALTER fixed (evidence/v20/migration-005-fix.log). Startup verified. All re-runs now done on the final tree: full suite 325/314, mutation 47/47, PG gate invariant 11,877 ops 0 violations, axe PASS, walkthrough PASS, multibrowser e2e PASS. The quote below is the verbatim incident record from testing-notes.md." },
  { file: "evidence/v20/docker-status.txt", pattern: "Kaniko unpacks the base image into the host root filesystem",
    title: "Host libc damaged by kaniko run on the host root (Workstream D incident, 2026-11-22 ~22:49 UTC)",
    consequence: "Toolchain restored 2026-11-22 (Node 24.22.1 via bun fetch + tar into a local tools directory; python3/curl/Postgres via apt); glibc 2.39 confirmed; no further repair needed. Docker still cannot run in the validation environment (see the container blocker below)." },
  { file: "evidence/v20/e2e-final-webkit.log", pattern: "due to access control checks",
    title: "WebKit e2e console-gate flake (1 of 3 runs, 2026-11-23)",
    consequence: "A single console error in 1 of 3 identical WebKit runs: an in-flight /api/auth/session fetch cancelled by the sign-in navigation. 2 re-runs clean; the console gate was NOT weakened. Recorded as a flake, not a product defect." },
  { file: "evidence/v20/docker-status-v20-continue2.log", pattern: "unshare: mount /proc failed: Operation not permitted",
    title: "No container can execute in the validation environment",
    consequence: "Even as uid 0, mounting a fresh /proc inside a new pid namespace and writing cgroup delegation are denied (sandbox-level restriction, not a uid problem). docker.io NOT installed; dockerd never started; no docker build / compose up / run attempted; no image unpacked. Needs a host with real namespace/cgroup privileges." },
];

// ---------------------------------------------------------------------------
// Evaluation + rendering.
// ---------------------------------------------------------------------------

function evaluateRow(row, v21 = false) {
  if (v21) {
    const ov = V21_OVERRIDES[row.id];
    if (!ov) {
      return { ...row, status: "NOT RUN", details: [V21_NOT_RUN_REASON] };
    }
    row = { ...row, evidence: ov.evidence, cap: ov.cap, note: ov.note };
  }
  if (row.notRunReason) {
    return { ...row, status: "NOT RUN", details: [`NOT RUN: ${row.notRunReason}`] };
  }
  if (!row.evidence || row.evidence.length === 0) {
    return { ...row, status: "NOT RUN", details: ["no v20 evidence file"] };
  }
  const details = [];
  let status = "DONE";
  for (const spec of row.evidence) {
    let r;
    try {
      r = parseEvidence(spec);
    } catch (err) {
      return { ...row, status: "UNKNOWN", details: [`UNKNOWN: ${err.message}`] };
    }
    if (r.notRun) {
      return { ...row, status: "NOT RUN", details: [r.detail] };
    }
    details.push(`${spec.file}: ${r.detail}`);
    if (!r.ok) status = minStatus(status, "PARTIAL");
  }
  status = minStatus(status, row.cap || "DONE");
  return { ...row, status, details };
}

function evaluateBlocker(b) {
  const text = readText(b.file);
  const re = new RegExp(b.pattern);
  const hit = text.match(re);
  if (!hit) return { ...b, status: "UNKNOWN", quote: `UNKNOWN: pattern /${b.pattern}/ not found in ${b.file}` };
  const before = text.slice(0, hit.index).split("\n").pop();
  const after = text.slice(hit.index + hit[0].length).split("\n");
  let line = (before + hit[0] + after[0]).trim();
  // Hard-wrapped source files split one sentence across lines: if the matched
  // line ends mid-sentence (word character or comma), append the next line.
  if (/[A-Za-z0-9,]$/.test(line) && after.length > 1) {
    line = `${line} ${after[1].trim()}`;
  }
  return { ...b, status: "OPEN", quote: line };
}

function render(evaluated, blockers, suiteRuns, v21 = false) {
  const out = [];
  const ver = v21 ? "V21" : "V20";
  const evDir = v21 ? "evidence/v21/" : "evidence/v20/";
  out.push(`# ${ver} requirements-to-evidence matrix (CI-GENERATED)`);
  out.push("");
  out.push(`Generated by \`scripts/generate-evidence-matrix.mjs${v21 ? " --v21" : ""}\` from the test-run evidence`);
  out.push(`files under \`${evDir}\`. **Do not edit by hand** — edit the row table in`);
  out.push("the generator (which evidence proves which requirement) or the evidence files,");
  out.push("then regenerate. CI fails on drift (`production-ci.yml`, docs job).");
  out.push("");
  out.push("Status words mean: **DONE** — implemented and verified by the cited run;");
  out.push("**PARTIAL** — implemented with a stated limit, verified only in part, or the cited");
  out.push("run was RED (the RED detail is in the evidence column); **NOT RUN** — unverified");
  out.push(`in ${v21 ? "v21" : "v20"}, even if code exists or a v19${v21 ? "/v20" : ""} result stands. Nothing in this file claims a`);
  out.push("human pen test, a human screen-reader audit, or human review: all three remain");
  out.push("NOT RUN (see `docs/KNOWN_LIMITATIONS.md`).");
  out.push("");
  out.push(`## Full-suite runs in ${v21 ? "V21" : "v20"}`);
  out.push("");
  for (const s of suiteRuns) out.push(`- \`${s.file}\`: ${s.detail}`);
  if (v21) {
    out.push("- The v21 full-suite run above is the testing slice's evidence");
    out.push("  (`evidence/v21/baseline-node-coverage.log`: 325 tests, 325 pass, 0 fail,");
    out.push("  0 skipped). The interface/docs slice re-ran only the targeted interface");
    out.push("  tests in v21 (5/5: i18n parity 2/2 + interface-coverage 3/3,");
    out.push("  `evidence/v21/interface-targeted-tests-v21.log`).");
  } else {
    out.push("- Both runs are on the final tree (after the axe UI fixes): 325 tests,");
    out.push("  314 pass, 0 fail, 11 skipped (Postgres-gated tests skip without");
    out.push("  ALETHEIA_TEST_POSTGRES_URL). The earlier interface full-suite run failed");
    out.push("  on the duplicate-005 migration collision, not on a product assertion;");
    out.push("  it is superseded by these runs.");
  }
  out.push("");
  out.push(`## Known ${v21 ? "V21" : "v20"} blockers (quoted verbatim from the cited files)`);
  out.push("");
  for (const b of blockers) {
    out.push(`- **${b.title}** — \`${b.file}\``);
    out.push(`  > ${b.quote}`);
    out.push(`  Consequence: ${b.consequence}`);
  }
  out.push("");
  const sections = [...new Set(evaluated.map((r) => r.section))];
  for (const section of sections) {
    out.push(`## ${section}`);
    out.push("");
    out.push("| ID | Requirement | Status | Evidence |");
    out.push("|---|---|---|---|");
    for (const r of evaluated.filter((x) => x.section === section)) {
      const ev = r.details.map((d) => `\`${d.split(":")[0]}\`: ${d.slice(d.indexOf(":") + 2)}`).join("<br>");
      const evText = ev.endsWith(".") ? ev : `${ev}.`;
      const note = r.note ? ` ${r.note.endsWith(".") ? r.note : `${r.note}.`}` : "";
      out.push(`| ${r.id} | ${r.req} | **${r.status}** | ${evText}${note} |`);
    }
    out.push("");
  }
  out.push("## Explicitly remaining (not claimed)");
  out.push("");
  if (v21) {
    out.push("- Human penetration test, human screen-reader audit, human authorization and");
    out.push("  cryptography reviews — NOT RUN (placeholders: `evidence/v20/interface-pen-test-PLACEHOLDER.md`,");
    out.push("  `evidence/v20/interface-screen-reader-audit-PLACEHOLDER.md`; no v21 report filed).");
    out.push("- Docker image / compose run, Trivy image scan, full production CI on GitHub — NOT RUN.");
    out.push("- Postgres cutover — gate + migration 008 applied; domain dual-write in flight (see V18-OPS-001). Full cutover NOT DONE.");
    out.push("- Coverage in v21 (testing slice): server/core Node 92.92% line / 79.98% branch — branch 0.02pp under the 80% target; client coverage not reported in v21.");
    out.push("- Live production TSA token verification, OCSP/CRL revocation checking (OCSP NOT RUN), external Merkle anchoring, cloud KMS — NOT DONE / NOT RUN. TSA verified only against a local openssl test TSA in v21.");
    out.push("- PITR / restore drill, failover / disk-full / worker-crash drills, distributed rate limiting, tracing — NOT DONE / NOT RUN in v21 (not re-verified by this slice).");
    out.push("- Envelope-encryption cutover (removing the plaintext `contents` row) — NOT DONE in v21 (not re-verified by this slice).");
    out.push("- 20 repeated full-suite runs — NOT RUN in v21; no soak.");
  } else {
    out.push("- Human penetration test, human screen-reader audit, human authorization and");
    out.push("  cryptography reviews — NOT RUN (placeholders: `evidence/v20/interface-pen-test-PLACEHOLDER.md`,");
    out.push("  `evidence/v20/interface-screen-reader-audit-PLACEHOLDER.md`).");
    out.push("- Docker image / compose run, Trivy image scan, full production CI on GitHub — NOT RUN.");
    out.push("- Postgres cutover of the release gate — gate only (execute / gate-preview / scheduled-job / dispatch recheck on Postgres); all other domain writes/reads still SQLite (336 app.db call sites). Full cutover NOT DONE.");
    out.push("- Envelope-encryption cutover (removing the plaintext `contents` row) — NOT DONE; migration renumbered to 007 on 2026-11-22 (startup fixed), cutover itself still not done.");
    out.push("- Coverage below target: server/core line 88.52% vs 90% (both tools), branch 80.39% Node / 78.60% c8 vs 80%, client 60.5% vs 80%.");
    out.push("- 20 repeated full-suite runs — NOT RUN; no soak.");
    out.push("- Live production TSA token verification, OCSP/CRL revocation checking, external Merkle anchoring, cloud KMS — NOT DONE / NOT RUN. TSA verified only against the local openssl test TSA.");
    out.push("- PITR / restore drill, failover / disk-full / worker-crash drills, distributed rate limiting, tracing — NOT DONE / NOT RUN.");
    out.push("- WebKit e2e console-gate flake: 1 of 3 identical runs had a single console error (in-flight /api/auth/session fetch cancelled by the sign-in navigation); 2 re-runs clean; gate not weakened.");
  }
  out.push("");
  return out.join("\n");
}

// ---------------------------------------------------------------------------
// Main.
// ---------------------------------------------------------------------------

function main() {
  const args = process.argv.slice(2);
  const check = args.includes("--check");
  const v21 = args.includes("--v21");
  const outIdx = args.indexOf("--out");
  const outPath = outIdx >= 0 && args[outIdx + 1] ? resolve(args[outIdx + 1]) : (v21 ? V21_OUT : DEFAULT_OUT);

  const evaluated = ROWS.map((r) => evaluateRow(r, v21));
  const unknown = evaluated.filter((r) => r.status === "UNKNOWN");
  const blockers = v21 ? V21_BLOCKERS : BLOCKERS.map(evaluateBlocker);
  const unknownBlockers = blockers.filter((b) => b.status === "UNKNOWN");

  // Full-suite runs, parsed the same way as any other evidence.
  const suiteRuns = [];
  const suiteFiles = v21 ? ["evidence/v21/baseline-node-coverage.log"] : ["evidence/v20/final-verification-suite.log", "evidence/v20/final-verification2-suite.log"];
  for (const f of suiteFiles) {
    try {
      const r = parsers.tap(f);
      suiteRuns.push({ file: f, detail: r.detail });
    } catch (err) {
      suiteRuns.push({ file: f, detail: `UNKNOWN: ${err.message}` });
      unknown.push({ id: f, status: "UNKNOWN", details: [err.message] });
    }
  }

  if (unknown.length > 0 || unknownBlockers.length > 0) {
    for (const r of unknown) console.error(`UNKNOWN ${r.id}: ${r.details.join("; ")}`);
    for (const b of unknownBlockers) console.error(`UNKNOWN blocker: ${b.quote}`);
    console.error("Refusing to write the matrix: fix the evidence files or the row table first.");
    process.exit(1);
  }

  const text = render(evaluated, blockers, suiteRuns, v21);
  if (check) {
    let committed = null;
    try {
      committed = readFileSync(outPath, "utf8");
    } catch {
      console.error(`--check: committed matrix missing at ${outPath}`);
      process.exit(1);
    }
    if (committed !== text) {
      console.error(`DRIFT: ${outPath} differs from the regenerated matrix.`);
      console.error("Run `node scripts/generate-evidence-matrix.mjs` to regenerate it.");
      process.exit(1);
    }
    const done = evaluated.filter((r) => r.status === "DONE").length;
    const partial = evaluated.filter((r) => r.status === "PARTIAL").length;
    const notRun = evaluated.filter((r) => r.status === "NOT RUN").length;
    console.log(`matrix OK: ${evaluated.length} rows (${done} DONE, ${partial} PARTIAL, ${notRun} NOT RUN), no drift.`);
    return;
  }
  writeFileSync(outPath, text);
  const done = evaluated.filter((r) => r.status === "DONE").length;
  const partial = evaluated.filter((r) => r.status === "PARTIAL").length;
  const notRun = evaluated.filter((r) => r.status === "NOT RUN").length;
  console.log(`wrote ${outPath}: ${evaluated.length} rows (${done} DONE, ${partial} PARTIAL, ${notRun} NOT RUN).`);
}

main();
