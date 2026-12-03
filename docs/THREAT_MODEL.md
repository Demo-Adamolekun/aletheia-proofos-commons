**Addendum 2026-12-01 (v23 Phase 8, F15, ADR 050).** The last SQLite
artifact on the runtime path is removed: earlier builds created and
migrated a SQLite file at `config.dbPath` even with Postgres as the
system of record (kept, by its own comment, only as a test-assertion
surface). A stray writable database file beside the real system of
record is a confusion hazard — tooling or an operator could read or
seed the wrong store — so production startup now creates no SQLite
file at all (`AppContext.db` is null in Postgres mode; the SQLite
store survives only as a test-harness implementation, never built by a
production path). No threat-model claim changes: the gate, the stores,
and the trust boundaries above are unaffected.

---

**v23 Phase 7 addendum (2026-12-01, F14):** pilots now test the real
thing instead of the shared demo. Threat: a pilot run on the public
sandbox's shared password cannot test separation of duties at all —
one person can draft and approve alone — and a pilot instance whose
provisioner knows a usable credential repeats the F11 failure at
instance scale. Mitigations: `aletheia pilot-provision` creates a
per-institution tenant with its own database/keys/key-service named in
the provisioning record, four named accounts with unusable random
passwords completed only through Phase 5 single-use enrolment invites,
reviewer MFA recorded as mandatory, and no shared passwords; the
public sandbox is explicitly curiosity-only (banner + scheduled
reset). Threat: the optional live advisor leaks credentials or is
silently enabled — the Aletheia AI (Anthropic-backed) choice fails
closed at provision time with no key source, key values never enter
the record or logs, and provenance still names the real provider and
model. Threat: inviting red-team testing while SECURITY.md forbade it
— reconciled in this change-set, with the safe harbor published only
as a DRAFT pending the OWNER's legal review and stated as not yet in
effect. Residuals: reviewer MFA is a provisioning-record requirement
plus the Phase 5 policy floor, not yet a hard enrolment-time block for
credential-less reviewers (Phase 5 residual); the dry run's
PostgreSQL-only execution paths were exercised as SQLite-harness
gate-level equivalents (CI route for the Postgres suite).

**v23 Phase 6 addendum (2026-12-01, F13):** tenant isolation no longer
stops at the gate. Threat: a signed-in user of one tenant (up to and
including an administrator of another tenant) reads or acts on another
tenant's matters through ordinary routes, because only the gate and
dispatcher ever set the tenant context and `canAccessMatterAsync` had
no tenant check. Mitigations, in layers: the HTTP layer resolves the
caller's tenant memberships on EVERY authenticated request
(`src/server/tenancy.ts`); `canAccessMatterAsync` denies non-members
with no administrator bypass; every tenant-scoped table (24, listed in
ADR 048) carries `tenant_id` with ENABLE + FORCE row-level security,
and the app role's policies no longer fall back to the `default`
tenant — an unset or empty context reads ZERO rows (migration 022).
Threat: content that can never be deleted because the evidence hashes
must survive. Mitigation: per-matter data keys wrapped by the KEK
(envelope encryption is mandatory in production — production refuses
to start without it); retention purge is crypto-shredding (destroy
the matter key, delete the sealed copies and the legacy plaintext
rows for that matter only), with a signed, transparency-log-anchored
purge event; legal holds block the purge. Legacy plaintext rows are
reported, never bulk-deleted (OWNER decision item 7;
`aletheia content-report`). Residuals: the Postgres RLS layer is
defence-in-depth behind the application-layer check (pooled
non-transactional reads cannot carry a transaction-local setting —
see ADR 048); the identity/policy/infrastructure tables listed in
ADR 048 are global by design; the live cloud KMS backend for the KEK
remains OWNER-account-blocked (Phase 1), so the KEK path is tested
with the local/test backend.

**v23 Phase 5 addendum (2026-12-01, F10/F11/F12):** every "yes" is now
traceable to a person, not to the server. Step-up authentication is
never weaker than sign-in (TOTP enrolled means password AND code;
passkey-only means an assertion), failed step-ups are security-logged
and count toward the account lockout, and rate limiting is
database-backed with per-surface, per-key scopes (`login:ip`,
`login:account`, `stepup:user`, `totp:user`, `reset:ip`, `reset:email`)
so one session cannot starve everyone's sign-ins — the earlier
"per-process, not distributed" residual gap is closed (ADR 045).
Administrators can no longer know another person's credential: account
creation and resets issue single-use enrolment links, pending changes
refuse any password/hash payload, CLI account/key commands are behind
the two-administrator flow or a break-glass flag that writes a signed,
anchored system event, and TOTP secrets are envelope-encrypted only
(legacy plaintext rows migrated; production refuses to start without a
KEK) (ADR 046). Approvals, rejections and redaction reviews carry the
reviewer's own WebAuthn assertion over the decision digest; credential
registration is a signed system-chain event; BOTH offline verifiers
check assertions, so an approval inserted straight into the database
fails verification in both (ADR 047). Residuals: `tpm` and
`android-safetynet` attestation are not verified (refused, stated in
the server); all Phase 5 tests use software P-256 keys — no hardware
authenticator has been tested, and a real-hardware passkey pass is an
OWNER human step; a reviewer with NO registered credential can still
approve without an assertion unless the deployment sets
`ALETHEIA_REQUIRE_APPROVER_ASSERTIONS` or the policy floor
(`approverMfaRequired`) — passkeys are the default for reviewers, not
yet a hard requirement for credential-less accounts.

**v23 Phase 4 addendum (2026-12-01, F9):** the spec is now normative and
frozen (`docs/spec/EVIDENCE_FORMAT_V3.md`, ADR 044), so verifier behaviour
can no longer drift silently from a document nobody can implement from:
313 conformance vectors pin the behaviour, and structure-aware
whole-package fuzzing (300 seeded mutations through both verifiers, in
CI via `scripts/differential-check.mjs`) fails the build on any
disagreement — its first run found and fixed 32 real divergences where
malformed packages aborted one verifier instead of failing cleanly.
Strict profile removes the "valid with warnings" ambiguity for
high-assurance use (root pin + fresh revocation statement + anchor,
PASS/FAIL only). Residuals: "a stranger can implement it" is NOT yet
proven — the third-verifier human gate has not happened; verifier
release checksums are signed only by a test root until the OWNER
hardware-token ceremony produces a real root.

**v23 Phase 3 addendum (2026-12-01, F7/F8):** revocation no longer
erases honest history. Root-signed revocation statements carry
`compromisedAfter`; both verifiers report three outcomes and accept
"valid before compromise" only on independent proof (a pinned TSA
token, or inclusion in a checkpoint from before that time) — a
self-asserted `signedAt` is never proof, so a compromised key cannot
backdate its way back to validity (ADR 042). Residuals: records with
no pre-compromise proof fail closed even if honest; the statement is
only as trustworthy as the root, and no real root key exists yet
(OWNER hardware-token ceremony pending). Evidence longevity: renewal
layers (RFC 4998 model) re-timestamp the unchanged package — renewal
never alters or re-signs the original, and an untimestamped or
unpinned renewal layer is not proof (ADR 043). ML-DSA is design-only
(`docs/ML_DSA_DESIGN_NOTE.md`); Ed25519 remains the only implemented
signature algorithm, so the quantum-adversary threat to long-lived
evidence is mitigated by the hybrid design plan and by renewal, not
yet by an implemented post-quantum signature.

**v23 Phase 1 addendum (2026-12-01, F4/F5):** signing now routes through
the signer seam with a production guard at every construction site (file
keystore test-only; ADR 037), and keys are purpose-separated under an
offline root whose keyset statements both verifiers validate against a
pinned root fingerprint (ADR 038). Residuals: no real root key exists yet
(OWNER hardware-token ceremony pending, docs/runbooks/root-ceremony.md);
the AWS KMS adapter is stub-tested only (live test blocked on the OWNER's
AWS account); the demo's SoftHSM key service is software, labelled
demo-only, not an HSM.

**v23 Phase 2 addendum (2026-12-01, F6):** every signed record's hash is
appended to an append-only Postgres transparency log in the same
transaction that writes it (migration 020); C2SP checkpoints are signed
every 5 minutes by default even when nothing changed (heartbeat), are
timestamped by two RFC 3161 TSAs in production (fail-closed), and are
published from CI to a separate public checkpoint repository
(operator-adjacent — ADR 041). A history rewrite is therefore caught by
any verifier holding an earlier published checkpoint, even if the log
is rebuilt and re-signed. Residuals, stated plainly: **no independent
witness operators exist yet** (format + verification built; Phase 7
recruits them), so a fully compromised operator who also controls the
checkpoint repo could fork undetected; the free DigiCert/Sectigo TSA
endpoints are **not eIDAS-qualified** and carry no SLA; the Postgres
log parts are CI-tested, not run locally (no local Postgres server).
**Correction (2026-12-02, WP2/WP3):** the Phase 1 addendum above
described the guard's placement, not where release records were
signed. As landed (cb28547), release records were still signed with
the file keystore in production and Production CI runs #141/#142
failed. Since PR #1 (merged 2026-12-02, ADR 039): all release records
sign through the key service via the startup-built `releaseSigner`;
the file keystore opens verify-only in production; startup asserts on
the signer actually built. Purpose separation is the certification
model (ADR 038) but is **not** claimed for tree heads or revocation
lists today — the key service's working key is multi-purpose, and no
dedicated checkpoint- or keyset-purpose working key exists yet.

**v18 development addendum:** The v17 threat model below describes the pre-v18 design. This increment now signs matter-chain events with a distinct file-based Ed25519 key and checks them before release and dispatch. Thus a database writer **without access to the event-signing private key** cannot create convincing new matter events. The v17 system scope, host compromise, local identity takeover and lack of external anchoring remain exposed. See `docs/EVENT_ATTESTATIONS_V18.md`.

**v19 addendum (Workstream 5):** password reset is now self-service (see `docs/AUTHORIZATION.md` §8):
enumeration is blocked by generic responses; token theft is bounded by hashed storage, 60-minute
expiry, single use and supersede-on-reissue; mail interception depends on the SMTP transport being TLS
(`ALETHEIA_SMTP_TLS`) — a plaintext SMTP relay would expose reset links in transit, so `off` is for
localhost/Mailpit only. The metrics endpoint (`GET /api/metrics`) requires `audit.read`; it exposes
route templates and counts only, never paths with identifiers. Envelope encryption
(`src/server/crypto/envelope.ts`) protects stored content at rest only while the KEK is held separately
from the database, and it is partial: the plaintext `contents` row is still written, so it does not yet
reduce the exposure of a database copy. Retention holds block a future purge at the domain layer
(`assertNotUnderHold`), but there is no purge path to attack yet. The PostgreSQL adapter runs gate
transactions at SERIALIZABLE with retry, and since the v21 full cutover (ADR 020) the production gate runs on PostgreSQL, not SQLite — there is no SQLite runtime path. [v22 correction: this addendum previously said "the production gate still runs on SQLite"; that was true in v19 and is false since v21.] The Postgres
roles (`aletheia_app` / `aletheia_migrator` / `aletheia_auditor`) are proven by
`scripts/postgres-check.mjs` and by the v21 deployment test (55/55 via containerd), not by a production deployment — `docker compose up` has still never run.

**v22 addendum (2026-11-27, baseline audit — `docs/V21_BASELINE_AUDIT.md`):** two
threat-model rows below are now known to be weaker than stated, and one
addendum above was corrected:
- **T8 (evidence altered after the fact) — v22 update:** the D1/D2
  weaknesses are FIXED in code (see the v22 addendum below). The v2
  manifest now commits to its embedded revocation list
  (`revocationListHash`), both verifiers reject a swapped list and
  union (never replace) an external list, and `aletheia verify-chains`
  requires a valid attestation for every non-legacy event with ledger
  anchoring. Residual: v21-era exports carry an unbound list (verifiers
  warn, list still applied after signature verification). **Update
  2026-11-27 (validator): the CLI `verify-chains` path HAS now been
  executed end to end** (CLI test ok 51, "FIXED-IN-v22, D2"; full node
  suite on Postgres green — `BUILD_VALIDATION.json`).
- **T2/T11/T17 scope gaps (audit D5–D8, MED) — FIXED in v22 code:**
  step-up is now required on finalize, ACL grant/revoke, retention /
  legal-hold changes, and TOTP verify/disable; login revokes prior
  sessions; an OIDC token omitting `email_verified` is rejected
  (`OIDC_EMAIL_UNVERIFIED`); consent revoke is restricted to the
  recording staff member. Pure-path tests pass under bun; **update
  2026-11-27 (validator): the PG-guarded finalize test HAS now run** —
  it is part of the full node suite on Postgres (574 tests, 573 pass /
  0 fail / 1 skipped; `BUILD_VALIDATION.json`).
- **T10 note:** the matter-event key-service cutover is DONE (ADR 020/021);
  the release-signature keystore is still file-based by design and outside
  the production guard. The v19 addendum's SQLite sentence above was
  corrected in v22. **Update (2026-12-02):** the file-based sentence is
  superseded — since PR #1 (ADR 039), release signatures in production
  come from the key service through the `releaseSigner`, and the file
  keystore is verify-only in production.

# Threat model

## Assets

1. **Release authority**: the ability to make the institution send a document to a client, third party or agency.
2. **Client data**: matter descriptions, documents, consent records.
3. **Evidence integrity**: the ability to show later, to outsiders, what was decided and why.
4. **Signing key**: whoever holds it can create evidence that verifies.

## Trust boundaries and who is trusted for what

| Party | Trusted to | Not trusted to |
|---|---|---|
| Browser / API client | Nothing beyond authenticating as a user | Supply any authorization fact; choose the reviewer; pick the policy; mark anything approved |
| Caseworker | Draft matters and actions, record consent evidence truthfully | Approve or redaction-review their own work |
| Reviewer | Exercise professional judgment when approving | Approve or review their own proposals; act after losing the role |
| Administrator | Manage people, policy versions and keys; not to impersonate the people they manage (see "Not defended") | Approve, review or draft: the role has no such permissions, cannot be combined with roles that do, and no policy may name it as approver or reviewer. The administrative execution route still requires the gate |
| Advisor (template or AI model) | Nothing. Output is untrusted text | Create actions, approvals or authorizations |
| Server host, database and operator | Run the code faithfully; protect the key | (Out of scope as an adversary. See "Not defended" below) |
| External verifier | Nothing; verification needs no trust in them | — |

## Threats addressed, with controls and tests

| # | Threat | Control | Evidence |
|---|---|---|---|
| T1 | Caller asserts approval or consent (v16 defect) | Gate inputs built only from stored records; strict body schemas reject assertion fields | `acceptance-attacks` §1–3, `architecture.test.ts` |
| T2 | Forged approval: wrong person, wrong role, self-approval, a row inserted without the application | Identity from session only; role checked now; separation of duties; chain-attestation consistency check (not a boundary against database write access, see below) | §2, §4 |
| T3 | Stale authority: expired, revoked, older revision, older policy | Approvals bound to revision, payload hash, policy version and expiry; revocations checked at evaluation and dispatch | §5, §6, §8, §11 |
| T4 | Bypass through another route, admin route or job | Single execution function; DB triggers require a PERMIT evaluation; route sweep | §10, §11 |
| T5 | Race conditions and duplicates | SERIALIZABLE PostgreSQL gate transactions (retry on serialization failure), unique constraints, idempotency keys, dispatch re-check, leases | §12, `multiprocess.test.ts` |
| T6 | Sensitive data released by accident | Human redaction review bound to the payload hash; automated scan (common formats and look-alike characters, linear-time patterns) as a safety net; blocking categories | §7; `redaction-performance.test.ts` |
| T7 | Policy loosened or tampered with | Admin-only, immutable versions, hard floors, integrity check, approvals bound to version | §8 |
| T8 | Evidence altered after the fact | Ed25519 signatures, canonical hashing, hash chains, signed manifest, two independent verifiers | `evidence-tamper.test.ts` (18 modifications); `review-findings.test.ts` (ambiguous JSON, duplicated records, unsigned additions) |
| T9 | Forged evidence package with the attacker's own key | Verifiers refuse embedded keys unless explicitly told; key IDs must derive from keys | `evidence-tamper` "key trust" |
| T10 | Key compromise | Revocation makes every signature from that key fail; rotation destroys old private keys; no active key means fail closed | `fail-closed.test.ts`, `cli.test.ts` |
| T11 | Session theft and CSRF | HttpOnly SameSite=Strict cookie, per-session CSRF token, JSON-only bodies, idle and absolute expiry, revocation on logout or disable | `security.test.ts` |
| T12 | Password guessing, sign-in floods | scrypt off the main thread with bounded concurrency; account lockout; per-address failure limit; uniform error message | `security.test.ts`, `review-findings.test.ts` §8 |
| T17 | Account takeover by password reset | A password set by anyone but its holder must be replaced before any other use, which locks the real person out; resets are recorded in the system chain | `review-findings.test.ts` §2 |
| T13 | Injection (XSS, SQL) | React escaping, strict CSP without inline script, parameterized SQL everywhere | CSP checked in E2E (no violations); code review |
| T14 | Information leakage in errors | Stable codes; generic 500 with request ID; no stack traces | `security.test.ts` |
| T15 | AI output used as authority | Recommendations are inert records; output schema-checked; no path from advisor to execution | `advisor.test.ts`, `architecture.test.ts` |
| T16 | Infrastructure failure produces false success | Fail closed on database, key and policy unavailability; no "delivered" without a signed receipt | `fail-closed.test.ts` |

## Not defended (stated plainly)

- **A malicious or compromised server operator.** Someone with root on the host can read the private key
  (unless it is in an HSM), modify the code, or rewrite the database, including rebuilding hash chains.
  Signed chain heads in manifests and ledger records make *already exported* history tamper-evident.
  They cannot stop a compromised server from signing new false records. Mitigations: HSM or KMS keys, and
  external anchoring of chain heads (`docs/CRYPTOGRAPHY.md` §5).
- **Dishonest users acting within their authority.** A reviewer who approves something wrong produces a
  valid approval. The system makes that approval attributable; it does not make it correct.
- **A dishonest administrator.** Administrators create accounts and reset passwords, so one can create an
  account for a person who does not exist, or take over a real person's account, and act through it. v17
  makes a takeover visible to the victim and records every account change, but does not prevent either
  (`docs/AUTHORIZATION.md` §5; `docs/KNOWN_LIMITATIONS.md`).
- **Anyone with database write access.** Beyond the operator case above: the chain-attestation check
  is a consistency check, and the event chain has no secret, so database write access is enough to add a
  record together with a correctly linked event.
- **Deliberate disguise of identifiers.** The redaction scan catches common formats; a person who wants to
  leak an identifier can write it in a form the scan does not recognize. The human review is the control.
- **False facts.** Consent "evidence references" and matter descriptions are typed by people.
- **Network attacker against an HTTP deployment.** Production must run behind TLS
  (`ALETHEIA_COOKIE_SECURE=true`, HSTS). The development defaults are for localhost.
- **Denial of service.** There is basic login throttling via lockout and request size limits; there is no
  rate limiting per IP address. Put a reverse proxy with rate limits in front.
- **Residual dispatch window.** See `docs/AUTHORIZATION.md` §6.
