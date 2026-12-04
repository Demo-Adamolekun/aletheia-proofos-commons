# START HERE — Aletheia ProofOS Commons v22

**Release name:** Aletheia ProofOS Commons v22.
**License:** MPL-2.0 (see `LICENSE`; `package.json` agrees).
**Status: DEVELOPMENT BUILD, NOT PRODUCTION-READY.**
It carries the same verdict as the release before it: see
[`docs/VERIFICATION.md`](docs/VERIFICATION.md) for the checks behind
that verdict and [`docs/LIMITATIONS.md`](docs/LIMITATIONS.md) for what
this build cannot do. Do not put real client data in it. Pilot /
synthetic data only, in the configuration that was actually tested.

**Governing principle: "Brain may improve; Proof Spine must authorize."**
The advisory layer (template or AI) may suggest. Only the Proof Spine —
the release gate, signed evidence, and verification — may authorize a
release. Nothing in this repo lets an advisor approve, authorize, or
release anything.

## Shortest route from checkout to working demo

Prerequisites: Node.js >= 22.13.0, PostgreSQL 16, Python 3.11+ (only for
the independent verifier). No other runtime dependency.

```sh
cp .env.example .env        # then edit it: set the Postgres URLs and secrets
npm ci --no-audit --no-fund # frozen lockfile; never `npm install` for a release build
npm run build               # strict type-check + React bundle + offline verifiers
```

PostgreSQL setup (roles first, then migrations — the app never migrates
as the app role). The `psql` commands below read `$ALETHEIA_POSTGRES_SUPER_URL`
from your shell; that variable is not in `.env.example`, and copying `.env`
does not export anything to your shell, so set it first — for example
`export ALETHEIA_POSTGRES_SUPER_URL=postgres://postgres@127.0.0.1:5432/aletheia`,
using your own superuser connection string:

```sh
# 1. Create the three roles as a superuser (passwords from your secret store):
psql "$ALETHEIA_POSTGRES_SUPER_URL" -v ON_ERROR_STOP=1 \
  -v app_password='...' -v migrator_password='...' -v auditor_password='...' \
  -f migrations/pg/roles.sql
# 2. Apply migrations as the migrator (runs roles.sql's grants on pass 2):
npm run db:migrate          # reads ALETHEIA_POSTGRES_MIGRATOR_URL, falls back to ALETHEIA_POSTGRES_URL
psql "$ALETHEIA_POSTGRES_SUPER_URL" -v ON_ERROR_STOP=1 \
  -v app_password='...' -v migrator_password='...' -v auditor_password='...' \
  -f migrations/pg/roles.sql
# 3. Start the key service (required in production; the app refuses a file
#    matter-event keystore when NODE_ENV=production). See docs/DEPLOYMENT.md §4.
# 4. Initialise and start:
npm run build && node --disable-warning=ExperimentalWarning dist/src/server/cli.js init --admin-email you@your-org.example
npm run dev                 # build + serve on http://127.0.0.1:8080 — leave this running
npm run db:seed             # in a second terminal: synthetic demo users + matters (labelled synthetic)
```

Container route — two variants, do not mix them up:

**A. Normal Docker host (the intended route — `docker compose up`
has NEVER run anywhere yet; this is the first thing to prove):**

```sh
cp .env.example .env        # then set KEY_SERVICE_URL / KEY_SERVICE_TOKEN / KEY_SERVICE_KEY_ID
docker compose config --quiet
docker compose up -d --build
curl -fsS http://127.0.0.1:8080/api/health
```

**B. The validation environment (Docker is kernel-blocked here) — the route that DID
run, via Podman 4.9.3.** The exact build command (exit 0, ~5.5 min):

```sh
podman --root <podman-root> \
  --runroot <podman-runroot> \
  --storage-driver=vfs --cgroup-manager=cgroupfs build --network=host \
  -v /run/hatch/egress-tls/ca-bundle.pem:/etc/ssl/certs/egress-ca.pem:ro \
  --env NODE_EXTRA_CA_CERTS=/etc/ssl/certs/egress-ca.pem \
  --unsetenv NODE_EXTRA_CA_CERTS \
  -t aletheia-proofos-commons:22.0.0 .
```

Result: image `aletheia-proofos-commons:22.0.0`, ID
`9eda739d80b8`, 246 MB, all 21 build steps completed. Notes:
- The `-v` CA mount and `NODE_EXTRA_CA_CERTS` are **build-time only
  and specific to the validation environment**: the validation environment's egress goes through a TLS-intercepting
  proxy, and the container's Node must trust the proxy CA for `npm ci`
  to reach the registry. `--unsetenv` keeps the variable out of the
  final image config (verified: `podman inspect` shows no proxy vars,
  no `NODE_EXTRA_CA_CERTS`). On a normal host without an intercepting
  proxy, plain `podman build` / `docker build` needs none of this.
- Podman builds OCI format, so the Dockerfile `HEALTHCHECK` is dropped
  from this image (a `docker build` would preserve it); the app still
  exposes `/api/health`.
- The image was then run by hand (host network, host SoftHSM2 key
  service, scratch Postgres DB `aletheia_v22_blocker`): `init`, `users
  add` for caseworker/reviewer/auditor, `serve` — health/smoke passed
  (`GET /api/health` → 200 `{"status":"ok",...}`, login → 200 with
  csrfToken). Scripts + logs:
  the run and smoke scripts and their logs (not in this repo)
  (passwords/tokens are generated per run and are not in the tree).
  A ZAP baseline ran against that running image: 0 fail, 1
  informational warn, 61 pass. **This proves the Dockerfile and the
  image. It does NOT prove `docker compose up`.**

## Independent verification (the point of this repo)

```sh
npm run validate            # lint + typecheck + build + full suite + Python verifier + security tests
npm run test:python         # independent Python verifier, stdlib only
node verifier/aletheia-verify.mjs   # offline Node verifier (verify-package)
```

A release is only as good as its verification. The full gate table is
in [`docs/VERIFICATION.md`](docs/VERIFICATION.md); the evidence behind
the v21 numbers is in [`docs/V21_FINAL_REPORT.md`](docs/V21_FINAL_REPORT.md).

## What each doc is

| Doc | Contents |
|---|---|
| `docs/VERIFICATION.md` | What has been verified, what is still blocked, and the exact commands to re-run every check |
| `docs/ARCHITECTURE.md` | Layers, module boundaries, the five Proof Spine records, request lifecycle |
| `docs/DEPLOYMENT.md` | Systemd, container, first-day checklist, operations, upgrades |
| `docs/API.md` | All 83 HTTP routes with method and required permission |
| `docs/DATA_MODEL.md` | PostgreSQL schema, roles, migrations, hash chains |
| `docs/THREAT_MODEL.md` | Threats T1–T17, controls, and what is explicitly not defended |
| `docs/SECURITY.md` | How to report a vulnerability; what not to do |
| `docs/CHANGELOG.md` | What actually changed in v22 (only verified changes) |
| `docs/ROADMAP.md` | The 12-month research and development roadmap: committed work vs exploratory directions |
| `docs/CONTRIBUTING.md` | How to contribute without breaking the verification story |
| `docs/CODE_OF_CONDUCT.md` | Community standards |

## Project status: what has been run, and what has not

**Run and recorded (see `BUILD_VALIDATION.json` and
`docs/VERIFICATION.md` §4):**
`npm ci` (91 packages), typecheck server + web (exit 0), `npm run
build` (exit 0), full test suite on Postgres (574 tests, 573 pass /
0 fail / 1 skipped, plus the skipped roles test 3/3 on re-run), Python
verifier (15 tests OK, 1 skipped), the independent verification demo
(valid verifies under both verifiers; tampered fails under both),
`lint:security` (99 files, no violations), `lint:boundaries` (0 errors,
11 warnings), `npm audit --omit=dev` (0 vulnerabilities), secret scan
(clean), Podman build of the main `Dockerfile` (image
`aletheia-proofos-commons:22.0.0`, 246 MB), health/smoke against the
running image, Trivy scan of the built image (49 CRITICAL/HIGH — see
`docs/TRIVY_EXCEPTIONS.md`), ZAP baseline (0 fail, 1 informational
warn, 61 pass). The 20-repeat suite run closed 2026-11-28 (20 clean
data points, 573 pass / 0 fail each — see `BUILD_VALIDATION.json`).

**Not run anywhere yet — nothing here should be read as proof of
these:**
`docker build` (kernel-blocked in the validation environment: iptables NAT denied,
overlay mount invalid argument, "network bridge not found", runc
`setns: operation not permitted` — 4 attempts by the validator, 4
reproduced by the Docker track), **`docker compose up`** (same block;
compose plugin also absent), Playwright e2e (no browsers), human Tier B
gates (pen test, screen-reader audit, crypto review — packs ready
under `docs/human-gates/`). GitHub CI has run twice since this file
was written (runs #1 and #6 on the public repo, both failed; no green
run yet — fixes in progress). Mutation re-run, server coverage re-run,
and the 20-repeat run have since closed — see `BUILD_VALIDATION.json`.
`npm run validate` as a single command was not run; its components
were executed individually.

**Update (2026-12-02):** since the note above was written, GitHub CI
has gone green repeatedly — most recently Production CI run #148 on
the current `main`, all 11 jobs — and its Docker job runs
`docker compose up` on a standard host while its browser job runs the
end-to-end suite. The human gates (pen test, screen-reader audit,
crypto review) remain open. See `docs/VERIFICATION.md` for the
current state of every check.

The note below is preserved from the original build validation, when
the work was done in an environment without the standard toolchain.
It is part of the project record; where it disagrees with the status
above, the status above governs.

> This environment has **no `node` binary, no Docker daemon/binary, no
> `psql`, no `pnpm`, no `trivy`** (all `command not found`, exit 127;
> `npm` exists only as a shim that fails with `/usr/bin/env: 'node': No
> such file or directory`). Only `bun` 1.4.4 and Python 3.12.3 exist. So
> in this environment **none** of the commands above were executed: no
> `npm ci`, no build, no test run, no `docker compose up`, no Trivy scan,
> no `psql` role creation, no `db:migrate`. The one executable check that
> did run was the dependency-inventory script via `bun`
> (`scripts/sbom.mjs`, 156 packages — see `docs/VERIFICATION.md` §7).
> Everything else in the v22 deployment story is carried forward from
> v21 evidence or documented as a procedure to run on a normal host.
> This file is not proof that the route works — it is the route to prove.
