<!-- SPDX-License-Identifier: MPL-2.0 -->
# OpenSSF Best Practices badge — prepared answers (2026-12-01)

**Status: PREPARED, NOT SUBMITTED.** The badge application is submitted
by the OWNER (it requires the owner's account at
bestpractices.dev). No badge is claimed anywhere in this repository
until the application is approved. Prepared for v23 Phase 8 (F15,
ADR 048); each answer names its evidence so the OWNER can paste and
verify rather than trust this page.

| Criterion (passing level) | Prepared answer | Evidence |
|---|---|---|
| Public repo, OSI-approved license | MPL-2.0 | `LICENSE`; SPDX headers + `npm run lint:license` in CI |
| Version control, public history | GitHub, public | Repository settings (OWNER confirms) |
| Bug/vulnerability reporting, private channel | Yes | `SECURITY.md` |
| Build from source, reproducible instructions | Yes | `README.md`, `START_HERE.md`; CI builds from the committed lockfile (`npm ci`) |
| Automated tests in CI | Yes | Production CI (14 jobs incl. unit/integration/security/e2e/coverage/mutation) |
| Static analysis / lint in CI | Yes | `npm run lint` (license, security, boundaries, dead-code) + typecheck in CI |
| Dependencies pinned / updated | Yes | `package-lock.json`; Actions pinned by SHA; Dependabot (`.github/dependabot.yml`) |
| Supply-chain posture scan | Scorecard workflow added | `.github/workflows/scorecard.yml` (first run is a CI result) |
| Signed releases / provenance | Attestation workflow present | `.github/workflows/release-provenance.yml` |
| Cryptography: published algorithms, no custom crypto | Ed25519 / SHA-256 / AES-256-GCM via platform libraries | `docs/CRYPTOGRAPHY.md` |
| HTTPS site / downloads | GitHub + project site over HTTPS | Site + releases pages |
| Two-factor authentication for maintainers | OWNER to confirm on the account | Not verifiable from the tree — OWNER answer |
| Bus factor / stewardship | Stewardship statement pending OWNER signature | `docs/STEWARDSHIP.md` (OWNER act) |

Known gaps to answer honestly in the application: no independent
cryptography review, penetration test, or screen-reader audit has been
completed (human gates, pending); the Scorecard and the new CI jobs
(F15) have their first runs still ahead of them as CI results.
