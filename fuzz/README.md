# Fuzzing

The standalone verifiers parse untrusted evidence packages, so their
parsers are fuzzed continuously. The targets live here, outside the
verifiers' own directories, so the fuzzing harness is not part of the
shipped verifier surface.

## Targets

| Target | Surface | Driver |
| --- | --- | --- |
| `verify-json.fuzz.js` | UTF-8 decode + strict evidence-JSON parse (`core/verify-core.js`) | Jazzer.js |
| `canonical-manifest.fuzz.js` | Canonicalization (`core/canonical.js`) + Source Manifest problem check (`core/source-manifest.js`) | Jazzer.js |
| `fuzz_python_verifier.py` | Python verifier's DER parser, base64url decoder, canonicalizer (`verifier/python/aletheia_verify.py`) | Atheris |

The invariant every target asserts: malformed input is refused with the
surface's documented error type — anything else escaping is a bug.

## Run locally

JavaScript targets, from the repository root:

```sh
npm install --no-save @jazzer.js/core
npx jazzer fuzz/verify-json.fuzz.js -- -max_total_time=60
npx jazzer fuzz/canonical-manifest.fuzz.js -- -max_total_time=60
```

Python target:

```sh
pip install atheris
python3 fuzz/fuzz_python_verifier.py -max_total_time=60
```

## Continuous fuzzing

ClusterFuzzLite (`.clusterfuzzlite/`) builds the JavaScript targets for
pull-request and batch fuzzing in CI; see the ClusterFuzzLite workflows
under `.github/workflows/`. The Python target runs under Atheris in the
same spirit; wiring it into a scheduled workflow is a follow-up, and
until then it is run locally and on demand with the commands above.
