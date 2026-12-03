// Leaf-by-leaf whole-package tamper corpus, ported from the reference
// implementation's tests/integration/evidence-tamper.test.ts and re-shaped
// for this repository's package format (signed manifest envelope at
// manifest.payload.*, embedded trust material in embeddedKeyset).
//
// "Change a single value and verification fails": every leaf of each flagship
// package — except the embeddedKeyset, which is trust material resolved
// against the supplied trusted-keys anchor, not package content — is flipped
// in turn (see tamperLeaf in tests/fixtures/flagship/mutations.mjs for why
// the flip changes the first character of a string), and BOTH independent
// verifiers must reject the result: the Node verifier imported as a module,
// and the Python verifier driven as a separate process through
// verifier/python/batch_verify.py. Named mutations (record dropped,
// evaluation decision forged, revocation entry added, ...) are asserted the
// same way.
//
// Two named removals are asserted at the severity this repository's
// verifiers actually assign them: deleting the revocation list or the
// transparency log is a WARNING in default mode (the deliberate legacy
// tolerance recorded in core/verify-core.js) and an ERROR under
// --fail-closed. Both verifiers must produce exactly that split.
//
// KNOWN-UNCOVERED leaves: a small number of recorded leaf values are, by
// design, not bound to anything the offline verifiers can recompute, so
// flipping one cannot make verification fail. They are listed explicitly
// in KNOWN_UNCOVERED below — each with the reason cited from the verifier
// code — and the leaf tests assert that the accepted flips are EXACTLY
// the known-uncovered leaves present in the fixture: any other accepted
// flip fails the test, and a known-uncovered leaf that starts failing
// (because a verifier begins checking it) also fails the test, so the
// list cannot silently grow or go stale. This list is an honest record
// of what the corpus does not cover, not an exemption for covered leaves:
// every other leaf must still fail verification when flipped, in both
// verifiers. (Two former entries — transparencyLog.leafHash and
// timestamp.tstInfo.version — were genuine gaps: the values were recorded
// but never compared. Both verifiers now compare them, so they are
// covered leaves and no longer appear in the list.)
//
// No server, database or environment is involved: the fixtures are the
// committed synthetic packages under tests/fixtures/.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { verifyPackage } from "../../core/verify-core.js";
import { packageRoot } from "../../src/server/app.js";

type Path = (string | number)[];
type Mutations = {
  leafPaths: (obj: unknown) => Path[];
  tamperLeaf: (doc: unknown, path: Path) => any;
  namedMutations: (pkg: any) => [string, any][];
};
const mutations = (await import(pathToFileURL(join(packageRoot(), "tests", "fixtures", "flagship", "mutations.mjs")).href)) as Mutations;

const load = (rel: string) => JSON.parse(readFileSync(join(packageRoot(), rel), "utf8"));

type Norm = { valid: boolean; errors: string[]; warnings: string[] };
function normalise(report: { valid: boolean; checks: { severity: string; id: string }[] }): Norm {
  const ids = (severity: string) => [...new Set(report.checks.filter((c) => c.severity === severity).map((c) => c.id))].sort();
  return { valid: report.valid, errors: ids("error"), warnings: ids("warning") };
}

/** Run the Python batch verifier over jobs and return one result per job. */
function pyBatch(jobs: { doc: unknown; opts: unknown }[]): Promise<Norm[]> {
  return new Promise((resolve, reject) => {
    const child = spawn("python3", ["-I", join(packageRoot(), "verifier", "python", "batch_verify.py")], { stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) reject(new Error(`python batch verifier exited ${code}: ${err.slice(-2000)}`));
      else resolve(out.trim() ? out.trim().split("\n").map((l) => JSON.parse(l) as Norm) : []);
    });
    for (const j of jobs) child.stdin.write(JSON.stringify(j) + "\n");
    child.stdin.end();
  });
}

const FIXTURES: { name: string; pkgFile: string; keysFile: string }[] = [
  { name: "flagship-package.json", pkgFile: "tests/fixtures/flagship/flagship-package.json", keysFile: "tests/fixtures/flagship/flagship-trusted-keys.json" },
  { name: "v2-package-cms.json", pkgFile: "tests/fixtures/tsa/v2-package-cms.json", keysFile: "tests/fixtures/tsa/v2-package-cms-trusted-keys.json" },
];

// Removals whose absence is a warning in default mode and an error under
// fail-closed, in both verifiers (see the header comment).
const WARNING_REMOVALS: Record<string, string> = {
  "revocation-list-removed": "revocation",
  "transparency-removed": "transparency",
};

// Leaves whose flipped value both verifiers accept BY DESIGN (see the
// header comment). Patterns match the dot-joined leaf path.
const KNOWN_UNCOVERED: { pattern: RegExp; reason: string }[] = [
  {
    pattern: /^timestamp\.cmsVerification(\.|$)/,
    reason:
      "the recorded CMS verification summary is informational only and is never trusted (core/verify-core.js §13b; verifier/python/aletheia_verify.py mirrors it) — the token is verified from its DER bytes, not from this record",
  },
  {
    pattern: /^saltedCommitments\.\d+\.(salt|hash|length)$/,
    reason:
      "salted commitments receive a structural check only: the committed value is not in the package by design (core/verify-core.js §13e; mirrored in the Python verifier), so a well-formed alternative salt/hash/length cannot be refuted offline",
  },
  {
    pattern: /^timestampUnavailableReason$/,
    reason:
      "read only when the package carries no timestamp (core/verify-core.js §13b); when a timestamp is present the value is never consulted, and when none is present it only feeds a warning message",
  },
  {
    pattern: /^timestamp\.tstInfo\.tsa$/,
    reason:
      "a descriptive TSA name recorded alongside the token; it is outside the TSTInfo fields the verifiers compare against the token (version, policy, serial, genTime, nonce) and no trust decision reads it",
  },
];

const knownUncoveredReason = (joined: string) => KNOWN_UNCOVERED.find((e) => e.pattern.test(joined))?.reason;

for (const fixture of FIXTURES) {
  const pkg = load(fixture.pkgFile);
  const trustedKeys = load(fixture.keysFile);

  describe(`whole-package tamper: ${fixture.name}`, () => {
    test("baseline verifies under trusted keys in both verifiers", async () => {
      const node = normalise(await verifyPackage(pkg, { trustedKeys }));
      assert.equal(node.valid, true, JSON.stringify(node));
      const [py] = await pyBatch([{ doc: pkg, opts: { trustedKeys } }]);
      assert.deepEqual(py, node);
    });

    test("named tamper cases fail in both verifiers", async () => {
      const named = mutations.namedMutations(pkg);
      assert.ok(named.length >= 10, `only ${named.length} named mutations applied`);
      const hard = named.filter(([name]) => !(name in WARNING_REMOVALS));
      const py = await pyBatch(hard.map(([, m]) => ({ doc: m, opts: { trustedKeys } })));
      for (let i = 0; i < hard.length; i += 1) {
        const [name, m] = hard[i]!;
        const node = normalise(await verifyPackage(m, { trustedKeys }));
        assert.equal(node.valid, false, `node accepted named mutation ${name}`);
        assert.equal(py[i]!.valid, false, `python accepted named mutation ${name}`);
        assert.deepEqual(py[i], node, `verifiers disagree on named mutation ${name}`);
      }
      // Removal cases: warning in default mode, error under fail-closed.
      for (const [name, checkId] of Object.entries(WARNING_REMOVALS)) {
        const entry = named.find(([n]) => n === name);
        assert.ok(entry, `named mutation ${name} did not apply`);
        const m = entry[1];
        const nodeDefault = normalise(await verifyPackage(m, { trustedKeys }));
        const nodeClosed = normalise(await verifyPackage(m, { trustedKeys, failClosed: true }));
        const [pyDefault, pyClosed] = await pyBatch([
          { doc: m, opts: { trustedKeys } },
          { doc: m, opts: { trustedKeys, failClosed: true } },
        ]);
        assert.ok(nodeDefault.warnings.includes(checkId), `node: ${name} should warn ${checkId} in default mode`);
        assert.ok(nodeClosed.errors.includes(checkId), `node: ${name} should error ${checkId} under fail-closed`);
        assert.deepEqual(pyDefault, nodeDefault, `verifiers disagree on ${name} (default mode)`);
        assert.deepEqual(pyClosed, nodeClosed, `verifiers disagree on ${name} (fail-closed)`);
      }
    });

    // The leaf corpus runs as one test per verifier per fixture so each
    // stays well inside the per-test timeout: the Python verifier is
    // pure-stdlib and verifying ~750 mutated packages takes on the order of
    // a minute. Verdict AND code-set agreement between the two verifiers on
    // every leaf flip (both flip variants, all five option sets) is covered
    // by scripts/whole-package-differential.mjs.
    test("flipping any single leaf value fails verification (Node verifier)", async () => {
      const paths = mutations.leafPaths(pkg).filter((p) => p[0] !== "embeddedKeyset");
      assert.ok(paths.length > 200, `only ${paths.length} leaf paths`);
      const expectedAccepted = paths.map((p) => p.join(".")).filter((j) => knownUncoveredReason(j) !== undefined).sort();
      const accepted: string[] = [];
      for (const p of paths) {
        const node = normalise(await verifyPackage(mutations.tamperLeaf(pkg, p), { trustedKeys }));
        if (node.valid) accepted.push(p.join("."));
      }
      assert.deepEqual(
        [...accepted].sort(),
        expectedAccepted,
        `Node verifier accepted flips must be exactly the KNOWN_UNCOVERED leaves (${expectedAccepted
          .map((j) => `${j} — ${knownUncoveredReason(j)}`)
          .join("; ")}); got: ${accepted.join(", ")}`,
      );
    });

    test("flipping any single leaf value fails verification (Python verifier)", async () => {
      const paths = mutations.leafPaths(pkg).filter((p) => p[0] !== "embeddedKeyset");
      assert.ok(paths.length > 200, `only ${paths.length} leaf paths`);
      const expectedAccepted = paths.map((p) => p.join(".")).filter((j) => knownUncoveredReason(j) !== undefined).sort();
      const docs = paths.map((p) => mutations.tamperLeaf(pkg, p));
      const py = await pyBatch(docs.map((d) => ({ doc: d, opts: { trustedKeys } })));
      const accepted = paths.filter((_, i) => py[i]!.valid).map((p) => p.join("."));
      assert.deepEqual(
        [...accepted].sort(),
        expectedAccepted,
        `Python verifier accepted flips must be exactly the KNOWN_UNCOVERED leaves (${expectedAccepted
          .map((j) => `${j} — ${knownUncoveredReason(j)}`)
          .join("; ")}); got: ${accepted.join(", ")}`,
      );
    });
  });
}
