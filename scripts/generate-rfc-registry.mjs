// scripts/generate-rfc-registry.mjs
//
// Generates the machine-readable RFC registry from the RFC corpus itself
// (docs/rfcs/*.md + the index table in docs/rfcs/README.md). The registry is
// DERIVED, never hand-maintained: every field comes out of the files, and the
// per-file parse is cross-checked against the index table. Any disagreement
// (a file with no index row, an index row with no file, a title or tier that
// differs between the two) makes the generator exit 1 without writing —
// fail-closed, like scripts/generate-evidence-matrix.mjs.
//
//   node scripts/generate-rfc-registry.mjs           regenerate both outputs
//   node scripts/generate-rfc-registry.mjs --check   exit 1 if either output
//                                                    differs from a fresh
//                                                    regeneration (drift gate)
//
// Outputs (deterministic, no timestamps):
//   docs/rfcs/registry.json        standalone machine-readable registry
//   src/server/rfc-registry.ts     the same data as a typed module, imported
//                                  by the server (GET /api/rfcs) and the tests
//
// Maturity discipline (RFC-031): every RFC in the corpus stands at M1 —
// Specified, not implemented in v22. The generator reads the maturity from
// the index table and refuses any value it cannot source from the files.
// The three M0 concepts named in RFC-031 (Pattern Integrity Score, "fractal
// indexing", Compliance Load Index) are recorded as concept entries, parsed
// out of RFC-031's own M0 paragraph — they are not RFCs and have no tier.
// Descriptions: every RFC document carries a `### Summary` section (added
// 2026-11-29, composed from each document's own problem, mechanism, and
// scope). The registry's `description` is EXTRACTED from that section's
// first paragraph — the document's own words, markdown stripped, trimmed
// to at most 400 characters at a sentence or word boundary. A document
// with no Summary section fails the build (fail-closed), so coverage of
// the registry and the live RFCs page can never silently drop a summary.
// Substrate notes (G4 mapping) are the only hand-written content: each names
// the v22 behaviour that exists today, what the RFC would add that does NOT
// exist, and a concrete file/test citation. A substrate note never changes
// an RFC's maturity: substrate is not implementation (RFC-031 rule 4).

import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const RFC_DIR = join(ROOT, "docs", "rfcs");
const JSON_OUT = join(RFC_DIR, "registry.json");
const TS_OUT = join(ROOT, "src", "server", "rfc-registry.ts");

// ---------------------------------------------------------------------------
// Substrate mapping (evidence-only; verified against this tree 2026-11-29).
// `exists` = behaviour present in v22 today, with the citation that proves it.
// `notImplemented` = what the RFC specifies that v22 does not have.
// ---------------------------------------------------------------------------
const SUBSTRATE = {
  "RFC-002": {
    exists:
      "The basic approval gate exists today, and it refuses if anything is wrong or missing: one decision step checks a fixed snapshot of the record against the rules and returns PERMIT only when every check passes (approvals, consent, redaction — removing private details before release). v22 testing also already follows the discipline of 20 clean verification runs in a row, which this RFC's observation period builds on.",
    notImplemented:
      "The Release Mint Guard itself is not built: nobody works out the Evidence Adequacy Ratio (the share of claims in the evidence that have actually been checked, as this RFC defines it), nothing ties a proposed release to an observation period, and there is no requirement for a set number of people to agree before a release or export is created.",
    citations: ["core/gate-decision.js", "src/server/proofspine/authorization.ts", "tests/unit/gate-decision.test.ts"],
  },
  "RFC-003": {
    exists:
      "Both offline checking tools exist today, and they were built independently (one in JavaScript, one in Python). Evidence packages that have been tampered with are rejected by both, and a test runs the same packages through each tool to compare them.",
    notImplemented:
      "There is no disagreement gate today: nobody compares the two tools' verdicts as a condition of release, and if the tools ever disagreed, that would not stop a release or raise an alert.",
    citations: ["verifier/aletheia-verify.mjs", "verifier/python/aletheia_verify.py", "tests/integration/cross-implementation.test.ts", "tests/integration/evidence-tamper.test.ts"],
  },
  "RFC-010": {
    exists:
      "Evidence export exists today: the server builds a version 2 evidence package for a matter (it can be tied to the current signed list of cancelled keys), and both offline checking tools check the exported package from start to finish through the real export route.",
    notImplemented:
      "The Proof Pack Export Profile is not built: there is no named export profile, no adequacy certificate (the Evidence Adequacy Ratio certificate from RFC-002), and exports carry no label saying which profile they follow.",
    citations: ["src/server/proofspine/export-v2.ts", "src/server/routes.ts", "tests/integration/evidence-export-v2.test.ts"],
  },
};

function fail(message) {
  console.error(`[rfc-registry] FAILED: ${message}`);
  process.exit(1);
}

function parseIndex(readme) {
  const rows = new Map();
  for (const line of readme.split("\n")) {
    const m = line.match(/^\| (RFC-\d{3}) \| (.+?) \| (Tier \d) — (.+?) \| (.+?) \| (M\d) \|$/);
    if (m) rows.set(m[1], { title: m[2].trim(), tier: Number(m[3].slice(-1)), tierLabel: `${m[3]} — ${m[4].trim()}`, dependsOn: m[5].trim(), maturity: m[6] });
  }
  return rows;
}

function parseRfcFile(text, filename) {
  const h1 = text.match(/^# (RFC-\d{3}) — (.+)$/m);
  if (!h1) fail(`${filename}: no "# RFC-NNN — Title" heading`);
  const status = text.match(/### Status\s*\n\s*\n([^\n]+)/);
  if (!status) fail(`${filename}: no Status section`);
  const statusLine = status[1].trim();
  const tier = statusLine.match(/Tier (\d)/);
  if (!tier) fail(`${filename}: Status line names no tier: ${statusLine}`);
  if (!/^Proposal\./.test(statusLine)) fail(`${filename}: Status line does not begin "Proposal.": ${statusLine}`);
  const maturityLine = text.match(/Maturity: \*\*(M\d) — ([^*]+)\*\*/);
  return {
    id: h1[1],
    title: h1[2].trim(),
    tier: Number(tier[1]),
    statusLine,
    maturityInFile: maturityLine ? maturityLine[1] : null,
  };
}

const DESCRIPTION_MAX = 400;

function stripMarkdown(text) {
  return text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1") // links keep their text
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function trimDescription(text) {
  if (text.length <= DESCRIPTION_MAX) return text;
  const window = text.slice(0, DESCRIPTION_MAX);
  const sentence = Math.max(window.lastIndexOf(". "), window.lastIndexOf(" — "));
  if (sentence >= 150) return window.slice(0, sentence + 1).trim();
  const word = window.lastIndexOf(" ");
  return `${window.slice(0, word).trim()}…`;
}

function extractDescription(text, filename) {
  const section = text.match(/^### Summary\s*\n\s*\n((?:[^\n]+\n?)+?)\s*(?:\n|^### )/m);
  if (!section) fail(`${filename}: no "### Summary" section — every RFC must carry one (registry descriptions are extracted from it)`);
  const paragraph = section[1].split(/\n\s*\n/)[0].replace(/\n/g, " ").trim();
  const description = trimDescription(stripMarkdown(paragraph));
  if (description.length < 100) fail(`${filename}: Summary paragraph yields a description of only ${description.length} characters`);
  return description;
}

function parseM0Concepts(rfc031Text) {
  // RFC-031's M0 paragraph names the concepts in bold spans:
  //   - **M0 — CONCEPT.** ... Current examples: the **Pattern Integrity
  //   Score** (...); **"fractal indexing"** (...); **Compliance Load
  //   Index** (...).
  const para = rfc031Text.split("\n").find((l) => l.includes("**M0 — CONCEPT.**"));
  if (!para) fail("031: M0 paragraph not found");
  const names = [...para.matchAll(/\*\*([^*]+)\*\*/g)].map((m) => m[1]).filter((n) => n !== "M0 — CONCEPT.");
  if (names.length !== 3) fail(`031: expected 3 named M0 concepts, found ${names.length}: ${names.join(", ")}`);
  return names.map((name) => ({
    name,
    maturity: "M0",
    maturityLabel: "M0 — Concept",
    note: "Named in RFC-031 as a concept only: no complete specification exists. It may not be computed, displayed as a value, or exported (RFC-031).",
    source: "docs/rfcs/031-abstraction-maturity-levels.md",
  }));
}

export function buildRegistry() {
  const readmePath = join(RFC_DIR, "README.md");
  if (!existsSync(readmePath)) fail("docs/rfcs/README.md missing");
  const index = parseIndex(readFileSync(readmePath, "utf8"));
  if (index.size === 0) fail("index table parsed to zero rows");

  const files = readdirSync(RFC_DIR).filter((f) => /^\d{3}-.+\.md$/.test(f)).sort();
  const rfcs = [];
  const seen = new Set();
  let rfc031Text = null;
  for (const filename of files) {
    const text = readFileSync(join(RFC_DIR, filename), "utf8");
    const parsed = parseRfcFile(text, filename);
    const row = index.get(parsed.id);
    if (!row) fail(`${filename}: ${parsed.id} has no row in the index table`);
    if (row.title !== parsed.title) fail(`${parsed.id}: title differs — file "${parsed.title}" vs index "${row.title}"`);
    if (row.tier !== parsed.tier) fail(`${parsed.id}: tier differs — file Tier ${parsed.tier} vs index Tier ${row.tier}`);
    if (parsed.maturityInFile && parsed.maturityInFile !== row.maturity) fail(`${parsed.id}: maturity in file (${parsed.maturityInFile}) differs from index (${row.maturity})`);
    if (seen.has(parsed.id)) fail(`${parsed.id}: duplicate RFC file`);
    seen.add(parsed.id);
    if (parsed.id === "RFC-031") rfc031Text = text;
    rfcs.push({
      id: parsed.id,
      title: parsed.title,
      description: extractDescription(text, filename),
      tier: parsed.tier,
      tierLabel: row.tierLabel,
      status: "Proposal",
      maturity: row.maturity,
      maturityLabel: row.maturity === "M1" ? "M1 — Specified" : row.maturity,
      dependsOn: row.dependsOn,
      file: `docs/rfcs/${filename}`,
      ...(SUBSTRATE[parsed.id] ? { substrate: SUBSTRATE[parsed.id] } : {}),
    });
  }
  for (const id of index.keys()) {
    if (!seen.has(id)) fail(`${id}: index row has no RFC file`);
  }
  if (!rfc031Text) fail("RFC-031 file not found (needed for the M0 concept records)");

  return {
    registryVersion: 1,
    generatedBy: "scripts/generate-rfc-registry.mjs",
    source: "docs/rfcs/",
    governingNote:
      "Every RFC in this registry is a specification at maturity M1 — written down in full, not implemented in v22 (RFC-031). A note on what exists today records related behaviour that v22 already has; having something related in place today does not make the RFC itself built, and an RFC's maturity never rises because of it (RFC-031 rule 4).",
    rfcs,
    concepts: parseM0Concepts(rfc031Text),
  };
}

function renderTs(registry) {
  return [
    "// GENERATED by scripts/generate-rfc-registry.mjs from docs/rfcs/ — do not edit by hand.",
    "// Regenerate: node scripts/generate-rfc-registry.mjs   Drift gate: --check (also covered by tests/unit/rfc-registry.test.ts).",
    "//",
    "// Maturity discipline (RFC-031): every RFC stands at M1 — Specified, not",
    "// implemented in v22. Substrate notes cite v22 behaviour that exists today;",
    "// they never raise an RFC's maturity (RFC-031 rule 4, substrate laundering).",
    "",
    "export interface RfcSubstrate {",
    "  exists: string;",
    "  notImplemented: string;",
    "  citations: string[];",
    "}",
    "",
    "export interface RfcEntry {",
    "  id: string;",
    "  title: string;",
    "  description: string;",
    "  tier: number;",
    "  tierLabel: string;",
    "  status: string;",
    "  maturity: string;",
    "  maturityLabel: string;",
    "  dependsOn: string;",
    "  file: string;",
    "  substrate?: RfcSubstrate;",
    "}",
    "",
    "export interface RfcConcept {",
    "  name: string;",
    "  maturity: string;",
    "  maturityLabel: string;",
    "  note: string;",
    "  source: string;",
    "}",
    "",
    "export interface RfcRegistry {",
    "  registryVersion: number;",
    "  generatedBy: string;",
    "  source: string;",
    "  governingNote: string;",
    "  rfcs: RfcEntry[];",
    "  concepts: RfcConcept[];",
    "}",
    "",
    `export const RFC_REGISTRY: RfcRegistry = ${JSON.stringify(registry, null, 2)};`,
    "",
  ].join("\n");
}

function main() {
  const check = process.argv.includes("--check");
  const registry = buildRegistry();
  const jsonText = `${JSON.stringify(registry, null, 2)}\n`;
  const tsText = renderTs(registry);
  if (check) {
    const problems = [];
    if (!existsSync(JSON_OUT) || readFileSync(JSON_OUT, "utf8") !== jsonText) problems.push("docs/rfcs/registry.json differs from a fresh regeneration");
    if (!existsSync(TS_OUT) || readFileSync(TS_OUT, "utf8") !== tsText) problems.push("src/server/rfc-registry.ts differs from a fresh regeneration");
    if (problems.length) {
      for (const p of problems) console.error(`[rfc-registry] DRIFT: ${p}`);
      process.exit(1);
    }
    console.log(`[rfc-registry] OK: registry matches docs/rfcs/ (${registry.rfcs.length} RFCs, ${registry.concepts.length} M0 concepts)`);
    return;
  }
  writeFileSync(JSON_OUT, jsonText);
  writeFileSync(TS_OUT, tsText);
  console.log(`[rfc-registry] wrote docs/rfcs/registry.json and src/server/rfc-registry.ts (${registry.rfcs.length} RFCs, ${registry.concepts.length} M0 concepts)`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
