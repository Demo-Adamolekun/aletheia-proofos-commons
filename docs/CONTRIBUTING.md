# Contributing — Aletheia ProofOS Commons v22

## The one rule

**Brain may improve; Proof Spine must authorize.** Any change that lets
an advisor, a client, or a shortcut authorize a release is wrong, no
matter how convenient. The gate decides only from database records in a
SERIALIZABLE transaction; the advisor writes `advisoryOnly`
recommendations and nothing else. If your change touches that boundary,
say so in the PR description and expect the strictest review.

## Before you open a PR

1. Read `START_HERE.md`, `docs/VERIFICATION.md`, and
   `docs/LIMITATIONS.md`. Know what is verified, what is blocked, and
   which defects were characterised and fixed in v22 (audit D1/D2/D4) and what remains open in `docs/LIMITATIONS.md`, before you touch it.
2. Read `docs/ARCHITECTURE.md` — especially the module boundaries and
   the architecture tests that enforce them
   (`tests/integration/architecture.test.ts`). A change that breaks a
   boundary test is a design discussion, not a test fix.
3. Check `docs/archive/V21_BASELINE_AUDIT.md` §5 (D1–D30) and §6 (B1–B8). If
   your change touches a listed deficiency, reference its ID.

## Workflow

```sh
npm ci --no-audit --no-fund   # frozen lockfile; never commit a lockfile change you did not execute
npm run validate              # lint + typecheck + build + full suite + Python verifier + security tests
```

- **Tests are load-bearing.** The full suite runs against a real HTTP
  server, a real database, and real keys. Do not mock the
  authorization code; the OIDC issuer mock is the labelled exception.
  New behaviour needs a test; a fix for a characterised defect needs
  the characterisation test flipped to expect rejection (see below).
- **Do not plead an unverified fact.** Never mark a verification row
  DONE on the basis of a plan, a placeholder, or another version's
  evidence. Update `docs/VERIFICATION.md` (status + evidence + verdict)
  in the same PR as the evidence, and cite the evidence file.
- **Do not weaken a gate silently.** The CI Trivy step fails on any
  unresolved CRITICAL/HIGH; coverage has line/branch floors; the
  double build must be byte-identical. If a gate must change, the PR
  says why, what compensating control exists, and who accepted it.
- **Migrations:** add new numbered files under `migrations/pg/`; never
  edit an applied migration (its SHA-256 is recorded and the server
  refuses to start on a mismatch). The SQLite `migrations/` tree is
  for the test harness only.
- **Secrets:** never commit a real credential, private key, or `.env`
  file. Test fixtures under `tests/fixtures/tsa/` are public
  certificates; drill private keys are never committed (the v21 zip
  contained 4 synthetic drill keys — they are not in this tree and
  must not come back).
- **Docs are part of the change.** If your change makes a doc stale,
  fix the doc in the same PR. ADRs in `docs/DECISIONS.md` are history:
  annotate supersession, do not rewrite them.

## Fixing a characterised defect (audit D1/D2/D4 pattern)

1. Read the characterisation test first. For an unfixed defect it
   asserts the vulnerable outcome; for D1/D2/D4 (fixed in v22) it now
   asserts the fixed outcome — use those as worked examples. Understand
   exactly what it proves.
2. Fix the code (both verifiers for D1; the CLI + verifiers for D2;
   the envelope AAD for D4).
3. Flip the test to expect rejection. The test name should keep its
   "KNOWN OPEN GAP" marker removed only when the fix is proven — do
   not rename a test to hide the gap.
4. Update `docs/VERIFICATION.md`, `docs/LIMITATIONS.md`, and
   `docs/THREAT_MODEL.md` (v22 addendum) in the same PR.

## What not to contribute

- Zero-knowledge proofs, blockchain anchoring, formal verification,
  or "trustless" claims — correctly absent, enforced by an
  architecture test. Propose them as research in
  `docs/ROADMAP.md` terms, not as shipped claims.
- A pnpm migration without a real committed `pnpm-lock.yaml`
  produced by an executed `pnpm install --frozen-lockfile`.
- A "production-ready" claim while any Tier A row is open.

## Review

PRs need a reviewer who did not write the change. Security-sensitive
areas (auth, crypto, gate, evidence format, key service) need a
reviewer who has read `docs/THREAT_MODEL.md` and
`docs/CRYPTOGRAPHY.md` §9. The release decision is the gate in
`docs/VERIFICATION.md`, not a PR approval.
