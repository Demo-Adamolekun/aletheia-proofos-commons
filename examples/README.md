# Demo scenarios

Synthetic, fictional walkthroughs for Aletheia ProofOS. Every person, policy,
institution and piece of evidence in these scenarios is **fictional**. No
scenario contains a real applicant, a real decision, a real document, a real
email address or a real phone number (all numbers use the fictional 555 range
and the `.invalid` domain).

## Scenarios

| Scenario | What it demonstrates | Start |
| --- | --- | --- |
| [licensing-decision](licensing-decision/) (primary) | A consequential eligibility decision — a fictional licensing board deciding an accommodation request — evaluated against declared requirements, with verifiable evidence, through authorization, release, export, independent verification, replay and a tamper check. | `licensing-decision/README.md` |
| [public-benefits-review](public-benefits-review/) (secondary) | A public benefits eligibility review: a fictional benefits agency decision, same machinery, smaller cast. | `public-benefits-review/README.md` |

## How to run any scenario

1. Start a demo deployment and seed the demo accounts (operator only, demo
   deployment only — see the warning below):
   `aletheia seed-demo` — it prints each demo account's password. This page
   and the app never show a password.
2. Sign in with the printed demo passwords: caseworker to open the matter and
   draft, reviewer to approve, auditor to verify.
3. Follow the steps in the scenario's README. Each step names the page, the
   button and the expected outcome (Authorized / Denied, Signature valid,
   Verification failed, …).
4. The tamper demonstration needs a downloaded evidence package: run
   `python3 tamper-evidence.py <package.json> <tampered.json>` (licensing
   scenario) and verify the tampered copy on the Verify page — it must fail.

## Warning: demo data is demo-only

`seed-demo` creates accounts with printed passwords against whatever database is
configured. Since the audit D15 fix, the CLI refuses to run it in production
(`NODE_ENV=production`) unless `ALETHEIA_ALLOW_DEMO_SEED=1` is set for a
disposable demo deployment (`src/server/cli.ts`). Run it only on a demo
deployment with synthetic data, never against a production database.

## What a scenario file contains

- `README.md` — narrative, roles, step-by-step run, expected outcomes.
- `scenario.json` — the machine-readable scenario: matter, policy rules relied
  on, evidence items, the proposed action, and the expected gate outcomes for
  the authorized path and the denial path.
- `evidence/` — the synthetic evidence documents the scenario refers to.
  They are plain text, clearly marked SYNTHETIC, and are *references* for the
  human running the demo — they are not uploaded to the app (the app records
  evidence references, not document bodies, for this flow).
