# Fellowship brief — Aletheia ProofOS Commons v22

**Project:** Aletheia ProofOS Commons v22 — a public reference
implementation of the Proof Spine model for accountable AI-assisted
decision-making in legal aid. **License:** MPL-2.0.
**Status:** development build, NOT production-ready (see
`docs/VERIFICATION.md`).

## The problem in one paragraph

Legal-aid organisations increasingly use AI assistance to draft, advise,
and prepare documents whose release has real consequences for vulnerable
clients. When an AI-assisted system sends the wrong document, nobody can
later show, to an outsider, what was decided, by whom, on what evidence,
and under what authority — because the decision was an interaction, not
a record. Aletheia ProofOS makes the release itself the accountable
object: no document leaves the institution unless a deterministic,
policy-bound release gate permits it, and every permit, denial, and
delivery is signed, hash-chained, and independently verifiable offline.

## The governing principle

**"Brain may improve; Proof Spine must authorize."** The advisory layer
(template or AI model) may suggest and draft. It cannot approve,
authorize, or release. Only the Proof Spine — the release gate, signed
evidence, and verification — can authorize. That separation is not a
policy statement; it is enforced by module boundaries, architecture
tests, and a SERIALIZABLE gate transaction that re-reads authorization
from the database at execution time.

## What exists today (verified, not claimed)

- PostgreSQL 16 system of record; PG-only release gate; 536 tests
  pass / 0 fail / 0 skipped on Postgres (v21 final tree); mutation
  55/55 killed; gate invariant 11,877 operations / 0 violations.
- Signed hash-chained matter + system event log; evidence format v2
  with 100/100 conformance vectors verified by two independent
  verifiers (JavaScript + Python); RFC 9162-style Merkle transparency
  log; live RFC 3161 TSA verification (16/16, local test TSA).
- Separate key service on SoftHSM2 (keys never in app memory);
  two-person approval for admin/key/policy changes; TOTP MFA; OIDC;
  per-matter ethical walls.
- Docker image built and deployment-tested 55/55 via containerd.

## What is honestly not done

Client coverage 75.0% branch vs 80% (65 branches short); Trivy **49 CRITICAL/HIGH** on
the built v22 image (freshly scanned 2026-11-27; per-finding
exceptions in `docs/TRIVY_EXCEPTIONS.md`); `docker compose up` never
run; the 20-repeat suite run closed 2026-11-28 (20 clean data points); no
independent pen test, screen-reader audit, or human auth/crypto
review. **Closed in v22 since the v21 brief:** the three characterised
crypto defects (revocation-list binding, `verify-chains` attestations,
TOTP envelope owner binding) and the four auth scope gaps are fixed in
code and executed on Postgres; the main `Dockerfile` built via Podman
and a ZAP baseline ran (0 fail, 1 informational warn, 61 pass).
Full list: `docs/LIMITATIONS.md`. If the fellowship is awarded, its twelve months of funded work
are for closing the fixable ones left and proving — or
downgrading — the rest. See
`docs/ROADMAP.md`.

## Why open source, why now

Accountability infrastructure cannot be a black box sold to the
institutions it is supposed to hold accountable. A public reference
implementation lets legal-aid organisations, auditors, and affected
people inspect the gate, run the verifiers, and reproduce the evidence
— without trusting the vendor, the server, or the AI. MPL-2.0 keeps
the core open while letting institutions build on it.

## What the fellowship would fund

Twelve months to (1) re-verify the v22 fixes live and close the
remaining gaps (client coverage to 80% branch, base image with fewer
Trivy findings or formally accepted exceptions, `docker compose up`
and first green GitHub CI on a normal host), (2) prove the deployment
story on a normal host (compose-up, main Dockerfile under Docker,
fresh Trivy scan of the post-fix image, first green GitHub CI),
(3) prove live what is currently simulated (production TSA, real
Keycloak, live Anthropic contract, cloud-KMS decision), and (4) run
the Tier B human gates. (Admin e2e is already green in the PG-mode
harness; Playwright multibrowser e2e is the remaining e2e work.)
Guaranteed vs aspirational is distinguished item by item in `docs/ROADMAP.md`.

## Full technical brief

`docs/MOZILLA_FELLOWSHIP_TECHNICAL_BRIEF.md` — the 10-point brief:
accountability problem, intellectual contribution, advisory vs
authority, current implementation, verification architecture, public
interest, open-source importance, limitations, proposed research, and
contribution to trustworthy infrastructure.
