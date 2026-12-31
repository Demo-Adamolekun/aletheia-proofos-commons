# Computation receipts

Every response of the two computations the product calls — intervention-effect
measurement and Resolution Book optimization, both in the Advisor Science
Service (`services/advisor-science`) — carries a **computation receipt**:
a self-describing, hash-stamped record of what ran. The receipt is the
Section 09 mathematical engineering standard applied to a live computation:
algorithm and version identified, inputs and outputs bound by hash,
dependency versions read from the running environment, parameters and seed
stated, and reproduction instructions included.

Implementation: `services/advisor-science/app/receipts.py` (format,
builder, verifier). The TypeScript client validates and verifies receipts
in `src/server/advisor/science-client.ts`.

## The four distinctions

A receipt is easy to over-read, so the distinctions are part of the format's
documentation, not an afterthought:

- **Evidence integrity** — the hashes bind this record. The receipt hash
  covers the receipt envelope; the input and output hashes bind the exact
  input record and the exact result the receipt was issued for. A changed
  field anywhere makes a hash not recompute.
- **Computational provenance** — the envelope states which algorithm, at
  which version, in which implementation, with which dependency versions,
  executed when. Provenance is a statement about the run.
- **Numerical reproducibility** — re-sending the identical input to an
  environment whose dependency versions match the receipt's reproduces the
  same input and output hashes. The receipt records the seed and the
  dependency versions precisely so a mismatch is diagnosable.
- **Scientific validity** — **not established by a receipt.** A receipt
  proves what was computed, from what inputs, by what code. Whether the
  method is the right method for the question is a scientific judgement
  recorded elsewhere; no hash can make it.

## Format `aletheia.computation-receipt/v1`

| Field | Meaning |
|---|---|
| `format` | `aletheia.computation-receipt/v1` |
| `computationId` | Fresh UUID per execution. Two runs of the same input have different ids and identical input/output hashes — that difference is what makes reproducibility checkable. |
| `algorithmId`, `algorithmVersion` | The computation's stable identity: `aletheia.measurement.intervention-effect`, `aletheia.resolution.optimize`, each at version `1.0.0`. The version changes when the method or the receipt semantics change, never for a refactor that changes no result. |
| `implementationVersion` | The service package version (`app/__init__.py`). |
| `executedAt` | UTC execution time, ISO-8601 with millisecond precision. |
| `environment` | `{"runtime": "python", "runtimeVersion": ...}`. |
| `status` | `completed`. A computation that fails returns an error response, not a receipt for a failure. |
| `inputReferences` | What the inputs were, without embedding them: for measurement, observation counts by group and the covariate names; for optimization, candidate ids and the excluded subset. |
| `inputHash` | SHA-256 of the canonical input record (below). |
| `outputHash` | SHA-256 of the canonical result — the response object without its `receipt` field. |
| `dependencies` | Versions read from the live environment at execution time (never copied from the requirements file): Python plus the computation's libraries — numpy/scipy/statsmodels for measurement, numpy/cvxpy/ecos for optimization. |
| `model` | `null`. Neither computation serves a fitted model artifact: the measurement fits its regression inside the call from the recorded observations, and the optimization is a solver run. If a future computation serves a model artifact, a later format version records its id and version here; v1 verifiers reject a non-null value rather than wave it through. |
| `parameters` | The computation's configuration that is not data: measurement — `seed`, `bootstrapResamples`; optimization — `solver`. Numeric inputs that are part of the problem (budget, risk cap, uncertainty penalty; the observations themselves) are bound by the input hash instead, and echoed in the result. |
| `randomSeed` | The bootstrap seed for measurement; `null` for optimization, which is a deterministic solver run with no seed to record. |
| `numericalTolerance` | Optimization records `{"solver": "ECOS_BB", "source": "solver-defaults", "setByCaller": false}` — the code sets no solver tolerances, and the receipt says so rather than asserting values it did not set. Measurement produces inferential intervals rather than solver tolerances: `null`. |
| `uncertainty` | Where the computation itself produces uncertainty quantification, pointers into the result: measurement names its bootstrap CI, adjusted-effect CI and Welch p-value. Optimization produces no inferential interval: `null`, not a placeholder. |
| `reproductionInstructions` | The exact reproduction procedure for this computation (below). |
| `receiptHash` | SHA-256 of the canonical envelope — every field above except this one. |

## Canonical form and the two-tier hash design

Canonical JSON: keys sorted, no insignificant whitespace, UTF-8, non-finite
numbers refused (`allow_nan=False` on the Python side).

The envelope — everything except the input record and the result — is
**float-free by construction**: strings, integers, booleans, null, arrays and
objects only. The builder refuses to issue a receipt whose envelope contains
a float. That is what makes `receiptHash` meaningful across implementations:
the canonical bytes are identical under the service's Python canonical JSON
and under the platform's TypeScript canonical JSON (`canonicalJson` in
`src/server/domain/decision-receipt.ts`), so the client recomputes the
receipt hash before believing the receipt.

The input and output hashes cover float-bearing records (observations,
effect sizes, solver totals). Float serialisation is only defined
identically on the Python side, so recomputing those two hashes is the
**Python reproduction step**: `recompute_input_hash` /
`recompute_output_hash` in `app/receipts.py`. The client does not claim to
recompute them.

## Verification

Three levels, each establishing only what it can:

1. **Envelope verification** (either implementation):
   `verify_receipt` in `app/receipts.py`, and the client's
   `checkComputationReceipt`. Checks the format, the field shape, the hash
   formats, and that `receiptHash` recomputes from the envelope. The client
   additionally requires the receipt's `algorithmId` to match the endpoint
   that was called and `status` to be `completed`; a response whose receipt
   fails any check is rejected whole (`invalid_response`) — a result is
   never believed in part.
2. **Hash binding / reproduction** (Python): rebuild the input record from
   the original request — observations in request order with `seed` and
   `bootstrapResamples` for measurement; candidates in request order with
   `budget`, `riskCap`, `uncertaintyPenalty` for optimization — and compare
   `recompute_input_hash` with `inputHash`; hash the result (without its
   `receipt`) and compare with `outputHash`. A full reproduction re-sends
   the identical request to an environment whose dependency versions match
   the receipt's and compares all three hashes.
3. **Scientific review**: out of scope for the receipt, by design (see the
   four distinctions).

## Relation to the platform's evidence records

The platform already keeps hash-chained evidence: decision receipts,
release-gate evaluations, verification manifests, export receipts, replay
verifications, matter ledger records. The computation receipt follows the
same discipline — canonical JSON, SHA-256, verify-before-believe — and is
deliberately **separate** from them:

- Those records verify the platform's own evidence chain, and their
  verification must never require the scientific environment. Nothing in
  the evidence chain depends on a computation receipt, and no receipt
  verification touches the evidence stores.
- The computation receipt travels with the computation's response, so the
  advisor tools that consume a measurement or an optimization receive the
  receipt as part of the result value. What a caller then does with it —
  cite it in a recommendation's record, keep it beside an export — is the
  caller's evidence decision, made with the receipt's provenance in hand.

## Tests

- `services/advisor-science/tests/test_receipts.py` — endpoint receipts
  verify; input/output hashes recompute from the parsed responses; hash
  reproducibility across identical calls; tamper detection on results,
  inputs and envelope fields; the float-free envelope refusal; the pinned
  fixture.
- `tests/unit/science-receipt.test.ts` — the client accepts verifying
  receipts (including the pinned real-service response at
  `tests/fixtures/science-receipt-intervention-effect.json`) and rejects
  missing, tampered, or wrong-algorithm receipts as `invalid_response`.
- `tests/helpers/science-receipts.ts` — receipts generated by the Python
  builder over the client tests' stub payloads, so stub responses carry
  genuinely valid receipts.
