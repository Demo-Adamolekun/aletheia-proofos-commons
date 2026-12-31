# Aletheia ProofOS Commons v22 container image.
#
# Verification status (2026-11-27/28, v22): this Dockerfile was NOT built
# successfully under Docker in this environment. Docker 29.1.3 binary +
# daemon ARE available here now (installed by the validator from the apt
# cache), and `docker build -t aletheia-proofos-commons:22.0.0 .` was
# attempted four ways — default daemon (iptables NAT denied, no
# NET_ADMIN); `--iptables=false --bridge=none` + overlayfs (overlay
# mount `invalid argument`); + vfs storage driver ("network bridge not
# found" on RUN steps); + `--network=host` (runc `setns: operation not
# permitted` — no container process can start in this VM). BLOCKED by
# kernel permissions, not by a Dockerfile defect. **Update 2026-11-27:**
# the container route DID work in this VM via **Podman** — the main
# Dockerfile built (image `aletheia-proofos-commons:22.0.0`, ID
# `9eda739d80b8`, 246 MB) and the image ran health/smoke checks; **update
# 2026-11-28:** that image predates the Trivy fix below, so the
# deployment-tested image is now stale and a rebuild is required. The
# image is carried forward from v21, which WAS built on 2026-11-23 via
# Dockerfile.cell (byte-equivalent content — same lockfile, same
# node_modules, same dist/) as image 38e24bc61497, 240 MB, with the
# deployment test passing 55/55 (evidence/v21/docker-build.log,
# evidence/v21/docker-deployment-test.log). The v22 changes to this file
# are the header, the OCI labels, the version label, and the 2026-11-28
# Trivy fix (pinned libpam + npm@12.2.3, applied but UNVERIFIED until a
# rebuilt image is rescanned); the base image digest is UNCHANGED on
# purpose (see below). Before any v22 release, build this file on a
# normal host and re-run the Trivy scan — the v21 Trivy findings
# (48 CRITICAL/HIGH) were carried forward and the v22 scan found 49 on
# the pre-fix image (see `docs/TRIVY_EXCEPTIONS.md`). On a normal host,
# build this file directly, not Dockerfile.cell (cell-only workarounds).
#
# Base image: pinned by digest (both stages). A newer
# node:22-bookworm-slim digest exists (sha256:170fab70…acb8a94,
# 2026-11-24) and was NOT adopted: a base change would invalidate the
# deployment-tested image, and a fresh Trivy scan of a rebuilt image
# cannot run in this environment, so its vulnerability state would be
# unverified. Adopting a new base digest is a follow-up for a host where
# `docker build` and `trivy image` both run; see docs/VERIFICATION.md.
#
# The runtime layout it produces — package.json, dist/, migrations/, core/,
# verifier/ and a pruned node_modules (production + optional dependencies
# only) — is the layout scripts/runtime-smoke.mjs exercises; see
# docs/CLAIMS_AND_EVIDENCE.md §11.
#
# Build with the committed lockfile (`npm ci`, reproducible). The build runs
# the full `node scripts/build.mjs`: strict tsc for server/core/tests, strict
# tsc for the React web client, the esbuild web bundle (dist/web — the server
# only serves static files, and only answers 400 rather than 404 for a
# malformed static path, when dist/web/index.html exists), and the
# downloadable offline verifiers. The build FAILS if any of those artifacts
# is missing. The security lint runs as a build step too.
#
# Runtime dependencies are minimal by design: React is bundled into dist/web
# at build time, and the only runtime npm dependency is `pg` (optional,
# 8.16.3), which the PostgreSQL adapter (src/server/db/postgres.ts) loads
# through a dynamic import. PostgreSQL 16 is the system of record (v21
# full cutover, ADR 020): there is no SQLite runtime path any more —
# `serve` requires ALETHEIA_POSTGRES_URL and fails closed without one.
# /data holds keys and deliveries, not the database.

FROM node@sha256:e9f565d32859f0cbfb52125eafe8be39390f24dac302dc3cdf566e8ba3ab21ee AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json tsconfig.web.json ./
COPY core ./core
COPY src ./src
COPY tests ./tests
COPY web ./web
COPY verifier ./verifier
COPY scripts ./scripts
COPY migrations ./migrations
COPY sdk ./sdk
# The build context's file modes come from the builder host (this repo's
# files are commonly 0660); the runtime stage runs as the non-root aletheia
# user, so normalise the app tree to world-readable before building.
RUN chmod -R a+rX /app
# The security lint runs as a build step (it checks dist/web for source maps,
# among other invariants). Then drop dev-only packages (typescript, esbuild,
# playwright, @types/*) so the runtime image only carries what the server can
# import at runtime: react, react-dom (declared prod deps, unused at runtime
# — the bundle is in dist/web) and pg (optional dep, Postgres adapter only).
# The @types scope needs an explicit removal after the prune: several
# @opentelemetry/instrumentation-* packages (and protobufjs) declare
# @types/* packages as regular dependencies, so the lockfile marks them
# production and `npm prune --omit=dev` keeps them. The @types scope is
# type definitions only — never runtime code — so it is removed explicitly
# here to restore the invariant this step documents.
RUN node scripts/build.mjs \
 && node scripts/security-lint.mjs \
 && npm prune --omit=dev \
 && rm -rf node_modules/@types

FROM node@sha256:e9f565d32859f0cbfb52125eafe8be39390f24dac302dc3cdf566e8ba3ab21ee AS runtime
LABEL org.opencontainers.image.title="Aletheia ProofOS Commons"
LABEL org.opencontainers.image.version="23.0.0"
LABEL org.opencontainers.image.licenses="MPL-2.0"
LABEL org.opencontainers.image.description="Proof Spine release-gate reference implementation. Development build, NOT production-ready — see docs/VERIFICATION.md."
ENV NODE_ENV=production \
    ALETHEIA_DATA_DIR=/data \
    ALETHEIA_HOST=0.0.0.0 \
    ALETHEIA_PORT=8080
WORKDIR /app
RUN groupadd --system aletheia \
 && useradd --system --gid aletheia --home-dir /app --shell /usr/sbin/nologin aletheia \
 && mkdir -p /data && chown aletheia:aletheia /data && chmod 0700 /data
# 2026-11-28 (CI fix): INTENDED to clear the 14 fixable Trivy CRITICAL/HIGH
# findings on the base image. Applied but UNVERIFIED until a rebuilt image is
# rescanned (the next CI Trivy step, exit-code 1, --ignore-unfixed) — do not
# treat this comment as proof the findings are gone.
# - libpam 1.5.2-6+deb12u3: Debian LTS advisory DLA-4941-1 (2026-11-27) fixes
#   CVE-2025-6020; the base snapshot predates it, so install the fixed
#   packages explicitly. Exact pins: the build fails loudly if the version
#   is later superseded instead of silently installing something else.
# - npm@12.2.3: the base image's bundled npm 10.9.9 carries 10 fixable
#   findings (brace-expansion, picomatch, sigstore, pacote, ip-address);
#   npm 12.2.3 ships all of them at or above their fixed versions
#   (verified from the published tarball). npm is never executed at
#   runtime (entrypoint is node, healthcheck is node -e), so replacing
#   the bundled npm cannot change runtime behaviour. The build stage
#   still uses npm 10.9.9 for `npm ci`.
# The remaining 35 findings have no fix in bookworm and are excepted in
# docs/TRIVY_EXCEPTIONS.md; they are skipped by the CI step's
# --ignore-unfixed flag, not by this change.
# 2026-11-28 (CI fix round 7): CI run #29's Trivy step (first CI run) reported
# exactly one fixable finding — CVE-2026-124851, libzstd1 1.5.4+dfsg2-5
# (HIGH, "zstd: Zstandard Information Disclosure via Uninitialized
# Buffer"), fixed in 1.5.4+dfsg2-5+deb12u1. Pin it here, same exact-version
# pattern as libpam. Applied but UNVERIFIED until a rebuilt image is
# rescanned by CI Trivy — see docs/TRIVY_EXCEPTIONS.md addendum 2.
# 2026-11-29 (CI fix round 8): CI runs #84/#85's Trivy step reported exactly
# one fixable finding. A local Trivy v0.70.0 scan of this pinned base image
# (same flags: CRITICAL,HIGH, --ignore-unfixed) reproduced six fixable
# Debian rows — the four libpam rows and the libzstd1 row are already
# cleared by the pins below/above, leaving exactly one: CVE-2026-85091,
# zlib1g 1:1.2.13.dfsg-1 (HIGH, "zlib: Heap buffer overflow in gz_vacate()
# allows arbitrary code execution"), fixed in 1:1.2.13.dfsg-1+deb12u1, now
# published as a bookworm security update (packages.debian.org, [security]).
# Pin it here, same exact-version pattern. Applied but UNVERIFIED until a
# rebuilt image is rescanned by CI Trivy — see docs/TRIVY_EXCEPTIONS.md
# addendum 3.
# 2026-12-02 (CI fix round 9): the Trivy step in PR #42's CI run
# (run 46983533904) reported 17 fixable HIGH findings, 0 CRITICAL, all in
# one package: tar 7.5.22 (CVE-2026-140234, -140235, -140236, -140238,
# -140239, -140240, -140241, -140242, -140244, -140245, -140246, -140247,
# -140248, -140249, -140250, -140251, -140252; fixed versions 7.5.24,
# 8.0.0 and 8.0.2). tar is NOT an application dependency — package.json
# and package-lock.json contain no tar at all. It enters the image inside
# the globally installed npm@12.2.3 below: npm declares tar ^7.5.22 and
# its published tarball bundles exactly 7.5.22 (verified by inspecting
# the published npm 12.2.3 tarball). npm 12.2.3 is the latest npm
# release, so no newer npm pin can clear these findings; instead the
# bundled copy is replaced with tar 8.1.0 — at or above every fixed
# version (highest: 8.0.2); tar 8.x has no runtime dependencies and
# supports node >=22 — immediately after the npm install. The tarball is
# fetched with `npm pack` (registry integrity-checked), and the build
# asserts the bundled version afterwards and fails loudly on a mismatch.
# npm is never executed at runtime (see the 2026-11-28 note above), and
# the swapped bundle was verified locally to still run (`npm --version`,
# tar module loads). Applied but UNVERIFIED until a rebuilt image is
# rescanned by CI Trivy — see docs/TRIVY_EXCEPTIONS.md addendum 4.
# 2026-12-15 (CI fix round 10): the Trivy step in PR #206's CI runs
# (run 49512967682, job 152432630605, and run 49512930913) reported
# exactly 10 fixable HIGH findings, 0 CRITICAL, all in the Debian base
# image target; the job's build, compose, health, smoke and demo-stack
# steps all passed. Two CVEs, both with fixed versions now published in
# bookworm: CVE-2026-53613 (util-linux TOCTOU in the mount program via
# ancestor directory swap) on bsdutils, libblkid1, libmount1,
# libsmartcols1, libuuid1, mount, util-linux and util-linux-extra at
# 2.38.1-5+deb12u3 (bsdutils 1:2.38.1-5+deb12u3), fixed in
# 2.38.1-5+deb12u4; and CVE-2026-136270 (glibc privilege escalation in
# AT_SECURE programs using OUTPUT_CHARSET) on libc-bin and libc6 at
# 2.36-9+deb12u14, fixed in 2.36-9+deb12u15. Pin all ten packages here,
# same exact-version pattern as the libpam/libzstd1/zlib1g pins. This
# corrects, for CVE-2026-53613 only, the docs/TRIVY_EXCEPTIONS.md §3
# record ("no fixed version", EXCEPTED as unfixable in bookworm): a
# fixed version now exists in bookworm. CVE-2026-136270 postdates the
# §2/§3 scan record and has no §3 rows. Applied but UNVERIFIED until a
# rebuilt image is rescanned by CI Trivy — see docs/TRIVY_EXCEPTIONS.md
# addendum 5.
# 2026-12-16 (CI fix round 11): the Trivy step in PR #212's CI run
# (run 49949582707) reported exactly 2 fixable HIGH findings, 0 CRITICAL,
# both one CVE in the Debian base image target; the job's build, compose,
# health, smoke and demo-stack steps all passed. CVE-2026-150246
# (shadow-utils: local privilege escalation via AccountsService and a
# prefix symlink race), HIGH, on login and passwd at
# 1:4.13+dfsg1-1+deb12u2, fixed in 1:4.13.1+dfsg1-0+deb12u1, published
# to the bookworm-security archive on 2026-12-15. No official Node base
# image carries the fixed packages yet — every current
# node:22-bookworm-slim snapshot predates the security upload — so the
# base digest stays unchanged and the two fixed packages are pinned
# here instead, same exact-version pattern as the
# libpam/libzstd1/zlib1g/util-linux/glibc pins. CVE-2026-150246
# postdates the §2/§3 scan record in docs/TRIVY_EXCEPTIONS.md and has
# no §3 rows. Applied but UNVERIFIED until a rebuilt image is rescanned
# by CI Trivy — see docs/TRIVY_EXCEPTIONS.md addendum 6.
# 2026-12-30 (CI fix round 12): the Trivy step in PR #402's CI runs
# (run 52745071277, job 163251187673, and run 52745043484) reported
# exactly 2 fixable HIGH findings, 0 CRITICAL, both in the Node.js
# package target and both in one package: tar 8.1.0 — CVE-2026-162092
# (fixed in 8.1.4) and CVE-2026-162048 (fixed in 8.1.5). That is the
# bundled-tar copy the round-9 swap installed over npm 12.2.3's
# bundled 7.5.22. Bump the swap to tar 8.1.5 — at or above both fixed
# versions; tar 8.x has no runtime dependencies and supports
# node >=22 (verified from the published tarball) — same npm-pack +
# version-assert pattern. The swap was rehearsed locally against a
# real npm 12.2.3 install: bundled tar read 7.5.22 before, 8.1.5
# after the swap, and `npm --version` still ran with the tar module
# loading. npm is never executed at runtime (see the 2026-11-28 note
# above). Applied but UNVERIFIED until a rebuilt image is rescanned
# by CI Trivy — see docs/TRIVY_EXCEPTIONS.md addendum 7.
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      libpam0g=1.5.2-6+deb12u3 \
      libpam-modules=1.5.2-6+deb12u3 \
      libpam-modules-bin=1.5.2-6+deb12u3 \
      libpam-runtime=1.5.2-6+deb12u3 \
      libzstd1=1.5.4+dfsg2-5+deb12u1 \
      zlib1g=1:1.2.13.dfsg-1+deb12u1 \
      bsdutils=1:2.38.1-5+deb12u4 \
      libblkid1=2.38.1-5+deb12u4 \
      libmount1=2.38.1-5+deb12u4 \
      libsmartcols1=2.38.1-5+deb12u4 \
      libuuid1=2.38.1-5+deb12u4 \
      mount=2.38.1-5+deb12u4 \
      util-linux=2.38.1-5+deb12u4 \
      util-linux-extra=2.38.1-5+deb12u4 \
      libc-bin=2.36-9+deb12u15 \
      libc6=2.36-9+deb12u15 \
      login=1:4.13.1+dfsg1-0+deb12u1 \
      passwd=1:4.13.1+dfsg1-0+deb12u1 \
 && rm -rf /var/lib/apt/lists/* \
 && npm install -g npm@12.2.3 \
 && npm pack --pack-destination /tmp tar@8.1.5 \
 && rm -rf /usr/local/lib/node_modules/npm/node_modules/tar \
 && mkdir /usr/local/lib/node_modules/npm/node_modules/tar \
 && tar -xzf /tmp/tar-8.1.5.tgz --strip-components=1 -C /usr/local/lib/node_modules/npm/node_modules/tar \
 && rm -f /tmp/tar-8.1.5.tgz \
 && node -e "const fs=require('node:fs');const v=JSON.parse(fs.readFileSync('/usr/local/lib/node_modules/npm/node_modules/tar/package.json','utf8')).version;if(v!=='8.1.5'){console.error('bundled tar is '+v+', expected 8.1.5');process.exit(1)}"
COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/migrations ./migrations
COPY --from=build /app/core ./core
COPY --from=build /app/verifier ./verifier
USER aletheia
VOLUME ["/data"]
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:8080/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["node", "--disable-warning=ExperimentalWarning", "dist/src/server/cli.js"]
CMD ["serve"]
