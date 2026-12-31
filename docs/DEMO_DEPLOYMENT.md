# Public demo deployment — Aletheia ProofOS Commons v22

**Status: DEVELOPMENT BUILD, NOT PRODUCTION-READY (NO-GO).** This guide
deploys a **disposable, synthetic-data-only public demo**. It does not
change the v22 verdict in `docs/VERIFICATION.md`: do not put real client
data in this deployment, ever. The demo accounts' passwords are printed
by `seed-demo` and are meant to be shared with demo visitors — treat
them as public credentials, rotate them by resetting the demo (see §5),
and never reuse them anywhere else.

## 0. What was actually verified (2026-11-28, in the validation VM)

All of the following ran in the scoped build directory
(`aletheia-proofos-commons-v22/`); nothing was pushed to GitHub from
this work. Exact commands and outputs are recorded in the verification
report that accompanies this guide; the summary is:

| Step | Result |
|---|---|
| `npm ci --no-audit --no-fund` (Node v22.23.5, from `/tmp`; no `node` binary existed in `PATH` before that) | exit 0, 97 packages in 4 s. The stock `npm` shim alone fails with `/usr/bin/env: 'node': No such file or directory` (exit 127) — a Node 22.13+ install is a real prerequisite. |
| `npm run build` | exit 0 (strict type-check + React bundle + offline verifiers). |
| PostgreSQL 16, fresh scratch DBs, `migrations/pg/roles.sql` two passes + `migratePostgres` | exit 0, 11 migrations applied (`001`–`004`, `006`–`011`). One gotcha, see §3. |
| `aletheia init --admin-email …` (host route, dev mode) | exit 0; signing key `ed25519:…` created. |
| `aletheia seed-demo` (host route) | exit 0; 4 demo users + 3 synthetic matters created. |
| `aletheia serve` (host route, Node, port 8080) | `GET /api/health` → 200 `{"status":"ok","version":"17.0.0","database":"ok","signing":"ok","policy":"ok"}`; `GET /` → 200 (537-byte SPA shell); `GET /assets/app.js` → 200, 452,027 bytes. |
| Login as `caseworker@demo.invalid` + `GET /api/matters` (host route) | Login 200 with `csrfToken`; matters 200, listing the 3 seeded matters with `isSynthetic: true`. |
| Podman image route (`localhost/aletheia-proofos-commons:22.0.0`, image ID `9eda739d80b8`, 246 MB — built 2026-11-27, reused from the existing store) in `NODE_ENV=production` with a host-side SoftHSM2 key service | `init` exit 0, `seed-demo` exit 0 (same 4 users + 3 matters, new references), `serve` exit 0; health 200 with the same `ok` body; `/` 200; `/assets/app.js` 200, 452,027 bytes. One non-fatal warning: conmon `Failed to add conmon to cgroupfs sandbox cgroup … invalid argument`. |
| `docker compose up` | **NOT RUN anywhere, ever.** `docker compose` is not installed in the validation VM (`docker: unknown command: docker compose`, exit 1) and no Docker daemon is running (`dial unix /var/run/docker.sock: connect: no such file or directory`). Docker itself is kernel-blocked here (iptables NAT denied / no NET_ADMIN; overlay mount invalid argument) — see `START_HERE.md`. The compose procedure in §3 is therefore **reviewed, not tested**. Run it on a normal Docker host before relying on it. Round-5 change: the bind-host flaw that would have broken it is fixed at the source (`deploy/demo-key-service.mjs` binds `0.0.0.0`; verified below) — but the container-network leg itself (app container → `host.docker.internal` → key service) is still unproven until that first compose run. |
| Podman login + matters check | **Not completed.** The podman-served app answered health/`/`/`app.js` (above), but a VM reset wiped the scratch databases, key service, and `/tmp` logs before the login call ran. The login + matters path is proven only on the host route, against the same code and the same `seed-demo` data. Re-run the §4 smoke checks after the first compose/hosting deployment. |
| Round-5 demo launcher verification (2026-11-28, in the validation VM) | `deploy/demo-key-service.mjs` against a scratch SoftHSM token dir: first run provisions the token and prints `KEY_SERVICE_URL=http://host.docker.internal:<port>` + token + key id; restart (PIN only, no SO PIN) reuses the same token, same key id (`ed25519:94d8cf…`), same bearer token (`auth-token` file mode 0600). Health 200 via `127.0.0.1` **and** via `127.0.0.2` (the loopback stand-in for the bridge gateway IP — the `127.0.0.1` default refuses it, `0.0.0.0` accepts it; same check as the key-service unit test). `/keys` without a token → 401, wrong token → 401, right token → 200; `/export` → 403. `KeyServiceSigner` sign + verify through the launcher → verified. `tests/unit/key-service.test.ts` 6/6 pass (including the bind-host regression test). Full host-route demo against the launcher (production mode, Postgres 16.15 scratch DB, `init` / `seed-demo` / `serve`): health 200 `{"status":"ok","version":"17.0.0","database":"ok","signing":"ok","policy":"ok"}`, login 200 as `caseworker@demo.invalid`, `/api/matters` 200 listing the 3 seeded `SYNTHETIC:` matters with `isSynthetic: true`. One discrepancy to check on the deployment host: the freshly built `dist/web/assets/app.js` is 979,815 bytes, not the 452,027 bytes recorded from the 2026-11-27 image build — §4's size expectation needs re-checking, not a code change. |
| Local host-route re-verification (2026-11-29, validation environment) | Full demo re-run on the current tree (head `b3be831b`): `npm run build` exit 0 (Node v24.22.1); PostgreSQL 16 fresh database, roles two passes, `db:migrate` → **11 migrations applied**; `init` exit 0 (signing key `ed25519:cde04b26…` created); `seed-demo` exit 0 (4 demo users + 3 synthetic matters `M-2026-072562`, `M-2026-428010`, `M-2026-879465`); `serve` on `127.0.0.1:8080`: health 200 with the same `ok` body, **login 200** as `caseworker@demo.invalid`, `/api/matters` 200 listing the 3 seeded matters with `isSynthetic: true` — the login + matters check lost to the 2026-11-28 reset (§8 gap 2) is now re-verified on the host route. `/assets/app.js` → 200, **455,606 bytes** on this build: a third distinct size, confirming the §4 warning that the bundle size is build-dependent and must be re-measured per build. Full record: `evidence/v22/automated-checks-2026-11-29.md`. `docker compose up` remains **NOT RUN** (see §8 gap 1 and the new gap 7). |

## 1. What the demo is

- **App:** Node 22 server + React SPA (`web/`), PostgreSQL 16 as the
  system of record, 83 API routes (see `docs/API.md`).
- **Demo entry point:** `http://<host>:8080/#/demo` — public, no
  sign-in required. It is the licensing-decision walkthrough and states
  in plain text that every person, policy, and piece of evidence is
  fictional and synthetic.
- **Demo accounts** (created by `seed-demo`, passwords printed once by
  that command or set via `ALETHEIA_DEMO_PASSWORD`): one canonical
  account per role — `administrator@demo.invalid`,
  `caseworker@demo.invalid`, `reviewer@demo.invalid`,
  `auditor@demo.invalid` — plus the `reviewer1@demo.invalid` /
  `reviewer2@demo.invalid` pair the guided journey's two-reviewer
  flows require.
- **Seeded matters** (references vary per run, format `M-2026-######`):
  `SYNTHETIC: Notice to quit — habitability dispute` (Jordan Example,
  housing), `SYNTHETIC: SNAP benefits reduction` (Taylor Sample,
  public benefits), `SYNTHETIC: Professional licensing — accommodation
  decision` (Alexandra Fictional, licensing). All carry
  `isSynthetic: true` and `SYNTHETIC DEMONSTRATION RECORD` descriptions.
- **Synthetic-data labeling** (verified in source and in the built
  bundle `dist/web/assets/app.js`):
  - `#/demo`: "Every person, policy and piece of evidence in this
    demonstration is fictional and synthetic. Nothing here is a real
    applicant, a real licensing decision or a real document." (EN + ES)
  - Matters list and matter detail: a `Synthetic data` badge on every
    synthetic matter (`common.synthetic`, tooltip "Synthetic
    demonstration record. Not a real client.").
  - Matter detail export manifest: `manifestSynthetic` vs
    `manifestReal` — synthetic matters are labelled synthetic in
    evidence exports too.
  - New-matter form: a "Mark as synthetic demonstration data"
    checkbox, so anything a visitor creates can be flagged synthetic.
  - Every seeded title starts `SYNTHETIC:` and every seeded
    description starts `SYNTHETIC DEMONSTRATION RECORD.`
- **No real client data in the demo path — verified, not assumed.**
  The only names the demo can ever contain are the seeded fictional
  ones (Jordan Example, Taylor Sample, Alexandra Fictional), the
  `.invalid` demo emails, and `555-xxxx` fictional phones. The
  migrations seed only a retention-policy row and a tenant row — no
  client data. The other fixture that mentions "Jordan Example"
  (`src/server/proofspine/pg-gate-fixture.ts`) is test-only and is
  itself labelled synthetic. The repo ships no client dataset.

## 1a. The Replit deployment's processes, including the science service

The hosted demo (Replit Reserved VM, entry point
`deploy/replit-run.sh`) runs three sibling processes inside the single
deployment, of which only the app is reachable from outside:

1. the SoftHSM **key service** (`deploy/demo-key-service.mjs`) —
   localhost, bearer-token authenticated;
2. the **Advisor Science Service** (`deploy/demo-science-service.sh`,
   Python/FastAPI) — bound to `127.0.0.1:8091`, bearer-token
   authenticated on every `/v1/` route (`ADVISOR_SCIENCE_TOKEN`,
   generated once into the science work dir at mode 0600, the key
   service's posture), `/health` open for readiness probes. The run
   script waits for it (generously, because a cold first boot installs
   the Python stack into an isolated environment — a venv, with a
   `pip --target` fallback for Pythons without a working venv module —
   via `deploy/prepare-science-service.sh`) and sources the printed
   `ADVISOR_SCIENCE_URL` / `ADVISOR_SCIENCE_TOKEN` into the app's
   environment. If it never becomes healthy the demo still boots
   without it: the advisor's science tools then answer their typed
   not-configured / unreachable results rather than invented numbers,
   and the science logs are dumped into the deployment log;
3. the **app** itself (`npm run start`), after Postgres migrations.

The compose overlay (§2 onward) wires the same service as a container
(`deploy/docker-compose.demo.yml`); there the token is unset and the
service runs unauthenticated, as it does in local development and CI.

## 2. Compose as-is vs the minimal changes needed

`docker-compose.yml` as shipped is **not sufficient for a demo as-is**.
Two gaps, both found by reading the file and confirmed against the
verified Podman run:

1. **The key service is unreachable from the app container.**
   The `aletheia` service runs on the default bridge network, but the
   key service is host-side. Inside the container, `127.0.0.1:<port>`
   is the container's own loopback, not the host — so the default
   `KEY_SERVICE_URL=http://127.0.0.1:0` can never reach a host key
   service, and the app refuses to start in production without one.
   The overlay's `extra_hosts: ["host.docker.internal:host-gateway"]`
   gives the container a name for the host, but **the name alone was
   never enough — this was the round-5 root cause.** A socket bound to
   `127.0.0.1` refuses connections addressed to any other local
   address, and `host.docker.internal` resolves to the bridge gateway
   IP on Linux Docker: the app container's fetch to a
   `127.0.0.1`-bound host service is refused (`ECONNREFUSED`), and
   `init` fails with `EVENT_SIGNING_UNAVAILABLE` — the same failure
   as CI runs #19/#20, which ran with the `extra_hosts` override and
   still failed. **Fix (in `deploy/demo-key-service.mjs`):** start the
   host key service with the `0.0.0.0` bind (`startKeyService` takes
   an optional `host`; the library default stays `127.0.0.1` for
   host-side production use, and the bearer token is still required
   for every non-health endpoint). The launcher prints
   `KEY_SERVICE_URL=http://host.docker.internal:<port>` for `.env`.
   Alternative: run the app container with `network_mode: host`
   (then `127.0.0.1` works, but you lose the bridge port mapping and
   `depends_on` health gating behaves differently). The commented-out
   `keyservice` container in the compose file is **not** a fix: its
   image is not built in this repo and it was never verified.
2. **Demo seeding is off by default (correctly).** `seed-demo`
   refuses to run when `NODE_ENV=production` unless
   `ALETHEIA_ALLOW_DEMO_SEED=1`. The demo overlay sets it to `1` and
   requires `ALETHEIA_DEMO_PASSWORD` (fail-closed `${…:?…}`), so all
   four demo accounts share one operator-chosen password instead of
   four random printed ones.

Everything else in the compose file is used as shipped: `postgres`
(16-alpine) is in the default stack (v22 change — it was profile-gated
in v21), `keycloak` and `mailpit` stay opt-in profiles (the demo does
not need them; local auth is used), `ALETHEIA_PG_AUTO_MIGRATE=0`
(the operator migrates as the migrator role first), and the
fail-closed secrets (`ALETHEIA_PG_APP_PASSWORD`,
`KEY_SERVICE_TOKEN`, `KEY_SERVICE_KEY_ID` have no defaults — compose
errors if they are unset). `POSTGRES_PASSWORD` and
`KC_BOOTSTRAP_ADMIN_PASSWORD` still have dev-only `change-me`
defaults in the base file; the demo env template overrides them —
set real values even for a demo.

**Do not** enable the Keycloak or Mailpit profiles for the public demo
unless you need them: they widen the surface (Keycloak admin console
on 8081, Mailpit inbox on 8025) for no demo benefit.

## 3. First run (normal Docker host — procedure reviewed, NOT yet run)

Prerequisites on the host: Docker Engine + Compose v2, Node.js
≥ 22.13 (only for the migration/key-service steps if run on the host),
PostgreSQL 16 client (`psql`) or the compose `postgres` service,
SoftHSM2 + `pkcs11-tool` for the key service (or an HSM).

```sh
# 0. Clone the v22 tree at the published tag/commit and enter it.
# 1. Environment — copy the demo template and fill in every MUST-SET value:
cp deploy/demo.env.example .env        # never commit .env
#    Set: ALETHEIA_PG_APP_PASSWORD, POSTGRES_PASSWORD,
#    KEY_SERVICE_URL (http://host.docker.internal:<port>),
#    KEY_SERVICE_TOKEN, KEY_SERVICE_KEY_ID, ALETHEIA_DEMO_PASSWORD.
#    Generate each with e.g. `openssl rand -base64 24`. No value in the
#    template is a real secret; every secret is marked MUST-SET.

# 2. Validate the merged compose config (needs the .env from step 1):
docker compose -f docker-compose.yml -f deploy/docker-compose.demo.yml config --quiet

# 3. Start Postgres only, create roles, migrate, re-apply grants:
docker compose -f docker-compose.yml -f deploy/docker-compose.demo.yml up -d postgres
#    Wait for it healthy: docker compose ps (postgres (healthy)).
#    Roles as superuser (two passes; passwords from your secret store):
psql "postgres://postgres@127.0.0.1:5432/aletheia" -v ON_ERROR_STOP=1 \
  -v app_password="$ALETHEIA_PG_APP_PASSWORD" \
  -v migrator_password="$ALETHEIA_PG_MIGRATOR_PASSWORD" \
  -f migrations/pg/roles.sql
ALETHEIA_POSTGRES_MIGRATOR_URL="postgres://aletheia_migrator:$ALETHEIA_PG_MIGRATOR_PASSWORD@127.0.0.1:5432/aletheia" \
  npm run db:migrate
psql "postgres://postgres@127.0.0.1:5432/aletheia" -v ON_ERROR_STOP=1 \
  -v app_password="$ALETHEIA_PG_APP_PASSWORD" \
  -v migrator_password="$ALETHEIA_PG_MIGRATOR_PASSWORD" \
  -f migrations/pg/roles.sql
```

> Gotcha found during verification: the v21 deployment-test helper
> `evidence/v21/deploy-db-setup.mjs` does `DROP SCHEMA public CASCADE;
> CREATE SCHEMA public;`, which fails as the migrator unless the
> migrator owns the database (`must be owner of schema public`, then
> `permission denied for database`). The **documented deployment
> path above (`npm run db:migrate`) does not drop the schema** — it
> only applies migrations — so it does not hit this. Do not use the
> test helper for a deployment; if you do, the database must first be
> `ALTER DATABASE … OWNER TO aletheia_migrator`.

```sh
# 4. Start the key service on the host BEFORE the app, with the demo
#    launcher (persistent SoftHSM token; the per-run launcher
#    evidence/v21/deploy-key-service.mjs is for tests only — it wipes
#    its token dir on every start). The launcher provisions the token
#    once and reuses it on later starts, binds 0.0.0.0 so the app
#    container can reach it as host.docker.internal (see §2, gap 1),
#    and prints the three KEY_SERVICE_* lines to copy into .env:
KEY_SERVICE_PIN=<pin> KEY_SERVICE_SO_PIN=<so-pin> \
  node deploy/demo-key-service.mjs /var/lib/aletheia-demo-keyservice
#    (KEY_SERVICE_SO_PIN is only needed on the first run, to provision
#    the token. The work dir holds private key material and the bearer
#    token — keep it outside the repo and never commit it. Note the
#    URL, bearer token, and key id the launcher prints; they go in
#    .env as KEY_SERVICE_URL / KEY_SERVICE_TOKEN / KEY_SERVICE_KEY_ID.)

# 5. Initialise (creates the signing key + admin account) and seed the demo:
docker compose -f docker-compose.yml -f deploy/docker-compose.demo.yml run --rm aletheia init --admin-email you@your-org.example
docker compose -f docker-compose.yml -f deploy/docker-compose.demo.yml run --rm aletheia seed-demo
#    init prints the admin password once (unless ALETHEIA_ADMIN_PASSWORD
#    was set). seed-demo prints the four demo accounts; with
#    ALETHEIA_DEMO_PASSWORD set they all share that password.

# 6. Publish trusted keys, then start the stack:
docker compose -f docker-compose.yml -f deploy/docker-compose.demo.yml run --rm aletheia keys export-trusted > trusted-keys.json
docker compose -f docker-compose.yml -f deploy/docker-compose.demo.yml up -d --build
```

### 3a. Key-service key history — the token dir must survive, and what to do when it didn't

The key service rebuilds its key list from the SoftHSM token at every
start. Everything the previous key signed — the system chain above all —
stays in the database, and the gate authenticates that whole chain on
every evaluation: lose the token and every gate evaluation fails with
`MATTER_EVENT_BAD_SIGNATURE`, and every exported package fails
verification with `UNTRUSTED_OR_UNKNOWN_KEY`, even though the hash
chains are intact. Two defences, one procedural and one in the code:

- **Keep the launcher's work dir outside anything a redeploy can
  replace.** It holds the token; §3 step 4 already says keep it outside
  the repo. On a workspace-synced host (the hosted deployment, where the
  work dir is `./.aletheia-keyservice` inside the workspace) that means
  the directory must sit in the deployment's persistent storage and must
  not be overwritten by a workspace merge — the 2026-12-17 demo sync
  replaced it, provisioned a fresh key, and orphaned the previous key's
  events (defects N1/N2, found 2026-12-24).
- **The app persists public key history itself.** At Postgres-gate
  attach, the live event keys' public metadata is merged into
  `<ALETHEIA_KEY_DIR>/event-key-history.json` (public keys only; merges
  only ever restrict a recorded status, so a recorded revocation cannot
  be overwritten back to active). Chain verification and every trusted
  publication (`/api/keys/trusted`, the v2 embedded keyset,
  `keys export-trusted`) then trust the union of the live keys and that
  history. Signing is unchanged: only the live key service signs. Keep
  the history file in the same persistent storage as the key directory.
- **Two invariants the merge guarantees** (Defect 2 follow-up,
  2026-12-24). First, *one trust set for every gate path*: chain
  authentication in execution, gate preview, release preflight and
  snapshot rebuild all judge against the same trust set (live keys ∪
  history) — no gate path can fail a chain another path accepts for a
  key-trust reason. Second, *a recorded validity window never moves*:
  the key service restamps the live key's `validFrom` at every start,
  but once a window is recorded in the history file, merges keep the
  earliest recorded `validFrom` and the earliest recorded `validUntil`
  — in the history file, in the gate's trust set, and in every
  published trusted set — so a republish can never invalidate
  signatures the key made earlier that day
  (`SIGNED_OUTSIDE_KEY_VALIDITY`).

**Recovery when a token was already replaced** (the orphaned key's
public key is not derivable from its signatures — it must come from the
old token or from a trusted-keys file published while it was live):

1. Start the key service against the OLD token work dir (the
   `deploy/demo-key-service.mjs` launcher; it reuses an existing token).
2. With `KEY_SERVICE_URL` / `KEY_SERVICE_TOKEN` / `KEY_SERVICE_KEY_ID`
   pointed at that service, run `aletheia keys export-trusted` and take
   the orphaned key's entry from the output.
3. Add that entry to the `keys` array of
   `<ALETHEIA_KEY_DIR>/event-key-history.json` (format
   `aletheia.trusted-keys/v1`; create the file in that format if it does
   not exist yet), then restart the app. The gate and the publications
   now trust the recovered key for verification — never for signing.
4. If the old token and every pre-replacement trusted-keys file are
   gone, the orphaned events cannot be made to verify by any
   configuration. Do not bypass the attestation check; the remaining
   options are operator decisions (for a disposable demo: reseed the
   chains on a fresh database), never a verification change.

**The 2026-12-25 recovery — the operator step for this deployment.**
Both pre-sync keys were located in the workspace's own git history
(the token directories survive in commits `3ab356d` and `5c1c836`) and
exported from scratch key services against those tokens. One earlier
attempt at this correction had written a WRONG public key for the
2026-11-30 key into the deployment's history file by hand
transcription — one character, `…EkZ-Oly…` for the true `…EkZ-0ly…` —
whose SHA-256 (`36e057ab…`) is not the keyId it sits under; that entry
can never self-correct, because nothing incoming carries that keyId
and the merge never replaces public material for a history-only key.
The corrected entry is checked in at
`deploy/demo-recovered-event-keys.json` and pinned by
`tests/unit/recovered-event-keys.test.ts` (the eight 2026-11-30
system-chain attestations verify against it, 8/8; they fail against
the mistranscribed key, 0/8). Apply it as follows:

1. In `<ALETHEIA_KEY_DIR>/event-key-history.json`, find the entry with
   keyId `ed25519:ee052ec7f64a96e7a5422c391c480015` and replace its
   `publicKey` with the value in `deploy/demo-recovered-event-keys.json`.
   Keep `validFrom` at `2026-11-30T10:34:05.725Z` and `status` at
   `retired`; change no other field of that entry.
2. The same file must also carry the artifact's entry for the CURRENT
   live signing key, `ed25519:0f4894345a97350566806cc09b4b6276`, with
   `validFrom` `2026-12-17T07:31:00.000Z` and `status` `active`: add
   the entry from `deploy/demo-recovered-event-keys.json` if it is
   absent, or correct its `validFrom` to that value if a restamp was
   recorded for it. (The 2026-12-25 republish applied step 1 and the
   gate still refused every evaluation: the key service had restamped
   the live key's `validFrom` to that morning —
   `2026-12-25T13:39:34.904Z` — and the key's own earlier signatures
   fell outside the restamped window,
   `SIGNED_OUTSIDE_KEY_VALIDITY`.) The recorded `validFrom` is the
   start of the documented minute — the 2026-12-24 audit read
   `2026-12-17T07:31` from the demo's own `/api/meta` before any
   restamp; the provisioning is documented to the minute, not the
   second, so never present it as a full-precision recorded
   timestamp. The trust merge keeps the earliest recorded
   `validFrom`, so once this entry is in the history file a later
   restamp cannot shadow it. The key service's own live entry — its
   public material above all — stays byte-unchanged; this step
   corrects only what the history file records for that keyId.
3. Restart the app (republish) so gate attach re-reads the file, then
   confirm: `GET /api/keys/trusted` shows the `ee052ec7…` entry whose
   `fingerprint` now equals the SHA-256 of its `publicKey`, the
   `0f489434…` entry with `validFrom` `2026-12-17T07:31:00.000Z`, and
   a fresh evidence export verifies with both standalone verifiers.
4. The second pre-sync key — `ed25519:5ec7f9a93…`, which signed two
   matter events on 2026-12-04 — is not in the checked-in artifact
   yet: its public key verified self-consistent at export time, but
   the string carried into the recovery record is corrupt (42
   characters, 31 bytes decoded; it fails its own fingerprint), and a
   corrected entry must never be typed from a corrupt record. In the
   same workspace session, re-export it from the token directory in
   commit `5c1c836` (steps 1–2 of the recovery procedure above),
   check `fingerprint` == SHA-256 of the raw public key before adding
   it anywhere, and add it — `validFrom` `2026-12-04T04:16:27Z` (the
   commit's timestamp, the earliest documentary evidence of the key;
   it precedes both signatures it must cover), `status` `retired` —
   to the deployment history file and to the checked-in artifact in
   the same change. Until that is done, the two 2026-12-04 events on
   matter M-2026-841701 remain unverifiable; every other chain is
   unaffected, and the gate keeps failing closed on that matter
   rather than exempting it.

**Standing warning — the history file is the corrective of record.**
Every publish can restamp the live key's `validFrom` in the key
service's own record: the service rebuilds its key list at every
start and stamps the live key with that start time, so after any
republish the service's own record may claim the key became valid
that morning. That restamp is expected and, on its own, harmless —
the gate and the publications judge against the trust merge, and the
merge keeps the earliest recorded window. What makes it harmful is
losing the record that corrects it. So: keep
`<keyDir>/event-key-history.json` in persistent storage alongside the
token, re-copy the checked-in artifact
(`deploy/demo-recovered-event-keys.json`) over it after any token or
workspace event — a sync, a token replacement, a workspace restore —
and never let a workspace sync overwrite the history file itself.
If the history file is ever lost, re-apply this section's operator
steps from the checked-in artifact before announcing the demo.

### 4. Smoke checks (run these before announcing the demo)

```sh
curl -fsS http://127.0.0.1:8080/api/health
# expect: {"status":"ok","version":"17.0.0","database":"ok","signing":"ok","policy":"ok"}
curl -fsS http://127.0.0.1:8080/ | head -c 200
# expect: the SPA shell (<!doctype html> … <script type="module" src="/assets/app.js">)
curl -fsS -o /dev/null -w "%{http_code} %{size_download}\n" http://127.0.0.1:8080/assets/app.js
# expect: 200. Size is UNVERIFIED on the deployment host: the 2026-11-27
# image build served 452,027 bytes, but a fresh local build on 2026-11-28
# produced 979,815 bytes — re-check the size on the deployment host
# before treating any figure as current (see §1).
```

Then in a browser (or with `curl` + the session cookie and
`csrfToken` from the login response): open
`http://127.0.0.1:8080/#/demo` (fictional-data notice visible, no
sign-in), sign in as `caseworker@demo.invalid` with
`ALETHEIA_DEMO_PASSWORD`, open `#/matters` (three `SYNTHETIC:` matters
with `Synthetic data` badges), open one matter (badge + synthetic
export-manifest line). The pre-reset Podman run proved the same
checks except the login step — re-run the login step here; it is the
one check lost to the VM reset (see §0).

## 5. Seed + reset procedure (synthetic demo data only)

- **Seed** (first run only): `… compose run --rm aletheia seed-demo`
  (§3 step 5). It creates the four `@demo.invalid` accounts and the
  six synthetic matters. It is safe to re-run: existing users print
  `exists …` and no duplicate matters are created (matters are only
  created when the caseworker account is newly created).
- **Reset** (rotate demo passwords, wipe anything a visitor created,
  restore the pristine demo): there is **no CLI reset command**. Reset
  is a full teardown + redo of §3 steps 3–6:
  ```sh
  docker compose -f docker-compose.yml -f deploy/docker-compose.demo.yml down -v
  # -v deletes the aletheia-data and pg-data volumes: database, keys,
  # deliveries, and demo accounts are all gone. The key-service token
  # dir is separate — wipe/re-provision it too if you want fresh keys.
  # Then repeat §3 steps 3–6 with fresh MUST-SET secrets.
  ```
  Reset whenever the demo passwords have been shared widely, after
  any public event, or if a visitor creates non-synthetic content.
- **Never** run `seed-demo` against a deployment holding real data.
  The production guard refuses it unless `ALETHEIA_ALLOW_DEMO_SEED=1`
  is set — that flag exists only in the demo overlay and the demo env
  template. A non-demo deployment must never set it.

## 6. Putting the demo on the public internet

- Bind the app to `127.0.0.1` and put a TLS-terminating reverse proxy
  in front (`deploy/Caddyfile.example` exists; like the systemd unit,
  it was validated by parse only and **never run** — verify it on the
  target host). Set `ALETHEIA_COOKIE_SECURE=true` (already the compose
  default) and `ALETHEIA_TRUST_PROXY=true` only when the proxy sets
  `X-Forwarded-For`.
- Keep `ALETHEIA_ADVISOR=template`. The `anthropic` advisor would send
  matter facts to Anthropic's API; it was tested only against a local
  stub and must not be enabled for a public demo without institutional
  approval.
- Keep the Keycloak/Mailpit profiles off (§2). The Mailpit inbox
  (8025) and Keycloak console (8081) must never be public.
- The demo has no rate-limiting beyond the app's sign-in throttling
  (`ALETHEIA_LOGIN_MAX_FAILURES=5`, lock 15 min). For a public link,
  add per-address rate limits at the proxy.
- Backups: a demo needs none beyond "reset and re-seed" (§5). Do not
  back up demo data as if it were real.

## 7. Hosting options (researched 2026-11-28; verify on the vendor's pricing page before spending)

Prices below are from secondary sources dated November 2026, not from
a live checkout. **Nothing has been provisioned, no account created,
no money spent.** The user must approve any account creation, spend,
or DNS change.

| Host | Fits Postgres + Node + compose? | Cost (Nov 2026 sources) | What the user must approve |
|---|---|---|---|
| **Hetzner Cloud VPS (CX22)** — recommended for a faithful demo | **Yes, fully.** A normal Linux host: install Docker + Compose, run `docker compose up` exactly as in §3, including the host-side key service. The only option where the compose stack runs as-is. | ~€3.79/mo ex VAT (~€4.50 incl. 19% VAT; some listings $4.49–$4.59/mo) for 2 vCPU / 4 GB RAM / 40 GB SSD / 20 TB traffic. No free tier. | Hetzner account + card; ~€4.50/mo recurring; DNS for a custom domain (optional); server admin (updates, TLS). |
| **Railway** | **Yes, with adaptation.** Node app + one-click managed Postgres from the GitHub repo (Dockerfile supported). No `docker compose` — services are defined in Railway, not from the compose file; the host-side key service must become a Railway service or be replaced by a persistent-token service. | Free: $5 one-time trial credit (30 days, no card), then $1/mo credit in perpetuity (0.5 GB RAM / 1 vCPU per service — likely too small for app + Postgres together). Hobby: $5/mo incl. $5 usage; Pro: $20/mo incl. $20 usage; usage ~$20/vCPU/mo + $10/GB RAM/mo + $0.05/GB egress. Realistic demo: $5–$20/mo. | Railway account (GitHub sign-in); card for anything beyond the $1 free credit; spend approval. **Caution:** Railway disclosed a security incident on 2026-10-21 in which customer environment-variable stores may have been accessed — rotate any secret ever stored there. |
| **Render** | **Yes, with adaptation.** Web service (Docker or Node) + managed Postgres from the repo. No `docker compose` — same adaptation as Railway; key service needs a home (private service or host-side equivalent). | Free: web service $0 (512 MB, sleeps after 15 min idle, ~1 min wake) + Postgres $0 but **expires after 30 days** (deleted after a 14-day grace period). Always-on floor: web $7/mo + Postgres $6/mo = **$13/mo**. Hobby workspace $0 + compute. | Render account; card for paid services; $13/mo approval for always-on; accept the free tier's sleep + 30-day DB expiry if staying free. |
| **Fly.io** | **Yes, with adaptation.** `flyctl` deploy of the Dockerfile + Managed Postgres (or self-run Postgres on a Machine). No compose file. | Free plan: $5/mo usage with a card on file (personal org only, ≤3 machines, one Developer Postgres); $1 credit / 7 days without a card. Machines from $2.19/mo (256 MB) / $3.69/mo (512 MB); Developer Managed Postgres $4/mo (pauses when idle); Basic Managed Postgres $38/mo. Realistic demo: ~$8–$12/mo before the allowance. | Fly.io account + card (required beyond the trial); spend approval; note there is no spending cap by default. |
| **GitHub Pages** | **No — static landing site only, NOT the app.** Pages serves HTML/CSS/client JS from the repo: no Node runtime, no API routes, no Postgres, no sign-in, no server-side env vars. It can host a landing page that *links to* the demo, nothing more. Publishing the SPA bundle there would produce a page that loads but cannot log in, list matters, or do anything — the API calls would have nowhere to go. | $0 for public repos (1 GB site, ~100 GB/mo bandwidth soft limit, 10 builds/hour). | Nothing to approve for the landing page itself (repo already public); a custom domain is optional. **Do not** present a Pages URL as the demo. |

**Recommendation:** Hetzner CX22 if the goal is a faithful demo of the
real stack (compose as-is, key service included) at the lowest
always-on price; Railway Hobby ($5/mo) if the goal is the least
ops work and the key-service adaptation is accepted. Render free is
usable for a short-lived demo only (30-day database expiry). GitHub
Pages is for a landing page, never the app.

## 8. Remaining gaps (do not present the demo as proven until these close)

1. **`docker compose up` has never run anywhere.** The procedure in
   §3 is reviewed, not tested. First green `up` on a normal Docker
   host is the single most important remaining check. Round 5 fixed
   the bind-host flaw that would have broken it (the host key service
   now binds `0.0.0.0` via `deploy/demo-key-service.mjs`, verified
   locally in §0) — but the container-network leg (app container →
   `host.docker.internal` → key service) is still unproven until
   that first compose run.
2. **Podman login + matters re-check** lost to the 2026-11-28 VM
   reset (§0). **Closed on the host route 2026-11-29:** login +
   matters re-verified against the current tree (see the §0
   2026-11-29 row and `evidence/v22/automated-checks-2026-11-29.md`).
   Still re-run the §4 smoke checks, including login, on the first
   real (compose) deployment — the container route itself remains
   unverified (gap 1).
3. **Image freshness:** the verified image (`9eda739d80b8`) was built
   2026-11-27 from the pre-verification tree. The verification run
   rebuilt `dist/` locally (`npm run build`, exit 0) but did not
   rebuild the image. Rebuild the image from the current tree on the
   deployment host (`docker compose up -d --build` does this) and
   re-run §4.
4. **Human gates + CI:** GitHub CI has never gone green (runs #11/#12
   failed 5/3/2; run #14 same split — fix round 3 owns this), and the
   Tier B human gates (pen test, screen-reader audit, crypto review)
   are pending. None of that blocks a synthetic-only demo, but it is
   why the NO-GO status stands.
   **Correction (2026-11-29):** the CI sentence above is superseded.
   Production CI has since gone green — runs #54 and #56 each passed
   11/11 jobs on the full head (fix round 10). The human gates remain
   pending: on 2026-11-29 an agent executed their automatable
   portions against a locally running demo (axe 0 violations on 12
   screens, `npm audit` 0 vulnerabilities, crypto self-review filed;
   `evidence/v22/automated-checks-2026-11-29.md`), which prepares but
   does not close any of B1/B2/B3.
5. **Trivy:** 49 CRITICAL/HIGH findings on the base image (all
   base-image; app dependency graph clean). A public demo should sit
   behind the proxy with no extra ports exposed; the findings
   themselves are a fix-round-3 item, not a demo-deployment item.
6. **No `docker compose config --quiet` validation** has ever run
   (no compose plugin in the validation VM). Run it as §3 step 2 on
   the deployment host; it is the cheapest early catch for a bad
   merge of the base file and the demo overlay.
7. **No hosting account exists (added 2026-11-29).** Gaps 1–3 and 6
   all close on the first real host, but no host has been
   provisioned: no Hetzner (or other) account, API token or saved
   login is on record, and account creation + payment (~€4.50/mo
   for the recommended Hetzner CX22, §7) is the user's step — it
   cannot be done on the user's behalf. Until then there is also
   **no public demo URL**, and no demo link has been added to the
   README or the landing site, because no URL exists to link to.
   The moment a host exists, the remaining work is mechanical:
   §3 steps 1–6 on the host (including the first `docker compose
   up` and the §3 step 2 config validation), the §4 smoke checks,
   TLS via the Caddyfile example (§6), an independent logged-out
   fetch of the public URL, and only then linking the URL from the
   README, the landing site and this guide.
   **Update 2026-11-30 — closed by a different route.** A hosted
   demo now exists: the application is published at
   https://aletheiaproofos.com
   (verified live 2026-11-30: health check ok — database, signing
   and policy all ok — public sign-in with the shared demo account,
   three synthetic matters listed). Hosting uses the non-container
   route, so gaps 1–3 and 6 — the container route on a normal
   host — remain open exactly as stated; this update closes only
   the "no hosting account / no public demo URL" part of this gap.
   The README, landing site, pilot and partners pages now link the
   URL (commit 7f5010cc). Note for future publishes: the
   development database is now the stale copy — the publish
   option to copy it over production must stay off.
