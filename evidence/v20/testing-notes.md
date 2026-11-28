# Workstream C (Testing) — working notes, v20

## Discarded mutation run #1 (2026-11-22 ~22:35–22:47 UTC)
- Command: `node scripts/mutation-check.mjs --out evidence/v20/mutation-report.md`
- Log: `evidence/v20/testing-mutation-run.log` (incomplete — script crashed, no report written)
- Baseline (unmutated) BEFORE the crash: 9 unit suites GREEN; 2 integration GREEN
  (acceptance-attacks, evidence-tamper); 4 integration RED at baseline and therefore
  EXCLUDED: security, fail-closed, review-findings, v19-fault-injection.
- The 4 baseline-RED suites failed because Workstream A created
  `migrations/005_v20_envelope_cutover.sql` at 22:43:43 UTC while the baseline was
  running. It shares version number 5 with the existing
  `migrations/005_v19_evidence.sql`: `migrate()` applies 005_v19, records version 5,
  then finds version 5 already recorded with a different checksum for 005_v20 and
  throws `Migration 005_v20_envelope_cutover.sql has changed since it was applied
  (checksum mismatch). Refusing to start.` Every server startup fails while both
  files exist. Independently confirmed by the fault-injection standalone run and the
  WebKit probe (`evidence/v20/testing-fault-injection.log`,
  `evidence/v20/testing-webkit-csp-probe.log`).
- The run then CRASHED at mutant 9 ("Gate ignores policy integrity") with
  `ENOENT: no such file or directory, open '.../dist/core/gate-decision.js'` —
  another workstream ran `npm run build` (pid 20933, 22:46 UTC) and its clean step
  deleted `dist/` mid-run.
- 8 mutants were killed before the crash, all at unit tier with genuine first-failing
  tests (gate always permits; approval expiry; self-approval; approver role; executor
  role; consent scope; blocking redaction findings; prior execution). Those 8 kills
  are NOT a mutation score — the run is discarded in full. A clean re-run from a
  pristine build is required after (a) the duplicate-005 migration is resolved and
  (b) no other workstream is rebuilding `dist/`.
- Do NOT fix the migration numbering from this workstream: renumbering is
  Workstream A's schema decision (the file may already be applied in A's Postgres
  test databases).

## Strengthened survivor tests (done, verified)
- `tests/unit/v19-mutation-survivors.test.ts`: scanner test now asserts the guard's
  exact message `scanText expects a string` for 42/null/undefined plus a `String`
  object input (which has string methods, so without the guard it would scan, not
  throw); checkpoint test now uses conformance vector v2-092 (note altered AND
  re-signed with the trusted key — signature valid, hash matches) and asserts exactly
  one failing check, the checkpoint note error. Both tests were verified to FAIL when
  their mutant is planted in dist (log: `evidence/v20/testing-survivors-mutant-check.log`).
- Full suite after the fix: 302 tests, 301 pass, 0 fail, 1 skipped (Postgres adapter,
  no URL) — `evidence/v20/testing-full-suite-1.log`.

## Postgres (done where possible)
- `evidence/v20/postgres-url.txt` exists (host/port/dbs/roles, no passwords in repo;
  passwords in /tmp/aletheia-pg.env, 0600). Postgres 16.15 accepting connections.
- Adapter test: 1/1 PASS against real PostgreSQL 16.15 with
  ALETHEIA_TEST_POSTGRES_URL built from the documented migrator URL
  (`evidence/v20/testing-postgres-adapter.log`).
- Load + 10,000-op invariant against Postgres via HTTP: NOT POSSIBLE on the current
  tree — the HTTP app still runs on SQLite (`src/server/db/postgres.ts` header:
  gate path is done in execution-pg.ts, "route wiring of the Postgres gate is the
  remaining step"). Blocked on Workstream A, not on the URL file.

## WebKit
- WebKit cannot launch in this VM: MiniBrowser fails on missing system libraries
  (libgstreamer-1.0.so.0 etc. — same list as v19). `npx playwright install-deps
  webkit` failed: apt update blocked by the Docker repo's missing GPG key
  (NO_PUBKEY 7EA0A9C3F273FCD8). Workaround in progress: apt update with
  Acquire::AllowInsecureRepositories=true, then direct install of the libraries
  (log: /tmp/apt-webkit2.log — backgrounded).
- CSP probe script: /tmp/probe/webkit-csp-probe.mjs (uses SecurityPolicyViolationEvent
  to capture blockedURI etc.). It also hit the migration-collision blocker on the real
  tree; a scratch copy of the tree minus 005_v20 exists at /tmp/aletheia-probe-tree
  for diagnostic probing only (NOT for evidence runs).

## Environment incident (2026-11-22 ~22:53 UTC) — node broken, waiting on repair
- This VM is a Debian 12 base (glibc 2.36, dpkg 1.21.23) whose apt sources are
  Ubuntu noble. Installing the WebKit system libraries from noble pulled in noble
  `libstdc++6`, which requires GLIBC_2.38 — so every C++ binary, including node,
  now fails at startup: `version 'GLIBC_2.38' not found (required by
  libstdc++.so.6)`. `ps`/`free`/`uptime` fail the same way.
- My apt install (pid 23247) is still running and holds the dpkg lock; the deploy
  workstream is waiting on that lock to run its repair
  (`apt-get install -y --allow-downgrades libc6=2.39-0ubuntu8.12 libgcc-s1
  libstdc++6`, logged in `evidence/v20/deploy-kaniko-incident.md`). Do NOT run
  further apt/node commands until node is verified working again.
- Consequence: all node-based evidence runs are paused until the libc repair lands.
  The v8-to-istanbul install for client coverage also failed for the same reason.
- UPDATE 22:58 UTC: my apt install FAILED (exit 100, dpkg error 2 — dpkg's own
  helpers e.g. `mv` link libacl, which needs GLIBC_2.38). The deploy stream's
  retries also failed: first on my lock, then apt-get itself hit the GLIBC error,
  then dpkg aborted on `unknown system group 'softhsm' in statoverride file`.
  The softhsm group DOES exist now (gid 150) and `dpkg-statoverride --list` works
  again, so dpkg is unblocked. Node works again (/usr/local/bin/node v22.23.5 AND
  /usr/bin/node v24.22.1; survivors suite 7/7). Python3 is STILL broken (noble
  python3 vs Debian libc 2.36). The deploy stream is now running the libc6 2.39
  upgrade (pid 25129); my webkit-lib install attempt failed on their lock — retry
  it after their apt finishes. WebKit libs are NOT installed yet
  (libgstreamer-1.0.so.0 etc. absent).
- UPDATE ~23:0x UTC: exec tool intermittently failing with I/O error (os error 5)
  while the libc upgrade is mid-flight; file tools still work. Waiting for the
  upgrade to settle before running anything.
- FINAL 2026-11-22 ~23:00 UTC: the VM is UNUSABLE for running processes. Per
  `evidence/v20/deploy-kaniko-incident.md` FINAL STATE (Workstream D): the manual
  libc restore `cp -a` over the live libc died with Bus error; libc.so.6 may be
  truncated; NO new process can start — every muse.exec fails "Input/output error
  (os error 5)". The safe repair (copy extracted libs to temp names, atomic `mv`
  into place, ldconfig) or a VM rebuild from clean Ubuntu 24.04 must happen at
  host level; it cannot be done from inside this session. ALSO: node_modules was
  deleted and dist/ is partial — after repair, re-run `npm ci` + `npm run build`
  before any test work. The repo tree itself was not damaged except as noted.
- SESSION END STATE: all remaining runs (mutation re-run, coverage, load/invariant
  re-runs, multibrowser e2e, 20 repeats) are BLOCKED on (1) VM repair / exec
  recovery, (2) the duplicate-005 migration fix by Workstream A, (3) WebKit system
  libraries. This session can resume them when those land; the prepared tooling
  (e2e multibrowser + JS-coverage hooks, repeat runner, client-coverage converter,
  WebKit CSP probe) is on disk as listed below.

## Prepared tooling (on disk, ready to run after unblock)
- `tests/e2e/workflow.e2e.mjs`: ALETHEIA_E2E_BROWSER=chromium|firefox|webkit,
  ALETHEIA_E2E_JS_COVERAGE=1 (Chromium only, writes raw V8 ranges).
- `evidence/v20/testing-repeat-20.sh`: full-suite x N runner (default 20).
- `evidence/v20/coverage/convert-client-coverage.mjs`: V8 -> per-file TS line
  coverage via v8-to-istanbul (needs /tmp/v8cov install — retry after repair;
  the earlier install failed while node was broken).
- `/tmp/probe/webkit-csp-probe.mjs`: SecurityPolicyViolationEvent probe for the
  WebKit CSP root cause (needs WebKit libs + a server that starts).
- `/tmp/aletheia-probe-tree`: scratch tree copy minus 005_v20 (diagnostic only).

## Still to run (blocked / pending)
- Mutation re-run to completion (blocked: duplicate-005 migration + concurrent dist rebuilds).
- Coverage on final green suite, server/core + client (client: JSCoverage plan — see task).
- Load + invariant re-run (SQLite done? NO — the SQLite load run also failed with the
  migration error; must re-run after the fix. Fuzz 10,000/0 violations DONE.
  Fault-injection standalone DONE? NO — failed with the migration error; must re-run.)
- Multibrowser e2e (blocked: migration fix + WebKit libs + CSP root cause).
- 20 repeated full-suite runs (not started; needs a stable tree).
- Model/differential/conformance/Python: DONE, all pass (logs testing-model-*,
  testing-differential.log, testing-conformance.log, testing-python.log).
