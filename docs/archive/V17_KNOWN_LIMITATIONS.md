# Known limitations and remaining work

v17 is an operational pilot, not a certified production system. This list is meant to be complete; if you
find something missing from it, that is a documentation defect.

## Not verified in the build environment

| Item | Status | What to do |
|---|---|---|
| Anthropic API adapter | Tested against a local stub of the documented response format only | One live request with your key (`docs/DEPLOYMENT.md` §6) |
| Docker image, compose file, systemd unit, Caddy example | Written, not executed (no Docker daemon or systemd available) | Build and run once in staging |
| Node.js versions other than 22.23.5 and 24.22.3 | `engines` says ≥ 22.13 because `node:sqlite` is unflagged from there. The test suite and the runtime smoke test were run on 22.23.5 and 24.22.3 (the build, browser test and mutation check on 22.23.5 only) | Run `npm test` on your target version |
| Browsers other than Chromium 157 (Playwright 1.63.0) | The browser verifier needs WebCrypto Ed25519 (current Chrome, Firefox and Safari) | The offline verifiers do not depend on the browser |
| Package lockfile | Could not be generated offline; `package.json` pins exact versions | Run `npm install` once and commit `package-lock.json` |

## Architectural limits

- **Single database file (SQLite).** Correct for one host with several processes; tested with two server
  processes and two dispatchers. Not designed for multiple hosts. `node:sqlite` is labelled experimental by
  Node.js 22 (its API is stable in practice, but watch the release notes). Moving to PostgreSQL means
  porting the triggers in `migrations/001_initial.sql` and replacing the database adapter.
- **Single institution per deployment.** No multi-tenancy. Run one instance per institution.
- **Keys on disk.** Encrypted at rest when a passphrase is set, but present on the application host. An HSM
  or KMS behind `KeyStore.sign` is the production recommendation (`docs/CRYPTOGRAPHY.md` §5).
- **No external anchoring.** Chain heads are signed but not published to an external log or timestamping
  authority, so a fully compromised server could rewrite history that was never exported.
- **Residual dispatch window.** Revocations that commit while a message is being sent cannot recall it
  (`docs/AUTHORIZATION.md` §6).
- **At-least-once delivery.** Receivers must honor idempotency keys. The file transport does. A send whose
  outcome is unknown (timeout, crash) is retried, or, if authorization was withdrawn meanwhile, halted with
  a receipt stating that the recipient may already have the document.
- **Database write access is full control.** The chain-attestation check catches rows written to the
  database without going through the application, but it is not a security boundary: the hash chain has no
  secret, so someone who can write the database can append matching events, and the result verifies.
  Signed chain heads in exported manifests and ledger records protect only history exported or sealed
  before the tampering. Signing or MAC-ing each event with a key held outside the database would raise the
  bar; it is not implemented.

## Product gaps

- **Authentication** is local email and password. No SSO (OIDC or SAML), no multi-factor authentication,
  no self-service password reset (administrators reset passwords, through the API only; the person must
  then choose a new password at sign-in).
- **Administrators control identities.** The administrator role cannot approve, review or draft, and
  cannot be combined with roles that can. But an administrator can create an account for a person who does
  not exist, or reset a real person's password, and act through it. A reset locks the real person out
  (they must notice), and every account change is in the system hash chain, but nothing prevents it. The
  fixes are single sign-on with multi-factor authentication, or a rule that a second administrator must
  confirm account changes; neither is implemented. Exported matter evidence does not include the system
  chain, so a verifier of one matter's package cannot see account changes.
- **Rate limiting** is per server process and in memory: at most 2 password checks run at once with 16
  waiting (more get 429), and 30 failed sign-ins from one address in 10 minutes block that address for the
  rest of the window. Behind a proxy this needs `ALETHEIA_TRUST_PROXY=true`, or one attacker can block
  sign-in for everyone. A reverse proxy with its own rate limits is still recommended.
- **Redaction scanning** is pattern-based for seven U.S.-centric identifier types. It handles common
  formats and look-alike characters (no-break spaces, Unicode dashes, fullwidth digits) but will miss
  identifiers written in words, split by invisible characters such as zero-width spaces, in other number
  systems than those mapped, or deliberately disguised, as well as names, addresses and case details; it
  will also flag harmless text. It is a safety net against accidents, not a control against a person who
  wants to leak data. The human redaction review is the control.
- **Evidence export is a GET request that records an event** (the manifest and an `evidence.exported`
  chain event). SameSite=Strict cookies stop other sites from triggering it; a same-site link or prefetch
  could create an extra export record, which is harmless but appears in the audit trail.
- **Consent** is recorded by staff with an evidence reference. There is no client-facing consent capture
  or e-signature.
- **Documents are plain text.** No file attachments, PDFs or templates with formatting.
- **No notifications** (for example, telling a reviewer an action awaits them).
- **No retention or deletion workflow.** Evidence tables are append-only by design. Legal retention
  limits and data subject requests need a policy and a tool that this version does not have.
- **Matter access** is not restricted per matter: any user with `matters.read` sees all matters in the
  institution.
- **Accessibility** follows good practice (labels, focus styles, text and glyph alongside color, reduced
  motion), but has not had a formal WCAG audit or screen-reader testing.
- **Internationalization**: English only.

## Things this system cannot do, by nature

See `docs/CRYPTOGRAPHY.md` §6. Evidence shows that records were signed, unchanged, consistent, and
deterministically decided. It cannot show that the facts recorded are true or that people acted well.
