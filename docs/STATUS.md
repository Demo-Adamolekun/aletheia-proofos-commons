<!-- SPDX-License-Identifier: MPL-2.0 -->
# Status — 2026-12-01

**Aletheia ProofOS Commons is a development build (v22.0.0 + v23 phase
work in progress). It is not production-ready. Synthetic data only.**

This page is the dated, single-page status. It supersedes status prose
scattered through older documents; those documents keep their own dates.

## What is verified, and how

- **Release gate:** default-deny, decisions from stored records only,
  separation of duties, SERIALIZABLE gate transaction, dispatch
  re-check. The acceptance-attack suite passes on Postgres in CI
  (Production CI, green runs recorded in `docs/VERIFICATION.md`).
- **Offline verification:** evidence packages verify with two independent
  verifiers (JavaScript and Python, standard library only) that agree on
  the conformance corpus; a one-field tamper is rejected by both
  (`docs/VERIFICATION_DEMO.md`).
- **v23 phase work (Phases 0–8, 2026-12-01):** license headers MPL-2.0
  with CI lint (F1); public claims corrected, self-score removed (F3);
  signing routed off the app host through a key service with
  purpose-separated keys under an offline root design (F4/F5, ADR
  037/038 — the root-key ceremony is an OWNER physical act, pending);
  continuous anchoring with published checkpoints (F6); revocation with
  `compromisedAfter` three-outcome verdicts (F7/F8); a frozen v3 spec
  with 200+ vectors and strict/standard/legacy profiles (F9); MFA
  step-up, invite-only credentials, approver assertions (F10–F12);
  tenant isolation and crypto-shred purge (F13); per-institution pilot
  provisioning (F14); engineering hygiene (F15, ADR 048).
- **Engineering hygiene (F15, 2026-12-01):** production mode creates no
  SQLite file (proven by `tests/unit/phase8-f15.test.ts` locally; the
  Postgres-mode wiring tests assert the file's absence in CI); all
  GitHub Actions pinned to commit SHAs; Dependabot and OpenSSF
  Scorecard workflows added; new CI jobs for the unmodified shipped
  compose file, the full Playwright suite as shipped, and axe-core
  accessibility checks — these jobs are CI-route: their first green run
  is the evidence, and no local run is claimed for them. The axe-core
  check itself ran locally on 2026-12-01: 0 violations on the scanned
  pages (`scripts/a11y-check-ci.mjs`).
- **AI advisor (Aletheia AI):** the Aletheia AI advisory layer was exercised
  live on 2026-12-01 through its Anthropic adapter (Replit AI
  Integrations route), model claude-sonnet-5-5, provider request id
  msg_011ChbWmfqu4eJnPf8qntaBY, contract-valid output; a direct
  api.anthropic.com call with an owner-held key has not been exercised.
  The public demo runs the template advisor.

## What is not done

- **Human gates (all pending, OWNER-engaged):** independent cryptography
  review, penetration test, human screen-reader audit, third verifier,
  three pilot institutions. No outside assurance exists yet.
- **OWNER acts pending:** root-key ceremony on a hardware token;
  OpenSSF Best Practices badge application (prepared in
  `docs/OPENSSF_BEST_PRACTICES.md`, submitted by the OWNER); safe-harbor
  legal review of the pilot rules of engagement.
- **Known remaining engineering item:** the store's internal
  `translateSqlForPostgres` placeholder translation remains (ADR 048
  records why; the production SQLite *file* path is removed, which was
  the F15 done criterion).

Full detail: `docs/VERIFICATION.md`, `docs/LIMITATIONS.md`,
`docs/CLAIMS_AND_EVIDENCE.md`.
