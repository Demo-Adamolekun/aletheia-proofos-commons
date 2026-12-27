#!/bin/bash -eu
# ClusterFuzzLite build for the JavaScript fuzz targets in fuzz/.
#
# The verifier core (core/) is dependency-free Node.js, so there is no
# project build step: compile_javascript_fuzzer (from the
# base-builder-javascript image) installs Jazzer.js and packages each
# target with the core sources it imports.
cd $SRC/aletheia-proofos-commons

compile_javascript_fuzzer aletheia-proofos-commons fuzz/verify-json.fuzz.js \
  --sync-file-pattern="fuzz/.*\.js|core/.*\.js"
compile_javascript_fuzzer aletheia-proofos-commons fuzz/canonical-manifest.fuzz.js \
  --sync-file-pattern="fuzz/.*\.js|core/.*\.js"
