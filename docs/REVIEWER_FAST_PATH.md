# Reviewer fast path — Aletheia ProofOS Commons v22

**For a Mozilla Fellowship evaluator.** Ten steps, in order, from
"what is this" to "I checked it myself". Nothing here requires
trusting the authors: every claim points at executed evidence or a
command you can run. **Read the verdict first:** this is a
**development build, NOT production-ready (NO-GO, Classification C —
pilot with synthetic data only)**. Weighted score **8.27** (v21: 7.53);
no category is 10/10. If any step below disagrees with what is written
here, the step wins — report the drift.

Working directory for all commands: the tree root
`aletheia-proofos-commons-v22/` (paths below are relative to it unless
marked `_coord`, which is `~/workspace/work/v22-build/_coord/`).

## 1. Read the verdict (5 minutes)

Read `docs/VERIFICATION.md` (the go / no-go gate) and
`docs/LIMITATIONS.md` §1. Expected: **NOT production-ready, NO-GO**;
open Tier A items are A4 (client coverage 65.8% branch vs 80%), A6
(Trivy 49 CRITICAL/HIGH + `docker compose up` never run), A11
(20-repeat in progress). A18 (ZAP baseline) closed 2026-11-27. Tier B
human gates (pen test, screen-reader audit, crypto review) pending —
packs ready under `docs/human-gates/`.

## 2. Read what v22 changed and how it was scored (10 minutes)

Read `V21_TO_V22_ENGINEERING_AUDIT.md` (§§4–7: the defect table, the
executed regression protections, the weighted-score table) and
`BUILD_VALIDATION.json` (the executed command log). Expected: weighted
**8.27 vs 7.53**; full suite **574 tests, 573 pass / 0 fail / 1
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

## 4. Run the test suite on Postgres (10 minutes of your time, ~4 minutes of run)

```sh
cp .env.example .env        # then set the Postgres URLs and secrets
npm ci --no-audit --no-fund
npm run build               # strict type-check + React bundle + offline verifiers
npm test                    # needs ALETHEIA_TEST_POSTGRES_URL set to a disposable DB
```

Expected: **574 tests, 573 pass, 0 fail, 1 skipped, exit 0**. The 1
skip is the postgres-roles test (needs `ALETHEIA_TEST_POSTGRES_APP_URL`);
run it separately after `migrations/pg/roles.sql` pass 2 — expected
**3/3 pass**. If you want the adversarial slices only:
`node --test dist/tests/adversarial/` — the D5 finalize step-up test
("FIXED-IN-v22 (D5)") and the D2 verify-chains CLI test (ok 51,
"FIXED-IN-v22, D2") are the direct checks that the v21 audit defects
are actually fixed. Do not run `npm run validate` as a single command
and call it a re-run of the validator: the validator ran its
components individually, and that is what `BUILD_VALIDATION.json`
records.

## 5. Build the container image (6 minutes)

**On a normal Docker host** (preferred — this is also the first-ever
`docker build` proof the project still needs):

```sh
docker build -t aletheia-proofos-commons:22.0.0 .
```

**In this VM, Docker is kernel-blocked** (iptables NAT denied, overlay
mount invalid argument, "network bridge not found", runc `setns:
operation not permitted` — 4 attempts, all reproduced; see
`docs/VERIFICATION.md` §4). Use the Podman route that DID run
(exact command from `_coord/podman-build-ca.log`, exit 0, ~5.5 min):

```sh
podman --root /home/hatch/workspace/work/v22-build/_coord/pvfs \
  --runroot /home/hatch/workspace/work/v22-build/_coord/pvfr \
  --storage-driver=vfs --cgroup-manager=cgroupfs build --network=host \
  -v /run/hatch/egress-tls/ca-bundle.pem:/etc/ssl/certs/egress-ca.pem:ro \
  --env NODE_EXTRA_CA_CERTS=/etc/ssl/certs/egress-ca.pem \
  --unsetenv NODE_EXTRA_CA_CERTS \
  -t aletheia-proofos-commons:22.0.0 .
```

Expected: image `aletheia-proofos-commons:22.0.0`, ID
`9eda739d80b8`, **246 MB**, all 21 build steps completed. The CA mount
is VM-specific (TLS-intercepting egress proxy) and build-time only;
`--unsetenv` keeps it out of the final image config. Podman builds OCI
format, so the Dockerfile `HEALTHCHECK` is dropped (a `docker build`
would preserve it). **Neither route proves `docker compose up` —
that has never run anywhere.**

## 6. Run the image and smoke-test it (5 minutes)

The executed run is scripted at `_coord/run-v22-app.sh` /
`_coord/smoke-v22.sh` (host network, host SoftHSM2 key service,
scratch Postgres DB; secrets generated per run, not in the tree).
Minimum manual check against a running instance:

```sh
curl -fsS http://127.0.0.1:8080/api/health
# expected: 200 {"status":"ok","version":"17.0.0","database":"ok","signing":"ok","policy":"ok"}

curl -s http://127.0.0.1:8080/ -o /dev/null -w "%{http_code}\n"
# expected: 200, with a strict CSP (default-src 'self'; ... frame-ancestors 'none'; no 'unsafe')

curl -fsS http://127.0.0.1:8080/downloads/aletheia-verify.mjs -o /dev/null -w "%{http_code} %{size_download} bytes\n"
# expected: 200, 119,122 bytes (the offline verifier, downloadable from the app itself)
```

## 7. Re-run Trivy and compare with the exceptions document (5 minutes)

```sh
cd ~/workspace/work/v22-build/_coord
./tools/trivy image --scanners vuln --severity CRITICAL,HIGH --format json \
  --input aletheia-proofos-commons-22.0.0.tar > /tmp/trivy-recheck.json
```

Expected: **49 CRITICAL/HIGH (1 CRITICAL + 48 HIGH)**, identical in
count and composition to `_coord/trivy-image-v22-built.json` — the app
layer adds zero findings. Then read `docs/TRIVY_EXCEPTIONS.md`: one
row per finding, with the exposure assessment and the close condition.
The 14 fixable findings (4 libpam, 10 bundled npm) are fixable only
via a newer base snapshot that does not exist yet — the newer bookworm
digest was scanned and is identical (49), trixie is worse (61), node 24
is a runtime-major change (45). **The gate still fails on findings:**
an exception is a written decision, not a pass. If you find an
app-reachable path through any finding, the exception is withdrawn —
report it privately per `docs/SECURITY.md`.

## 8. Check the ZAP result — or re-run it (5 minutes to read, ~10 to re-run)

Read `_coord/zap-baseline.json` (and `zap-baseline.html`).
Expected: **FAIL-NEW: 0, WARN-NEW: 1, PASS: 61, 6 URLs crawled**. The
single warning is rule 10109 "Modern Web Application" (Informational)
— an SPA-coverage note, not a vulnerability. Caveat, stated in the
report: unauthenticated baseline only; React SPA routes and
authenticated flows were not crawled. To re-run (needs the app from
step 6 running on :8080 and a ZAP JVM that prefers IPv4 — the
`_coord/zap-home/.ZAP/.ZAP_JVM.properties` workaround is documented in
`_coord/blocker-docker-trivy-zap-log.md` §8):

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
- **D2 (verify-chains):** `aletheia verify-chains` on a tampered chain
  (recomputed without attestations) — expected: rejected. The CLI test
  (ok 51) and the step-3 tamper demo are the automated versions of
  this check.
- **D6 (login revokes sessions):** log in twice as the same user —
  expected: the first session is revoked (401 on its next use). This
  is why the §9/multiprocess tests use a second user.

## 10. Read what is still open, and judge the fellowship case on it (10 minutes)

- `docs/LIMITATIONS.md` §§4–10 and `docs/VERIFICATION.md` §4: what
  never ran (`docker compose up`, GitHub CI, Playwright e2e), what is
  not re-run in v22 (mutation 55/55, server coverage 95.32%/85.45%,
  client coverage 73.0%/65.8% — all v21 evidence), what is simulated
  (Keycloak, cloud KMS, Anthropic advisor, production TSA).
- `docs/human-gates/`: the three pending human gates and their packs.
  A clean pen test, screen-reader audit, or crypto review closes one
  gate each — none is closed, and closing all three is necessary, not
  sufficient, for real client data.
- `docs/ROADMAP.md` (status note, 2026-11-27): the v22 rebuild already
  closed the audit's first milestone (R1/R2/R6 done, R3/R8 partial).
  Note the 20-repeat run is not near-closed: runs 1–3 are green but run
  4 shows failures in its partial output (`_coord/repeat-run-4.out`).
  Judge the fellowship proposal on the remaining work — client
  coverage to 80%, compose-up + CI on a normal host, the 20-repeat run
  closed, the simulated four proven live, the human gates run — not on
  work already done.

**Total: about 60–75 minutes of reviewer time, plus build/test run
time. If you only do three steps, do 1, 3, and 7.**
