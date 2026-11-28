// The redaction scan runs inside request handlers, inside the release gate's write transaction and in
// both offline verifiers. Every detector must therefore run in time linear in the length of the text.
// A pattern with competing unbounded quantifiers (v17's first bank-account pattern had
// "[ \t]*(?:no|number|#)?[ \t]*[:#]?[ \t]*") backtracks polynomially: 4,000 crafted characters took
// 17 seconds, and a maximum-size document would have taken hours, freezing the server.
//
// This test scans crafted inputs of the maximum document size (50,000 characters) built from every
// detector's keywords followed by long runs of the characters its quantifiers accept, in the
// JavaScript implementation and in the independent Python verifier.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scanText } from "../../core/redaction-scan.js";
import { MAX_CONTENT_LENGTH } from "../../src/server/domain/contents.js";
import { packageRoot } from "../../src/server/app.js";

const PREFIXES = ["", "account", "acct no", "account number #", "SSN", "social security number", "DOB", "born on", "A", "+1", "(555)", "a@"];
const UNITS = [" ", "\t", "1", "1 ", "1.", "1-", "a.", "a", ": ", "%+", ".a", "1/"];

function craftedInputs(size: number): string[] {
  const out: string[] = [];
  for (const prefix of PREFIXES) {
    for (const unit of UNITS) {
      const body = unit.repeat(Math.ceil(size / unit.length)).slice(0, size - prefix.length - 1);
      out.push(`${prefix}${body}x`);
    }
  }
  return out;
}

const inputs = craftedInputs(MAX_CONTENT_LENGTH);

test("every detector runs in linear time on crafted maximum-size inputs (JavaScript)", () => {
  // Linear patterns take a few milliseconds here; a quadratic one takes seconds or more.
  const budgetMs = 1000;
  let worst = { ms: 0, sample: "" };
  for (const text of inputs) {
    assert.equal(text.length, MAX_CONTENT_LENGTH);
    const t0 = performance.now();
    scanText(text);
    const ms = performance.now() - t0;
    if (ms > worst.ms) worst = { ms, sample: text.slice(0, 24) };
  }
  assert.ok(worst.ms < budgetMs, `slowest scan took ${worst.ms.toFixed(0)} ms (input starting ${JSON.stringify(worst.sample)})`);
});

test("every detector runs in linear time on crafted maximum-size inputs (Python verifier)", () => {
  const dir = mkdtempSync(join(tmpdir(), "aletheia-redos-"));
  try {
    const file = join(dir, "inputs.json");
    writeFileSync(file, JSON.stringify(inputs));
    const script = [
      "import json, sys, time",
      "sys.path.insert(0, sys.argv[1])",
      "import aletheia_verify as av",
      "worst = (0.0, '')",
      "for text in json.load(open(sys.argv[2], encoding='utf-8')):",
      "    t = time.perf_counter(); av.scan_for_evidence(text); ms = (time.perf_counter() - t) * 1000",
      "    worst = max(worst, (ms, text[:24]))",
      "print(json.dumps({'ms': worst[0], 'sample': worst[1]}))",
    ].join("\n");
    const res = spawnSync("python3", ["-I", "-c", script, join(packageRoot(), "verifier", "python"), file], { encoding: "utf8", timeout: 120_000 });
    assert.equal(res.status, 0, res.stderr);
    const worst = JSON.parse(res.stdout) as { ms: number; sample: string };
    assert.ok(worst.ms < 2000, `slowest Python scan took ${worst.ms.toFixed(0)} ms (input starting ${JSON.stringify(worst.sample)})`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("common formats of blocking identifiers are found, including word-processor look-alike characters", () => {
  const cases: [string, string][] = [
    ["SSN 123456789", "ssn"],
    ["Social Security number: 123456789", "ssn"],
    ["SSN 123.45.6789", "ssn"],
    ["SSN 123‑45‑6789", "ssn"], // non-breaking hyphens
    ["SSN 123–45–6789", "ssn"], // en dashes
    ["SSN １２３-45-6789", "ssn"], // fullwidth digits
    ["card 4111.1111.1111.1111", "payment_card"],
    ["card 4111 1111 1111 1111", "payment_card"], // no-break spaces
    ["routing/acct no: 1234-5678-90", "bank_account"],
    ["born 01/02/1990", "date_of_birth"],
    ["born on 01/02/1990", "date_of_birth"],
  ];
  for (const [text, category] of cases) {
    const found = scanText(text).map((f) => f.category);
    assert.ok(found.includes(category), `${JSON.stringify(text)} should be flagged as ${category}; found ${JSON.stringify(found)}`);
  }
  // The look-alike mapping keeps the text's length, so display offsets still point into the original.
  const text = "SSN 123‑45‑6789 and more";
  const [finding] = scanText(text);
  assert.equal(text.slice(finding!.start, finding!.end), "123‑45‑6789");
});
