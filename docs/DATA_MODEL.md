# Data model — Aletheia ProofOS Commons v22

**System of record:** PostgreSQL 16. Schema in `migrations/pg/`
(001–010 + `roles.sql`); checksums recorded in `schema_migrations`
at apply time — if an applied migration file later changes, the server
refuses to start. There is no pg `005`: `005_v19_evidence.sql` exists
only in the SQLite test tree (`migrations/`) and was never ported;
`postgres-check` reports 9 migrations 001–010. The SQLite tree
(`migrations/001–008`) is for the test harness and the SQLite→Postgres
migration tool only; it is not a production schema.

The SQLite→Postgres migration tool (`scripts/migrate-sqlite-to-postgres.mjs`)
copied **41 tables hash-verified, ok=true; idempotent re-run ok;
dry-run ok** on the final v21 tree
(`evidence/v21/sqlite-to-pg*.json`).

## Roles (least privilege, `migrations/pg/roles.sql`)

| Role | Used by | Grants |
|---|---|---|
| `aletheia_app` | Web/worker processes (`ALETHEIA_POSTGRES_URL`) | CRUD on application tables only; **no UPDATE/DELETE on the 17 append-only tables** (enforced by `008_v21_app_role_hardening.sql`); no DDL; no `BYPASSRLS`; no superuser |
| `aletheia_migrator` | `npm run db:migrate`, `scripts/postgres-check.mjs` (`ALETHEIA_POSTGRES_MIGRATOR_URL`) | Applies `migrations/pg/*.sql` only; owns the schema objects it creates |
| `aletheia_auditor` | Independent verification (hash chains, exports) | Read-only: SELECT on all application tables; cannot write anything |

Apply `roles.sql` in **two passes** on an empty database: CREATE ROLE
first, then migrations as migrator, then the GRANT block again (the
grants assume the tables exist). `roles.sql` ends with a conditional
(existence-checked) REVOKE block making it order-safe — re-running it
after `008` does not re-grant UPDATE/DELETE on append-only tables.

## Tables (41)

| Table | Purpose |
|---|---|
| `users`, `user_roles`, `sessions` | Local identity; roles are `admin`, `caseworker`, `reviewer`, `auditor`; admin cannot be combined with any other role |
| `user_totp`, `password_reset_tokens`, `rate_limit_counters` | TOTP MFA (replay guard), password reset (SHA-256-hashed tokens, 60-min expiry, single-use), per-address login failure counting |
| `oidc_accounts`, `oidc_states` | Generic OIDC account linking + state/nonce |
| `webauthn_credentials`, `webauthn_challenges` | WebAuthn (software P-256 only) |
| `matters`, `matter_acl` | Matters + per-matter ethical walls / ACLs |
| `contents`, `content_envelopes` | Payload bodies (SHA-256-addressed) + optional envelope-encryption rows. **Plaintext `contents` row is still written alongside the envelope** |
| `recommendations` | Advisor output — immutable, `advisoryOnly`; never an authorization |
| `actions`, `action_revisions` | Proposed releases + their revision history |
| `approvals`, `approval_revocations` | Human approvals, bound to action revision + payload hash + policy version + expiry; revocations checked at evaluation and dispatch |
| `consents`, `consent_revocations` | Consent records + revocations |
| `redaction_reviews` | Human redaction review bound to the payload hash |
| `policies`, `policy_versions`, `policy_activations` | Immutable policy versions + activation; hard floors enforced |
| `pending_changes` | Two-person approval for account/role/policy/key changes |
| `gate_evaluations` | Every release-gate decision (PERMIT/DENY) with its reasons and exact inputs |
| `executions`, `outbox` | Protected executions + dispatch outbox (lifecycle tables the dispatcher must UPDATE — excluded from the append-only revoke list) |
| `scheduled_jobs` | Scheduled releases |
| `export_receipts` | Delivery outcomes, bound to the authorizing + dispatch-time evaluations |
| `decision_receipts` | Decision outcomes' receipts, bound to the authorizing evaluation and the chain head at issuance |
| `replay_verifications` | Auditor/reviewer replays proving a recorded decision follows from its recorded inputs |
| `ledger_records` | Matter-close seals: hash-chain head + every evaluation and receipt |
| `manifests` | Evidence-export manifests (hash of every item + chain head) |
| `events`, `event_attestations` | Signed hash-chained matter + system events and their detached Ed25519 attestations. There is NO separate `matter_events` table — matter events are `events` rows with scope `matter:<id>` |
| `legal_holds`, `retention_policies` | Legal holds (one active hold per matter; 409 on a second) + retention policy (default 7 years) |
| `idempotency_records` | Idempotency keys for exactly-once execution |
| `mail_log` | Mail delivery log (`status = 'sent'`) |
| `security_log` | Security events (failed logins, lockouts, resets) without leaking secrets |
| `schema_migrations` | Applied-migration checksums (see header) |

## Append-only enforcement

17 tables are append-only for the app role (see the roles table):
`contents`, `recommendations`, `action_revisions`, `policy_versions`,
`policy_activations`, `approvals`, `approval_revocations`, `consents`,
`consent_revocations`, `redaction_reviews`, `gate_evaluations`,
`export_receipts`, `replay_verifications`, `ledger_records`,
`manifests`, `events`, `event_attestations`. DB triggers enforce the
append-only rule, and the app role's UPDATE/DELETE on them is revoked
(42501 if attempted — proven in the v21 retention drill). The
`executions`/`outbox` tables stay writable because the dispatcher must
UPDATE them.

**Scope honesty:** append-only in the database is not a boundary
against the database operator. A hash chain alone does not stop a
host compromise from rebuilding chains; tamper-evidence to outsiders
comes from signed chain heads in exported manifests and ledger
records. See `docs/CRYPTOGRAPHY.md` §3 and `docs/THREAT_MODEL.md`
"Not defended".

## Hash chains and attestations

- Every matter event and system event is hash-chained
  (`prev_hash` links, contiguity enforced) and carries a detached
  Ed25519 attestation in `event_attestations`, signed by the key
  service in production (ADR 020/021). Gate attestations are signed
  *inside* the SERIALIZABLE gate transaction — a documented residual
  (ADR 020), because the event sequence is only known inside the
  transaction.
- The release gate runs in SERIALIZABLE transactions with retry on
  40001/40P01/23505 (retry budget 8, jittered backoff — ADR 022).
  PERMIT-gated `executions`/`outbox` inserts are enforced by DB
  triggers; without a gate, protected actions return 503
  `POSTGRES_GATE_UNAVAILABLE`.
- **Fixed in v22 (audit D1/D2, HIGH — code fixed, pure paths executed under bun; PG/CLI paths not yet executed):** the v2 evidence manifest now commits to its embedded revocation list via `revocationListHash` (SHA-256 of the canonical list JSON, `src/server/proofspine/export-v2.ts`), and both verifiers reject a swapped list (`revocation.binding`) and union an external list instead of letting it replace the embedded one; `aletheia verify-chains` now requires a valid attestation for every non-legacy event and anchors chain heads to signed ledger records. Residual: v21-era exports carry an unbound list — the verifiers warn and still apply it after signature verification, so a swapped list cannot be detected for those legacy packages (re-export binds them).

## Lineage Packets (RFC-074, Concordance)

A Lineage Packet is one sealed, hash-chained record per significant
output (`src/server/domain/lineage-packet.ts`): scope (tenant, matter,
artifact and version, stage, RFC-066 correlation identifier), input
lineage (source hashes, RFC-067 snapshot hash, configuration
reference), advisory lineage (recommendation, RFC-064 trace, RFC-073
package, RFC-016 stress-test record — absent elements recorded as
nulls, and the nulls are covered by the packet hash), human lineage
(draft revisions, approval or override record), the output hash, the
event-sequence span, and the hash of the previous packet for the same
artifact. Packets are cited, not carried: they hold hashes and
references only, and the records they cite remain the evidence. A
packet proves nothing by itself and authorises nothing; it is not a
second ledger — the event log remains the sole sequence authority.

Packets persist in the append-only `lineage_packets` table
(`migrations/039_lineage_packets.sql`; PostgreSQL
`migrations/pg/046_lineage_packets.sql`), written through
`src/server/domain/lineage-packet-store.ts`, whose append checks the
per-artifact chain head transactionally: an append naming a stale
previous-packet hash is refused, and sealed reads fail closed on a
tampered row. Packet contents are matter-confidential; only the
existence-and-recomputation fact for a released artifact may ever be
public.

## What is NOT in the database

- **Private keys.** Matter-event signing keys live in the key service
  (SoftHSM2/HSM token), never in the app process or the database. The
  release-signature keystore is file-based by design
  (`ALETHEIA_KEY_DIR`, passphrase-encrypted PKCS#8).
- **The transparency log.** There is no Postgres table for it; it is a
  signed JSON file under the data dir (RFC 9162-style Merkle log with
  inclusion/consistency proofs). External anchoring beyond the log
  itself is NOT DONE — the live TSA timestamps a tree head locally
  only.
- **Plaintext secrets at rest (aspiration vs reality).** TOTP secrets
  are envelope-encrypted when a KEK is configured, but legacy
  plaintext rows persist and the envelope AAD is a constant not bound
  to the owner (audit D4). Content envelope encryption writes the
  plaintext row alongside the envelope. Neither reduces the exposure
  of a database copy yet.
