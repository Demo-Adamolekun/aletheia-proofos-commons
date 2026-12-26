# Accountability Sandbox — Aletheia ProofOS Commons v22

**Status: 29 November 2026**
**All scenarios are fictional. Every person, organization, policy, and piece of evidence in this document is synthetic. No real client information is involved.**

## What this is

The Accountability Sandbox is a set of four guided scenarios for trying out the central idea of Aletheia ProofOS Commons — "the brain may improve; the Proof Spine must authorize" — without any real data, any production system, or any risk to a real person.

Each scenario describes:

1. **The accountability problem** — a consequential decision an AI-assisted tool helped with, and the question nobody could answer afterwards.
2. **The authorization mechanism** — what would have to be true before the consequential action could execute.
3. **The verification evidence it would produce** — what a checker could establish later, and what it could not.
4. **How to run it** — commands to run locally against the real verifiers and the real demo, or what is still needed where a step cannot be run yet.

The scenarios are written for pilot partners (phase 3 of `docs/pilot/PILOT_FRAMEWORK.md`), but anyone can work through them with a clone of the repository.

## Ground rules

- **Fictional only.** All names are invented (Jordan Example, Taylor Sample, Alexandra Fictional, and the names below). Do not substitute real client details.
- **Synthetic data only.** Anything you create in the demo must be marked synthetic. The demo's seeded matters are already labelled `SYNTHETIC:`.
- **The verifiers check the record, not the truth.** A verifier establishes that recorded statements are internally consistent and properly signed. It cannot establish that a recorded decision was right, or that every consequential event was captured. Each scenario says where that boundary lies.
- **Try to break it.** The point of a sandbox is to find what fails. Tamper with a record, revoke a key, attempt an action without authorization, and write down what happened.

## Scenario 1 — Legal aid: an AI-assisted draft communication

**The setting (fictional).** Northside Legal Aid (fictional) helps tenants facing eviction. A caseworker uses an AI drafting assistant to prepare a letter to a landlord disputing a notice to quit on habitability grounds. The letter, once sent, is a consequential act: it makes legal assertions on a client's behalf and starts a clock on the landlord's response.

**The accountability problem.** The draft was generated, edited, and sent. Three weeks later the landlord's lawyer asks: who approved the final text, which version was sent, and on what evidence (the inspection report, the tenancy agreement) did the habitability claim rest? The caseworker remembers approving "something like that draft", the AI tool keeps no versioned record of approvals, and the sent letter exists only as a PDF in an email outbox. Nobody can prove which draft was approved, by whom, or what evidence supported it.

**The authorization mechanism.** Before the letter can be sent, the system requires:

- An explicit, single-use authorization from the responsible caseworker, bound to the specific draft (by hash), the specific matter, and the policy in force (for example: "habitability letters require a supervisor's review when the claim rests on an inspection report more than 30 days old").
- The authorization to record the evidence relied on: the inspection report and tenancy agreement, each identified by hash, so a later checker can confirm the same documents were the basis.
- The AI advisor's recommendation to be recorded as a recommendation only — it cannot approve, release, or sign. Two-person approval applies to protected changes such as finalizing the matter.
- A step-up authentication for the release itself, so the act of sending is tied to an authenticated person, not to a session that was left open.

**The verification evidence it would produce.** A v2 evidence package for the matter, checkable offline by either verifier:

- The matter's hash chain of events, including the authorization event and the release event.
- The signed evaluation (the advisor's recommendation and the human's decision, with the decision replayable from the recorded inputs).
- The manifest covering every record, so a changed letter is caught as a hash mismatch.
- An export receipt tying the sent letter to the authorizing evaluation — if the letter is altered after approval, the receipt check fails with "execution was not authorized by an execute-phase PERMIT", exactly as the tampered case in the Proof Explorer (`site/explorer.html`, case 2) demonstrates.

**How to run it.** The closest runnable equivalent today is the licensing-decision walkthrough in the local demo, which follows the same shape (request → advisor recommendation → human approval → release → signed evidence package). Run it locally:

```sh
# From the repository root; full instructions in docs/DEMO_DEPLOYMENT.md
npm ci --no-audit --no-fund
npm run build
# configure PostgreSQL 16 and the environment, then:
aletheia init --admin-email demo@example.invalid
aletheia seed-demo
aletheia serve
# open http://<host>:8080/#/demo — every person, policy, and piece of
# evidence is fictional and synthetic
```

Then verify the evidence the demo produces using the Proof Explorer records and commands in `docs/EXPLORER.md` — the valid, tampered, and revoked cases show what a checker sees when the record is intact, altered, or signed by a revoked key.

**What is still needed.** A legal-aid-specific scenario (habitability letter, with its policy and evidence types) does not yet exist as a runnable demo path — only the licensing-decision walkthrough does. Building it is a pilot-phase-3 activity: a partner would define the policy, the evidence types, and the authorization rule, and the Santa Barbara Legal Clinic would map them onto the existing mechanism. The scenario as written here is a design exercise, not a shipped feature.

## Scenario 2 — Nonprofit administration: an AI recommendation vs internal authorization

**The setting (fictional).** Harbor Community Fund (fictional) is a small nonprofit that makes emergency grants. Staff use an AI triage tool that reads applications and recommends an amount and a priority. A grant of $2,500 (fictional) is paid. Six months later the board asks: who decided the amount, what did the tool recommend versus what was approved, and was the approval within the grants policy (which requires two approvers above $2,000)?

**The accountability problem.** The tool's recommendation and the human decision are in different places — a chat log and a spreadsheet — and neither is signed. The spreadsheet says the grant was approved, but not by whom, not at what amount the tool suggested, and not whether the two-approver rule was followed. The board cannot tell whether the policy was followed or bypassed.

**The authorization mechanism.** Before the payment can be released, the system requires:

- The AI recommendation recorded as an evaluation: inputs, recommendation, and the policy version it was evaluated against — signed, so it cannot be rewritten after the fact.
- An explicit authorization from the decision-maker, bound to the exact amount and the exact recommendation it responds to. If the approved amount differs from the recommendation, the difference and the reason are part of the authorization.
- Two-person approval enforced by the system for amounts above the $2,000 threshold — a single approver cannot release the payment, and the gate refuses it.
- The authorization to be single-use: it authorizes this payment, once. A second payment needs a second authorization.

**The verification evidence it would produce.** A v2 evidence package in which a checker can establish, offline:

- That the recommendation and the decision are the ones recorded at the time (manifest coverage + signatures).
- That the decision was replayed from the recorded inputs and matches (the evaluations check — the same check that catches the tampered `PERMIT` → `DENY` change in the Proof Explorer).
- That two distinct approvers authorized the payment, and that the payment receipt is tied to that authorization.
- What it cannot establish: whether $2,500 was the right amount, or whether the application itself was truthful. Those are human judgments the record preserves, not verdicts the verifier gives.

**How to run it.** The mechanism is the same one the demo exercises (authorization gate, two-person approval for protected changes, signed evaluations, receipts). Run the local demo as in scenario 1, and work the tamper and revocation cases in `docs/EXPLORER.md` to see the checks fail when the record is altered or the key is revoked. Then, as a paper exercise, map your own grants policy onto the mechanism: which threshold triggers two-person approval, what counts as evidence, and who may authorize.

**What is still needed.** A grants-specific workflow does not exist in the demo. The authorization gate, two-person approval, and receipt checks are implemented; the grants policy, amounts, and thresholds are configuration a pilot partner would define in phase 3.

## Scenario 3 — University research: an automated process with inspectable evidence

**The setting (fictional).** A university research group runs an automated pipeline that screens public-benefits applications data (synthetic, for the scenario) and produces a dataset used in a published analysis of processing delays. A journal reviewer asks: which version of the screening rules produced this dataset, which records were excluded and why, and can the result be reproduced from the recorded inputs?

**The accountability problem.** The pipeline ran, the dataset exists, and the code is in a repository — but nothing ties this dataset to that code version, those rules, and those inputs. The exclusion decisions are in a log file that has since been rotated. Reproduction is a matter of trust in the researcher's memory, not of evidence.

**The authorization mechanism.** Before the dataset can be released as a research output, the system requires:

- An explicit authorization to release, bound to the exact dataset (by hash), the exact rules version, and the exact input set.
- The screening decisions (which records were excluded, and why) recorded as signed evaluations, each replayable from its inputs.
- The release to be a single, identified act by a named researcher — not an automatic side effect of the pipeline finishing.
- The evidence package to be exportable and verifiable by anyone with the verifiers, without access to the university's systems.

**The verification evidence it would produce.** A v2 evidence package that a reviewer can check offline:

- Manifest coverage proves the dataset, the rules, and the evaluations in the package are the ones the release authorized — a substituted dataset fails the manifest hash check.
- The evaluations check proves each screening decision replays from the recorded inputs.
- The transparency log (signed Merkle tree head) proves the order of events and that no event was inserted or removed afterwards.
- What it cannot establish: whether the screening rules were good science, or whether the underlying data was representative. The package proves the process was followed and recorded; the science is still the reviewer's judgment.

**How to run it.** The verifier half runs today, with no server:

```sh
node verifier/aletheia-verify.mjs site/explorer-records/valid-package.json \
  --trusted-keys site/explorer-records/valid-trusted-keys.json --json
# exit 0; valid=true; 14 verified claims, 0 unverified

python3 -I verifier/python/aletheia_verify.py site/explorer-records/valid-package.json \
  --trusted-keys site/explorer-records/valid-trusted-keys.json --json
# exit 0; identical verdict and claim lists
```

The full commands and verbatim outputs are in `docs/EXPLORER.md`. For the research scenario itself, the exercise is to take the explorer's valid package and describe, for your own pipeline, which artifacts would play the roles of "dataset", "rules version", and "exclusion decisions" — and then to tamper with one of them (using `examples/licensing-decision/tamper-evidence.py`) and watch both verifiers reject the result.

**What is still needed.** There is no research-pipeline integration in the repository. The evidence format and verifiers are the reusable parts; connecting a pipeline's outputs to them is pilot work, not a shipped feature.

## Scenario 4 — Public-interest tech: a consequential automated action vs release conditions

**The setting (fictional).** A public-interest technology team operates a service that automatically flags benefits cases for human review when a model predicts a likely error. One evening the service flags 400 cases (fictional) at once, and the review team is overwhelmed. The team lead asks: was this flagging run authorized, under which model version and which threshold, and who approved releasing flags at this volume?

**The accountability problem.** The run was automatic. No person authorized this run, at this volume, under these conditions — the release conditions (model version, threshold, maximum batch size, time window) exist in a design document, not in anything the system enforces. The team cannot tell whether the run was within its mandate or a misconfiguration, and cannot prove either to the agency it serves.

**The authorization mechanism.** Before a consequential automated run can execute, the system requires:

- An explicit authorization for the run, bound to the model version, the threshold, the batch limit, and the time window — an authorization that expires, so a run next month needs a fresh one.
- The Proof Spine to enforce the release conditions: if the batch exceeds the authorized limit, the gate refuses the run rather than logging a warning afterwards.
- The run's outputs to be recorded as signed evaluations, so each flag can be traced to the run, the model version, and the authorization that permitted it.
- Revocation to be effective: if the model version is withdrawn (or the key that signed its approval is revoked), the outputs of that run fail verification — as the revoked case in the Proof Explorer demonstrates, where a revoked key makes every signature it ever made fail with `KEY_REVOKED`.

**The verification evidence it would produce.** A v2 evidence package per run, in which a checker can establish:

- That the run was authorized, for that model version, threshold, and batch size, by a named person, within the authorization's validity window.
- That the flags in the package are the ones the run produced (manifest coverage).
- That the authorization has not since been revoked (revocation check — with the honest caveat recorded in `docs/EXPLORER.md` that the fixture's embedded revocation list was itself signed by the revoked key, and that a production-shaped deployment would sign the list with a separate revocation authority key).
- What it cannot establish: whether the model's predictions were correct, or whether the threshold was well chosen. The package proves the run was authorized and recorded; the quality of the automation is a separate evaluation.

**How to run it.** The revocation half runs today:

```sh
node verifier/aletheia-verify.mjs site/explorer-records/valid-package.json \
  --trusted-keys site/explorer-records/revoked-trusted-keys.json --json
# exit 1; valid=false; unverified: revocation, manifest.signature,
# signatures, transparency, system-chain
```

The gate-enforcement half (refusing a run that exceeds its authorization) is exercised by the test suite and the local demo's authorization gate, not by a standalone scenario script. Running the full test suite requires PostgreSQL 16 and is documented in `site/evidence.html` and `docs/REVIEWER_FAST_PATH.md`.

**What is still needed.** A batch-run authorization workflow with expiring authorizations and batch limits does not exist as a runnable scenario. The gate, the revocation list, and the verifiers are implemented; the run-authorization policy is pilot work.

## After working a scenario

Write down, for each scenario you worked:

1. What you tried, and the exact commands you ran.
2. What happened, including anything that failed or confused you.
3. What the evidence proved, and what it did not prove.
4. What would have to change before your organization could use this for real work.

That record is the input to phase 3 of the pilot framework — and it is valuable even if the answer to (4) is "a great deal".
