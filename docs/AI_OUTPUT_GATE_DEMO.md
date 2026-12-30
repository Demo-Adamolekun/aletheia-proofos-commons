# AI output, tested end to end — the gate demonstration

This document states what the AI-output gate demonstration runs, what it
shows, and what it does not show. The demonstration lives in:

- `scripts/ai-output-gate-demo.mjs` — the runnable scenario;
- `evidence/ai-output-gate-demo/` — its recorded output: `run-output.json`
  (the transcript), `evidence-package.json` (the verifiable record),
  `demo-trusted-keys.json`, and `tampered-package.json` (the copy both
  verifiers must reject).

Run it with:

```
node scripts/ai-output-gate-demo.mjs
```

The script rebuilds the scenario, re-runs both gate decisions, re-verifies
the package with both standalone verifiers, re-tests the tampered copy,
and exits non-zero if any expectation fails.

## Why this path

The demonstration exercises an AI advisor's output through the machinery
that already exists, using the components a deployment itself uses:

- The two outputs under test are recorded inputs in the platform's
  advisor-output format (`src/server/advisor/types.ts`: summary, rationale,
  proposed action, draft content, risks), recorded as recommendation
  records (`aletheia.recommendation/v1`). No live model is called. A live
  call is not reproducible evidence — a reader could not re-run it and get
  the same record — and the machinery under test is the evaluation path,
  not a model.
- The evaluation is the release gate itself: `core/gate-decision.js`
  (`decide()`), the pure function the server calls inside its committing
  transaction and both offline verifiers replay, run against the default
  policy definition (`core/policy.js`) verbatim, with draft scanning by
  the production scanner (`core/redaction-scan.js`).
- The record is exported in the platform's own verification format, an
  evidence package (`aletheia.evidence-package/v2`), and judged by the
  two standalone verifiers (`verifier/aletheia-verify.mjs` and
  `verifier/python/aletheia_verify.py`), which replay every gate decision
  from the recorded inputs.

A running deployment's gate and export path require PostgreSQL; there is
no non-database gate. The demonstration therefore runs the identical gate
function directly (the operator path) and assembles the package with the
same constructions the repository's conformance corpus generator uses.
Every hash, signature, and chain link is computed with the repository's
own core functions, and the verifiers — not this document — are the
judges of whether the format is genuine.

## What was run

One synthetic matter, one proposed action (`send_client_notice`, a letter
to the client), two revisions of the same advisor recommendation:

- **Baseline (revision 1).** The advisor's draft is a short advice letter
  containing the office phone number. The production scanner finds one
  item: `phone#1`, a non-blocking category. A reviewer approves the
  action and clears the redaction review, acknowledging the phone number.
  The gate evaluates all eleven of its checks and decides **PERMIT**.
- **Changed input (revision 2).** The same output with exactly one
  change: the draft body has gained one line carrying the client's
  government identifier (a synthetic Social Security number). The scanner
  now finds `ssn#1` and `phone#1`. The reviewer approves the letter's
  substance and records a redaction review of *changes required*,
  acknowledging the phone number only. The gate decides **DENY**, with
  the single reason `REDACTION_BLOCKING_FINDINGS`.

The two decisions differ in exactly one of the eleven checks — the
redaction check (baseline: 1 finding, none blocking, review valid;
changed: 2 findings, blocking `ssn#1`, review changes-required). The
other ten checks are identical. The changed output did not proceed on
the strength of a human approval: the policy's blocking-category rule is
what stops it.

## Verification

Both standalone verifiers accept `evidence-package.json` (exit 0), replay
both evaluations, and find no mismatch; the only warnings are the
expected ones for synthetic data and for the absent trusted timestamp
(the package states `NO_TSA_CONFIGURED` rather than fabricating one).
`tampered-package.json` is the same package with the second evaluation's
recorded decision flipped from DENY to PERMIT; both verifiers reject it
(exit 1), naming the manifest hash mismatch, the invalid signature, the
missing chain attestation, and the replay mismatch — replay produces
DENY, the record says PERMIT.

## Limitations

- **No live model was called.** The outputs are recorded fixtures in the
  advisor-output format. The demonstration tests the platform's
  evaluation of an AI output; it says nothing about any model's quality,
  accuracy, or behaviour, and it is not a benchmark.
- **"Change" is demonstrated in one specific sense:** a changed output —
  one added line carrying a blocking-category identifier — produces a
  different, named gate outcome. This is not continuous monitoring of a
  deployed model, and it does not measure drift over time.
- **The gate judges release readiness, not correctness.** It decides
  whether this draft may be sent under the policy in force. It does not
  decide whether the advice in the draft is right.
- **Only the redaction control produces the demonstrated difference.**
  The other ten checks run and are part of the replayed record, but they
  pass identically in both runs; the difference shown is the redaction
  check and nothing else.
- **The package was assembled by the demonstration script**, in the
  evidence-package v2 format, not exported by a running deployment
  (whose gate and export path require PostgreSQL). The signing key is a
  demonstration key generated for the run; it is trusted only through
  the accompanying `demo-trusted-keys.json`, exactly as the package's own
  notice states. All data is synthetic.
