<!-- SPDX-License-Identifier: MPL-2.0 -->
# Archive — version reports and audits

Version reports, evidence matrices and audits for v16–v21, moved here on
2026-12-01 (v23 Phase 8, F15, ADR 048) so the top level of `docs/` holds
only current documents. These files are historical records: they describe
what was measured for their own version, with that version's stated
limits, and are not current claims about v22/v23.

Exception: `docs/V20_EVIDENCE_MATRIX.md` stays at the top level because
the CI `docs` job regenerates it from `evidence/v20/` and fails on drift
(`scripts/generate-evidence-matrix.mjs --check`); it is a generated
artifact, not a narrative report.
