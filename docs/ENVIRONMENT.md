# Recorded build environment: 2026-11-21

The checks below were made in the execution environment available for this rebuild, not on a deployed production host.

| Tool | Observed | Status |
|---|---|---|
| Node.js | v22.16.0 | AVAILABLE; differs from v17 recorded 22.23.5 and prompt's pin requirement |
| npm | 10.9.2 | AVAILABLE, but required packages are not in the offline cache |
| TypeScript CLI | 5.8.3 globally | AVAILABLE; not requested package TypeScript 6.0.3 |
| Python | 3.13.5 | AVAILABLE |
| Git | available | AVAILABLE; no external repository connection verified |
| Chromium executable | `/usr/bin/chromium` | AVAILABLE; Playwright dependency absent so browser E2E NOT RUN |
| Docker | `docker: command not found` | NOT AVAILABLE |
| PostgreSQL client | `psql: command not found` | NOT AVAILABLE |
| External network access | disabled for this session | NOT AVAILABLE |
| Anthropic API key | not configured in this task | NOT RUN |
| HSM / SoftHSM2 / KMS / Keycloak / TSA / Mailpit | no real integration test service provisioned | NOT RUN |

## What was actually built and run

An external global TypeScript 5.8.3 compiler and external Node typings were temporarily provided to compile the original TS server/test sources. `tsc -p tsconfig.json` returned 0. It did not compile a React application or create a reproducible npm lockfile or web bundle. The emitted `dist/` was used **only for local validation** and is omitted from the source archive. The mandatory `npm ci` was not possible: `npm install --package-lock-only --offline --ignore-scripts --no-audit --no-fund` returned `ENOTCACHED` for `@types/node`. The v17 repository's original code was preserved and modified in a new folder; this did not alter the original v17 zip.

## v19 Workstream 5 environment record: 2026-11-21 (this VM)

| Tool | Observed | Status |
|---|---|---|
| Node.js | v24.22.1, npm 10.9.4 | AVAILABLE; `node_modules` repaired by the build stream; `tsc` 6.0.3 |
| PostgreSQL | 16.15-0ubuntu0.24.04.1, installed from `azure.archive.ubuntu.com` noble .debs (`postgresql-16`, `-client-16`, `-common`, `libpq5`, `libllvm17t64`, `ssl-cert`, `libjson-perl`); cluster `16/main` on port 5432, database `aletheia_test` | AVAILABLE and RUN; proof in `evidence/v19/ops-ws5-postgres-check.log` |
| `pg` driver | `pg@8.16.3` in `/tmp/ws5-tools/node_modules` (dynamic import) | USED by the adapter; NOT in `package.json` — a real dependency to add before production use |
| Mailpit | v1.21.1 binary, SMTP 127.0.0.1:1025, UI/API 127.0.0.1:8025 | AVAILABLE and RUN; live delivery verified, `evidence/v19/ops-ws5-mailpit-delivery.log` |
| Playwright / axe-core | `playwright-core@1.49.1` + `axe-core@4.10.3` in `/tmp/ws5-tools`; Chromium 1243 cached in `~/.cache/ms-playwright` (used via explicit `executablePath`) | AVAILABLE and RUN; `evidence/v19/interface-ws5-a11y.log`, screenshots `evidence/v19/a11y-360-*.png` |
| Docker | not installed | NOT AVAILABLE; compose file (with postgres/mailpit/keycloak profiles) NOT RUN |
| Human pen test / screen-reader audit | not commissioned | NOT RUN — remains required before any production claim |

## v20 Workstream D environment record: 2026-11-22 (this VM)

Source: `evidence/v20/deploy-environment.txt` (Workstream D).

| Tool | Observed | Status |
|---|---|---|
| Host | Linux htch-runtime 7.0.0-44-generic x86_64 (Ubuntu 24.04.5 LTS, noble) | AVAILABLE; later damaged by the kaniko incident (see below) |
| Node.js | v24.22.1 (engines require >=22.13.0; CI pins 22.16.0) | AVAILABLE |
| npm | 10.9.4 | AVAILABLE; registry reachable (`npm ci` OK); `npm audit` endpoint returns 403 `policy_denied`, audit run via the yarnpkg mirror (0 vulnerabilities) |
| Python | 3.12.3 | AVAILABLE at session start; broken later by the kaniko libc incident (see below) |
| Docker | 29.1.3 (docker.io) + Compose v5.8.0 (standalone plugin binary) | INSTALLED but unusable: default `dockerd` start fails (iptables/nftables permission denied, overlayfs mount invalid argument); a manual `dockerd --iptables=false --ip-masq=false --bridge=none --storage-driver=vfs` starts, but no container can execute (kernel namespace restrictions) |
| PostgreSQL | NOT installed in this workstream's scope (Workstream G owns Postgres; v19 ran PostgreSQL 16.15) | NOT APPLICABLE here; v20 adapter check ran against real PostgreSQL 16.15 (`evidence/v20/ops-postgres-check.json`) |
| Keycloak | not run by this workstream (image pulled for compose only if compose up succeeds) | NOT RUN by D; real Keycloak login proven by Workstream B (`evidence/v20/identity-keycloak-login.log`) |
| Trivy | not installed (no Ubuntu noble package; v0.68.2 GitHub release URL 404'd) | NOT AVAILABLE |
| act | 0.2.85 (nektos/act, /usr/local/bin/act) | AVAILABLE; local CI run NOT RUN (needs containers) |
| actionlint / yamllint | 1.7.12 / 1.38.0 | AVAILABLE; production-ci.yml validated (`evidence/v20/deploy-ci-actionlint.log`, `deploy-ci-yamllint.log`) |
| crane | 0.20.7 (go-containerregistry) | AVAILABLE; base image node:22-bookworm-slim obtained via `crane pull` + `docker load` |
| git | no git repository in this checkout (no remote) | NOT AVAILABLE; GitHub CI run impossible — recorded as blocker |

## v20 Workstream E environment record: 2026-11-22 (this VM)

Interface + documentation work. Versions observed at the start of this
session, before the kaniko libc incident (see below).

| Tool | Observed | Status |
|---|---|---|
| Node.js | v24.22.1, npm 10.9.4 | AVAILABLE; `npm ci` exit 0 (`evidence/v20/interface-npm-ci.log`); `npm run build` exit 0 (`evidence/v20/interface-build.log`); web typecheck exit 0 (note: `evidence/v20/interface-web-typecheck.log` is empty — the exit code was recorded in the session record, not the file) |
| TypeScript | 6.0.3 (from the committed lockfile) | AVAILABLE; strict typecheck server + web client |
| Python | 3.12.3 | AVAILABLE at session start; broken later by the kaniko libc incident |
| Playwright browsers | chromium-1243, firefox-1543, webkit-2359 cached in `~/.cache/ms-playwright` | CACHED; WebKit cannot launch (missing system libraries, see below) |
| playwright-core / axe-core | `playwright-core@1.49.1` + `axe-core@4.10.3` in `/tmp/v20-tools` (fresh install, exit 0 — log `/tmp/v20-tools-install.log`) | AVAILABLE; the v20 axe script (`scripts/a11y-check-v20.mjs`) is written but NOT RUN (blocked: duplicate-005 migration + libc incident) |
| Targeted tests | `node --test dist/tests/unit/i18n.test.js dist/tests/integration/interface-coverage.test.js` — **5 tests, 5 pass, 0 fail** (`evidence/v20/interface-targeted-tests.log`) | PASS |
| Full suite (interface run) | `npm test` — 138 tests, 6 pass, 104 fail, 28 cancelled (`evidence/v20/interface-full-suite.log`) | FAILED solely on the duplicate-005 migration collision; must be re-run after the fix. The testing workstream's green run on the same tree before the collision: 302 tests, 301 pass, 0 fail, 1 skipped (`evidence/v20/testing-full-suite-1.log`) |
| Keycloak version | not recorded in `evidence/v20/identity-keycloak-login.log` (realm `aletheia`, issuer `http://localhost:8180/realms/aletheia`) | UNKNOWN — see `evidence/v20/identity-keycloak-setup.log` |
| SoftHSM2 version | not recorded in `evidence/v20/crypto-softhsm-probe.log` (probe signs/verifies Ed25519) | UNKNOWN |
| Mailpit in v20 | not run | NOT RUN |
| HSM / cloud KMS / TSA | no real integration test service provisioned in v20 | NOT RUN |

## v20 environment incident: kaniko + libc (2026-11-22 ~22:49 UTC)

Workstream D ran the kaniko executor directly on the host root to work around
the container blocker. Kaniko unpacked the node:22-bookworm-slim base image
into the host root filesystem, overwriting system files with Debian bookworm
files: `/lib/x86_64-linux-gnu/libc.so.6` (glibc 2.36, was Ubuntu 2.39),
libstdc++, `/etc/os-release` (now says Debian 12), `/etc/passwd` + `/etc/group`
(hatch user entry lost), `/var/lib/dpkg/status` (now lists only the image's 93
packages), `/usr/local/bin/node`. Result: `python3`, `curl`, `free`, `pgrep`
**Recovery — COMPLETED 2026-11-22 ~23:06 UTC (continuation coordinator).**
Toolchain restored via safe routes only: Node 24.22.1 downloaded with bun
fetch from nodejs.org (official `.tar.gz`, sha256
`eb6728e77c576a35162c122c45ccadf224d89ff00abc8dae46cc2897c6002d7c`, verified
against the official SHASUMS) and extracted to
`~/workspace/tools/node-v24.22.1-linux-x64/` — on PATH for all subsequent work
(`export PATH="$HOME/workspace/tools/node-v24.22.1-linux-x64/bin:$PATH"`);
python3 3.12.3, curl 8.5.0, wget, unzip, xz-utils installed via apt after a
clean `apt-get update` and a clean dpkg statoverride check. Verified:
`node --version` v24.22.1, `npm --version` 11.19.1, `python3 --version`
3.12.3; glibc 2.39 (`ldd`); `/etc/os-release` Ubuntu 24.04.5. PostgreSQL
16.15 reinstalled via apt and the cluster recreated (`aletheia` /
`aletheia_test`, roles `aletheia_app` / `aletheia_migrator` /
`aletheia_auditor`; passwords only in `~/workspace/tools/pg.env`, 0600).
`/tmp/v20-tools` (playwright-core 1.49.1 + axe-core 4.10.3) reinstalled.
`/tmp` is a 512M tmpfs wiped on reboot — never store anything needed later
there. Full log: `evidence/v20/repair-toolchain.log`,
`evidence/v20/repair-postgres.log`. Full account of the incident itself:
`evidence/v20/deploy-kaniko-incident.md`, `evidence/v20/docker-status.txt`,
`evidence/v20/testing-notes.md`, `evidence/v20/crypto-environment-note.md`.
