# V18 architecture decisions

The following records document decisions for this development increment. They were recorded during the rebuild work, not before the original v17 build. Do not interpret them as proof that unimplemented integrations exist.

> **v22 status note (2026-11-27).** ADR entries are history: their status
> lines describe the moment they were written and are NOT rewritten when
> later work supersedes them. Two entries below are now stale as current
> descriptions and are annotated in place — read the annotation, not just
> the status line:
> - **ADR 009** ("runtime cutover NOT DONE") is superseded: the
>   matter-event key-service runtime cutover was completed by ADR 020/021
>   in v21 (see the v22 note under ADR 009). Do not cite ADR 009 as the
>   current state; `docs/ASVS_MAPPING.md` V8 cited it that way and was
>   corrected in v22.
> - **ADR 010** ("cutover NOT complete… still SQLite") is superseded in
>   part by ADR 016 and fully by ADR 020 (see the v22 note under ADR 010).
> - **ADR 001** ("PostgreSQL NOT IMPLEMENTED") is likewise superseded by
>   the v21 cutover (ADR 020): PostgreSQL 16 is the system of record and
>   there is no SQLite runtime path. The `SqliteStore` that remains is
>   test-only.
> Anything in this file that still says the gate runs on SQLite describes
> v17/v18, not v21/v22.
>
> Correction and supersession notices are recorded in place (as in the
> notes above and under ADR 009 and ADR 010), so this file stays current
> as a historical record even where an individual status line is stale.

> **Restructure note (2026-11-29).** This file was restructured for
> readability; no decision's substance, decision wording, dates, or
> status was changed. Changes made: (1) one template applied to every
> ADR — Status / Context / Decision / Consequences / Not done — with the
> original text segmented at sentence, paragraph, or bullet boundaries
> only; where a section's content was never recorded separately, the
> section says "Not recorded at the time." (2) Status lines marked
> "[supplied by the 2026-11-29 restructure]" were added where the
> original entry had none; each restates only what the entry itself
> records. (3) ADR 020, which bundled several decisions, was split into
> ADR 023–027; ADR 020 remains as a short index so existing citations
> keep resolving, and the three product defects its addendum recorded
> are now in the defect register (`docs/V21_BASELINE_AUDIT.md` §5,
> D32–D34). (4) A glossary was added below. (5) "Alternatives
> considered" paragraphs were added to ADR 004 and ADR 005 from what
> the record itself supports; where deliberation was not recorded, the
> paragraph says so.

## Glossary

Terms the entries below use without introduction, defined as the
codebase and these records actually use them:

- **Slice** — a bounded stream of concurrent work with a defined file
  scope, usually executed in an isolated copy of the tree (named in the
  entries, e.g. `aletheia-testing-v21/`) so sibling work cannot disturb
  it, and landed as one unit. Entries say "this slice" for the work
  that produced them; work outside a slice's files is "not this slice's
  file to change" (ADR 011, ADR 012, ADR 016).
- **Proof Spine** — the authorization-and-evidence core of the system:
  the release gate, the authorization state machine, the signed hash
  chains, and the five signed records (`docs/ARCHITECTURE.md`, "The
  five Proof Spine records").
- **Gate** — the release gate: the deterministic decision function
  (`decide()` in `core/gate-decision.js`) that evaluates a snapshot of
  a protected action against the active policy and returns PERMIT or
  DENY with reasons. Every evaluation is persisted as a signed
  ReleaseGateEvaluation record.
- **appendEventStore** — the async, Store-based event-append function
  (`src/server/db/store.ts`): the mirror of the sync `appendEvent` —
  same hash-chain math, same detached Ed25519 attestation — executed
  inside a store transaction (ADR 010).
- **Coordinator** — whoever integrates a set of slices: re-runs the
  full suite, converts tests that cross slice boundaries, and lands
  fixes in files no single slice owns (ADR 017, ADR 019, ADR 020).
- **PG mode** — a test configuration in which the harness boots on
  PostgreSQL (`startTestEnv({ postgresUrl })`) instead of the test-only
  SQLite store. Execution tests require it because the gate is PG-only
  (ADR 020, split into ADR 023–027).

## ADR 001: PostgreSQL as the target system of record

### Status
accepted for target architecture; NOT IMPLEMENTED.

### Context
The v17 SQLite transaction gives a single-host serial write critical section.

### Decision
The production target is PostgreSQL 16+ with a separate migration role, SERIALIZABLE evaluation/commit and retry, and limited application grants. This avoids claiming SQLite is multi-host safe. Relevant requirements: V18-OPS-001, V18-DEPLOY-001.

### Consequences
Keep v17 SQLite only for local testing and synthetic pilot work until tests on actual PostgreSQL are possible.

### Not done
PostgreSQL as the system of record: NOT IMPLEMENTED at the time of this entry (superseded by the v21 cutover — ADR 020, split into ADR 023–027; see the v22 status note above).

## ADR 002: OIDC and separated identity administrators

### Status
accepted for target architecture; NOT IMPLEMENTED.

### Context
The existing local password system is NOT sufficient.

### Decision
Use a real external OIDC provider with server-validated MFA and step-up authentication. Separate identity-provider administration from Aletheia application administration. No local administrator reset endpoint may survive production cutover. A two-person change protocol is required for roles and credentials in the identity provider as well as the application. Relevant requirement: V18-ID-001.

### Consequences
Not recorded at the time.

### Not done
NOT IMPLEMENTED at the time of this entry.

## ADR 003: Detached matter-event signatures

### Status
IMPLEMENTED as an interim defense, NOT a complete evidence format v2.

### Context
Not recorded separately at the time.

### Decision
Sign each matter-event's scope, sequence, event ID and hash while still inside the transaction that appends the event. Store the detached attestation in `event_attestations` and require all matter events to verify before either gate evaluation. The signing key remains outside the database but in an application-host file-based key store. Use an independent key lifecycle from the release-record signing key, so revoking the latter does not invalidate matter-event provenance. Relevant requirement: V18-AUTH-001.

### Consequences
Prevent false retroactive claims by deliberately leaving old v17 events unsigned; they must not be trusted for new v18 releases.

### Not done
The full target is an external KMS/HSM plus a Merkle transparency log and third-party-verifiable evidence v2. Not implemented at the time of this entry (see Status).

## ADR 004: RFC 9162-style transparency and evidence format v2

### Status
accepted target; NOT IMPLEMENTED.

### Context
Not recorded separately at the time.

### Decision
Use signed and externally anchored tree heads, inclusion proofs, and consistency proofs, checked independently in JavaScript and Python. Treat a format v2 as a new protocol, not an expansion of v1 members. Preserve both v1 verifiers. No unpublished hashes-only salt scheme or hand-written pseudo-Merkle claims are permitted. Relevant requirement: V18-EVID-002.

### Consequences
Not recorded at the time.

### Not done
NOT IMPLEMENTED at the time of this entry.

### Alternatives considered
Two alternatives are rejected in this entry's own text, and they are
the only ones the record supports: expanding the v1 format in place
(rejected — v2 is a new protocol, and both v1 verifiers are
preserved), and ad-hoc constructions — an unpublished hashes-only salt
scheme or a hand-written pseudo-Merkle (both expressly not permitted).
Any wider deliberation (for example, a comparison against other
transparency-log designs) was not recorded at the time.

## ADR 005: Key service and RFC 3161 authority

### Status
accepted target; NOT IMPLEMENTED.

### Context
Not recorded separately at the time.

### Decision
Use a PKCS#11 interface verified with a real SoftHSM2, a cloud KMS implementation, and an RFC 3161 timestamp authority verified with a local real TSA service. Sign and verify release records outside the database without exporting private keys into the application. Until implemented, do not describe the file-based Ed25519 signer as an HSM. Relevant requirements: V18-EVID-003 and V18-EVID-004.

### Consequences
Not recorded at the time.

### Not done
NOT IMPLEMENTED at the time of this entry.

### Alternatives considered
The record supports only a narrow statement. The interim file-based
Ed25519 signer (ADR 003) was never accepted as a substitute for this
target: this entry forbids describing it as an HSM, and ADR 003
records the external KMS/HSM as "the full target". What was actually
built in v21 is the PKCS#11 key service verified against SoftHSM2 and
a local real RFC 3161 TSA (ADR 008, ADR 009); a cloud KMS adapter was
NOT BUILT (ADR 009; `docs/V21_FINAL_REPORT.md` records "cloud KMS NOT
BUILT"), although a `CloudKmsSigner` contract exists in the code. A
recorded head-to-head deliberation of file-based keys versus KMS does
not exist — the deliberation was not recorded at the time.

## ADR 006: Legacy migration must fail closed

### Status
IMPLEMENTED as a deny-on-unsigned-history rule; production migration tool NOT IMPLEMENTED.

### Context
The v17 signed export can be independently verified, but that is not evidence that the current on-disk SQLite rows were never changed. Automatically attaching newly generated signatures to prior events would launder their provenance.

### Decision
Legacy matters therefore cannot be executed in v18 until a separately documented, anchored, human-reviewed migration establishes a valid checkpoint. The v17 package verifiers remain able to validate original signed v17 packages. Relevant requirement: V18-COMPAT-001.

### Consequences
Not recorded separately at the time.

### Not done
Production migration tool NOT IMPLEMENTED at the time of this entry.

## ADR 007: Scope of this iteration

### Status
IMPLEMENTED as staged work.

### Context
Not recorded separately at the time.

### Decision
Prioritize a testable database-only forgery defense, an exhaustive bounded model and independent primitive differential checks over speculative OIDC/KMS integration code. Do not introduce fake integrations or claim unexecuted tests.

### Consequences
Not recorded at the time.

### Not done
A later increment must migrate the runtime to PostgreSQL, the identity to OIDC and the evidence protocol to v2 before production claims can be made.

## ADR 008: Live TSA verification and CRL revocation (v21)

### Status
IMPLEMENTED (local live TSA + CRL; OCSP NOT RUN).

### Context
Not recorded separately at the time.

### Decision
A local RFC 3161 TSA (`openssl ts -reply` over HTTP on 127.0.0.1, fresh TEST ONLY PKI per run) is the "live" authority for v21: it mints real CMS tokens for Merkle tree heads, verified by the JS verifier, the Python verifier, and `openssl ts -verify` (scripts/tsa-live-verify.mjs, 16/16). This is NOT a public production TSA — no freetsa or other production token was fetched. Two findings are recorded as decisions: (1) TimeStampReq now sends certReq=TRUE, because a real TSA honours certReq=FALSE by omitting its certificate chain, which the native verifier rejects (CMS_SIGNER_CERT_NOT_FOUND) — v20's FALSE was a live-verification bug, not a preference. (2) CRL revocation checking is opt-in (TsaClient revocationCheck:"crl"): CRLs are fetched from the chain's distribution points, signature-checked against the issuer, and a revoked chain certificate rejects the token (CMS_CERT_REVOKED); a chain with no CRL DP reports checked:false/NO_CRL_DP rather than a false "not revoked". Relevant requirements: V18-EVID-004, V18-EVID-002 (external anchoring still only the log itself).

### Consequences
Not recorded separately at the time.

### Not done
OCSP is not implemented: responder URLs are extracted and reported with the exact `openssl ocsp` command, but no OCSP request is made.

## ADR 009: Separate key service, async-only; matter-event cutover is follow-up work (v21)

### Status
PARTIALLY IMPLEMENTED — service proven, runtime cutover NOT DONE.
> **v22 correction (2026-11-27): SUPERSEDED.** The runtime cutover this
> entry says is "NOT DONE" was completed later in v21 by ADR 020 (full
> Postgres cutover: `openAppAsync` passes the initialised
> `KeyServiceSigner`, `appendEventStore` wires the async signer) and ADR
> 021 (init signs the `keys.initialized` event via the service). The
> production guard refuses a file matter-event keystore, and the
> deployment test passed 55/55 with the host key service
> (`evidence/v21/docker-deployment-test.log`). The status line above is
> preserved as the record of this slice; it is not the current state.
> The release-signature keystore remains file-based by design (not
> covered by the production guard) — that part is still true.

### Context
Two blockers keep the runtime cutover out of this slice: (1) appendEvent() in src/server/events.ts signs synchronously inside a SQLite transaction (Database.transaction refuses promises), so signing must move before the transaction opens, or transactions must go async; (2) src/server/app.ts openApp still binds a file KeyStore via db.bindMatterEventSigner — both files are outside this slice.

### Decision
The signing key for matter events must live in a separate key service (src/server/crypto/key-service.ts: localhost HTTP, per-instance bearer token, key on a SoftHSM2 token via Pkcs11Signer, never extractable, export refused), so the application process never holds private key material. The client (KeyServiceSigner) is async-only by design: Node has no synchronous HTTP, and a synchronous sign would have to shell out, which the security lint forbids in shipped code outside the PKCS#11 provider (same contract as CloudKmsSigner). Until the events.ts/app.ts refactor lands, the file keystore remains the runtime default and must be labelled DEV FALLBACK wherever it is used. Relevant requirement: V18-EVID-003.

### Consequences
What this slice delivers is the proven service (sign/verify, tamper rejection, export refusal, rotation, signed revocation list — tests/unit/key-service.test.ts 5/5 on a real SoftHSM2 token), the async seam signPayloadAsync (src/server/crypto/signing.ts), the KEY_SERVICE_URL selection (signerFromEnv) and the production guard that refuses a file keystore when NODE_ENV=production (signerFromConfig).

### Not done
No cloud KMS adapter was built. The runtime cutover was NOT DONE at the time of this entry (see the v22 correction above for its later completion).

## ADR 010: Postgres cutover of the domain — async Store adapter, Async variants, fail-closed fallback (v21)

### Status
SUPERSEDED in part — runtime cutover DONE by ADR 016 (routes + startup on Postgres); adapter/Async design unchanged. Sync domain functions still present (tests call them directly); auth/jobs/retention/Proof Spine still SQLite (see ADR 016).
> **v22 correction (2026-11-27): SUPERSEDED IN FULL by ADR 020.**
> Everything this entry says is "still SQLite" was completed by the v21
> full cutover: sync `openApp()` deleted, sync domain/auth/event
> functions deleted, routes call domain only via `*Async`, the gate is
> PG-only, 0 real `app.db` call sites remain in `src/server`, and the
> SQLite fallback and user-mirror bridge are deleted. The 344
> `app.db` call sites counted here are gone. The status line and body
> above are preserved as the record of this slice; they are not the
> current state. The migration-tool and roles/ordering notes in the body
> (two-pass roles.sql, 005 skipped in the pg tree) remain accurate.

### Context
Compromise forced by file scope: src/server/routes.ts is not in this slice and calls all domain functions synchronously, so converting domain functions in place to async would break the build. Sync domain functions are left untouched as the LEGACY SQLite path; each domain file also exports `*Async` variants running on `app.store` (Postgres by default) — 45 new in this slice (43 domain + 2 proofspine/records.ts), 48 Async exports total by grep (3 pre-existing pg helpers in execution.ts/jobs.ts). When the routes slice converts routes to `app.store`, the sync versions can be deleted. `pending-changes.ts` request/decide/apply were NOT converted (they call sync auth modules outside this slice); only read helpers were. Proofspine snapshot.ts, export.ts, replay.ts, ledger.ts, dispatcher.ts, execution.ts (SQLite versions) were NOT converted. Grep count at delivery: 344 `app.db` call sites remain (v20 baseline was 336; siblings added some), 0 converted in place — so the cutover is NOT complete and no domain write defaults to Postgres at runtime yet. The 51 `app.store` uses are the Async variants and tests.

### Decision
One async `Store` interface (src/server/db/store.ts: get/all/run/exec/transaction, runGateTransaction, eventKeys, bindMatterEventSigner) with two implementations: `PostgresStore` (DEFAULT, pg Pool) and `SqliteStore` (DEV/TEST FALLBACK ONLY, wraps the sync Database). Postgres SQL is written with SQLite-style `?` placeholders and translated to `$1..$n` (skipping `?` inside quoted literals/identifiers); booleans stay INTEGER 0/1 as in the PG schema; `INSERT OR IGNORE` becomes `ON CONFLICT DO NOTHING`; `COUNT(*)` int8 is normalized to number for `n`/`count`/`cnt`. Transactions are SERIALIZABLE with retry on 40001/40P01/23505 (runGateTransaction retry budget 15); `Store.transaction` takes `{ lock }` so `SELECT ... FOR UPDATE` statements run first inside the transaction. URL resolution: ALETHEIA_POSTGRES_URL, then DATABASE_URL, then PGDATABASE/PGHOST/PGPORT/PGUSER/PGPASSWORD. Fail closed: no URL and no explicit fallback throws; URL present but Postgres unreachable throws (never silently falls back to SQLite). SQLite fallback only when the ALETHEIA_DB_FALLBACK_SQLITE flag is set (or opts.allowSqliteFallback)eFallback. `appendEventStore` is an async mirror of appendEvent (same hash-chain math, same detached Ed25519 attestation, must run inside a transaction); it lives in store.ts because events.ts is outside this slice.
Role enforcement: migrations/pg/008_v21_app_role_hardening.sql REVOKEs UPDATE, DELETE and GRANTs SELECT, INSERT on the 17 append-only tables (contents, recommendations, action_revisions, policy_versions, policy_activations, approvals, approval_revocations, consents, consent_revocations, redaction_reviews, gate_evaluations, export_receipts, replay_verifications, ledger_records, manifests, events, event_attestations) for aletheia_app. `executions`/`outbox` stay OUT of the revoke list (lifecycle tables the dispatcher must UPDATE). Ordering footgun fixed 2026-11-23: roles.sql's broad GRANT on ALL TABLES re-grants UPDATE/DELETE if re-run after 008, so roles.sql now ends with a conditional (existence-checked) REVOKE block making it order-safe. There is NO `matter_events` table (matter events are `events` rows with scope `matter:<id>` + `event_attestations`) and NO Postgres table for the transparency log (signed JSON file under the data dir). Migration 004 seeds one default retention_policies row in both trees.
Migration tool scripts/migrate-sqlite-to-postgres.mjs: FK-ordered copy (43 tables), one SERIALIZABLE transaction per table that inserts AND verifies inside the same tx (row count + SHA-256 over canonical JSON ordered by PK; events chain contiguity + prev_hash links per scope in the same tx); OVERRIDING SYSTEM VALUE for the 3 GENERATED ALWAYS AS IDENTITY columns; refuses on missing PG table/column, hash mismatch, broken chain, or a target row that is not identical to its source row. Migration-seeded rows identical in both trees are skipped (re-run is idempotent, exit 0). schema_migrations is verified per-tree (each side against its own migration files — the SQLite and PG trees are different files, so cross-tree checksums never match); version 005 (005_v19_evidence.sql, never ported) is reported skipped, not copied. Never writes to SQLite, never drops anything in Postgres. Relevant requirements: V18-OPS-001, V18-ID-006.

### Consequences
Not recorded separately at the time.

### Not done
At the time of this entry the cutover is NOT complete: the unconverted modules and the 344 remaining `app.db` call sites are recorded in the Context text above and stand as written (all completed later — see the v22 correction above).

## ADR 011: v21 testing slice — isolated runs, slice database, append-only-aware test setups

### Status
IMPLEMENTED (testing slice, 2026-11-23).

### Context
Not recorded separately at the time.

### Decision
Testing/coverage/mutation work runs ONLY in the isolated copy `aletheia-testing-v21/` (node_modules symlinked, evidence copied back), never in the live repo tree: a sibling slice's `node scripts/a11y-check-v21.mjs` rebuilt dist/ mid-run and crashed an in-place baseline with 24 MODULE_NOT_FOUND files. Long runs (coverage, mutation) are dist-sensitive and must not share the tree with sibling rebuilds.
Postgres: the shared disposable database `aletheia_test` is contended — a sibling's `pg-gate-invariant.mjs --ops 10000` run held locks and deadlocked this slice's DROP SCHEMA setup (40P01). This slice uses a separate disposable database `aletheia_test_slice` on the same PG16 cluster (created as the postgres superuser; the migrator role has no CREATEDB), with ALETHEIA_TEST_POSTGRES_URL pointed at it via /tmp/v21-pg-env-slice.sh. No production data; synthetic only.
Sibling test files held aside in the copy only (NOT RUN, not edited, not deleted from the live repo): tests/integration/postgres-store.test.ts, tests/unit/key-service.test.ts, tests/unit/pg-store-translate.test.ts, tests/unit/tsa-revocation.test.ts reference APIs that do not exist in the current tree (src/server/db/store.js, *Async domain variants, openAppAsync) — the concurrent Postgres-cutover slice's work in progress. They fail `tsc` (69 errors incl. 25 in postgres-store.test.ts) and block the build, so the copy's suite runs without them; the live repo build is broken the same way until that slice lands. They are held in /tmp/v21-held-sibling-tests/ (ephemeral) and must be restored to the copy when the APIs land.
Append-only discipline shapes the tests: PG migrations install `*_no_change` BEFORE UPDATE OR DELETE triggers (forbid_change) on 17 tables, and SQLite has the same guards plus a trigger that closing a matter requires a MatterLedgerRecord. Tamper setups therefore use INSERTs, never UPDATE/DELETE: broken-hash consents/policies are inserted broken; unhashable policy is published as a new version 2 with a later activation; ghost actions are inserted with foreign_keys toggled OFF for one statement (payload_hash has no contents row). The two branches that need a genuinely dangling reference — snapshot-pg missing policy version (FK policy_activations→policy_versions) and dispatcher-pg recheck missing evaluation (FK executions→gate_evaluations) — are reached by dropping the guard trigger and the FK in the disposable database, deleting, asserting, and restoring row + FK + trigger in `finally`. The CHAIN_TOO_LARGE branch in requireAuthenticatedChainPg is NOT covered: listEventsPg and the COUNT read the same table in the same transaction, so they cannot diverge through the public API. verify-core's verifyEnvelope catch (~dist 392) is defensive-only (ed25519Verify returns false rather than throwing for every malformed input tried) and the §12 replay-verification payload-mismatch branch has no shipped vector carrying a replayVerification — both uncovered by design, recorded here. CMS parseSignerInfo SKID (0x80) sid and the CMS_SIGNER_CERT_NOT_FOUND / CMS_CHAIN_BROKEN / CMS_CA_CONSTRAINT / CMS_TSA_KEY_USAGE / CMS_NO_SIGNER / CMS_MULTIPLE_SIGNERS branches are not covered: no shipped fixture reaches them and hand-building a full CMS SignedData is out of scope.
Clock rule for PG fixtures: seedPgGateFixture stamps rows with the wall clock, so the app clock must be pinned to wall time AFTER seeding — pinning before seeding makes approvals "from the future" (APPROVAL_NOT_YET_VALID, found by the runDueJobsAsync debug). Transparency-log inclusion proofs carry the Merkle leaf hash sha256(0x00 ‖ leaf), not the entry's plain leafHash field.
Coverage is judged under BOTH Node's built-in coverage and c8 (scripts/coverage-server.mjs, dist-only includes dist/core/** + dist/src/**): line >= 90% and branch >= 80% under both tools, and the lower number is reported. Mutation is re-run with the real scripts/mutation-check.mjs (47 curated mutants; the two new unit suites v21-cms-branches and v21-verify-core-branches added to its unit list); the score is killed/applied and a survivor fails the run. Relevant requirements: V18-TEST-001 to V18-TEST-005.

### Consequences
Not recorded separately at the time (results are ADR 012).

### Not done
Not recorded as a separate section at the time; the branches this entry records as NOT covered are stated in the Decision text (fourth paragraph) and stand as written.

## ADR 012: v21 testing slice — results, quirks found, and what stays unmet

### Status
RESULTS RECORDED (v21 testing slice, 2026-11-23); this entry records outcomes and quirks, not a decision. [supplied by the 2026-11-29 restructure]

### Context
Not recorded separately at the time.

### Decision
This entry records results, quirks, and unmet targets; it makes no decision. [supplied by the 2026-11-29 restructure]

### Consequences
- Server/shared coverage PASSES both tools on the fresh tree: Node 95.01% line / 82.95% branch, c8 95.36% line / 81.55% branch (scripts/coverage-server.mjs; full suite 405 tests, 403 pass / 1 fail / 1 skipped). The line jump from the earlier 85.48%/86.38% run is the new Async domain tests covering the Async halves plus the restored sibling suites covering store.js/key-service.js.
- Valid mutation re-run: 47/47 killed (100%), 0 survived, 0 not-applied (scripts/mutation-check.mjs, ~18 min in the isolated copy; baseline 11 unit + 6 integration green, none excluded). dist/ verified restored afterwards.
- Differential 10,000 cases PASS; fuzz 10,000 cases, 0 violations. Load over HTTP on SQLite: phase A p50 44ms / p95 176ms (n=50, 0 errors), phase B p50 19ms / p95 67ms (n=100, 0 errors), phase C 1 permit / 9 deny, p50 71ms / p95 72ms. Load over HTTP on Postgres is NOT RUN: scripts/load-test.mjs has no Postgres mode (ALETHEIA_DATA_DIR only).
- Client coverage measured, target NOT met: web/src 65.1% (3119/4791), overall 43.2% (11079/25643 incl. node_modules). New tests/e2e/v21-client-coverage.e2e.mjs visits Security (76.8%, was 6.7%) and password reset (71.6%, was 11.7%); Matter.tsx stays 21.7%. Reaching 80% needs a dedicated client test harness or a much larger e2e suite — out of scope for this slice.
- Production quirk found, NOT fixed (not this slice's file to change): installDefaultPolicyAsync always creates a NEW policy version (MAX+1) and then re-activates version 1, so it is not idempotent; tests assert relative to the versions present.
- Flake recorded, not edited (sibling slice's file): tests/unit/key-service.test.ts "(c) key rotation + revocation end to end" failed in both coverage runs and once standalone (BAD_SIGNATURE after rotation), then passed on retry and had passed 5/5 earlier. If it fails again, the mutation script's baseline pre-check retries RED suites once.
- canAccessMatterAsync returns true for everyone with the ethical wall OFF (wall-on gates on ACL/admin); assertMatterAccessAsync throws 404, not 403. updateMatterAsync's stale code is STALE_VERSION. PolicyDefinition has no top-level minimumApprovals (the floor is per-action requiredApprovals). recordApprovalAsync seals reviewerName, so SessionUser test doubles must carry displayName. Redaction-review clearing requires acknowledging every finding fingerprint.

### Not done
Recorded in the Consequences text above and standing as written: client coverage target NOT met; load over HTTP on Postgres NOT RUN; the installDefaultPolicyAsync quirk found, NOT fixed.

## ADR 013: Key-service rotation id collision — flaky BAD_SIGNATURE, fixed (v21)

### Status
FIXED (v21) — root cause recorded; fix in product code. [supplied by the 2026-11-29 restructure]

### Context
- Root cause (found 2026-11-23 by the coordinator while re-running the
  suite): the test creates the initial token key with CKA_ID "01", and
  `rotateInternal` generated the first rotated key with id
  `rotationCount.toString(16).padStart(2, "0")` = "01" as well. The CLI
  provider's `sign()` selected the key by `--id` only, so pkcs11-tool
  signed with whichever of the two "01" keys it found first — sometimes
  the old key — while the envelope claimed the new keyId. Verification
  then failed BAD_SIGNATURE. The failure was intermittent (2 of 3 runs
  before the fix) because SoftHSM's object ordering varies.

### Decision
- Fix (two parts, both in product code):
  1. `src/server/crypto/pkcs11-cli-provider.ts` `sign()` now selects by
     `--label <label>` AND `--id <id>`. The label is unique per key, so
     the selection is unambiguous even when ids collide.
  2. `src/server/crypto/key-service.ts` `rotateInternal` now uses a random
     32-bit hex id (`randomBytes(4).toString("hex")`) instead of the
     rotation counter, so a repeat collision is negligible.

### Consequences
- Verification: in an isolated copy
  (an isolated copy `aletheia-keyfix-v21/`, built from the fixed
  sources) the key-service suite passed 5/5 in 10 consecutive runs
  (previously 2 of 3 runs failed test (c) with BAD_SIGNATURE). The
  existing test (c) "key rotation + revocation end to end" is the
  regression test for this bug — no new test file was needed.
- Consequence for ADR 012: the flake it recorded is now fixed, not just
  noted. The final v21 suite run must show this file green.

### Not done
Not recorded at the time.

## ADR 014: v21 production-operations slice — PITR, failover, leases, purge, observability (V18-OPS-002/004/005/006/010)

### Status
DRILLS PASSED (v21 production-operations slice) — with NOT RUN items stated in the text. [supplied by the 2026-11-29 restructure]

### Context
Not recorded separately at the time.

### Decision
This entry records the production-operations slice's drills, designs, and results; its operative content is the drill designs stated inside the results below. [supplied by the 2026-11-29 restructure]

### Consequences
- PITR + automated restore drill PASSED (scripts/restore-drill.mjs, run 13, exit 0): real Postgres 16.15 cluster with WAL archiving on (`wal_level = replica`, `archive_mode = on`, `archive_timeout = 30`, archive in evidence/v21/prodops/wal-archive/). Drill DB migrated (001–008), seeded with a committed SERIALIZABLE gate decision, pre-backup evidence package exported and verified with BOTH verifiers (JS + Python, 0 errors); `pg_basebackup` + WAL archive; database DESTROYED; staging cluster on port 5433 restored to a recovery target and verified — same row counts on all 10 tables, gate decision intact, both hash chains valid with attestations. Evidence: evidence/v21/prodops/restore-drill/restore-drill-report.json. Gotchas recorded in docs/runbooks/restore.md (Debian config files absent from base backups, recovery-target format `YYYY-MM-DD HH:MM:SS+00`, target must follow the base backup and a commit must exist after it, staging max_connections >= primary's, umask 007 / chown blocked).
- Failover drill PASSED (scripts/failover-drill.mjs, run 3, exit 0): separate primary 5434 + streaming replica 5435 (main 5432 untouched); replica caught up to primary LSN 0/3001378 including a gate decision committed after replication was up; primary killed with `pg_ctl stop -m immediate`; replica promoted; both gate decisions present with identical envelope hashes; outbox exactly 1 row, still pending / 0 attempts (no duplicate send); writes accepted; chains valid; post-failover SKIP LOCKED lease claimed by exactly one worker. Evidence: evidence/v21/prodops/failover-drill/failover-drill-report.json.
- Two-instance SKIP LOCKED lease drill PASSED (scripts/ops-lease-drill.mjs + scripts/ops-lease-worker.mjs, run 1, exit 0): two separate worker processes sharing one Postgres DB raced 20 pending outbox rows twice (limit 3 + jitter; limit 1, no delay). Both rounds: 20 unique claims, 0 double-claims, every claim attempts == 1, final state all claimed once. Design: `claimDeliveryLeasesPg` (jobs.ts) is one atomic UPDATE ... FOR UPDATE SKIP LOCKED at READ COMMITTED — contention-free and disjoint, unlike `claimNextPg` (dispatcher-pg.ts), which SELECTs then UPDATEs in a SERIALIZABLE transaction and can abort 40001 under contention. Gate logic untouched. LIMIT: end-to-end HTTP delivery on Postgres is NOT RUN — routes still write SQLite in v21 (partial cutover, see evidence/v21/pg-cutover.log); the lease layer only is proven.
- Retention / legal-hold / crypto-shredding drill PASSED (scripts/ops-retention-drill.mjs, run 10, exit 0): SQLite part — real HTTP flow, hold placed (purge refused LEGAL_HOLD_ACTIVE 409), hold released, purge deleted 1 content row + 1 envelope row (wrapped DEK gone), payload_hash kept, 4 append-only triggers restored, purge event recorded, chain 12/12 valid, pre-purge package verifies with both verifiers; Postgres part — hold refusal 409, app-role purge refused 42501 with zero side effects, migrator purge deleted 2 envelopes + 1 content row, chains valid. Purge design: plaintext + envelope rows deleted inside one transaction that drops the no-change triggers, deletes, verifies, recreates them verbatim, and records a `matter.content_purged` system event; any failure rolls everything back. The purge MUST run as the migrator role (migration 008 revokes DELETE/DDL for `aletheia_app` — the app must never be able to destroy content). Closed matters are read-only via trigger in both trees (a Postgres close additionally needs a ledger record), so the drill advances the test clock rather than backdating `updated_at`. SQLite keeps the `actions.payload_hash -> contents` FK, so `PRAGMA foreign_key_check` reports 1 dangling hash after a SQLite purge — expected and documented. Real bug found and fixed in this slice: the PG trigger-count verification double-counted (information_schema.triggers returns 2 rows per trigger, UPDATE+DELETE); now `SELECT DISTINCT`. Known design tension, NOT fixed here: a full evidence package exported AFTER a purge fails exactly one verifier check (the `contents` completeness rule — the body is gone by design) in both verifiers; the pre-purge package still verifies. The verifiers have no "purged" state yet — that is follow-up work outside this slice's files.
- Observability check PASSED (scripts/ops-observability-check.mjs, run 2, exit 0): health 200 with all fields (version reported 17.0.0 — pre-existing VERSION constant, not this slice); metrics 200 as auditor, counters +7 after real traffic including a recorded 404; 403 as caseworker; all 5 ALERT_RULES match deploy/alerts.yml (ids, severities, exprs); baseline firing `AletheiaRestarted`; forced failure (app DB closed) → health 503 degraded with database=unavailable and `AletheiaHttp5xx` firing (2 5xx); labelled synthetic evaluation fires `AletheiaNoTraffic`, `AletheiaHttpLatencyHigh`, `AletheiaHttpErrorRate` (0.02); metrics-disabled env → 503 METRICS_DISABLED. `for:` semantics differ: `evaluateAlerts()` reports a condition holding now; Prometheus delays firing by `for:`. Alertmanager pipeline is NOT RUN — no pipeline was exercised, and deploy/alerts.yml itself records paging as unproven until it fires once in staging.
- Targeted existing tests after the retention.ts/metrics.ts edits: tests/integration/retention.test.ts + tests/integration/metrics.test.ts, 8 pass / 0 fail.
- Environment note: during this slice a sibling slice (PG wiring) was editing src/server/routes.ts concurrently; one rebuild failed transiently and a partial tsc emit broke dist/routes.js (create matter 500). No file of this slice was involved; the build was re-run after routes.ts had been stable >2 min and exited 0, and all drills ran against that green build. The final build re-check is in evidence/v21/prodops.log (STEP 11).
- Runbooks added: docs/runbooks/restore.md, failover.md, retention-purge.md, observability.md, leases.md.

### Not done
Recorded inside the Consequences text above and standing as written: end-to-end HTTP delivery on Postgres NOT RUN; the verifiers have no "purged" state yet (follow-up work); Alertmanager pipeline NOT RUN.

## ADR 015: KeyServiceSigner.initialize must derive-and-compare the keyId (v21, crypto review observation D)

### Status
FIXED (v21, crypto review observation D). [supplied by the 2026-11-29 restructure]

### Context
- Finding (adversarial crypto review, LOW): `KeyServiceSigner.initialize`
  trusted the key service's returned `keyId` on its own. Probed with a
  fake HTTP server returning a mismatched pair: initialize() returned
  `true` and adopted claimed id `ed25519:0000…` while the returned
  public key derives to a different id. A compromised/MITM'd key service
  could make the client trust a keyId that does not match the signing
  key. Exploitation needs a compromised key service (outside the stated
  threat model); the real service derives ids correctly.

### Decision
- Fix: `src/server/crypto/key-service.ts` initialize() now derives
  `keyIdFor(Buffer.from(body.publicKey, "base64url"))` and returns false
  on mismatch — the same derive-and-reject behaviour as CloudKmsSigner.
  Invalid base64url cannot pass: the derived id simply will not match.

### Consequences
- Regression test: last test in
  `tests/adversarial/key-service-adversarial-v21.test.ts` — a fake HTTP
  server serves a mismatched keyId for a real public key (initialize
  must return false, available false) plus a matching control
  (initialize true). Verified in an isolated copy (see evidence below).
- Verification (isolated copy `aletheia-keyfix-v21/`,
  built from the fixed sources): key-service 5/5 + key-service-adversarial
  6/6 + crypto-adversarial 42/42 = 53 pass / 0 fail. Regression proof:
  with the derivation check temporarily reverted in the isolated copy
  only, the new test fails (5 pass / 1 fail, the ADR 015 test) and passes
  again with the fix restored. The shared repo was never reverted.

### Not done
Not recorded at the time.

## ADR 016: Postgres runtime cutover — HTTP routes + app startup on the Async Store (v21)

### Status
IMPLEMENTED (wiring slice, 2026-11-23). ADR 010's runtime cutover is DONE: Postgres 16 is the system of record when configured; SQLite remains only as the dev/test fallback ADR 010 provides and for the modules listed under "Still on SQLite" below.

### Context
Not recorded separately at the time.

### Decision
- Routes: src/server/routes.ts converted to the Async domain variants (matters, recommendations, actions, approvals, consents, redaction-reviews, contents, policies, events/audit, evaluations, receipts/replays/ledger, gate-preview/execute/admin-execute, health). `app.db` in routes.ts 28 -> 12 (11 real code sites remain: TOTP x3, WebAuthn begin x1, security-log x1, admin users x4, actionDetail jobs x1; +1 comment mention). No sync domain function name remains referenced in routes.ts. `app.store` uses: 51 -> 89 total, 39 in routes.ts.
- Startup: openAppAsync (src/server/app.ts) attaches the production gate (attachPostgresGate, skipMigrate — openAppAsync already migrates via the store, and the app role has no DDL grant), installs the default policy via installDefaultPolicyAsync only when policy_activations is empty, and mirrors all users (mirrorAllUsers); any failure closes the app and rethrows (fail closed). CLI `serve`/`worker` use openAppAsync when a Postgres URL resolves, else sync openApp.
- User mirror (src/server/db/user-mirror.ts, NEW): ensureUserMirrored / mirrorAllUsers copy the users row + user_roles rows from SQLite app.db into app.store (ON CONFLICT (id) DO UPDATE); no-op on SQLite; unknown id throws notFound("User"). A bridge until the auth cutover — it exists only because users still live in SQLite while PG FKs (matters.created_by, actions.proposed_by, approvals/reviews reviewer_id, executions/scheduled_jobs requested_by, matter_acl.user_id) reference users(id). Repeated email under a new id fails loudly with 23505 (fail closed, by design).
- Evaluation ordering (deterministic tiebreak, fixes the workflow.test.js regression the adversarial slice found): EVALUATION_ORDER = "evaluated_at, CASE phase WHEN 'execute' THEN 0 WHEN 'dispatch' THEN 1 ELSE 2 END, id" in routes.ts, used in both evaluations queries. `rowid` was NOT reused: Postgres has no rowid (the store translates it to `id`, which is random), so the phase-lifecycle order carries the tiebreak on both stores. Receipts/replays and listRedactionReviewsAsync restored to `ORDER BY created_at, rowid` (pre-existing SQLite insertion order).

### Consequences
- Verification (isolated copy `aletheia-pg-wiring-v21/`, disposable DBs aletheia_test_wiring / aletheia_test_wiring_http, Postgres 16.15): full suite 476 tests, 474 pass / 1 fail / 1 skipped — the 1 fail is architecture.test.js #71 "core modules are pure" (a sibling slice's `new Date(ms)` in core/canonical.js lines 127-150 trips the `new Date\(` regex; not this slice's file, not fixed here). workflow.test.js passes (3/3 targeted + in-suite). New tests/integration/pg-http-wiring.test.ts passes: full HTTP workflow on Postgres (preview PERMIT, execute PERMIT, delivery via tick, evaluations [execute, dispatch], PG deltas +1 / SQLite 0). Gate invariant re-run: 11,877 ops / 0 violations (pass=true; identical counts to ADR 010). Migration CLI end to end on a synthetic v20 fixture: exit 0, ok=true, 16 tables copied with matching SHA-256, idempotent re-run verified. scripts/postgres-check.mjs: ok=true. App-role boot with ALETHEIA_PG_AUTO_MIGRATE=0: storeKind postgres, pgGate attached, /api/health 200.
- Live-tree breakage found during re-sync, NOT this slice: tests/adversarial/key-service-adversarial-v21.test.ts:224 uses `list.payload.entries` but revoke() returns Promise<RevocationList> (entries direct, no `.payload`), so the live tree fails `tsc`; the file was held aside in the isolated copy only (NOT RUN, not edited, not deleted from the live repo). Evidence: evidence/v21/pg-wiring.log, evidence/v21/gate-invariant-pg.json, evidence/v21/sqlite-to-pg.json, evidence/v21/postgres-check.json.

### Not done
- Still on SQLite: auth (users.ts 43, password-reset.ts 17, oidc.ts 10, webauthn.ts 9, totp-store.ts 7, stepup.ts 3, security-log.ts 1); jobs (jobs.ts 21; runDueJobsAsync still reads scheduled_jobs from SQLite; scheduleExecution FK-fails loudly for PG actions); retention (domain/retention.ts 28, another agent owns it); Proof Spine sync modules (export.ts 16, snapshot.ts 12, ledger.ts 9, replay.ts 4, dispatcher.ts 26, execution.ts 8, records.ts 4, export-v2.ts 3); pending-changes (13, sync request/decide/apply); the sync domain functions themselves (kept because the existing tests call them directly — ADR 010's delete plan not executed); CLI admin paths (init/keys/users/seed-demo/verify-chains/backup); initializeDeployment (policy + first admin into SQLite only). Total `app.db` in src/server: 359 -> 349.

## ADR 017: parseTimestamp round-trip check rewritten without `new Date` (v21, coordinator fix)

### Status
FIXED (v21, coordinator fix, 2026-11-23). [supplied by the 2026-11-29 restructure]

### Context
- Conflict found by the Postgres wiring slice (ADR 016): the adversarial
  crypto review's F4 fix added `const d = new Date(ms)` to
  `core/canonical.js` (round-trip check for impossible days), which broke
  the architecture test "core modules are pure" — the rule forbids ANY
  `new Date(` in core modules (source-scanned, not just no-arg calls).

### Decision
- Fix (coordinator, 2026-11-23): the check is now pure integer
  arithmetic — Howard Hinnant's days-from-civil — comparing the
  civil-computed epoch ms against `Date.parse(value)`. `Date.parse`
  itself is allowed by the rule and was already used. Behaviour is
  identical: impossible days normalise under Date.parse, so the computed
  ms disagrees and the value is rejected; valid dates agree exactly
  (all integers, exact in double precision for 4-digit years).
- The wiring slice also reported the live tree failing `tsc` on
  `tests/adversarial/key-service-adversarial-v21.test.ts:224`
  (`list.payload.entries`). That could NOT be reproduced on the current
  tree: `npx tsc --noEmit` exits 0 and no `.payload.entries` exists in
  the adversarial tests — the report was made against a transient
  mid-edit copy. No change made for it.
- Correction during verification (coordinator, same day): the first pure
  rewrite — ms comparison against days-from-civil alone — did NOT reject
  impossible days (isolated copy: architecture 9/10 fixed but F4 test 30
  failed; Feb 30, Feb 29 non-leap and Apr 31 all accepted). Reason:
  days-from-civil is linear in the day number, so Feb 30 and Mar 2
  compute the SAME day count; a ms comparison alone cannot tell them
  apart. The fix as landed therefore has a leap-aware range check
  (month 1–12, day 1–daysInMonth, hour 0–23, minute/second 0–59) as the
  real guard, with the civil computation as a second cross-check.
  Verified in an isolated copy after the correction: build rc=0,
  architecture + crypto-adversarial + key-service-adversarial +
  key-service = 63 pass / 0 fail, plus 14 parseTimestamp spot checks
  (incl. 2000-02-29 valid, 1900-02-29 rejected, hour 25, month 13,
  second 60 rejected). The rewrite also needed JSDoc `@param {number}`
  annotations for tsc strict mode (TS7006 on the untyped parameters).

### Consequences
Not recorded separately at the time (verification is recorded inside the Decision text above).

### Not done
Not recorded at the time.

## ADR 018: ProofSpine full cutover — sync modules deleted, PG-only gate, key-service event signing (v21)

### Status
IMPLEMENTED (v21) — with the KNOWN SEAM stated in the Decision text. [supplied by the 2026-11-29 restructure]

### Context
Not recorded separately at the time.

### Decision
- ProofSpine sync modules are deleted and replaced by Async store
  variants (all `app.db` call sites 0; only comment mentions remain):
  dispatcher.ts 26->0 (Dispatcher now runs on app.store; with app.pgGate
  runOnce delegates ENTIRELY to runPgOutbox, no dual-write), execution.ts
  8->0, export.ts 16->0 (buildEvidencePackageAsync), export-v2.ts 3->0,
  snapshot.ts 12->0 (buildSnapshotAsync), ledger.ts 9->0
  (finalizeMatterAsync), replay.ts 4->0 (load/replayEvaluationAsync),
  records.ts 4->0 (persist/issueReceiptAsync kept, sync deleted). The
  `-pg.ts` gate modules (execution-pg, dispatcher-pg, snapshot-pg,
  records-pg, events-pg) are UNCHANGED: gate logic is untouched, and the
  gate invariant still runs against executeProtectedActionPg directly.
- Gate is PG-only: executeProtectedActionAsync / previewGateAsync require
  app.pgGate (or explicit pgDeps) and throw POSTGRES_GATE_UNAVAILABLE
  when none is attached — no SQLite fallback, no dual-write. The sync
  executeProtectedAction / previewGate are deleted.
- events.ts: new appendEventAsync signs the attestation BEFORE the
  transaction opens — signPayloadAsync against the key service when
  KEY_SERVICE_URL is set (signerFromEnv, initialize with ADR 015
  derive-and-compare, cached per URL+keyId+token-hash), else sync
  signPayload with the file event keystore, still pre-transaction. A lost
  head race retries bounded (re-read + re-sign; the chain triggers are
  the backstop). New store mirrors: chainHeadAsync, hasAttestationAsync,
  requireAuthenticatedChain(s)Async (checkpoint support kept). The sync
  appendEvent/listEvents/chainHead/requireAuthenticated* remain ONLY
  because ~30 call sites in auth, jobs, CLI and the sync domain
  functions still call them; deleting sync appendEvent is blocked on
  those slices.
- app.ts keystore binding: openAppAsync initialises the KeyServiceSigner
  when KEY_SERVICE_URL is set (fail closed when it does not answer) and
  buildApp then loads NO file matter-event key and binds none; the async
  event path resolves the service from the environment. No KEY_SERVICE_URL:
  the file keystore as before, enforced through signerFromConfig, which
  refuses a file keystore when NODE_ENV=production. Sync openApp with
  KEY_SERVICE_URL set throws (it cannot initialise a remote signer).
  KNOWN SEAM: attachPostgresGate (db/pg-gate.ts, not this slice) still
  requires a bound sync event signer, so openAppAsync with the key
  service configured currently fails closed at gate attach; the pg-gate
  slice must accept an async event signer before that path can start.
  initializeDeploymentAsync is untouched (CLI init still file-based).
- Store-based snapshot reads plaintext contents only (getContentAsync);
  envelope-only payloads read as not intact and fail closed there — the
  envelope-aware path remains buildSnapshotPg in the production gate.
  Roles in buildSnapshotAsync come from a direct user_roles read
  (getRoles has no Async variant; auth slice owns it).
- The routes slice (routes.ts: replayEvaluationAsync /
  finalizeMatterAsync / buildEvidencePackageAsync) and the jobs slice
  (jobs.ts: Async-only, sync runDueJobs deleted) landed concurrently
  with this slice, so src/ typechecks clean with the sync exports
  deleted. Remaining typecheck errors at delivery are in other slices'
  tests (retention.test.ts: assertNotUnderHold; v21-jobs-pg-gate.test.ts:362). Tests updated in this slice:
  tests/integration/v21-proofspine-async.test.ts (new),
  v21-proofspine-branches.test.ts (ledger -> finalizeMatterAsync),
  architecture.test.ts (INSERT/decide expectations).

### Consequences
Not recorded separately at the time.

### Not done
The KNOWN SEAM recorded in the Decision text above: gate attach still required a bound sync event signer, so openAppAsync with the key service configured failed closed at gate attach until the pg-gate slice accepted an async event signer (closed by ADR 025, split out of ADR 020). Deleting sync appendEvent was blocked on the auth/jobs/CLI slices (completed by ADR 023, split out of ADR 020).

## ADR 019: HTTP session resolver converted to Async (v21, coordinator fix)

### Status
FIXED (v21, coordinator fix, 2026-11-24). [supplied by the 2026-11-29 restructure]

### Context
- Blocker found by both the auth slice and the domain slice: login wrote
  the session to the PG store (`createSessionAsync`), but
  `src/server/http/server.ts:170` still called sync `resolveSession`,
  which reads sessions from SQLite — so on PG, login returned 200 and
  the next authenticated request was 401 `AUTHENTICATION_REQUIRED`
  (`workflow.test.ts` x2, `multiprocess.test.ts` x1, `pg-http-wiring`
  at `GET /api/policies`). `server.ts` was nobody's slice file.

### Decision
- Fix (coordinator, 2026-11-24): `server.ts` now imports
  `resolveSessionAsync` / `securityLogAsync` and awaits all 4 call
  sites (session resolve, CSRF rejection, permission denial,
  authorization-assertion rejection). `handle()` was already async.

### Consequences
- Verification (isolated copy `aletheia-serverts-v21`, PG env set):
  build rc=0; `workflow.test.js` + `multiprocess.test.js` +
  `pg-http-wiring.test.js` = 4 pass / 0 fail. This unblocks deleting
  the sync `resolveSession`/`securityLog` legacy functions.

### Not done
Not recorded at the time.

## ADR 020: Full Postgres completion + maintainability — sync deletions, A3 wiring, architecture tests (v21)

### Status
SUPERSEDED AS A SINGLE ENTRY — split into ADR 023–027 by the 2026-11-29 restructure. This entry is retained as the index so that existing citations of ADR 020 (in this file's status note, ADR 009, ADR 010, and other documents) keep resolving. [supplied by the 2026-11-29 restructure]

### The split
- **ADR 023** — Sync legacy auth and event functions deleted.
- **ADR 024** — SQLite runtime path removed; `openAppAsync` is the only opener; `AppContext.db` kept.
- **ADR 025** — A3 wiring: key-service signer accepted by the Postgres gate (closes the ADR 018 KNOWN SEAM).
- **ADR 026** — Architecture tests.
- **ADR 027** — PG-mode test conversion (including the 2026-11-24 addendum's full-suite conversion).

The three product defects the addendum recorded are defects, not decisions: they are now **D32, D33, D34** in the defect register (`docs/V21_BASELINE_AUDIT.md` §5), with a pointer in ADR 027.

### Verification (as recorded for the whole of ADR 020)
Verification (isolated copy `aletheia-arch-v21`, PG env set):
  strict build rc=0; architecture + pg-store-translate 21/21;
  attested-matter-events + system-events + crypto-adversarial 49/49;
  v21-proofspine-async 17/17; postgres-migration 1/1; TOTP envelope
  check 15/15; retention drill ok=true (both parts). Full-suite result
  is the coordinator's run, not this slice's.

## ADR 021: Key-service init signing + deployment-test fixes (v21, 2026-11-24)

### Status
FIXED (v21, 2026-11-24) — deployment-test fixes. [supplied by the 2026-11-29 restructure]

### Context
Context: the first Docker deployment test on the final (Postgres) image
failed in two places, both real product defects, both fixed in source.

### Decision
1. `initializeDeploymentAsync` signed the `keys.initialized` system event
   with a FILE matter-event keystore. `openAppAsync` (ADR 020) binds no
   file event key when KEY_SERVICE_URL is set, so the gate's trust list
   (the key service's keys, fetched by `listAsync()` at attach) did not
   contain the file key, and the first execution failed the system-chain
   check with SYSTEM_EVENT_BAD_SIGNATURE (503). Fix: init now calls
   `signerFromEnv()` and skips creating/binding the file matter-event
   keystore when the key service is selected; `appendEventStore` then
   resolves the async signer from the environment, so the event is signed
   by the service. With no key service configured, the file keystore
   path is unchanged. Verified by the deployment test (55/55) and the
   final full suite (536/536).
2. The deployment test's restored-database `verify-chains` ran the host
   CLI without KEY_SERVICE_URL, so the production guard refused the file
   keystore. Fix (test only): the host CLI call now receives the
   key-service URL/token/key id, like the containers.
3. `scripts/a11y-check-v21.mjs` Spanish h1 check raced the post-sign-in
   navigation (the login page's h1 wordmark was read instead of the
   matters h1 "Casos"). Fix (script only): poll `main h1` until it reads
   "Casos". `waitForFunction` cannot be used: it evaluates with eval,
   which the app's CSP (script-src 'self', no unsafe-eval) blocks.
4. The audit System events tab overflowed a 360px viewport by 3px: a
   timeline row can carry a long unbroken key id as its summary, and
   the grid 1fr track's automatic minimum is the token's full width.
   Fix (product CSS): `.timeline li > * { min-width: 0; overflow-wrap:
   anywhere; }` in `web/src/styles.css`. Axe re-run on the final build
   then passes (50 runs, 0 violations; keyboard PASS; Spanish clean).

### Consequences
Not recorded separately at the time (verification is recorded inside the Decision items above).

### Not done
Not recorded at the time.

## ADR 022: SERIALIZABLE retry budget + jittered backoff under concurrent writes (v21, 2026-11-24)

### Status
FIXED (v21, 2026-11-24). [supplied by the 2026-11-29 restructure]

### Context
Context: the Postgres load test (scripts/load-test.mjs --postgres-url)
failed Phase A with 3–5 of 50 concurrent creates returning 500
INTERNAL_ERROR. The server log showed the cause: 40001 "could not
serialize access due to read/write dependencies among transactions",
raised in appendEventStore / runTransaction during createActionAsync
and createMatterAsync. The load test uses identical content text for
every op, so all 10 concurrent clients hit the same content-dedup
insert (putContentAsync: INSERT OR IGNORE on the same sha256) inside
SERIALIZABLE transactions. The retry budget was 3 with a deterministic
backoff (25ms, 50ms, 75ms), so the losers retried in lockstep and
collided again until the budget was exhausted.

### Decision
Fix (product code): `src/server/db/postgres.ts` runTransaction now adds
a random 0–50ms jitter to the backoff, and the default retry budget is
raised from 3 to 8 in both `PostgresDatabase.transaction` and
`PostgresStore.transaction` (the gate keeps its explicit 15). No
mutation anchors to the retry lines, so the mutation suite is
unaffected.

### Consequences
Verified: three consecutive PG load runs after the fix,
all with Phase A 0 errors, Phase B 0 errors, Phase C exactly 1 permit
/ 9 denies (evidence/v21/load-report-pg-run{1,2,3}.json). The higher
p95s vs the SQLite run (A p95 ~473–632ms vs 176ms) are the retry
backoff under 10-way contention on identical content, not a regression.

### Not done
Not recorded at the time.

## ADR 023: Sync legacy auth and event functions deleted (v21) — split out of ADR 020

### Status
IMPLEMENTED (v21). Split out of ADR 020 by the 2026-11-29 restructure; the verification recorded under ADR 020 applies. [supplied by the 2026-11-29 restructure]

### Context
Not recorded separately at the time.

### Decision
- Sync legacy auth functions deleted (`src/server/auth/`): `users.ts`
  (`getRoles`, `toPublic`, `loadUser`, `listUsers`, `createUser`,
  `updateUser`, `setPassword`, `login`, `createSession`,
  `setPasswordHash`, `resolveSession`, `logout`, `changeOwnPassword`,
  `failuresByApp`, `addressFailures`, `noteAddressFailure`),
  `oidc.ts` (`createOidcState`, `consumeOidcState`, `linkOidcAccount`,
  `findOrCreateOidcUser`), `webauthn.ts` (`createChallenge`,
  `consumeChallenge`, `finishRegistration`, `listCredentials`,
  `finishAuthentication`), `password-reset.ts`
  (`requestPasswordReset`, `consumePasswordReset`, `liveTokenCount`,
  `requestsByApp`, `requestCounts`, `findUser`), `stepup.ts`
  (`stepUpState`, `isStepUpFresh`, `requireStepUp`, `recordFreshAuth`,
  `performStepUp`), `totp-store.ts` (`consumeTotpStep`,
  `loadTotpSecret`, `storeTotpSecret`, `readRow`), `security-log.ts`
  (sync `securityLog`). Sync events functions deleted
  (`src/server/events.ts`): `appendEvent`, `listEvents`, `chainHead`,
  `hasAttestation`, `listScopes`, `requireAuthenticatedChain(s)`.
  Pure/shared helpers used by the Async variants are kept.
- `Database.bindMatterEventSigner` is now idempotent for the same key
  (same `activeKeyId`): `initializeDeploymentAsync` and `openAppAsync`
  share one test-only `SqliteStore` database in the harness, and the old
  throw-on-second-bind broke that flow. Binding a different key still
  throws.

### Consequences
Not recorded separately at the time (see the verification recorded under ADR 020).

### Not done
Not recorded at the time.

## ADR 024: SQLite runtime path removed; `openAppAsync` is the only opener; `AppContext.db` kept (v21) — split out of ADR 020

### Status
IMPLEMENTED (v21). Split out of ADR 020 by the 2026-11-29 restructure; the verification recorded under ADR 020 applies. [supplied by the 2026-11-29 restructure]

### Context
Not recorded separately at the time.

### Decision
- No-URL SQLite runtime path deleted. The sync `openApp()` is gone;
  `openAppAsync` is the only opener and requires a Postgres URL unless
  the test-only `storeOverride` is passed. `serve` / `worker` / `init` /
  `users` / `keys` / `seed-demo` / `verify-chains` all require Postgres
  and fail closed without a URL; `aletheia backup` always throws the
  `pg_dump` instruction (the `VACUUM INTO` branch is deleted).
  `SqliteStore` remains ONLY as the named test-only store implementation
  inside `src/server/db/store.ts`; the test harness constructs it
  directly and passes it as `storeOverride`. `src/server/db/database.ts`
  (SQLite access layer) is KEPT: `SqliteStore` still needs it as its
  test-only backing, and tests import it directly.
- `AppContext.db` is KEPT (non-optional). Making it optional would break
  strict `tsc` in dozens of test files, and
  `tests/integration/pg-http-wiring.test.ts` deliberately uses `ctx.db`
  as the empty-SQLite negative control (expects 0 counts). No production
  code in `src/server` reads `app.db` any more: final count 0 real call
  sites, 10 comment-only mentions.

### Consequences
Not recorded separately at the time (see the verification recorded under ADR 020).

### Not done
Removing the `AppContext.db` field entirely is follow-up work requiring test conversion (recorded in the Decision text above).

## ADR 025: A3 wiring — key-service signer accepted by the Postgres gate (v21) — split out of ADR 020

### Status
IMPLEMENTED (v21). Split out of ADR 020 by the 2026-11-29 restructure; the verification recorded under ADR 020 applies. [supplied by the 2026-11-29 restructure]

### Context
Not recorded separately at the time. (This wiring closes the ADR 018 KNOWN SEAM.)

### Decision
- A3 wiring (closes the ADR 018 KNOWN SEAM): `pg-gate.ts` accepts
  `opts.asyncEventSigner` (`KeyServiceSigner`); `openAppAsync` passes
  the signer it already initialised, and attach calls `listAsync()` once
  so chain verification sees the service keys. `snapshot-pg.ts`
  `PgGateDeps.eventKeys` widened to `KeyStore | AsyncSigner`
  (events-pg / records-pg already were). `appendEventStore` takes
  `opts.asyncSigner` so domain Async functions can use the key service
  instead of in-transaction sync signing. Test 17 in
  `v21-proofspine-async.test.ts` now asserts gate attach SUCCEEDS with
  `KEY_SERVICE_URL` (was: fails closed).

### Consequences
Not recorded separately at the time (see the verification recorded under ADR 020).

### Not done
Residual, recorded in the original entry: gate event
  signing happens INSIDE the SERIALIZABLE gate transaction (the gate's
  event seq is only known inside the tx, so pre-transaction signing is
  not possible there); the key service is localhost with a 5s sign
  timeout, and a signing failure rolls the transaction back.

## ADR 026: Architecture tests (v21) — split out of ADR 020

### Status
IMPLEMENTED (v21). Split out of ADR 020 by the 2026-11-29 restructure; the verification recorded under ADR 020 applies. [supplied by the 2026-11-29 restructure]

### Context
Not recorded separately at the time.

### Decision
- Architecture tests (`tests/integration/architecture.test.ts`, new):
  no `app.db` in `src/server`; no `better-sqlite3`; `db/database.ts`
  imported only by the store module, `app.ts`, `context.ts`; routes call
  domain only via `*Async` (names derived from the domain Async
  exports); no sync function with an Async counterpart remains anywhere
  in `src/server` (plus a static list of deleted names with no Async
  counterpart; one named collision allowed: the PKCS#11 session
  `login(pin)` in `crypto/signer.ts`); the sync `openApp` is gone.
  Existing rules kept (core purity verified still passing).

### Consequences
Not recorded separately at the time (see the verification recorded under ADR 020).

### Not done
Not recorded at the time.

## ADR 027: PG-mode test conversion (v21) — split out of ADR 020

### Status
IMPLEMENTED (v21). Split out of ADR 020 (including its 2026-11-24 addendum) by the 2026-11-29 restructure. [supplied by the 2026-11-29 restructure]

### Context
The three product defects that surfaced during this conversion are recorded as defects **D32, D33, D34** in `docs/V21_BASELINE_AUDIT.md` §5 (moved out of ADR 020's addendum by the 2026-11-29 restructure — they are defects, not decisions).

### Decision
- Tests converted to PG mode exactly where execution needs the PG gate
  (the SQLite gate is deleted): all 3 `attested-matter-events` tests and
  the executing `system-events` test now run on
  `startTestEnv({ postgresUrl })` (skip without
  `ALETHEIA_TEST_POSTGRES_URL`); execution counts are read from the
  store, not `effectCounts` (which reads the SQLite test surface and is
  0 in PG mode). `scripts/ops-retention-drill.mjs` Part 1 rewritten to
  PG mode (disposable `aletheia_purge_drill_http_test`); the FK check is
  now a `pg_constraint` count (migration 007 dropped the
  `actions.payload_hash -> contents` FK, so 0 violations). The drill
  passes end to end in the isolated copy (report ok=true, both parts).
  `scripts/mutation-check.mjs`: the 4 stale anchors updated to the Async
  lines (snapshot revocations / attestation, approvals closed-matter
  check) and verified to apply against a fresh build. The finding-C
  crypto test now uses `loadTotpSecretAsync` on a fake `store`; the
  envelope AAD is unchanged and finding C stays open as designed.
- Full-suite conversion (ADR 020 addendum, 2026-11-24): The first full-suite run on the converted tree (isolated copy, PG env
set) was 500 tests, 407 pass / 66 fail / 27 cancelled. Every failure
traced to tests executing protected actions in SQLite mode, where the
gate now returns 503 `POSTGRES_GATE_UNAVAILABLE`. The following tests
were converted to PG mode exactly for that reason — nothing else was
converted:
- Whole files: `acceptance-attacks` (44 tests), `evidence-tamper`
  (27; the shared `before` fixture plus the key-rotation test),
  `fail-closed` (9), `v19-fault-injection` (6), `cli` (2, rewritten
  earlier in this slice).
- Per-test: `review-findings` (11 of 16 — the executing tests; the
  admin-role trigger, login-flood and malformed-input tests stay in
  SQLite mode and still pass there), `auth-adversarial-v21` (3 tests:
  auditor/admin execute, dual-role self-approval, stale-reviewer
  finalize), `identity-v19` (1 test: the step-up release test).
- Pattern (established by the event-test conversions): `const PG_URL`
  + per-test `t.skip` when unset + `startTestEnv({ postgresUrl:
  PG_URL })`. `evidence-tamper` uses `describe(name, { skip:
  !PG_URL })` instead: skipping from a `before` hook does not work at
  runtime (verified by probe) and the hook context type has no `skip`.
- New harness helper `effectCountsAsync` (store-based, correct in
  both modes). The sync `effectCounts` reads the SQLite test surface
  and is 0 in PG mode; PG-mode tests must use the async one.
- Direct `ctx.db` reads/writes in converted tests became
  `ctx.store` reads/writes (`await assert.rejects` for refused
  writes). PG trigger names/messages differ in two places and the
  tests assert the PG form: `policy_versions_no_change` /
  "append-only" (SQLite: `policy_versions_no_update` / "immutable"),
  `policy_activations_no_change` (SQLite: `..._no_delete`).
- Also fixed: `cli.test.ts` provisioning piped `roles.sql` via stdin
  (`psql -f -`) because the file is mode 660 under `~` and the
  postgres OS user cannot read it.

### Consequences
Verification (isolated copy, PG env set, after the fixes): full
suite 520 tests, 520 pass / 0 fail / 0 cancelled (two runs: the
first re-run after the fixes was 519/520 with one `multiprocess`
failure — delivery not complete inside the test's 10 s poll; it
passes 3/3 standalone and the second full run was 520/520, so it
was load flakiness on a 1.5-CPU VM, not a product failure).
Per-file: acceptance-attacks 44/44, evidence-tamper 27/27,
review-findings 16/16, fail-closed 9/9, v19-fault-injection 6/6,
identity-v19 13/13, auth-adversarial-v21 28/28, cli 2/2,
architecture 15/15, pg-store-translate 6/6, attested-matter-events
3/3, system-events 4/4, crypto-adversarial-v21 42/42,
v21-proofspine-async 17/17, postgres-migration 1/1,
v21-proofspine-branches 4/4, tsa-cms 13/13,
postgres-dispatcher-pg 8/8. Without `ALETHEIA_TEST_POSTGRES_URL`
the converted tests skip (acceptance-attacks 44/44 skipped,
evidence-tamper 0 run via describe skip) instead of failing.

### Not done
Not recorded at the time.

## ADR 028: RFC registry tests updated for the 38-RFC corpus (v22, 2026-11-29)

### Status
IMPLEMENTED (v22, 2026-11-29).

### Context
The eighth ChessmanOS review round (commit `34196a33`) grew the RFC
corpus by design from 31 to 38 documents (RFC-032–RFC-038). The RFC
registry tests in `tests/unit/rfc-registry.test.ts` and
`tests/integration/rfc-registry-endpoint.test.ts` assert the corpus
exactly — total count, per-file order, and tier composition — so they
failed in CI runs #84 and #85 on the stale numbers: expected 31 RFCs,
actual 38; expected 18 Tier 1, actual 22. The registry itself and the
`GET /api/rfcs` endpoint were correct; only the tests' recorded corpus
facts were stale. This project's rule is that a test is never weakened,
skipped, or deleted to get a green run, and that when a test is changed
the reason is recorded here.

### Decision
Update the two test files to assert the new true corpus with the same
strictness as before — no assertion made dynamic, self-deriving, or
looser, and no test skipped or removed:
- Total corpus: exactly **38** RFCs (unit tests, both places that assert
  the count; integration endpoint test).
- Endpoint order check: last entry is now `RFC-038` at index 37
  (was `RFC-031` at index 30).
- Tier composition: exactly **22 Tier 1** (18 + RFC-032/033/034/035),
  exactly **14 Tier 2** (12 + RFC-036/037), and the Tier 3 set is
  exactly **{RFC-008, RFC-038}** (the tier test is renamed accordingly).

### Consequences
The tests again pin the corpus exactly, so any future unrecorded
addition, removal, re-tiering, or reordering of an RFC fails CI until
the corpus change and this record are updated together. Corpus growth
in a future review round requires the same paired update: registry
regeneration plus these assertions plus an ADR entry.

### Not done
Nothing in the registry generator, the registry artifacts, or the
endpoint was changed — they already served the 38-RFC corpus correctly.
## ADR 029: RFC registry tests updated for the 46-RFC corpus (v22, 2026-11-29)

### Status
IMPLEMENTED (v22, 2026-11-29).

### Context
The ninth ChessmanOS review round grew the RFC corpus by design from
38 to 46 documents (RFC-039–RFC-046, the supervision-quality round).
The RFC registry tests in `tests/unit/rfc-registry.test.ts` and
`tests/integration/rfc-registry-endpoint.test.ts` assert the corpus
exactly — total count, per-file order, and tier composition — so the
corpus growth requires the paired test update in the same commit, as
ADR 028 established for the 38-RFC corpus and its Consequences section
requires for every future round. This project's rule is that a test is
never weakened, skipped, or deleted to get a green run, and that when
a test is changed the reason is recorded here.

### Decision
Update the two test files to assert the new true corpus with the same
strictness as before — no assertion made dynamic, self-deriving, or
looser, and no test skipped or removed:
- Total corpus: exactly **46** RFCs (unit tests, both places that
  assert the count; integration endpoint test).
- Endpoint order check: last entry is now `RFC-046` at index 45
  (was `RFC-038` at index 37).
- Tier composition: exactly **25 Tier 1** (22 + RFC-039/040/044),
  exactly **19 Tier 2** (14 + RFC-041/042/043/045/046), and the
  Tier 3 set is unchanged at exactly **{RFC-008, RFC-038}** (the
  tier test is renamed for the new counts).

### Consequences
The tests again pin the corpus exactly, so any future unrecorded
addition, removal, re-tiering, or reordering of an RFC fails CI until
the corpus change and this record are updated together — the same
paired-update obligation ADR 028 stated, now discharged for the
46-RFC corpus in the same commit that grows it.

### Not done
Nothing in the registry generator or the endpoint was changed beyond
regenerating the registry artifacts (`docs/rfcs/registry.json`,
`src/server/rfc-registry.ts`) and the RFCs page (`site/rfcs.html`)
from the new corpus, as every corpus round does.
## ADR 030: RFC registry tests updated for the 51-RFC corpus (v22, 2026-11-29)

### Status
IMPLEMENTED (v22, 2026-11-29).

### Context
The tenth ChessmanOS review round grew the RFC corpus by design from
46 to 51 documents (RFC-047–RFC-051, the Aletheia AI Liaise advisory
simulation round). The RFC registry tests in
`tests/unit/rfc-registry.test.ts` and
`tests/integration/rfc-registry-endpoint.test.ts` assert the corpus
exactly — total count, per-file order, and tier composition — so the
corpus growth requires the paired test update in the same commit, as
ADR 028 established for the 38-RFC corpus and ADR 029 discharged for
the 46-RFC corpus. This project's rule is that a test is never
weakened, skipped, or deleted to get a green run, and that when a
test is changed the reason is recorded here.

### Decision
Update the two test files to assert the new true corpus with the same
strictness as before — no assertion made dynamic, self-deriving, or
looser, and no test skipped or removed:
- Total corpus: exactly **51** RFCs (unit tests, both places that
  assert the count; integration endpoint test).
- Endpoint order check: last entry is now `RFC-051` at index 50
  (was `RFC-046` at index 45).
- Tier composition: exactly **26 Tier 1** (25 + RFC-050), exactly
  **23 Tier 2** (19 + RFC-047/048/049/051), and the Tier 3 set is
  unchanged at exactly **{RFC-008, RFC-038}** (the tier test is
  renamed for the new counts).

### Consequences
The tests again pin the corpus exactly, so any future unrecorded
addition, removal, re-tiering, or reordering of an RFC fails CI until
the corpus change and this record are updated together — the same
paired-update obligation ADR 028 stated and ADR 029 continued, now
discharged for the 51-RFC corpus in the same commit that grows it.

### Not done
Nothing in the registry generator or the endpoint was changed beyond
regenerating the registry artifacts (`docs/rfcs/registry.json`,
`src/server/rfc-registry.ts`) and the RFCs page (`site/rfcs.html`)
from the new corpus, as every corpus round does.

## ADR 031: RFC registry tests updated for the 57-RFC corpus (v22, 2026-11-29)

### Status
IMPLEMENTED (v22, 2026-11-29).

### Context
The eleventh ChessmanOS review round grew the RFC corpus by design
from 51 to 57 documents (RFC-052–RFC-057, from the InfraR&D Cloud /
Kanon schema canon read together with a complete implementation dump
of an Aletheia ProofOS monorepo). The RFC registry tests in
`tests/unit/rfc-registry.test.ts` and
`tests/integration/rfc-registry-endpoint.test.ts` assert the corpus
exactly — total count, per-file order, and tier composition — so the
corpus growth requires the paired test update in the same commit, as
ADR 028 established for the 38-RFC corpus and ADR 029 and ADR 030
discharged for the 46-RFC and 51-RFC corpora. This project's rule is
that a test is never weakened, skipped, or deleted to get a green
run, and that when a test is changed the reason is recorded here.

### Decision
Update the two test files to assert the new true corpus with the same
strictness as before — no assertion made dynamic, self-deriving, or
looser, and no test skipped or removed:
- Total corpus: exactly **57** RFCs (unit tests, both places that
  assert the count; integration endpoint test).
- Endpoint order check: last entry is now `RFC-057` at index 56
  (was `RFC-051` at index 50).
- Tier composition: exactly **28 Tier 1** (26 + RFC-052/054),
  exactly **27 Tier 2** (23 + RFC-053/055/056/057), and the
  Tier 3 set is unchanged at exactly **{RFC-008, RFC-038}** (the
  tier test is renamed for the new counts).

### Consequences
The tests again pin the corpus exactly, so any future unrecorded
addition, removal, re-tiering, or reordering of an RFC fails CI until
the corpus change and this record are updated together — the same
paired-update obligation ADR 028 stated, now discharged for the
57-RFC corpus in the same commit that grows it.

### Not done
Nothing in the registry generator or the endpoint was changed beyond
regenerating the registry artifacts (`docs/rfcs/registry.json`,
`src/server/rfc-registry.ts`) and the RFCs page (`site/rfcs.html`)
from the new corpus, as every corpus round does.

## ADR 032: RFC registry tests updated for the 58-RFC corpus (v22, 2026-11-29)

### Status
IMPLEMENTED (v22, 2026-11-29).

### Context
The twelfth ChessmanOS review round grew the RFC corpus by design
from 57 to 58 documents (RFC-058, from the ProSE / PCA Integrated
Canon's degraded-mode and manual-path section — the one mechanism in
the round's four largely repetitive documents that no earlier round
had specified). The RFC registry tests in
`tests/unit/rfc-registry.test.ts` and
`tests/integration/rfc-registry-endpoint.test.ts` assert the corpus
exactly — total count, per-file order, and tier composition — so the
corpus growth requires the paired test update in the same commit, as
ADR 028 established for the 38-RFC corpus and ADR 029, ADR 030, and
ADR 031 discharged for the 46-RFC, 51-RFC, and 57-RFC corpora. This
project's rule is that a test is never weakened, skipped, or deleted
to get a green run, and that when a test is changed the reason is
recorded here.

### Decision
Update the two test files to assert the new true corpus with the same
strictness as before — no assertion made dynamic, self-deriving, or
looser, and no test skipped or removed:
- Total corpus: exactly **58** RFCs (unit tests, both places that
  assert the count; integration endpoint test).
- Endpoint order check: last entry is now `RFC-058` at index 57
  (was `RFC-057` at index 56).
- Tier composition: exactly **29 Tier 1** (28 + RFC-058),
  exactly **27 Tier 2** (unchanged), and the Tier 3 set is unchanged
  at exactly **{RFC-008, RFC-038}** (the tier test is renamed for
  the new counts).

### Consequences
The tests again pin the corpus exactly, so any future unrecorded
addition, removal, re-tiering, or reordering of an RFC fails CI until
the corpus change and this record are updated together — the same
paired-update obligation ADR 028 stated, now discharged for the
58-RFC corpus in the same commit that grows it.

### Not done
Nothing in the registry generator or the endpoint was changed beyond
regenerating the registry artifacts (`docs/rfcs/registry.json`,
`src/server/rfc-registry.ts`) and the RFCs page (`site/rfcs.html`)
from the new corpus, as every corpus round does.

## ADR 033: RFC registry tests updated for the 60-RFC corpus (v22, 2026-11-29)

### Status
IMPLEMENTED (v22, 2026-11-29).

### Context
The thirteenth ChessmanOS review round grew the RFC corpus by design
from 58 to 60 documents (RFC-059 and RFC-060, both from the record
appendices of the InfraR&D / Aletheia Technical Constitution — the
two lifecycle families, delivery after release and retention /
deletion at end of life, that no earlier round had specified). The
RFC registry tests in `tests/unit/rfc-registry.test.ts` and
`tests/integration/rfc-registry-endpoint.test.ts` assert the corpus
exactly — total count, per-file order, and tier composition — so the
corpus growth requires the paired test update in the same commit, as
ADR 028 established for the 38-RFC corpus and ADR 029, ADR 030,
ADR 031, and ADR 032 discharged for the 46-RFC, 51-RFC, 57-RFC, and
58-RFC corpora. This project's rule is that a test is never weakened,
skipped, or deleted to get a green run, and that when a test is
changed the reason is recorded here.

### Decision
Update the two test files to assert the new true corpus with the same
strictness as before — no assertion made dynamic, self-deriving, or
looser, and no test skipped or removed:
- Total corpus: exactly **60** RFCs (unit tests, both places that
  assert the count; integration endpoint test).
- Endpoint order check: last entry is now `RFC-060` at index 59
  (was `RFC-058` at index 57).
- Tier composition: exactly **30 Tier 1** (29 + RFC-060),
  exactly **28 Tier 2** (27 + RFC-059), and the Tier 3 set is
  unchanged at exactly **{RFC-008, RFC-038}** (the tier test is
  renamed for the new counts).

### Consequences
The tests again pin the corpus exactly, so any future unrecorded
addition, removal, re-tiering, or reordering of an RFC fails CI until
the corpus change and this record are updated together — the same
paired-update obligation ADR 028 stated, now discharged for the
60-RFC corpus in the same commit that grows it.

### Not done
Nothing in the registry generator or the endpoint was changed beyond
regenerating the registry artifacts (`docs/rfcs/registry.json`,
`src/server/rfc-registry.ts`) and the RFCs page (`site/rfcs.html`)
from the new corpus, as every corpus round does.

## ADR 034: RFC registry tests updated for the 61-RFC corpus (v22, 2026-11-29)

### Status
IMPLEMENTED (v22, 2026-11-29).

### Context
The fourteenth ChessmanOS review round grew the RFC corpus by design
from 60 to 61 documents (RFC-061, from the hardening layer of the
Aletheia AI extraction package — the advisory memory store, its
resolvers, and its retrieval snapshots, which no earlier round had
specified). The RFC registry tests in
`tests/unit/rfc-registry.test.ts` and
`tests/integration/rfc-registry-endpoint.test.ts` assert the corpus
exactly — total count, per-file order, and tier composition — so the
corpus growth requires the paired test update in the same commit, as
ADR 028 established for the 38-RFC corpus and ADR 029, ADR 030,
ADR 031, ADR 032, and ADR 033 discharged for the 46-RFC, 51-RFC,
57-RFC, 58-RFC, and 60-RFC corpora. This project's rule is that a
test is never weakened, skipped, or deleted to get a green run, and
that when a test is changed the reason is recorded here.

### Decision
Update the two test files to assert the new true corpus with the same
strictness as before — no assertion made dynamic, self-deriving, or
looser, and no test skipped or removed:
- Total corpus: exactly **61** RFCs (unit tests, both places that
  assert the count; integration endpoint test).
- Endpoint order check: last entry is now `RFC-061` at index 60
  (was `RFC-060` at index 59).
- Tier composition: exactly **30 Tier 1** (unchanged),
  exactly **29 Tier 2** (28 + RFC-061), and the Tier 3 set is
  unchanged at exactly **{RFC-008, RFC-038}** (the tier test is
  renamed for the new counts).

### Consequences
The tests again pin the corpus exactly, so any future unrecorded
addition, removal, re-tiering, or reordering of an RFC fails CI until
the corpus change and this record are updated together — the same
paired-update obligation ADR 028 stated, now discharged for the
61-RFC corpus in the same commit that grows it.

### Not done
Nothing in the registry generator or the endpoint was changed beyond
regenerating the registry artifacts (`docs/rfcs/registry.json`,
`src/server/rfc-registry.ts`) and the RFCs page (`site/rfcs.html`)
from the new corpus, as every corpus round does.

## ADR 035: RFC registry tests updated for the 62-RFC corpus (v22, 2026-11-30)

### Status
IMPLEMENTED (v22, 2026-11-30).

### Context
The fifteenth ChessmanOS review round grew the RFC corpus by design
from 61 to 62 documents (RFC-062, the Rule Template System — one
registry over the reusable rule templates the series had specified
across RFC-038, RFC-028, RFC-053, RFC-050/RFC-051, RFC-017, and
RFC-011). This round was the first run under the private-first
practice adopted on 2026-11-30: the design was drafted and staged in
the Clinic's private repository, and it is published on the owner's
recorded decision. The RFC registry tests in
`tests/unit/rfc-registry.test.ts` and
`tests/integration/rfc-registry-endpoint.test.ts` assert the corpus
exactly — total count, per-file order, and tier composition — so the
corpus growth requires the paired test update in the same commit, as
ADR 028 established for the 38-RFC corpus and ADR 029 through
ADR 034 discharged for the 46-, 51-, 57-, 58-, 60-, and 61-RFC
corpora.

### Decision
Update the two test files to assert the new true corpus with the same
strictness as before — no assertion made dynamic, self-deriving, or
looser, and no test skipped or removed:
- Total corpus: exactly **62** RFCs (unit tests, both places that
  assert the count; integration endpoint test).
- Endpoint order check: last entry is now `RFC-062` at index 61
  (was `RFC-061` at index 60).
- Tier composition: exactly **30 Tier 1** (unchanged),
  exactly **30 Tier 2** (29 + RFC-062), and the Tier 3 set is
  unchanged at exactly **{RFC-008, RFC-038}** (the tier test is
  renamed for the new counts).

### Consequences
The tests again pin the corpus exactly, so any future unrecorded
addition, removal, re-tiering, or reordering of an RFC fails CI until
the corpus change and this record are updated together — the same
paired-update obligation ADR 028 stated, now discharged for the
62-RFC corpus in the same commit that grows it.

### Not done
Nothing in the registry generator or the endpoint was changed beyond
regenerating the registry artifacts (`docs/rfcs/registry.json`,
`src/server/rfc-registry.ts`) and the RFCs page (`site/rfcs.html`)
from the new corpus, as every corpus round does.

## ADR 036: Public claims corrected to the PostgreSQL gate; self-score removed from README and site (v23 Phase 0, 2026-12-01)

### Status
IMPLEMENTED (v23 Phase 0, 2026-12-01). Documentation and public-surface
change only; no code behaviour changed.

### Context
The v23 "10/10" directive's Phase 0 (finding F3) required checking the
public claims against the code and removing the project's self-score
from the README and the landing site. Three claims in the standing
documents still described the pre-v21 SQLite design:

- `docs/AUTHORIZATION.md` §2's diagram and §6 described evaluation and
  state change as "one BEGIN IMMEDIATE transaction" serialized by
  SQLite's write lock and the synchronous `node:sqlite` API, and §2's
  table called `executions_require_permit` a "SQLite trigger".
- `docs/THREAT_MODEL.md` T5 listed `BEGIN IMMEDIATE` as the race /
  duplicate mitigation.

The code says otherwise. The gate transaction is
`runGateTransaction` in `src/server/db/postgres.ts`, which runs at
SERIALIZABLE with retry on serialization failure (default isolation
SERIALIZABLE is set in the same file), and the gate execution path is
`src/server/proofspine/execution-pg.ts`. `executions_require_permit`
is a PostgreSQL trigger (`migrations/pg/001_initial.sql`). Since the
v21 full cutover (ADR 020, ADR 024) there is no SQLite gate: when the
PostgreSQL gate is not attached, protected actions return 503
(`src/server/context.ts`).

The envelope question was checked at the same time. The v19 threat-model
addendum says the plaintext `contents` row is still written;
migration 007's header describes envelope mode replacing the plaintext
row in production-shaped config. The code default is the addendum:
`putContentAsync` (`src/server/domain/contents.ts`) writes the plaintext
row unconditionally — it is the hash-addressed record the gate verifies —
and the envelope row is an additional at-rest copy;
`ALETHEIA_CONTENT_ENCRYPTION` defaults to "off"
(`src/server/config.ts`) and governs the envelope copy, not the
plaintext row. No document correction was needed on this point; the
migration header is a historical record and is not rewritten.

Separately, the README and the landing page carried the project's own
weighted score (8.39) and the v21 comparison figure (7.53). A
self-awarded score is not checkable by a reader in the way a CI run or
a test count is, and it sat next to the dated evidence it should have
pointed to.

### Decision
- Correct `docs/AUTHORIZATION.md` (diagram, §2 trigger row, §6 bullet —
  the §6 bullet carries a dated v23 correction note) and
  `docs/THREAT_MODEL.md` T5 to describe the SERIALIZABLE PostgreSQL
  gate transaction. `docs/CRYPTOGRAPHY.md` and `docs/EVIDENCE_FORMAT.md`
  were checked and needed no correction: neither describes the gate as
  SQLite / `BEGIN IMMEDIATE` (CRYPTOGRAPHY.md already states there is
  no SQLite runtime path; EVIDENCE_FORMAT.md's "envelope" is the
  evidence-record envelope, not content encryption).
- Remove the self-score from `README.md` (Status bullet and the
  validation-section bullet) and from `site/index.html` (meta
  description, the headline card, and the grid's aria-label). Replace
  with dated, checkable facts: production CI fully green seven times,
  most recently run #71 on 2026-11-29 (11/11 jobs); the current suite
  record of 583 pass / 0 fail / 2 skipped out of 585 tests on
  PostgreSQL; and the statement that no outside review (penetration
  test, screen-reader audit, cryptography review) has been completed.
- The score is NOT removed from `docs/VERIFICATION.md` or
  `BUILD_VALIDATION.json`: the directive scoped the removal to the
  README and the site, and those two files are the evidence record the
  public text now points to.

### Consequences
Public text and the code now agree on the gate's transaction model, and
the public surface cites checkable records instead of a self-grade.
Anyone diffing the README against BUILD_VALIDATION.json will find the
score gone from the former and retained in the latter — that is
deliberate, and this ADR is the record of why.

### Not done
Migration 007's header still describes envelope mode as replacing the
plaintext row; migrations are immutable history and were not edited.
The envelope cutover itself (stop writing the plaintext row) remains
an open engineering decision (see `docs/ROADMAP.md` R18), not a
documentation fix.

## ADR 037: All signing through the signer seam; file keystore test-only in production (v23 Phase 1, F4, 2026-12-01)

### Status
IMPLEMENTED (v23 Phase 1, 2026-12-01), except the live AWS test, which is
blocked on the OWNER's AWS account (no AWS credentials exist in this
environment; the adapter is stub-tested only).

### Context
F4 confirmed: `src/server/app.ts` opened a file KeyStore directly, and
`export-v2.ts` defaulted the transparency log to `FileKeyStoreSigner`
(backend `file-dev-fallback`). The production guard existed only in
`signerFromConfig`. `CloudKmsSigner` was a generic HTTP shim to a mock.

### Decision
- Every signer construction goes through the seam in
  `src/server/crypto/signer.ts`: `signerFromConfig`, the new
  `signerForKeyStore` (used by export-v2's default log), and the app-startup
  guard in `app.ts` all call `assertSignerAllowedInProduction`, which
  refuses any file-backed signer when `NODE_ENV=production`. The file
  keystore is test-only.
- A real AWS KMS Ed25519 adapter, `AwsKmsEd25519Signer`, implements the KMS
  Sign API (`ED25519_SHA_512`, `MessageType: RAW`, key spec
  `ECC_NIST_EDWARDS25519`) with SigV4 signing from the standard AWS
  environment credentials, behind the same seam. It is tested against a
  local stub HTTP endpoint only.
- The PKCS#11 key service remains the demo backend (SoftHSM), labelled
  demo-only in `docs/KEYS.md`. `deploy/replit-run.sh` (configuration only,
  no redeploy) starts the key service before the app and exports
  `NODE_ENV=production`, so the guard is active in the demo configuration.

### Consequences
Production startup fails with any file signer at each construction site
(tested). Residual, stated plainly: the synchronous in-process record
signers (`signPayload` in records/ledger/export) still accept a
KeyStore-shaped signer object — they now receive it only via the guarded
startup path, and the async key-service path remains the production route
for event attestations. Moving those sync call sites to async remote
signing is follow-up work, not claimed here.

### Addendum (2026-12-02, WP2/WP3)

As landed in cb28547, the app-startup guard in `app.ts` refused
production startup unconditionally — it asserted on a freshly built
file signer rather than on the signer the app would actually use —
and Production CI #141 failed at the Docker health check; the
synchronous record signers named in Consequences still signed release
records with the file keystore, so "file keystore test-only" was not
yet true of release records (CI #142 failed at the runtime smoke
test's evidence export for the same reason). Fixes 9054b314 and
dc4b089 brought main green (run #143). ADR 039 / PR #1 (merged
2026-12-02 as b9e6111) completed this ADR: the file keystore opens
verify-only in production, and startup asserts on the `releaseSigner`
actually built. The original text above is unchanged.

## ADR 038: Purpose-separated keys under an offline root (v23 Phase 1, F5, 2026-12-01)

### Status
IMPLEMENTED (v23 Phase 1, 2026-12-01). **No real root key exists yet:**
the OWNER's hardware-token ceremony (docs/runbooks/root-ceremony.md) is
pending. All roots in tests are generated at test time and labelled
test-only.

### Decision
- Three purposes, three signature domains: `release`
  (`aletheia-proofos/v1/release\n`), `checkpoint`
  (`aletheia-proofos/v1/checkpoint\n`), `keyset`
  (`aletheia-proofos/v1/keyset\n`). Purpose-bound signatures carry
  `signature.purpose`. The v1/v2 single domain
  (`aletheia-proofos/v1/signature\n`) is grandfathered: v1/v2 packages
  keep verifying via `--trusted-keys`, with warnings.
- The offline root signs only keyset statements
  (`aletheia.keyset-statement/v1`: which keys, for what purpose, from
  when) and revocation statements. Custody is a hardware token with a
  second token cloned at the same ceremony and stored separately
  (OWNER decision, 2026-12-01); the design allows a later upgrade to
  2-of-3 when real trustees exist.
- Both verifiers (`core/verify-core.js`, `verifier/python/aletheia_verify.py`,
  changed together) accept `--root-fingerprint` + `--keyset` and validate
  the keyset chain. A key the root never certified fails
  (`UNTRUSTED_OR_UNKNOWN_KEY`); a key used outside its purpose fails
  (`KEY_PURPOSE_VIOLATION`). Tree heads are now signed under the checkpoint
  domain by the server transparency log.
- `aletheia keys publish` emits a verified signed keyset + root
  fingerprint; `scripts/root-ceremony.mjs` provides the OWNER ceremony
  tooling (`--check` verifies PKCS#11 Ed25519 capability before any key is
  generated; `--test-mode` is labelled test-only).
- The stewardship statement is prepared unsigned at `docs/STEWARDSHIP.md`
  for the OWNER's signature with Phase 1.

### Addendum (2026-12-02, WP2/WP3)

Two statements above need the deployment record attached. (1) Tree
heads: as of ADR 039 / PR #1, tree heads are signed by the key
service through the release signer with purpose `release`; a
dedicated checkpoint-purpose key does not exist yet, and purpose
separation for tree heads is not claimed. (2) Verifier trust: since
PR #1, `--keyset` without `--root-fingerprint` is a hard error in
both verifiers. The purpose model above stands as the certification
design; the key service's working key is currently multi-purpose.

## ADR 039: Release records sign only through the async release signer; revocation and tree heads via the key service (v23 WP2, 2026-12-01)

### Status
IMPLEMENTED (v23 WP2, 2026-12-01). This ADR closes the residual ADR 037
recorded: the synchronous in-process record signers no longer sign any
release record.

### Context
At dc4b089 only the transparency-log tree head reached the key service;
gate evaluations, receipts, manifests (v1 and v2), ledger records and
replay records still called the synchronous `signPayload(app.keystore)`
— a file key — even in production, and the revocation list embedded in
exports was file-signed at request time. The Phase 1 startup guard also
checked env-var presence rather than the signer actually built, and the
verifiers accepted `--keyset` without `--root-fingerprint` (self-asserted
trust), while refusing the reverse combination.

### Decision
- `AppContext.releaseSigner` (an `AsyncSigner`, src/server/crypto/signer.ts)
  is built once at startup: the SAME KeyServiceSigner instance used for
  event signing when the key service is selected, otherwise the file
  async adapter (non-production only). Every release record — gate
  evaluations and receipts (records.ts, records-pg.ts, both dispatchers),
  v1/v2 manifests (export.ts, export-v2.ts), ledger records (ledger.ts),
  replay records (replay.ts) — is signed with
  `signPayloadForPurposeAsync(..., "release")`. Legacy-domain verification
  of v1/v2 records is unchanged.
- Startup guard: the env-presence checks are deleted. In production the
  file keystore is opened verify-only (`KeyStore.open(..., { verifyOnly:
  true })`: no private material loaded, `sign()` throws), and startup
  asserts on the signer actually built — a file-backed or missing
  release signer refuses startup. AWS KMS / PKCS#11 release signers are
  not built here; those backends count only once live-tested, so a
  production deployment without KEY_SERVICE_URL refuses to start.
- Tree heads: every server-path TransparencyLog signs through
  app.releaseSigner. A dedicated checkpoint key
  (KEY_SERVICE_CHECKPOINT_KEY_ID) was NOT used: provisioning a second
  service key requires key-service bootstrap changes beyond config.
  Purpose separation for tree heads is therefore NOT claimed — STHs are
  checkpoint-domain signatures made by the release key, and they verify
  with the published keys. (THREAT_MODEL.md wording drafted with WP2.)
- Revocation lists: never file-signed in production. In production the
  app takes the list from the key service
  (`KeyServiceSigner.revocationList()` — the service signs its own list,
  key-service.ts signList) for both the export embedding and the
  evidence-package route (`resolveRevocationList` in
  crypto/revocation.ts); outside production the file-keystore behaviour
  is unchanged. PLAINLY STATED: the service's list is signed by the
  service's active key, which in WP2 is the same key that signs release
  records — keyset-purpose separation for revocation lists is NOT
  claimed. The recorded follow-up is a dedicated keyset-purpose key on
  the service, after which the list is signed under the keyset domain by
  that key alone.
- Keys publication: `aletheia keys publish` now includes the key-service
  public keys in the root-signed keyset statement (with the statement's
  purpose) when KEY_SERVICE_URL is configured. Purposes are NOT stamped
  onto entries of the published trusted-keys file
  (publishedTrustedKeys): both verifiers enforce one purpose per keyId,
  and the multi-purpose service key would fail verification for two of
  its three record classes if stamped with any single purpose. Attaching
  purposes there becomes truthful once dedicated checkpoint/keyset keys
  exist (same follow-up as above).
- Verifier trust gap (WP2.9): in BOTH verifiers (core/verify-core.js and
  verifier/python/aletheia_verify.py), `--keyset` without
  `--root-fingerprint` is now a hard error, mirroring the existing
  reverse rule. No other verifier acceptance changed.
- Migration checkpoints (proofspine/migration-checkpoint.ts) are NOT
  release records: `createMigrationCheckpoint` is an offline/admin
  utility whose signer is supplied explicitly by its caller (no server
  path calls it with app.keystore); it is unchanged.

### Consequences
Production evidence production fails closed without the key service,
and every release record in a production export carries the key-service
keyId under the release purpose domain (tested, WP2 N01–N08). Known
limitation, stated plainly: the bundled pkcs11-cli-provider signs via
pkcs11-tool, which cannot sign inputs over 1024 bytes against SoftHSM
(Ed25519 is single-shot; the tool's C_SignUpdate chunking fails) — a
SoftHSM-backed key service therefore cannot yet sign production-sized
release records; a direct PKCS#11 provider is required before the demo
backend can serve WP2 production exports. Tests exercise the key
service through a labelled TEST-ONLY software provider for this reason;
the real SoftHSM path remains covered for token-sized messages.

### Addendum (2026-12-01): single-shot signing helper — the limitation above is closed
The pkcs11-cli-provider's `sign()` no longer uses `pkcs11-tool --sign`.
The chunking limit was measured precisely against SoftHSM2:
`pkcs11-tool --sign --mechanism EDDSA` succeeds for a 1024-byte input
and fails at 1025 bytes with CKR_OPERATION_NOT_INITIALIZED (0x91),
because the tool feeds input via C_SignUpdate and Ed25519 is
single-shot. Signing now runs `scripts/pkcs11-sign-helper.py` — a
short-lived python3 subprocess per signature, standard library only
(ctypes) — which opens a session, logs in, finds the private key by
CKA_LABEL (+ CKA_ID), and performs one single-shot C_Sign with
CKM_EDDSA (no mechanism parameter: pure Ed25519). Subprocess isolation
is deliberate: a crash in the native library cannot take down the key
service, and Node has no in-process FFI on this runtime. If python3 or
the helper is unavailable, `sign()` throws — fail closed, with no
fallback to the chunking CLI path. Session probing, key lookup and
key-pair generation still use pkcs11-tool (they work at any size).
One correction recorded while implementing: CKM_EDDSA is 0x00001057
(PKCS#11 v3.0; SoftHSM2's C_GetMechanismInfo reports key sizes
256–456, sign+verify for it). 0x00001050 is CKM_ECDH1_DERIVE, and
C_SignInit with it fails CKR_MECHANISM_INVALID (0x70) — measured.
Consequences: the WP2 and Phase 1 production tests are rewired back to
a key service backed by the real SoftHSM2 token + this provider
(tests/unit/wp2-release-signer.test.ts,
tests/unit/phase1-f4-f5.test.ts), the TEST-ONLY software provider
(tests/helpers/test-software-pkcs11-provider.ts) is deleted as it has
no remaining users, and tests/unit/pkcs11-provider-large-sign.test.ts
covers 4096-byte and ~8 KB signs against a real token (both failed
before this change with the C_SignUpdate error above).

## ADR 040: Pilot provisioning with the Aletheia AI (Anthropic-backed) advisor option (2026-12-02)

Directed by the OWNER on 2026-12-02: the pilot provisioner designed in
Phase 7 (build-tree ADR 047) is ported to main ahead of the paused
Phases 2–8 sequence, because Pilot 001 (Santa Barbara Legal Clinic as
first user) runs with the real advisor.

- `aletheia pilot-provision <institution> [--advisor template|aletheia-ai]`
  provisions one institution's instance: separate database, keys and key
  service per institution (named in the provisioning record), four named
  accounts (1 caseworker, 2 reviewers, 1 auditor), reviewer MFA mandatory
  in the record, the same three synthetic matters as the public demo, no
  shared passwords anywhere.
- Advisor selection: template is the default. The option presented to
  the user as "Aletheia AI (Anthropic-backed)" maps to the internal
  configuration `ALETHEIA_ADVISOR=anthropic`; the adapter id and the
  AdvisorSource kind stay "anthropic" — neither is renamed — and
  provenance keeps showing the actual provider and model. An instance
  provisioned with that advisor is designated the "Aletheia AI Pilot"
  configuration in its provisioning record.
- The key source is resolved BEFORE anything is provisioned: the
  institution's own `ANTHROPIC_API_KEY`, or, for Replit-hosted
  instances, the Replit AI Integrations variables
  (`AI_INTEGRATIONS_ANTHROPIC_API_KEY` / `AI_INTEGRATIONS_ANTHROPIC_BASE_URL`,
  mapped to `ANTHROPIC_API_KEY` / `ALETHEIA_ANTHROPIC_BASE_URL`).
  Anthropic selected with no key source FAILS CLOSED with a clear
  message and creates nothing. A key value is never written into the
  provisioning record, the repository, provisioning output, or logs;
  the record states the advisor and the key-source KIND only.
- Accounts are issued only through single-use enrolment tokens
  (`enrolment_tokens`, migration 010 / pg 013; only the token's SHA-256
  is stored), redeemed at `POST /api/auth/enrol` or the link the CLI
  prints once; the account is created with an unusable random password
  and the person sets their own.
- Scope, stated plainly: this ports the provisioner and the enrolment
  slice only. The Phase 7 pilot documents that wait on the OWNER's
  legal review (rules of engagement, safe harbor) are not ported here,
  and the Phase 7 dry-run suite — which exercises Phases 2–6 machinery
  that is not on main — is not ported either. A focused integration
  test covers provision → enrol → sign-in on this branch.

## ADR 041: Continuous outside anchoring — Postgres log, C2SP checkpoints, dual TSAs, published checkpoints (v23 Phase 2, F6, 2026-12-01)

### Status
IMPLEMENTED (v23 Phase 2, 2026-12-01) in the build tree, with three
limits stated plainly: (1) the Postgres parts are NOT run locally (no
local Postgres server) — `tests/integration/phase2-f6-pg.test.ts` is the
CI route; (2) **no independent witness operators exist yet** — the C2SP
cosignature format, a witness cosigner, and verifier support are built,
and pilot institutions are to be recruited as witnesses in Phase 7;
(3) the approved TSAs (DigiCert `timestamp.digicert.com`, Sectigo
`timestamp.sectigo.com`) are **free endpoints: not eIDAS-qualified, no
SLA** — a paid qualified TSA must be budgeted before any production
claim (OWNER decision 2, 2026-12-01).

### Context
F6 confirmed: the transparency log was one JSON file in the data dir
signed by its own signer, with no witnesses; export consulted a TSA
only if configured, else recorded `NO_TSA_CONFIGURED`; there was no
checkpoint interval/heartbeat and no `audit-log` CLI subcommand.

### Standards read first (2026-12-01, current texts)
RFC 3161 (Time-Stamp Protocol), RFC 9162 (Certificate Transparency v2 —
Merkle tree / inclusion / consistency concepts; the tree is RFC
9162-style as in `core/merkle-log.js`), C2SP signed-note v1.1.0, C2SP
tlog-checkpoint v1.1.0, C2SP tlog-cosignature v1.1.0, C2SP tlog-witness
v1.1.0 (all at c2sp.org). Byte formats live in `core/checkpoint-note.js`.

### Decision
- **Log in Postgres.** Migration 013 adds `transparency_log_entries`
  and `transparency_checkpoints`, both append-only (BEFORE UPDATE OR
  DELETE triggers raise). The hash of every signed record is appended
  IN THE SAME TRANSACTION that writes it: gate evaluations and receipts
  (`records-pg.ts`, Pg helper), ledger records, replay verifications
  and manifests (store helper), approvals, consents and redaction
  reviews (store helper). Leaf bytes are the UTF-8 of the canonical
  `{recordHash, recordId, recordKind}`; both verifiers recompute
  exactly this. Keyset and revocation statements are file artefacts,
  not database rows: they are anchored indirectly — the revocation list
  is committed by the signed manifest (`revocationListHash`), whose
  hash is itself a logged manifest record — and a published keyset's
  root fingerprint is a public artefact. The JSON-file log remains ONLY
  as a compatibility read path: existing v2 packages' STHs and
  inclusion proofs still verify offline and are never re-signed.
  On pre-013 databases (test fixtures) the store helper reports
  `{skipped: "no-log-table"}` instead of throwing; production runs
  migrations at startup, and `aletheia audit-log` surfaces any gap.
- **Checkpoints.** C2SP signed notes (tlog-checkpoint): text is
  origin / tree size / base64 root / one extension line
  `aletheia-timestamp <ISO>`; signed by the Phase 1 checkpoint-purpose
  key as an Ed25519 log signature (type 0x01). The extension line makes
  heartbeat checkpoints distinct at an unchanged tree size (Ed25519
  log signatures carry no timestamp in C2SP). A scheduler
  (`CheckpointScheduler`, default 5 minutes) signs a checkpoint EVEN
  when nothing changed; `detectHeartbeatGaps` flags any silence longer
  than 2× the interval. Witness cosignatures are Ed25519 checkpoint
  cosignatures (type 0x04, `cosignature/v1` message); `WitnessCosigner`
  refuses size regressions, same-size root changes, and inconsistent
  checkpoints. BOTH verifiers verify log signatures, per-record
  inclusions, checkpoint timestamps, witness cosignatures against
  `--witness-vkey`s, and consistency to a later published checkpoint
  (`--published-checkpoint` or the package's `publishedCheckpoint`).
  Shared conformance vector: `docs/spec/vectors/f6-anchored-*.json`.
- **Timestamps.** RFC 3161 is MANDATORY in production for every
  checkpoint and manifest, from BOTH approved TSAs, roots pinned in
  configuration (`ALETHEIA_TSA_URLS` + `ALETHEIA_TSA_PINNED_ROOTS` /
  `ALETHEIA_TSA_CERT_FILES`) and in the verifiers
  (`--tsa-root-fingerprint`). Production startup refuses fewer than
  two pinned TSAs (`productionSecurityViolations`), and production
  export throws instead of emitting `NO_TSA_CONFIGURED`
  (`upgradeToV2` `production` mode). Non-production keeps the explicit
  legacy `NO_TSA_CONFIGURED` marker.
- **Publication.** Signed checkpoints are published from CI to the
  configurable target repo (default
  `Demo-Adamolekun/aletheia-proofos-checkpoints` — created by the
  OWNER 2026-12-01, README commit 4faf141) by
  `.github/workflows/checkpoint-publish.yml` +
  `scripts/publish-checkpoint.mjs` (never force-pushes). This is
  **operator-adjacent** until real witnesses exist: it catches
  backdating/rewrites by anyone who does not also control that repo's
  history, and the repo README and the verifiers' warnings say so.
- **`aletheia audit-log`** lists any audited database record missing
  from the log (direct database writes are caught), `--json` supported,
  exit 1 when anything is missing.
- Blockchain anchoring is out of scope (prompt).

### Consequences
A verifier holding an earlier published checkpoint catches a history
rewrite even when the attacker rebuilds the log and re-signs
everything with the log key: same-size root mismatch, or a consistency
proof whose prefix folds to the attacker's root, not the published
one (attack test (a) in `tests/unit/phase2-f6.test.ts`, exercised
end-to-end through `core/verify-core.js` and mirrored in the Python
verifier's tests). Residuals: the checkpoint key is still an online
key (Phase 1 custody applies); a fully compromised operator who also
controls the checkpoint repo can fork undetectably until a real
witness cosigns — that is exactly the gap Phase 7 witnesses close.


## ADR 042: Revocation that keeps honest history — root-signed statements, compromisedAfter, three outcomes (v23 Phase 3, F7, 2026-12-01)

### Status
IMPLEMENTED (v23 Phase 3, 2026-12-01) in the build tree, with one
limit stated plainly: **no real root key exists yet** — the OWNER
hardware-token ceremony is pending (Phase 1), so every root in this
change-set is a test root generated at test time and labelled
test-only.

### Context
F7 confirmed: `verifyEnvelope` in both verifiers rejected EVERY
signature from a revoked key (`KEY_REVOKED` / `KEY_REVOKED_BY_LIST`)
with no time dimension; revocation statements carried no
earliest-compromise field; no "valid before compromise" outcome
existed. One compromise could void years of honest evidence, because
`signedAt` is self-asserted and a compromised key can backdate.

### Decision
- **Root-signed revocation statements.** New format
  `aletheia.revocation-statement/v1`, signed by the offline root under
  the Phase 1 keyset purpose domain (same machinery as keyset
  statements: `signRootRevocationStatement` /
  `verifyRootRevocationStatement` in `src/server/crypto/revocation.ts`,
  `loadRevocationStatement` / `load_revocation_statement` in both
  verifiers). A working key — including the compromised key's
  replacement — cannot author a statement verifiers accept. Each entry
  carries `compromisedAfter` (earliest moment the key may have been
  exposed) plus a `reason` and `revokedAt`. v1 revocation-list entries
  gain the same optional `compromisedAfter` field; an entry without it
  keeps the exact pre-F7 semantics.
- **Three outcomes**, identical in both verifiers
  (`revocationOutcome` / `revocation_outcome`, and in package reports
  via `summary.revocationOutcomes`): `valid` (key not revoked);
  `valid-before-compromise` — ONLY with independent proof the record
  existed before `compromisedAfter`, naming the proof used; `invalid`
  (`KEY_REVOKED_NO_PRE_COMPROMISE_PROOF`, or the legacy
  `KEY_REVOKED` / `KEY_REVOKED_BY_LIST` when the entry has no time
  dimension).
- **What counts as proof** (and what does not): (1) a pinned RFC 3161
  TSA token over the envelope hash whose genTime precedes
  `compromisedAfter` — "pinned" means the TSA public key is supplied
  out of band by the verifier's caller (`--pinned-tsa-key`); the key
  inside the token is never trusted on its own. (2) Inclusion in a
  C2SP checkpoint from before `compromisedAfter` (Phase 2 anchoring):
  the checkpoint's signed timestamp line gives the time, its log
  signature must verify against a trusted checkpoint key, and the
  inclusion proof must fold to its root. A self-asserted `signedAt`
  is NEVER proof and yields `invalid` on its own (attack vector
  `invalid-self-asserted-signedat-only`). Package verification derives
  both proof kinds automatically: the manifest timestamp (only when
  pinned) and per-record checkpoint inclusions from the anchoring
  block.
- **Pin plumbing:** a `--root-fingerprint` supplied only to pin a
  revocation statement no longer forces Phase 1 keyset mode in either
  verifier; keyset mode requires `--keyset` (or a pin without a
  statement). Both CLIs gained `--revocation-statement` and
  `--pinned-tsa-key`.
- **Runbook:** `docs/runbooks/key-compromise.md` — rotate under the
  root, publish the revocation, re-anchor, verify the outcome; root
  compromise itself is explicitly out of its scope and escalates.
- **Conformance vectors:** `docs/spec/vectors/f7-revocation-outcomes.json`
  (7 cases: all three outcomes, TSA proof, checkpoint proof,
  proof-after-compromise, legacy entry, tampered statement), generated
  by `scripts/generate-phase3-vectors.mjs` with test-only keys
  (private keys not retained), exercised by both verifiers' suites.

### Consequences
Honest records survive a compromise when — and only when — an
independent party (a TSA, or the checkpoint log) can be shown to have
seen them before the earliest exposure. Records without such proof
fail closed, as before. Residuals: pre-Phase-2 packages often have no
anchoring and only an unpinned timestamp, so their revoked-key
records will report invalid even if honest — the report says why, and
the remedy is more proof, never a later `compromisedAfter`. The
server-side `verifyEnvelope` helper in `src/server/crypto/signing.ts`
still rejects revoked keys outright for live gate decisions; the
three-outcome logic is a verifier-side, evidence-time judgement and
must not be used to authorise new actions.

## ADR 043: Evidence longevity — v3 draft algorithm identifiers, RFC 4998 renewal, ML-DSA design note (v23 Phase 3, F8, 2026-12-01)

### Status
IMPLEMENTED (v23 Phase 3, 2026-12-01) in the build tree, with the
coordination limit stated plainly: **the v3 schema is a DRAFT for
Phase 4 to freeze** — no v3 package is emitted (`export-v2.ts` still
emits `formatVersion: 2`), and nothing here is normative yet.

### Standards read first (2026-12-01, current texts)
RFC 4998 (Evidence Record Syntax, August 2007): §1.2 and §5 —
Timestamp Renewal (a new Archive Timestamp covers the old timestamp;
used when a TSA key/algorithm weakens or a TSA certificate nears
expiry; the archived data is not re-read) vs Hash-Tree Renewal (a new
Archive Timestamp covers all old Archive Timestamps AND the archived
data objects, re-hashed under a new hash algorithm; used when the
hash algorithm itself weakens; starts a new Archive Timestamp Chain
in an Archive Timestamp Sequence). FIPS 204 (ML-DSA, NIST, published
13 August 2024): parameter sets ML-DSA-44/-65/-87 (categories 2/3/5;
public keys 1312/1952/2592 bytes, signatures 2420/3309/4627 bytes),
pure vs pre-hash (HashML-DSA) variants, context strings up to 255
bytes, hedged signing.

### Decision
- **Algorithm identifiers (v3 DRAFT).** `docs/spec/v3-draft-schema.json`
  (marked `"status": "DRAFT — not frozen; Phase 4 freezes the v3
  spec"`): in v3, every hash field is an object `{alg, value}` and
  every signature field carries `alg`; the identifier registries list
  SHA-256/-384/-512 and Ed25519 (ML-DSA-65 reserved, design-only).
  Phase 3 implements F7 revocation semantics against v2 plus this
  draft, per the execution plan's coordination rule — Phase 4 freezes
  the normative spec and schemas from it.
- **Renewal (RFC 4998 model).** `src/server/proofspine/renewal.ts` +
  `aletheia renew-package` CLI: a renewal record
  (`aletheia.evidence-renewal-record/v1`) is a SEPARATE sidecar whose
  layers each bind the original package's exact byte hash (SHA-256)
  and canonical hash, link to the previous layer's core hash, and
  carry a fresh RFC 3161 timestamp over the layer core. A
  `timestamp-renewal` layer never re-hashes the package; a
  `hash-tree-renewal` layer additionally carries the canonical hash
  recomputed under SHA-384 or SHA-512. Renewal NEVER alters or
  re-signs the original: appending a layer to a changed package is
  refused, and both verifiers (`verifyRenewal` / `verify_renewal`,
  CLI `--renewal`) check the binding, the chain linkage, the re-hash,
  and the timestamp — which counts only with the TSA pinned out of
  band (`--pinned-tsa-key`, or `--tsa-root-fingerprint` for CMS).
- **ML-DSA: design only.** `docs/ML_DSA_DESIGN_NOTE.md`: hybrid
  ML-DSA-65 beside Ed25519 (ML-DSA-87 reserved for the root), pure
  ML-DSA with the existing purpose domains as context strings,
  dual-signature transition rules, custody/backend caveats, and the
  blocker that decides sequencing — the Python verifier is
  standard-library only and has no ML-DSA, so implementing signing
  before both verifiers can check it would break the
  verifiers-move-together rule. No ML-DSA code exists.

### Consequences
Archived packages gain a renewal path that extends their proof life
before TSA certificates expire or algorithms weaken, without touching
the original evidence (the renewal test proves the original bytes and
signatures are unchanged). v1/v2 packages keep verifying exactly as
before, with warnings. Residuals: renewal timestamps from the free
DigiCert/Sectigo endpoints inherit ADR 041's limits (not
eIDAS-qualified, no SLA); a renewal layer recorded with
`NO_TSA_CONFIGURED` is explicitly not proof, and verifiers reject it
as such.


## ADR 044: A spec strangers can implement — frozen v3 spec, profiles, whole-package fuzzing (v23 Phase 4, F9, 2026-12-01)

Status: IMPLEMENTED, with two stated limits: (1) real-root-signed verifier
release checksums are BLOCKED on the OWNER hardware-token ceremony (the
packaging + signing mechanism is built and exercised with a test root
labelled test-only); (2) "a stranger can implement it" is proven only by
the third-verifier human gate, which has NOT happened.

### Context
F9 confirmed: the spec was not normative, the conformance corpus was the
v19 100-vector v2 set, packages could verify `valid=true` while warning,
there were no verifier profiles, differential checking covered only
primitives, and verifiers were not released as single files with
root-signed checksums.

### Decisions
- **Normative spec.** `docs/spec/EVIDENCE_FORMAT_V3.md` is the frozen,
  normative v3 spec (MUST/SHOULD), covering canonicalization, signature
  domains including Phase 1 purpose domains, record schemas, chains,
  C2SP logs/checkpoints, keysets, the Phase 3 revocation statement
  format and three-outcome vocabulary, timestamps, the Phase 3 renewal
  record format, the step-by-step verification algorithm, and every
  error/outcome code either verifier can emit (§13 registry). The
  Phase 3 draft schema is marked SUPERSEDED; frozen JSON Schemas live
  in `docs/spec/schemas/`. The frozen spec does not diverge from the
  verifier behaviour delivered in Phases 1–3; the one behaviour the
  spec needed that the verifiers lacked — a JSON-token TSA key pinned
  out of band via `--pinned-tsa-key` counting as pinned (it previously
  warned unconditionally) — was implemented in BOTH verifiers in this
  change-set.
- **Vectors.** `docs/spec/vectors/v3-conformance-vectors.json`: 313
  cases (v19 v2 corpus positives under standard+legacy, per-envelope
  signature/payload/key/algorithm/purpose/signedAt mutations, structural
  and chain mutations, collection removals across the corpus, profile
  cases), released with `v3-conformance-vectors.sha256`. All keys are
  test-only, generated at generation time; no private keys retained.
  The Phase 2 fixture `f6-anchored-trusted-keys.json` was corrected
  (the manifest-signing key's purpose `checkpoint` → `release`): a
  fixture correction, not a behaviour change — both verifiers already
  agreed on the violation it caused.
- **Profiles in both verifiers.** strict = root pin + root-signed
  revocation statement no older than `--max-revocation-age-days`
  (default 30) + anchoring block; PASS/FAIL only, no warning state
  (every warning is promoted to an error; the synthetic-data disclosure
  is a pass-level notice, being a statement about the data, not a
  verification weakness). standard = previous behaviour. legacy =
  standard acceptance for v1/v2 with verdict `PASS WITH WARNINGS`,
  each warning naming what the package lacks. Every result gains
  `profile`, `verdict`, a one-line `oneLineVerdict`, and a
  plain-language `plainReport`.
- **Whole-package fuzzing.** `scripts/differential-check.mjs` keeps the
  seeded 10,000-case primitives check and gains a structure-aware
  whole-package section: 300 seeded structural mutations of a real
  package through BOTH verifiers (Python via
  `scripts/python-package-driver.py`); any disagreement on valid/error
  check-ids fails the check. CI already runs this script, so the
  section is wired into CI by construction. The first fuzz run found
  32 disagreements; all were real robustness divergences and were fixed
  in the verifiers (JS `eventHash` missing-field handling; JS
  evaluations/receipts cross-checks aborting on malformed records;
  Python manifest-entry keys, attestation sequence comparisons,
  unhashable keyIds, and evaluations/receipts cross-checks aborting on
  malformed records) — final run: 300 cases, 0 disagreements.
- **Release packaging.** `scripts/package-verifiers.mjs` emits
  single-file verifiers + `SHA256SUMS` + a root signature over them
  (`SHA256SUMS.sig.json`). Without `--test-root` it refuses: no real
  root exists. With `--test-root` it signs with a generated test root
  and labels every artefact TEST-ONLY.


## ADR 045: Step-up is never weaker than sign-in; distributed rate limiting (v23 Phase 5, F10, 2026-12-01)

- **Step-up requires the strongest enrolled factor.** `performStepUpAsync`
  now computes the factors sign-in would require for the account and
  demands all of them: TOTP enrolled → password AND a current TOTP code
  (password alone is rejected with `STEP_UP_MFA_REQUIRED`); passkey-only
  → a WebAuthn assertion for the `step_up` purpose. Pre-fix, a password
  alone always succeeded, so step-up was weaker than sign-in for every
  MFA user.
- **Failures are first-class.** A failed step-up (bad password, bad or
  replayed code, bad assertion) increments the distributed `stepup:user`
  counter, increments the account's sign-in lockout counter (locking at
  `loginMaxFailures` for `loginLockMinutes`), and writes
  `stepup.failed` (plus `stepup.lockout` / `stepup.locked` /
  `stepup.throttled` / `stepup.succeeded`) to the security log. Pre-fix,
  failed step-ups were invisible to both.
- **The Postgres-backed rate limiter now exists.** The prompt cited
  `src/server/http/pg-rate-limit.ts`; it did not exist — limiting was
  per-process memory. The module now exists and stores counters in the
  `rate_limit_counters` table (created by migration 007; one row per
  composite scope+key) inside store transactions, so every process
  sharing the database shares the limits. Scopes are separate per
  surface and key kind — `login:ip` (30), `login:account` (20),
  `stepup:user` (10), `totp:user` (20), `reset:ip` (20), `reset:email`
  (5) per 10 minutes — so one session's step-up failures can never
  consume the sign-in budget (per-user throttling). Covering sign-in,
  step-up, TOTP verification and password reset. ON by default;
  production refuses to start with it disabled
  (`ALETHEIA_RATE_LIMIT=off` is a production-gate violation).
- **Approvals record how the approver authenticated.** Approval and
  redaction-review records carry `authMethods` (session methods, plus
  `webauthn` when the decision carries an assertion — ADR 047). A new
  optional policy rule field, `approverMfaRequired`, lets a policy
  require a second factor for approvals to count: the gate (JS and the
  Python mirror) returns `APPROVAL_MFA_REQUIRED` for a password-only
  approval under such a rule. The field is optional in policy
  validation; existing policies are unchanged.

## ADR 046: Nobody is ever given another person's credential (v23 Phase 5, F11, 2026-12-01)

- **Enrolment links replace admin-chosen passwords.** Pending changes of
  kind `account/create` and `account/password` no longer carry a
  password or hash in any form: `requestPendingChangeAsync` rejects any
  payload containing `password`/`passwordHash`
  (`CREDENTIAL_IN_PENDING_CHANGE`). Applying a create mints the account
  with an unusable random password and issues a single-use enrolment
  token (SHA-256 stored, 7-day invite / 60-minute reset TTL); applying a
  password change issues a reset enrolment token only. The token is
  returned ONLY in the deciding administrator's response — never in the
  pending-change record, its summary, or the audit event — and the
  person sets their own password (or registers a passkey) through
  `POST /api/auth/enrol`, which records `user.enrolment_completed` with
  the person as actor. The admin UI and the admin routes were updated
  to match (no password fields remain).
- **CLI is behind the same wall.** `aletheia users add` no longer takes
  or prints a password: it creates the account unusable and prints a
  single-use enrolment link once. After bootstrap (users exist), the
  CLI refuses `users add` and `keys rotate|revoke` in production unless
  `--break-glass` is passed; break-glass prints a stderr banner and
  writes a signed `cli.break_glass` system-chain event anchored in the
  Phase 2 transparency log.
- **TOTP secrets are envelope-only.** The envelope path that existed
  when a KEK was configured is now the ONLY path: with no configured
  KEK the store uses a process-ephemeral KEK (development/test only) —
  plaintext is never written. Legacy plaintext rows are migrated on
  first load and by `migrateLegacyTotpSecretsAsync` (plaintext column
  cleared, envelope written). Production refuses to start without an
  explicit KEK. The README's stale claim that TOTP secrets are stored
  unencrypted is corrected in this change-set.

## ADR 047: Every "yes" carries the approver's own assertion (v23 Phase 5, F12, 2026-12-01)

- **Attestation verification completed per WebAuthn Level 3 §8** for the
  formats this server accepts: `none` (§8.7), `packed` self and x5c
  (§8.2, including the §8.2.1 certificate requirements, chain linkage
  and validity windows), `fido-u2f` (§8.6), `apple` (§8.8) and
  `android-key` (§8.4). `tpm` and `android-safetynet` are explicitly
  refused as unsupported rather than silently accepted. Registration
  stores the attestation format/type on the credential row and writes a
  signed `webauthn.credential_registered` system-chain event (payload
  includes the credential public key JWK) in the same transaction —
  registration is a logged, anchored event, and the event is the ONLY
  credential trust source the offline verifiers use.
- **Decision assertions.** Each approval, rejection and redaction review
  may carry the reviewer's WebAuthn assertion whose challenge is the
  decision digest: base64url(SHA-256 of the canonical
  `aletheia.decision-assertion/v1` object binding kind, action id,
  revision, payload hash, decision and reviewer id). Anyone can
  recompute the digest from the record's own fields. An assertion is
  REQUIRED when the reviewer has a registered credential, or when
  `ALETHEIA_REQUIRE_APPROVER_ASSERTIONS` is set; a present assertion is
  always verified server-side before the record is written.
- **Both verifiers check assertions offline, same change-set.** Core
  (JS) and Python (stdlib-only, including a pure-Python P-256 verify)
  gained the `approval.assertions` check: credentials are derived only
  from the package's signed registration events; assertions are required
  when any registration event is present, and always verified when
  present. (Requiring them under the strict profile as well was
  considered and dropped: it broke the Phase 4 strict contract for
  pre-assertion v1/v2 packages.) Done criterion, tested in
  `tests/integration/phase5-f10-f11-f12.test.ts`: an approval inserted
  without the approver's assertion fails BOTH verifiers with
  `APPROVAL_ASSERTION_MISSING`; the same records with valid assertions
  pass the assertion check in both. The field is specified as an
  addendum in `docs/EVIDENCE_FORMAT.md` (the frozen v3 spec is not
  edited).
- **Honest limit.** All tests use software P-256 keys. No hardware
  authenticator exists in this environment; a real-hardware passkey
  pass remains an OWNER human step and is not claimed here.


## ADR 048: Tenant isolation at every layer; per-matter keys; crypto-shred purge (v23 Phase 6, F13, 2026-12-01)

- **Tenant context on every request.** The HTTP layer resolves the
  signed-in user's tenant memberships (`user_tenants`) on EVERY
  authenticated request (`src/server/tenancy.ts`,
  `resolveRequestTenancy`) and attaches them to the request context
  and the session user — not only on gate/dispatcher paths as before.
  A user with no membership rows belongs to the seeded `default`
  tenant only (the semantics `snapshot-pg.ts` has always used; never
  membership everywhere). New matters are stamped with the creator's
  primary tenant, and writers stamp `tenant_id` on every tenant-scoped
  insert.
- **`canAccessMatterAsync` gains the tenant check.** The caller must
  be a member of the matter's tenant, on top of the ethical-wall /
  matter-ACL checks. There is NO administrator bypass for the tenant
  check (an admin of another tenant is a stranger to the matter);
  admins still bypass the ethical wall within their own tenant. Route
  helpers that lacked any matter check (matter ACL changes, legal-hold
  place/release) gained one, and the jobs list, admin holds list and
  job cancellation are tenant-filtered / tenant-checked.
- **Migration 015 (PG) / 011 (SQLite): `tenant_id` everywhere it was
  missing, ENABLE + FORCE RLS on every tenant-scoped table.** Scoped
  tables (24): matters, actions, action_revisions,
  release_authorizations, recommendations, approvals,
  approval_revocations, consents, consent_revocations,
  redaction_reviews, gate_evaluations, executions, export_receipts,
  replay_verifications, ledger_records, manifests, matter_acl,
  legal_holds, matter_data_keys, matter_content_copies,
  matter_purges, matter_purged_contents, contents, content_envelopes
  (the last two are hash-addressed with no tenant column; their
  app-role read policy keys off the referencing action's matter
  tenant, and inserts are ungated because `putContent` writes the row
  before the referencing action exists — an unreferenced contents row
  is an orphan blob no read path can reach).
- **The 012 fallback is REMOVED for the app role — stated explicitly.**
  Migrations 011/012 used
  `COALESCE(NULLIF(current_setting('aletheia.tenant_id', true), ''), 'default')`:
  an unset context saw the `default` tenant. Migration 015 recreates
  every app-role policy as
  `tenant_id = NULLIF(current_setting('aletheia.tenant_id', true), '')`:
  unset or empty context yields NULL, the comparison is never true,
  and the app role reads ZERO rows. 011/012 themselves are immutable
  (applied, checksum-recorded); 015 supersedes their policy bodies.
  The migrator keeps a permissive policy (DDL/purge role) and the
  auditor keeps read-all (independent verification spans tenants; it
  cannot write). FORCE RLS binds the table owner too, so a deployment
  whose application connects as the table owner (not `aletheia_app`)
  must be given policies for that role before applying 015 — the
  supported production shape is the `aletheia_app` role.
- **Tables left unscoped, each with its justification.** Identity /
  enrolment / administration plane — `tenants` (the registry itself),
  `users`, `user_roles`, `sessions`, `user_tenants`, `oidc_accounts`,
  `oidc_states`, `user_totp`, `webauthn_credentials`,
  `webauthn_challenges`, `password_reset_tokens`, `enrolment_tokens`,
  `pending_changes`: authentication must work before any tenant
  context exists, and one person may belong to several tenants; these
  rows hold no matter content. Policy plane — `policies`,
  `policy_versions`, `policy_activations`: institution-wide, referenced
  across tenants. Global configuration — `retention_policies` (one
  `matter` row). Operational infrastructure — `rate_limit_counters`,
  `security_log`, `mail_log`, `idempotency_records`: no matter
  content; keyed by user/scope, enforced at the application layer.
  Audit/transparency — `events`, `event_attestations`,
  `transparency_log_entries`, `transparency_checkpoints`: one
  hash-chained log per scope (the system scope included) and one
  cross-tenant Merkle log are the design; tenant binding is carried in
  the signed payloads and in the `events.tenant_id` audit column added
  by 015. Work queues — `outbox`, `scheduled_jobs` (both gain a
  `tenant_id` column for traceability but no app-role policy): a
  worker must DISCOVER pending work across tenants before any tenant
  is known; every downstream read/write re-derives and sets the
  tenant context from the execution's matter (`dispatcher-pg.ts`),
  and the user-facing lists are tenant-filtered at the route.
- **Envelope encryption is mandatory in production.** Production
  configuration refuses to start unless
  `ALETHEIA_CONTENT_ENCRYPTION=envelope` with a KEK. New content
  written for a matter also gets a copy sealed under a PER-MATTER data
  key (`matter_data_keys`, wrapped under the KEK — the
  `ContentKek` abstraction fed by the Phase 1 backend machinery's
  configuration surface; tested with the local/test backend, live
  cloud KMS is OWNER-account-blocked as in Phase 1).
- **Legacy plaintext rows are REPORT-ONLY (OWNER decision item 7).**
  `aletheia content-report` / `plaintextContentReportAsync` lists,
  per matter, the content hashes whose only copy is the plaintext
  `contents` row. NOTHING is deleted by the report, and no code in
  this change-set bulk-deletes evidence-bearing rows.
- **Retention purge is crypto-shredding.** `purgeMatterContentAsync`
  destroys the matter's data key (wrapped material overwritten, row
  marked destroyed), deletes the per-matter sealed copies, the legacy
  per-content envelopes and the plaintext rows for the matter's
  hashes, and keeps every hash and signed commitment. In the same
  transaction it records a signed `matter.content_purged` system-chain
  event, anchors that event in the Phase 2 transparency log (record
  kind `purge_event`), and writes the `matter_purges` /
  `matter_purged_contents` rows. Legal holds BLOCK the purge
  (`LEGAL_HOLD_ACTIVE`), as do an unexpired retention window and
  content shared with another matter. Evidence packages exported
  after a purge carry a `purgedContents` marker per shredded hash,
  bound by the signed manifest's `purgedContentHashes`; BOTH verifiers
  (moved together in this change-set) verify such a package and
  report the content as purged (`contents.purged`). Packages with no
  purged content are unchanged in shape.
- **Stated limits.** (1) The Postgres suite is not run locally (no
  local Postgres server): migration 022, FORCE RLS and the zero-rows
  property are covered by `tests/integration/phase6-f13-pg.test.ts`
  for CI. (2) On Postgres, RLS is defence-in-depth behind the
  application-layer check: the gate/dispatcher/record paths bind the
  tenant context inside their transactions (and now also matter
  creation and the export builder's writers stamp `tenant_id`), but
  pooled non-transactional reads cannot carry a transaction-local
  setting — the per-request tenancy the HTTP layer resolves is
  enforced at the application layer on every route regardless of
  database role. (3) The SQLite store has no RLS (documented since
  migration 009); the same application-layer check is its enforcement,
  and the purge/anchoring run there in the local tests.


## ADR 049: Pilots that test the real thing — per-institution provisioning, invite-only people, draft safe harbor (v23 Phase 7, F14, 2026-12-01)

- **Context.** The public demo's four accounts share one published password (`deploy/docker-compose.demo.yml`, `seed-demo`), so one visitor can draft and approve alone: separation of duties — the property a pilot exists to test — is untestable there. No pilot-provision command, rules of engagement, or red-team checklist existed, and SECURITY.md forbade the very probing a pilot invites, with no safe-harbor carve-out.
- **Decision — provisioner.** `aletheia pilot-provision <institution> [--advisor template|solomonai]` (`src/server/pilot/provision.ts`) implements the OWNER-approved defaults (2026-12-01, decision item 8): a separate database, keys and key service per institution (named in the provisioning record); four named accounts to start (1 caseworker, 2 reviewers, 1 auditor) created with unusable random passwords and issued **only** through Phase 5 single-use enrolment invite links — the provisioner never knows a usable credential; MFA mandatory for reviewers (TOTP minimum, passkey preferred — recorded in the provisioning record and enforced at the gate by the Phase 5 approver-MFA floor where a policy sets it); the seed is the same three synthetic matters as the public demo; instance lifetime is the pilot charter period, then export-and-destroy with a signed purge event (Phase 6 machinery). No shared passwords anywhere in a pilot instance.
- **Decision — advisor option (OWNER amendment, 2026-12-01).** The provisioner accepts template (default, unchanged) or the option presented to the user as **"SolomonAI (Anthropic-backed)"** (OWNER naming decision, 2026-12-01). Internal configuration stays `ALETHEIA_ADVISOR=anthropic`; the adapter id and the AdvisorSource kind ("anthropic") are **not** renamed, and provenance keeps showing the actual provider and model. The anthropic choice requires a key source at provision time — the institution's own `ANTHROPIC_API_KEY`, or the Replit AI Integrations variables mapped to `ANTHROPIC_API_KEY` / `ALETHEIA_ANTHROPIC_BASE_URL` — resolved **before** anything is provisioned: no key source means provisioning fails closed with a clear message and leaves no half-provisioned instance. Key values are never written to the repo, the provisioning record, or logs; the record states the advisor and the key-source **kind** only.
- **Decision — configuration name (OWNER decision, 2026-12-01).** An instance provisioned with the SolomonAI (Anthropic-backed) advisor is designated the **"SolomonAI Pilot"** configuration; the provisioning record states that name alongside the advisor and key-source kind. A template instance is the standard configuration (no special name). The pilot **program** keeps its existing name and framing — this names an instance configuration, not the program.
- **Decision — public sandbox.** The public demo stays as-is (template advisor, shared published password) for curiosity only, now with: a sign-in banner stating shared logins make separation of duties untestable there, and a scheduled reset mechanism (`deploy/reset-public-demo.sh`, guarded to the disposable demo, plus a weekly systemd timer) that wipes visitor changes and re-seeds.
- **Decision — safe harbor.** The OWNER-approved draft safe-harbor wording (decision item 4) is published in `docs/pilot/RULES_OF_ENGAGEMENT.md` as a **DRAFT marked PENDING LEGAL REVIEW** — the review has not happened and the carve-out in SECURITY.md states it is not in effect until it has. SECURITY.md was reconciled in this same change-set. A lawyer-facing memo (`docs/pilot/SAFE_HARBOR_LEGAL_REVIEW_MEMO.md`) accompanies the draft for the OWNER's review; the review/sign-off itself is the OWNER's.
- **Dry run, not a pilot.** The done criterion was executed as a dry run (`tests/integration/phase7-f14.test.ts`, report at `docs/pilot/DRY_RUN_REPORT_2026-12-01.md`): a fresh provisioned instance, three distinct synthetic people with distinct passwords set through enrolment invites, all 13 checklist items producing their expected results (PostgreSQL-only execution paths run as SQLite-harness gate-level equivalents, recorded honestly). No institution has been contacted or has agreed to anything; the anthropic advisor path is config-verified in this phase, not live-run (live evidence is the F15 Replit run of 2026-12-01).


## ADR 050: Engineering hygiene — no runtime SQLite file, reachability documented, supply chain pinned (v23 Phase 8, F15, 2026-12-01)

- **Decision — the runtime SQLite path is removed (done criterion).**
  `AppContext.db` is now `Database | null`: it is the test-only
  SqliteStore's database in SQLite test mode, and `null` in Postgres
  mode. `buildApp` and `initializeDeploymentAsync` no longer create or
  migrate a SQLite file at `config.dbPath` on the Postgres path, so
  production mode creates no SQLite file (proven by
  `tests/unit/phase8-f15.test.ts`). Tests that read the former assertion
  file were ported: SQLite-mode tests go through the harness `testDb()`
  accessor (same database, typed honestly); Postgres-mode tests read the
  supported store surface (`ctx.store`, `store.eventKeys`) or assert the
  file's absence — the stronger form of the old SQLite-zero counters
  (`tests/integration/v21-jobs-pg-gate.test.ts`,
  `tests/integration/pg-http-wiring.test.ts`).
- **Decision — `translateSqlForPostgres` stays, as an internal adapter
  detail (recorded remainder).** The prompt asked to replace it with
  plain Postgres SQL. The same SQL strings are executed by both store
  implementations (Postgres in production, the test-only SqliteStore in
  the harness), so removing the translation means forking every query
  into two dialects or dropping the SQLite test store — a rewrite of
  hundreds of call sites that this phase does not pretend to have done.
  What F15's done criterion required — no SQLite file in production —
  is done. The translator remains covered by
  `tests/unit/pg-store-translate.test.ts` and is documented in
  `src/server/db/store.ts` as the Postgres adapter's placeholder
  translation, not a runtime SQLite path.
- **Decision — all 11 authorization states stay, with reachability
  documented.** Analysis (code + tests, 2026-12-01): production code
  persists exactly four states — `authorized` and `denied` (minted by
  the gate, `execution-pg.ts`), `executing` and `executed` (consumption,
  same transaction). `draft` is in-memory only (persistence refuses a
  record without an evaluation id). `evidence_pending`,
  `evaluation_pending`, `released`, `verified`, `failed`, `revoked` are
  model-only: no production setter exists, but the pure machine and both
  DB trigger tables (migrations 009/011) mirror the full lifecycle, and
  the machine is the normative spec a staged gate would persist.
  Removing states would fork code from triggers and narrow the spec;
  instead the classification is recorded in code
  (`AUTHORIZATION_STATE_REACHABILITY`, pinned by tests) and here.
- **Decision — supply chain.** Every GitHub Action in every workflow is
  pinned to a commit SHA resolved with `git ls-remote` on 2026-12-01
  (peeled commit for annotated tags; tag named in a trailing comment).
  Dependabot (`.github/dependabot.yml`) proposes npm and Actions updates
  weekly. OpenSSF Scorecard runs as `.github/workflows/scorecard.yml`.
  The OpenSSF Best Practices badge is an application the OWNER submits;
  prepared answers/evidence are in `docs/OPENSSF_BEST_PRACTICES.md` and
  no badge is claimed.
- **Decision — CI proves what never ran.** Three jobs join Production
  CI: `compose-unmodified` (the shipped `docker-compose.yml`, no
  generated override, no `COMPOSE_FILE`), `playwright-full` (every
  script under `tests/e2e/` including the licensing slice and the
  WebKit probes, via `scripts/run-playwright-full.mjs`), and `a11y`
  (axe-core from the lockfile, `scripts/a11y-check-ci.mjs`). These are
  CI-route deliverables: their first green CI run is the evidence.
- **Decision — docs cut.** README reduced to about two screens with a
  claims audit (`docs/CLAIMS_AND_EVIDENCE.md`, 2026-12-01 section);
  dated status consolidated in `docs/STATUS.md`; v16–v21 reports/audits
  moved to `docs/archive/` (exception: the CI-generated
  `docs/V20_EVIDENCE_MATRIX.md` stays, because the CI `docs` job
  regenerates it in place); Port note (2026-12-02): the build tree's
  RFC-count correction (62 -> 31) and its `docs/rfcs/NOT_IMPLEMENTED.md`
  were NOT adopted — the registry on main holds RFC-001–062 plus newer
  package RFCs, so the correction was reversed for this port.
