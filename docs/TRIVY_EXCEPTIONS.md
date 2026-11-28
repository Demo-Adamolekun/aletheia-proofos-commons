# Trivy exceptions — Aletheia ProofOS Commons v22

**Status: WRITTEN EXCEPTIONS, NOT A PASS.** The production-readiness gate ("no unresolved CRITICAL/HIGH", `docs/VERIFICATION.md` A6) still **FAILS**: 49 CRITICAL/HIGH findings remain on the built image. This document records, for each finding, why it is excepted for the pilot / synthetic-data-only prototype or what would close it. An exception is a written, reviewable decision — it does not make the finding go away, and it does not change the Classification C verdict (development-only / pilot with synthetic data only, NO-GO for production).

**2026-11-28 addendum (CI fix, NOT a re-scan):** the 14 fixable findings are now addressed by a decided, reviewed in-image upgrade in the Dockerfile (runtime stage only: pinned libpam 1.5.2-6+deb12u3 via apt, per DLA-4941-1, and pinned `npm@12.2.3` replacing the bundled npm 10.9.9). This change is **applied but UNVERIFIED**: no build or Trivy rescan could run in this environment (Podman removed by the VM reset; Docker kernel-blocked), so the 49 findings above still describe the last scanned image, and the 14 rows in §3 still read FIXABLE-NOT-YET-APPLIED until a rebuilt image is rescanned. Verification is the next GitHub CI run's Trivy step (exit-code 1, `--ignore-unfixed`), plus the §5 re-validation (deployment test + ZAP against the new image). Do not mark any of the 14 closed on the strength of this addendum alone.

## 1. Scan provenance (executed evidence)

- **Scanner:** Trivy v0.76.2, official release tarball from GitHub (`aquasecurity/trivy/releases/download/v0.76.2/trivy_0.76.2_Linux-64bit.tar.gz`), SHA-256 verified against the official checksums file. Binary at `~/workspace/work/v22-build/_coord/tools/trivy`.
- **Scan:** `trivy image --scanners vuln --severity CRITICAL,HIGH --format json --input aletheia-proofos-commons-22.0.0.tar`, run 2026-11-27 ~21:03 UTC, exit 0. Output: `~/workspace/work/v22-build/_coord/trivy-image-v22-built.json` (CreatedAt 2026-11-27T21:03:16.235191273Z).
- **Image scanned:** the actual built image `aletheia-proofos-commons:22.0.0`, image ID `sha256:9eda739d80b88a880e9df03ab9938d7c22337e063117578e8dc43327311dc402`, 246 MB, built via Podman (see `~/workspace/work/v22-build/_coord/blocker-docker-trivy-zap-log.md` §4). Saved tar: `_coord/aletheia-proofos-commons-22.0.0.tar` (246,456,832 bytes).
- **Base image scanned separately:** pinned base `node@sha256:e9f565d32859f0cbfb52125eafe8be39390f24dac302dc3cdf566e8ba3ab21ee` — identical 49 findings. **The app layer adds zero findings.**
- **Application dependencies:** `trivy fs` on the v22 tree (prod deps, then again with `--include-dev-deps`): **0 vulnerabilities** in `package-lock.json`; 0 secrets; 0 misconfigurations in `Dockerfile` / `Dockerfile.cell`. Consistent with the validator's `npm audit --omit=dev` (0) and the v21 osv-scanner (0 in 156 packages). Outputs: `_coord/trivy-fs-v22.txt`, `_coord/trivy-fs-v22-devdeps.json`.

## 2. Aggregate counts

| Class | Count |
|---|---|
| Total CRITICAL/HIGH on the built image | **49** (1 CRITICAL + 48 HIGH) |
| — Debian (bookworm 12.15) | 39 (1 CRITICAL + 38 HIGH) |
| — Node.js bundled npm (lang-pkgs) | 10 HIGH |
| Fixable (a fixed version exists) | **14** — 4 Debian (libpam CVE-2025-6020) + 10 bundled npm |
| Unfixable in bookworm (no fixed version) | **35** — all Debian, including the 1 CRITICAL (CVE-2023-45853 zlib1g) |
| Unique CVEs | 21 |
| Findings added by the app layer | **0** |

vs the v21 scan (48): exactly one new finding, CVE-2026-124851 (libzstd1, HIGH, no fixed version). Nothing from v21 is gone.

## 3. Per-finding exceptions (all 49)

Exposure is assessed against this prototype's actual deployment: a single container, non-root user `aletheia`, host network, 127.0.0.1-bound, Postgres gate, host key service, synthetic data only. "Not reachable" means no app code path executes the vulnerable component — the component ships only as part of the base image. Disposition is either **EXCEPTED (unfixable)** or **FIXABLE-NOT-YET-APPLIED** (§4).

| CVE | Severity | Package (installed) | Fixed version | Exposure in this deployment | Disposition |
|---|---|---|---|---|---|
| CVE-2023-45853 | CRITICAL | zlib1g 1:1.2.13.dfsg-1 | — | Not reachable via the app. Integer overflow / heap buffer overflow in zlib minizip (zipOpenNewFileInZip4_64). The app never opens zip archives through the system zlib, and no app code path loads the system libz1.so.1; Node's compression uses Node's own bundled zlib, not the Debian package. minizip is unused. This is the single CRITICAL finding; it is unfixable in bookworm (fix is in zlib 1.3 / trixie+). | EXCEPTED (unfixable in bookworm) |
| CVE-2025-6020 | HIGH | libpam-modules 1.5.2-6+deb12u2 | 1.5.2-6+deb12u3 | Not reachable. linux-pam directory traversal. The app does not use PAM authentication (local session + TOTP + OIDC only) and the container runs no login service; no app process loads libpam. FIXABLE (see §4): fixed version 1.5.2-6+deb12u3 exists in Debian bookworm, but no node:22-bookworm-slim digest scanned to date ships it. | FIXABLE-NOT-YET-APPLIED (§4) |
| CVE-2025-6020 | HIGH | libpam-modules-bin 1.5.2-6+deb12u2 | 1.5.2-6+deb12u3 | Not reachable. linux-pam directory traversal. The app does not use PAM authentication (local session + TOTP + OIDC only) and the container runs no login service; no app process loads libpam. FIXABLE (see §4): fixed version 1.5.2-6+deb12u3 exists in Debian bookworm, but no node:22-bookworm-slim digest scanned to date ships it. | FIXABLE-NOT-YET-APPLIED (§4) |
| CVE-2025-6020 | HIGH | libpam-runtime 1.5.2-6+deb12u2 | 1.5.2-6+deb12u3 | Not reachable. linux-pam directory traversal. The app does not use PAM authentication (local session + TOTP + OIDC only) and the container runs no login service; no app process loads libpam. FIXABLE (see §4): fixed version 1.5.2-6+deb12u3 exists in Debian bookworm, but no node:22-bookworm-slim digest scanned to date ships it. | FIXABLE-NOT-YET-APPLIED (§4) |
| CVE-2025-6020 | HIGH | libpam0g 1.5.2-6+deb12u2 | 1.5.2-6+deb12u3 | Not reachable. linux-pam directory traversal. The app does not use PAM authentication (local session + TOTP + OIDC only) and the container runs no login service; no app process loads libpam. FIXABLE (see §4): fixed version 1.5.2-6+deb12u3 exists in Debian bookworm, but no node:22-bookworm-slim digest scanned to date ships it. | FIXABLE-NOT-YET-APPLIED (§4) |
| CVE-2025-69720 | HIGH | libtinfo6 6.4-4 | — | Not reachable. ncurses buffer overflow. The app is a headless HTTP server with no terminal UI; no app process loads ncurses. | EXCEPTED (unfixable in bookworm) |
| CVE-2025-69720 | HIGH | ncurses-base 6.4-4 | — | Not reachable. ncurses buffer overflow. The app is a headless HTTP server with no terminal UI; no app process loads ncurses. | EXCEPTED (unfixable in bookworm) |
| CVE-2025-69720 | HIGH | ncurses-bin 6.4-4 | — | Not reachable. ncurses buffer overflow. The app is a headless HTTP server with no terminal UI; no app process loads ncurses. | EXCEPTED (unfixable in bookworm) |
| CVE-2026-102276 | HIGH | brace-expansion 2.0.2 | 5.0.10, 3.0.7, 2.1.5, 1.1.19 | Not reachable at runtime. brace-expansion DoS via stack exhaustion. Bundled npm is a build-time tool only: the runtime image carries npm's files, but the app never executes npm (the server runs `node dist/src/server/cli.js serve`; no child-process npm invocation exists). FIXABLE (see §4): fixed in newer bundled npm, shipped only in a newer base snapshot that does not exist yet. | FIXABLE-NOT-YET-APPLIED (§4) |
| CVE-2026-102278 | HIGH | brace-expansion 2.0.2 | 5.0.11, 3.0.8, 2.1.6, 1.1.20 | Not reachable at runtime. brace-expansion DoS via uncontrolled recursion. Same as CVE-2026-102276: bundled npm is never executed by the running app. FIXABLE (see §4). | FIXABLE-NOT-YET-APPLIED (§4) |
| CVE-2026-124851 | HIGH | libzstd1 1.5.4+dfsg2-5 | — | Not reachable. Zstandard information disclosure via uninitialized buffer. The app performs no zstd compression or decompression; Node's compression uses its own bundled zlib/brotli, not the system libzstd. | EXCEPTED (unfixable in bookworm) |
| CVE-2026-13149 | HIGH | brace-expansion 2.0.2 | 5.0.7, 1.1.16, 2.1.2 | Not reachable at runtime. brace-expansion DoS via exponential-time complexity. Same as CVE-2026-102276: bundled npm is never executed by the running app. FIXABLE (see §4). | FIXABLE-NOT-YET-APPLIED (§4) |
| CVE-2026-14257 | HIGH | brace-expansion 2.0.2 | 5.0.8, 3.0.3, 2.1.3, 1.1.17 | Not reachable at runtime. brace-expansion DoS via memory exhaustion. Same as CVE-2026-102276: bundled npm is never executed by the running app. FIXABLE (see §4). | FIXABLE-NOT-YET-APPLIED (§4) |
| CVE-2026-16742 | HIGH | libsystemd0 252.39-1~deb12u2 | — | Not reachable. systemd-homed local privilege escalation via missing home-record signature. systemd is not PID 1 in the container and systemd-homed is not present or running; the app never talks to systemd. | EXCEPTED (unfixable in bookworm) |
| CVE-2026-16742 | HIGH | libudev1 252.39-1~deb12u2 | — | Not reachable. systemd-homed local privilege escalation via missing home-record signature. systemd is not PID 1 in the container and systemd-homed is not present or running; the app never talks to systemd. | EXCEPTED (unfixable in bookworm) |
| CVE-2026-33671 | HIGH | picomatch 4.0.3 | 4.0.4, 3.0.2, 2.3.2 | Not reachable at runtime. picomatch ReDoS via crafted extglob pattern. Bundled npm only; npm is never executed by the running app. FIXABLE (see §4): fixed in picomatch 4.0.4 / 3.0.2 / 2.3.2. | FIXABLE-NOT-YET-APPLIED (§4) |
| CVE-2026-41992 | HIGH | gzip 1.12-1 | — | Not reachable. Information disclosure via global buffer overflow in gzip LZH decompression. The app never invokes the gzip binary and performs no archive extraction; static assets are served as pre-built files. | EXCEPTED (unfixable in bookworm) |
| CVE-2026-48815 | HIGH | sigstore 3.1.0 | 4.1.1 | Not reachable at runtime. sigstore accepts unauthorized certificates due to ignored `certificateIdentity` handling. Bundled npm only; npm is never executed by the running app, and the app's own signature verification is Ed25519/CMS in src/server and core/, not sigstore. FIXABLE (see §4): fixed in sigstore 4.1.1. | FIXABLE-NOT-YET-APPLIED (§4) |
| CVE-2026-53613 | HIGH | bsdutils 1:2.38.1-5+deb12u3 | — | Not reachable. TOCTOU in the `mount` program via ancestor-directory swap. The app never executes mount/umount/lsblk/fdisk or any util-linux binary; the container runs as non-root user `aletheia` with no CAP_SYS_ADMIN, so no mount operation is possible from the app process. | EXCEPTED (unfixable in bookworm) |
| CVE-2026-53613 | HIGH | libblkid1 2.38.1-5+deb12u3 | — | Not reachable. TOCTOU in the `mount` program via ancestor-directory swap. The app never executes mount/umount/lsblk/fdisk or any util-linux binary; the container runs as non-root user `aletheia` with no CAP_SYS_ADMIN, so no mount operation is possible from the app process. | EXCEPTED (unfixable in bookworm) |
| CVE-2026-53613 | HIGH | libmount1 2.38.1-5+deb12u3 | — | Not reachable. TOCTOU in the `mount` program via ancestor-directory swap. The app never executes mount/umount/lsblk/fdisk or any util-linux binary; the container runs as non-root user `aletheia` with no CAP_SYS_ADMIN, so no mount operation is possible from the app process. | EXCEPTED (unfixable in bookworm) |
| CVE-2026-53613 | HIGH | libsmartcols1 2.38.1-5+deb12u3 | — | Not reachable. TOCTOU in the `mount` program via ancestor-directory swap. The app never executes mount/umount/lsblk/fdisk or any util-linux binary; the container runs as non-root user `aletheia` with no CAP_SYS_ADMIN, so no mount operation is possible from the app process. | EXCEPTED (unfixable in bookworm) |
| CVE-2026-53613 | HIGH | libuuid1 2.38.1-5+deb12u3 | — | Not reachable. TOCTOU in the `mount` program via ancestor-directory swap. The app never executes mount/umount/lsblk/fdisk or any util-linux binary; the container runs as non-root user `aletheia` with no CAP_SYS_ADMIN, so no mount operation is possible from the app process. | EXCEPTED (unfixable in bookworm) |
| CVE-2026-53613 | HIGH | mount 2.38.1-5+deb12u3 | — | Not reachable. TOCTOU in the `mount` program via ancestor-directory swap. The app never executes mount/umount/lsblk/fdisk or any util-linux binary; the container runs as non-root user `aletheia` with no CAP_SYS_ADMIN, so no mount operation is possible from the app process. | EXCEPTED (unfixable in bookworm) |
| CVE-2026-53613 | HIGH | util-linux 2.38.1-5+deb12u3 | — | Not reachable. TOCTOU in the `mount` program via ancestor-directory swap. The app never executes mount/umount/lsblk/fdisk or any util-linux binary; the container runs as non-root user `aletheia` with no CAP_SYS_ADMIN, so no mount operation is possible from the app process. | EXCEPTED (unfixable in bookworm) |
| CVE-2026-53613 | HIGH | util-linux-extra 2.38.1-5+deb12u3 | — | Not reachable. TOCTOU in the `mount` program via ancestor-directory swap. The app never executes mount/umount/lsblk/fdisk or any util-linux binary; the container runs as non-root user `aletheia` with no CAP_SYS_ADMIN, so no mount operation is possible from the app process. | EXCEPTED (unfixable in bookworm) |
| CVE-2026-53615 | HIGH | bsdutils 1:2.38.1-5+deb12u3 | — | Not reachable. Integer overflow in DOS-partition metadata handling in util-linux. Same as CVE-2026-53613: no util-linux binary is executed by the app, and the container has no mount privileges. | EXCEPTED (unfixable in bookworm) |
| CVE-2026-53615 | HIGH | libblkid1 2.38.1-5+deb12u3 | — | Not reachable. Integer overflow in DOS-partition metadata handling in util-linux. Same as CVE-2026-53613: no util-linux binary is executed by the app, and the container has no mount privileges. | EXCEPTED (unfixable in bookworm) |
| CVE-2026-53615 | HIGH | libmount1 2.38.1-5+deb12u3 | — | Not reachable. Integer overflow in DOS-partition metadata handling in util-linux. Same as CVE-2026-53613: no util-linux binary is executed by the app, and the container has no mount privileges. | EXCEPTED (unfixable in bookworm) |
| CVE-2026-53615 | HIGH | libsmartcols1 2.38.1-5+deb12u3 | — | Not reachable. Integer overflow in DOS-partition metadata handling in util-linux. Same as CVE-2026-53613: no util-linux binary is executed by the app, and the container has no mount privileges. | EXCEPTED (unfixable in bookworm) |
| CVE-2026-53615 | HIGH | libuuid1 2.38.1-5+deb12u3 | — | Not reachable. Integer overflow in DOS-partition metadata handling in util-linux. Same as CVE-2026-53613: no util-linux binary is executed by the app, and the container has no mount privileges. | EXCEPTED (unfixable in bookworm) |
| CVE-2026-53615 | HIGH | mount 2.38.1-5+deb12u3 | — | Not reachable. Integer overflow in DOS-partition metadata handling in util-linux. Same as CVE-2026-53613: no util-linux binary is executed by the app, and the container has no mount privileges. | EXCEPTED (unfixable in bookworm) |
| CVE-2026-53615 | HIGH | util-linux 2.38.1-5+deb12u3 | — | Not reachable. Integer overflow in DOS-partition metadata handling in util-linux. Same as CVE-2026-53613: no util-linux binary is executed by the app, and the container has no mount privileges. | EXCEPTED (unfixable in bookworm) |
| CVE-2026-53615 | HIGH | util-linux-extra 2.38.1-5+deb12u3 | — | Not reachable. Integer overflow in DOS-partition metadata handling in util-linux. Same as CVE-2026-53613: no util-linux binary is executed by the app, and the container has no mount privileges. | EXCEPTED (unfixable in bookworm) |
| CVE-2026-54369 | HIGH | libacl1 2.3.1-3 | — | Not reachable. Symlink-traversal privilege escalation via libacl functions. No app code path calls libacl, and the app exercises no setuid binary. | EXCEPTED (unfixable in bookworm) |
| CVE-2026-69152 | HIGH | brace-expansion 2.0.2 | 1.1.18, 2.1.4, 3.0.6, 5.0.9 | Not reachable at runtime. brace-expansion DoS via unbounded intermediate arrays. Same as CVE-2026-102276: bundled npm is never executed by the running app. FIXABLE (see §4). | FIXABLE-NOT-YET-APPLIED (§4) |
| CVE-2026-69192 | HIGH | ip-address 10.1.0 | 10.3.1 | Not reachable at runtime. ip-address inconsistent parsing leading to SSRF. Bundled npm only; the app's own IP handling does not use this package, and npm is never executed by the running app. FIXABLE (see §4): fixed in ip-address 10.3.1. | FIXABLE-NOT-YET-APPLIED (§4) |
| CVE-2026-78410 | HIGH | bsdutils 1:2.38.1-5+deb12u3 | — | Not reachable. Restricted bind mounts do not pin the source (util-linux). Same as CVE-2026-53613: no mount tooling is executed by the app; the container cannot mount. | EXCEPTED (unfixable in bookworm) |
| CVE-2026-78410 | HIGH | libblkid1 2.38.1-5+deb12u3 | — | Not reachable. Restricted bind mounts do not pin the source (util-linux). Same as CVE-2026-53613: no mount tooling is executed by the app; the container cannot mount. | EXCEPTED (unfixable in bookworm) |
| CVE-2026-78410 | HIGH | libmount1 2.38.1-5+deb12u3 | — | Not reachable. Restricted bind mounts do not pin the source (util-linux). Same as CVE-2026-53613: no mount tooling is executed by the app; the container cannot mount. | EXCEPTED (unfixable in bookworm) |
| CVE-2026-78410 | HIGH | libsmartcols1 2.38.1-5+deb12u3 | — | Not reachable. Restricted bind mounts do not pin the source (util-linux). Same as CVE-2026-53613: no mount tooling is executed by the app; the container cannot mount. | EXCEPTED (unfixable in bookworm) |
| CVE-2026-78410 | HIGH | libuuid1 2.38.1-5+deb12u3 | — | Not reachable. Restricted bind mounts do not pin the source (util-linux). Same as CVE-2026-53613: no mount tooling is executed by the app; the container cannot mount. | EXCEPTED (unfixable in bookworm) |
| CVE-2026-78410 | HIGH | mount 2.38.1-5+deb12u3 | — | Not reachable. Restricted bind mounts do not pin the source (util-linux). Same as CVE-2026-53613: no mount tooling is executed by the app; the container cannot mount. | EXCEPTED (unfixable in bookworm) |
| CVE-2026-78410 | HIGH | util-linux 2.38.1-5+deb12u3 | — | Not reachable. Restricted bind mounts do not pin the source (util-linux). Same as CVE-2026-53613: no mount tooling is executed by the app; the container cannot mount. | EXCEPTED (unfixable in bookworm) |
| CVE-2026-78410 | HIGH | util-linux-extra 2.38.1-5+deb12u3 | — | Not reachable. Restricted bind mounts do not pin the source (util-linux). Same as CVE-2026-53613: no mount tooling is executed by the app; the container cannot mount. | EXCEPTED (unfixable in bookworm) |
| CVE-2026-85091 | HIGH | zlib1g 1:1.2.13.dfsg-1 | — | Not reachable via the app. Heap buffer overflow in zlib gz_vacate(). Same as CVE-2023-45853: no app code path loads the system libz1.so.1; Node uses its bundled zlib. | EXCEPTED (unfixable in bookworm) |
| CVE-2026-9496 | HIGH | pacote 19.0.2 | 21.5.1 | Not reachable at runtime. pacote DoS via crafted spec.rawSpec in addGitSha. Bundled npm only; npm is never executed by the running app. FIXABLE (see §4): fixed in pacote 21.5.1. | FIXABLE-NOT-YET-APPLIED (§4) |
| CVE-2026-9496 | HIGH | pacote 20.0.1 | 21.5.1 | Not reachable at runtime. pacote DoS via crafted spec.rawSpec in addGitSha. Bundled npm only; npm is never executed by the running app. FIXABLE (see §4): fixed in pacote 21.5.1. | FIXABLE-NOT-YET-APPLIED (§4) |
| CVE-2026-9538 | HIGH | perl-base 5.36.0-7+deb12u4 | — | Not reachable. perl-Archive-Tar denial of service via crafted tar header. Perl is not invoked by the app at runtime. | EXCEPTED (unfixable in bookworm) |

## 4. Fixable-not-yet-applied (14 findings) — why the fix was not applied

All 14 fixable findings (4× CVE-2025-6020 libpam → 1.5.2-6+deb12u3; 10× bundled npm → newer bundled npm) are fixable **only via a newer base-image snapshot**: the fix lives in the base image's packages, not in anything the app controls, and the Dockerfile adds no apt packages in either stage. The candidate snapshots were scanned before any decision (Trivy 0.76.2, same DB):

- **Newer bookworm digest** `node@sha256:170fab707454b1350981adcdc2f536ec21f24d06d7f008e8d40064afeacb8a94` (2026-11-24, named in the Dockerfile header as NOT adopted): **49 findings, IDENTICAL set — 0 fixed, 0 new** vs the pinned digest. It does not ship libpam deb12u3 or a newer bundled npm. Adopting it would change the image digest — invalidating the deployment-tested image (Podman-built 9eda739d80b8, health/smoke + ZAP run against it) — for **zero** vulnerability reduction. Not adopted.
- **`node:22-trixie-slim`** (Debian 13): **61 CRITICAL/HIGH** (51 Debian HIGH + 10 node-pkg HIGH) — **worse** than bookworm's 49. Not a fix.
- **`node:24-bookworm-slim`** (Node 22→24): **45** (1 CRITICAL + 38 Debian HIGH + 6 node-pkg HIGH). Slightly fewer, but a runtime-major change the app was never validated against; adopting it would need a full re-validation (test suite on Node 24) on a normal host. Recorded as a candidate only, not adopted.
- **`node:22-bookworm-slim` by tag**, re-scanned 2026-11-27 ~21:03 UTC: still 49. No newer base with fewer findings exists today.

**Decision:** the Dockerfile's pinned digest is unchanged on purpose. The 14 fixable findings are excepted **temporarily**, with the close condition in §5. The alternative considered and NOT taken: a targeted in-image `apt-get upgrade` of libpam / bundled npm in the Dockerfile. That is a Dockerfile change needing a decision — it would also invalidate the deployment-tested image and was not made here.

## 5. Close conditions

| Finding group | Closes when |
|---|---|
| 14 fixable (libpam CVE-2025-6020 ×4; bundled npm ×10) | A newer `node:22-bookworm-slim` digest appears that ships libpam 1.5.2-6+deb12u3 **and** a newer bundled npm; the digest is adopted, the image is rebuilt, `trivy image` is re-run and shows the findings gone, and the deployment test + ZAP are re-run against the new image. (Or: a decided, reviewed in-image upgrade — see §4 — with the same re-validation.) |
| 35 unfixable Debian findings (incl. CRITICAL CVE-2023-45853 zlib1g) | A bookworm security update ships a fixed version (re-scan to confirm), **or** the base OS is changed to a release where the fix exists (trixie was scanned: worse at 61; re-scan any new candidate before adopting), **or** the affected package is removed from the image (not currently possible — these are base-image system packages), **or** a reviewer demonstrates an app-reachable exploit path, in which case the exception is withdrawn and the finding becomes a blocking defect. |
| Any finding | Immediately withdrawn as an exception if an app-reachable exploit path is demonstrated (e.g. by the independent pen test, Tier B gate B1). Report privately per `docs/SECURITY.md`; do not open a public issue. |

## 6. How to regenerate this document

```sh
# From the _coord directory (Trivy binary already there, SHA-verified):
cd ~/workspace/work/v22-build/_coord
./tools/trivy image --scanners vuln --severity CRITICAL,HIGH --format json \
  --input aletheia-proofos-commons-22.0.0.tar > trivy-image-v22-built.json
# Then re-run the generator that produced this file (it aborts rather than inventing
# an exposure note for any CVE it does not recognise):
python3 /tmp/gen-trivy-exceptions.py   # script kept with the doc author; see note below
```

Note: the generator script itself was a one-off authoring aid run from `/tmp` and is not committed to the tree; the authoritative inputs are the Trivy JSON above and the exposure notes in this file. To regenerate, re-run the Trivy command, diff the CVE set against §3, and update the rows (and the counts in §2) by hand for any new CVE, writing a fresh exposure assessment for it — do not copy an old row onto a new CVE.

## 7. What this document does not do

- It does not close Tier A item A6. The gate still fails on findings until the findings are fixed or the exceptions are formally accepted by whoever owns the production decision (no such acceptance exists).
- It does not claim the base image is safe. It claims only that, in this prototype's deployment, no app code path reaches the vulnerable components — a claim the pen test (Tier B, B1) is explicitly invited to try to break (see `docs/human-gates/01-pen-test-brief.md` §2.3).
- It does not cover MEDIUM/LOW findings: the scan was run with `--severity CRITICAL,HIGH` only, matching the gate. A full-severity scan is a follow-up, not a substitute.

