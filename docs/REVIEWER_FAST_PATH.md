# Reviewer fast path — Aletheia ProofOS Commons v22

**For a Mozilla Fellowship evaluator.** Ten steps, in order, from
"what is this" to "I checked it myself". Nothing here requires
trusting the authors: every claim points at executed evidence or a
command you can run. **Read the verdict first:** this is a
**development build, NOT production-ready — an early development
version, pilot with synthetic (made-up example) data only, not approved
for real use**. Weighted score **8.39** (v21: 7.53);
no category is 10/10. If any step below disagrees with what is written
here, the step wins — report the drift.

Working directory for all commands: the tree root
`aletheia-proofos-commons/` (the directory a fresh `git clone` creates;
paths below are relative to it).

> **What is not in this repo.** The validation run logs, `evidence/v21/`,
> and `evidence/v22/` are held back (see `README.md`). Steps below
> that cite them state the recorded result; those files cannot be re-read
> from the clone. The binary TSA fixtures are in the repo
> as base64 text (`tests/fixtures/tsa/*.b64`) and decode at build time.

## 1. Read the verdict (5 minutes)

Read `docs/VERIFICATION.md` (the readiness gate) and
`docs/LIMITATIONS.md` §1. Expected: **NOT production-ready — not approved for real use**;
open Tier A items are A4 (client coverage 75.0% branch vs 80%), A6
(Trivy 49 CRITICAL/HIGH on the last scanned image + `docker compose up`
never run). A11 (20-repeat) closed 2026-11-28 (20 clean data points)
and A18 (ZAP baseline) closed 2026-11-27. Tier B
human gates (pen test, screen-reader audit, crypto review) pending —
packs ready under `docs/human-gates/`.

## 2. Read what v22 changed and how it was scored (10 minutes)

Read `V21_TO_V22_ENGINEERING_AUDIT.md` (§§4–7: the defect table, the
executed regression protections, the weighted-score table) and
`BUILD_VALIDATION.json` **at the `v22.0.0` tag** (the executed command
log of the v22 validation record, dated 2026-11-28; the copy on `main`
is the later 2026-12-28 record and does not contain these figures).
Expected: weighted
**8.39 vs 7.53** (Δ +0.86; deployment 8.0 and testing 8.5 in the
revised scoring — see `BUILD_VALIDATION.json` `weighted_scores_detail`);
full suite **574 tests, 573 pass / 0 fail / 1
skipped** on Postgres (the skipped roles test passed 3/3 separately);
D1/D2/D4–D8 fixed in code and executed. Cross-check any number in the
LOI against these two files — they are the source of truth, not the
LOI.

## 3. Run the independent verification demo — no server, no database (5 minutes)

The single most informative check. It proves a valid evidence package
verifies under two independent verifiers and a tampered one fails
under both. Full procedure: `docs/VERIFICATION_DEMO.md`.

```sh
node verifier/aletheia-verify.mjs tests/fixtures/tsa/v2-package-cms.json \
  --trusted-keys tests/fixtures/tsa/v2-package-cms-trusted-keys.json --json
# expected: exit 0; valid=true; trust=trusted-keys-file; 14 verifiedClaims, 0 unverified

python3 -I verifier/python/aletheia_verify.py tests/fixtures/tsa/v2-package-cms.json \
  --trusted-keys tests/fixtures/tsa/v2-package-cms-trusted-keys.json --json
# expected: exit 0; valid=true; identical claims to the JS verifier

python3 examples/licensing-decision/tamper-evidence.py \
  tests/fixtures/tsa/v2-package-cms.json /tmp/v2-package-cms-tampered.json
# expected: exit 0; "decision 'PERMIT' -> 'DENY'"; original file untouched

node verifier/aletheia-verify.mjs /tmp/v2-package-cms-tampered.json \
  --trusted-keys tests/fixtures/tsa/v2-package-cms-trusted-keys.json --json
python3 -I verifier/python/aletheia_verify.py /tmp/v2-package-cms-tampered.json \
  --trusted-keys tests/fixtures/tsa/v2-package-cms-trusted-keys.json --json
# expected (both): exit 1; valid=false; unverifiedClaims:
#   manifest.coverage, signatures, attestation, evaluations, receipts
```

**Follow-on (v23): the same package, re-exported with a bound revocation
list — and the fail-closed mode.** The package above is a v21-era export
whose embedded revocation list is unbound, so both verifiers warn that a
swapped list cannot be detected for it. Its re-export at
`tests/fixtures/flagship/flagship-package.json` (same records, same list,
manifest committing to the list via `revocationListHash`) verifies with
the revocation claim fully verified, and altering or swapping its
embedded list is rejected by both verifiers. Both verifiers also accept
`--fail-closed`, which treats every such warning as a failure: the
original package fails it (unbound list, unpinned timestamp authority),
the re-export passes it once the test TSA root is pinned. Commands and
observed results: `docs/VERIFICATION_DEMO.md`, final section.

## 4. Run the test suite on Postgres (10 minutes of your time, ~4 minutes of run)

```sh
cp .env.example .env        # then set the Postgres URLs and secrets
npm ci --no-audit --no-fund
npm run build               # strict type-check + React bundle + offline verifiers
npm test                    # needs ALETHEIA_TEST_POSTGRES_URL set to a disposable DB
```

> **Fresh-clone note:** `npm run build` regenerates the 14 binary TSA
> fixtures from the committed base64 text in `tests/fixtures/tsa/*.b64`
> (SHA-256-verified by `scripts/decode-tsa-fixtures.mjs`), so the full
> suite runs from a fresh clone. The 573/0/1 result below is the
> validator's result on the full working tree.

Expected: **574 tests, 573 pass, 0 fail, 1 skipped, exit 0**. The 1
skip is the postgres-roles test (needs `ALETHEIA_TEST_POSTGRES_APP_URL`);
run it separately after `migrations/pg/roles.sql` pass 2 — expected
**3/3 pass**. If you want the adversarial slices only:
`node --test dist/tests/adversarial/` — the D5 finalize step-up test
("FIXED-IN-v22 (D5)") and the D2 verify-chains CLI test (ok 51,
"FIXED-IN-v22, D2") are the direct checks that the v21 audit defects
are actually fixed. `npm run validate` was not run as a single command
and call it a re-run of the validator: the validator ran its
components individually, and that is what `BUILD_VALIDATION.json`
records.

## 5. Build the container image (6 minutes)

**On a normal Docker host** (preferred — this is also the first-ever
`docker build` proof the project still needs):

```sh
docker build -t aletheia-proofos-commons:22.0.0 .
```

**In the validation environment, Docker is kernel-blocked** (iptables NAT denied, overlay
mount invalid argument, "network bridge not found", runc `setns:
operation not permitted` — 4 attempts, all reproduced; see
`docs/VERIFICATION.md` §4). The Podman route below did run in that environment
(exit 0, ~5.5 min) — but its `--root`/`--runroot` paths and the CA mount are specific to
that environment and cannot be re-run from the public repo as written.

```sh
podman --root <podman-root> \
  --runroot <podman-runroot> \
  --storage-driver=vfs --cgroup-manager=cgroupfs build --network=host \
  -v <ca-bundle.pem>:/etc/ssl/certs/egress-ca.pem:ro \
  --env NODE_EXTRA_CA_CERTS=/etc/ssl/certs/egress-ca.pem \
  --unsetenv NODE_EXTRA_CA_CERTS \
  -t aletheia-proofos-commons:22.0.0 .
```

Expected for the **pre-fix** Dockerfile: image
`aletheia-proofos-commons:22.0.0`, ID `9eda739d80b8`, **246 MB**, all 21
build steps completed. **That image ID no longer applies:** the
2026-11-28 Dockerfile Trivy fix added a `RUN` step to the runtime
stage, so a fresh build of the current Dockerfile produces a different
image ID — read the ID, size, and step count from your own build log
(or from the next CI Docker run) instead of expecting `9eda739d80b8`.
The CA mount is specific to the validation environment (TLS-intercepting egress proxy) and
build-time only; `--unsetenv` keeps it out of the final image config.
Podman builds OCI format, so the Dockerfile `HEALTHCHECK` is dropped (a
`docker build` would preserve it). **Neither route proves
`docker compose up` — that has never run anywhere.**

## 6. Run the image and smoke-test it (5 minutes)

The executed run used a host network, a host SoftHSM2 key service, and a
scratch Postgres DB, with secrets generated per run (not in the tree).
The run scripts are retained by the maintainer and are not in this repo.
Minimum manual check against a running instance:

```sh
curl -fsS http://127.0.0.1:8080/api/health
# expected: 200 {"status":"ok","version":"23.0.0","database":"ok","signing":"ok","policy":"ok"}
# ("version" here is the PRODUCT version, single-sourced from package.json.
# The release-gate ENGINE version (core/gate-decision.js) is a separate
# decision-engine specification constant and is not what /api/health reports.)

curl -s http://127.0.0.1:8080/ -o /dev/null -w "%{http_code}\n"
# expected: 200, with a strict CSP (default-src 'self'; ... frame-ancestors 'none'; no 'unsafe')

curl -fsS http://127.0.0.1:8080/downloads/aletheia-verify.mjs -o /dev/null -w "%{http_code} %{size_download} bytes\n"
# expected: 200, 119,122 bytes (the bundle the running app serves at /downloads/,
# not the 5 KB repo file verifier/aletheia-verify.mjs)
```

(The `curl` checks above are the reproducible part of that run.)

## 7. Re-run Trivy and compare with the exceptions document (5 minutes)

Re-scan a freshly built image (Trivy 0.76.2 or later; use your own Trivy install — the
binary and the pre-fix image tar used for the recorded scan are retained by the maintainer
and are not in this repo):

```sh
trivy image --scanners vuln --severity CRITICAL,HIGH --format json \
  --input <your-built-image.tar> > /tmp/trivy-recheck.json
```

Recorded baseline (pre-fix image, 2026-11-27): **49 CRITICAL/HIGH
(1 CRITICAL + 48 HIGH)**, app layer adds zero findings — see
`docs/TRIVY_EXCEPTIONS.md` (one row per finding, with the exposure
assessment and the close condition; the raw scan output is retained by the maintainer). A
post-fix rebuild is not expected to report 49: the 2026-11-28 Dockerfile fix (pinned libpam
`1.5.2-6+deb12u3` + `npm@12.2.3`) is intended to clear the 14 fixable
findings, which would leave 35 — but that is **applied but
UNVERIFIED** until a rebuilt image is rescanned (the next CI Trivy
step). Report the count you actually measure. **The gate still fails
on findings:** an exception is a written decision, not a pass. If you
find an app-reachable path through any finding, the exception is
withdrawn — report it privately per `docs/SECURITY.md`.

## 8. Check the ZAP result — or re-run it (5 minutes to read, ~10 to re-run)

The recorded result is summarised here; the full ZAP report is retained by the maintainer
and is not in this repo.
Expected: **FAIL-NEW: 0, WARN-NEW: 1, PASS: 61, 6 URLs crawled**. The
single warning is rule 10109 "Modern Web Application" (Informational)
— an SPA-coverage note, not a vulnerability. Caveat, stated in the
report: unauthenticated baseline only; React SPA routes and
authenticated flows were not crawled. To re-run (needs the app from
step 6 running on :8080 and a ZAP JVM that prefers IPv4 — the
a ZAP JVM property forces IPv4 (the validation run needed this because the ZAP JVM
preferred IPv6 on that host):

```sh
podman run --rm --network=host --http-proxy=false -u 0 \
  -v <coord>:/zap/wrk:rw -v <coord>/zap-home:/home/zap:rw \
  ghcr.io/zaproxy/zaproxy:stable zap-baseline.py \
  -t http://127.0.0.1:8080 -P 8090 -r zap-baseline.html -J zap-baseline.json
# expected: exit code 2 (warnings only), same 0/1/61 result
```

## 9. Spot-check the two highest-value fixes by hand (10 minutes)

- **D5 (step-up):** sign in as a reviewer, wait out the 5-minute
  step-up window (or use a fresh session), then `POST
  /api/matters/:matterId/finalize` without step-up — expected: refused.
  Complete step-up (`POST /api/auth/step-up`), retry — expected:
  succeeds. Test: `tests/adversarial/auth-adversarial-v21.test.ts`
  ("FIXED-IN-v22 (D5)").
- **D2 (verify-chains):** the reproducible versions are the CLI test (ok 51,
  `tests/adversarial/crypto-adversarial-v21.test.ts:1131`) and the step-3
  tamper demo; a hand-built tampered chain needs a live Postgres deployment
  and is not scripted here.
- **D6 (login revokes sessions):** log in twice as the same user —
  expected: the first session is revoked (401 on its next use). This
  is why the §9/multiprocess tests use a second user.

## 10. Read what is still open, and judge the fellowship case on it (10 minutes)

- `docs/LIMITATIONS.md` §§4–10 and `docs/VERIFICATION.md` §4: what
  never ran (`docker compose up`, Playwright e2e, first green GitHub CI),
  what was re-run in v22 (mutation 55/55, server coverage 95.15%/85.11%,
  client coverage 75.0% branch — see `BUILD_VALIDATION.json`), what is
  simulated (Keycloak, cloud KMS, Anthropic advisor, production TSA).
- `docs/human-gates/`: the three pending human gates and their packs.
  A clean pen test, screen-reader audit, or crypto review closes one
  gate each — none is closed, and closing all three is necessary, not
  sufficient, for real client data.
- `docs/ROADMAP.md` (status note, 2026-11-27, updated 2026-11-28): the
  v22 rebuild already closed the audit's first milestone (R1/R2/R6
  done, R3/R8 partial — the 20-repeat and ZAP parts of R8 have since
  closed; only the deterministic double-build re-run remains).
  Judge the fellowship proposal on the remaining work — client
  coverage to 80%, compose-up + first green CI on a normal host, the
  simulated four proven live, the human gates run — not on work already
  done.

**Total: about 60–75 minutes of reviewer time, plus build/test run
time. If you only do three steps, do 1, 3, and 7.**
