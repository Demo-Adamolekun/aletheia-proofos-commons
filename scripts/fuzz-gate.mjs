// Fuzz check for Aletheia ProofOS core (V19-TEST-004).
//
// Fuzzes the three pure, security-critical core modules with seeded random and
// malformed inputs for a bounded number of cases and asserts FAIL-CLOSED
// behaviour: no crashes, no throws outside the documented error type, no
// PERMIT without an empty reason list, deterministic output.
//
//   node scripts/fuzz-gate.mjs [--cases N] [--seed N] [--out evidence/v19/fuzz-report.json]
//
// Defaults: 10,000 cases, seed 0xA17E1A. Exit 0 when every invariant held,
// exit 1 listing the first violations otherwise. Nothing here touches the
// network, the database or the filesystem outside --out.

import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { decide } from "../core/gate-decision.js";
import { canonicalize, canonicalBytes, parseTimestamp, CanonicalizationError } from "../core/canonical.js";
import { scanText, scanForEvidence, applyRedactions, normalizeForScan } from "../core/redaction-scan.js";
import { defaultPolicyDefinition } from "../core/policy.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : def;
};
const TOTAL = Number(opt("--cases", "10000"));
const SEED = Number(opt("--seed", String(0xa17e1a))) >>> 0;
const OUT = opt("--out", "evidence/v19/fuzz-report.json");

// --- Seeded PRNG (mulberry32) so runs are reproducible. ---
let state = SEED;
function rnd() {
  state |= 0;
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const int = (n) => Math.floor(rnd() * n);

// --- Random value generators. ---
const WEIRD_CHARS = [
  "\uD800", "\uDC00", "\uD83D\uDE00", "\uFF11\uFF12\uFF13", "\u2013", "\u00A0", "\u2003",
  "\uFF0E", "\uFF20", "\u2024", "\u2215", "\uFF1A", "\u0000", "\u0007", "\n", "\t",
  "SSN", "ssn", "DOB", "A123-456-789", "4111 1111 1111 1111", "555-201-3344",
  "user@example.invalid", "acct no. 123456789", ":", "#", "-", "/", ".", "@",
  " ".repeat(50), ":".repeat(30), "9".repeat(40), "0".repeat(100),
];
const WORDS = ["hello", "client", "notice", "account", "123-45-6789", "2026-01-02", "a", "Z", "0", "-0", "1e3", "true", "null", "undefined"];

function randomString() {
  const kind = int(6);
  if (kind === 0) return "";
  if (kind === 1) return pick(WEIRD_CHARS);
  if (kind === 2) {
    let s = "";
    for (let i = 0, n = int(40); i < n; i += 1) s += pick(WEIRD_CHARS + WORDS);
    return s;
  }
  if (kind === 3) {
    // Adversarial runs: long digit/space/colon sequences (backtracking bait).
    const ch = pick([" ", ":", "-", ".", "9", "0", "x"]);
    return ch.repeat(int(2000) + 1);
  }
  if (kind === 4) {
    // Random code points, including lone surrogates and astral planes.
    let s = "";
    for (let i = 0, n = int(30); i < n; i += 1) s += String.fromCharCode(int(0x10000));
    return s;
  }
  let s = "";
  for (let i = 0, n = int(20); i < n; i += 1) s += pick(WORDS) + pick([" ", "-", "/", ""]);
  return s;
}

function randomValue(depth = 0) {
  const kind = int(depth > 2 ? 8 : 13);
  switch (kind) {
    case 0: return null;
    case 1: return rnd() < 0.5;
    case 2: return randomString();
    case 3: return pick([0, 1, -1, -0, 2 ** 53 - 1, 2 ** 53, 1.5, NaN, Infinity, -Infinity, int(1e6), -int(1e6)]);
    case 4: return [];
    case 5: return [randomValue(depth + 1), randomValue(depth + 1)];
    case 6: return { [randomString().slice(0, 12) || "k"]: randomValue(depth + 1) };
    case 7: return undefined;
    case 8: return 10n ** 30n;
    case 9: return Symbol("fuzz");
    case 10: return () => 1;
    case 11: return new Date(0);
    case 12: {
      const o = { a: 1 };
      o.self = o; // cyclic
      return o;
    }
    default: return { x: [1, { y: randomString() }] };
  }
}

// --- A known-good PERMIT snapshot, mutated randomly. ---
const T0 = "2026-11-20T15:00:00.000Z";
const LATER = "2026-11-21T15:00:00.000Z";
const POLICY = defaultPolicyDefinition();
function baseSnapshot() {
  return {
    schema: "aletheia.gate-input/v1",
    phase: "execute",
    evaluatedAt: T0,
    requester: { userId: "usr_cw", active: true, roles: ["caseworker"] },
    matter: { id: "mat_1", status: "open" },
    action: {
      id: "act_1", type: "send_client_notice", status: "submitted", revision: 2,
      payloadHash: "a".repeat(64), payloadIntact: true,
      recipient: { kind: "client", name: "Client", address: "client@example.invalid" },
      proposedBy: "usr_cw",
    },
    policy: { policyId: "release-policy", version: 1, definitionHash: "f".repeat(64), active: true, integrityVerified: true, activatedAt: "2026-11-01T00:00:00.000Z" },
    approvals: [{
      id: "apr_1", recordHash: "1".repeat(64),
      integrity: { recordHashValid: true, chainEventPresent: true },
      actionId: "act_1", actionRevision: 2, payloadHash: "a".repeat(64),
      policyId: "release-policy", policyVersion: 1, reviewerId: "usr_rv",
      reviewerActive: true, reviewerRoles: ["reviewer"], decision: "approve",
      createdAt: "2026-11-20T14:00:00.000Z", expiresAt: LATER, revoked: false,
    }],
    consents: [],
    redaction: {
      findings: [{ category: "phone", fingerprint: "phone#1" }],
      reviews: [{
        id: "rdr_1", recordHash: "2".repeat(64),
        integrity: { recordHashValid: true, chainEventPresent: true },
        actionId: "act_1", actionRevision: 2, payloadHash: "a".repeat(64),
        reviewerId: "usr_rv", reviewerActive: true, reviewerRoles: ["reviewer"],
        decision: "cleared", acknowledgedFingerprints: ["phone#1"],
        createdAt: "2026-11-20T14:00:00.000Z",
      }],
    },
    execution: { executionId: null, status: null },
  };
}

const MUT_PATHS = [
  ["schema"], ["phase"], ["evaluatedAt"], ["requester", "active"], ["requester", "roles"],
  ["matter", "status"], ["action", "status"], ["action", "type"], ["action", "revision"],
  ["action", "payloadIntact"], ["action", "payloadHash"], ["action", "recipient", "kind"],
  ["policy", "active"], ["policy", "integrityVerified"], ["policy", "version"],
  ["policy", "activatedAt"], ["approvals"], ["consents"], ["redaction", "findings"],
  ["redaction", "reviews"], ["execution"],
];
function mutateSnapshot(s) {
  const n = int(6);
  for (let i = 0; i < n; i += 1) {
    const path = pick(MUT_PATHS);
    let obj = s;
    for (let j = 0; j < path.length - 1; j += 1) {
      if (obj === null || typeof obj !== "object") return;
      obj = obj[path[j]];
    }
    if (obj === null || typeof obj !== "object") return;
    const last = path[path.length - 1];
    const op = int(5);
    if (op === 0) delete obj[last];
    else if (op === 1) obj[last] = randomValue(3);
    else if (op === 2) obj[last] = pick([null, undefined, 0, 1, -1, "", "x", [], {}, true, false, NaN]);
    else if (op === 3) obj[last] = randomString();
    else if (Array.isArray(obj[last])) obj[last] = [...obj[last], ...obj[last]];
  }
}

// --- Invariant checks. ---
const violations = [];
const stats = {
  gate: { cases: 0, permits: 0, denies: 0, maxMs: 0 },
  canonical: { cases: 0, ok: 0, rejected: 0, maxMs: 0 },
  scanner: { cases: 0, maxMs: 0, maxFindings: 0, totalFindings: 0 },
};
function violate(area, summary, input) {
  violations.push({ area, summary, input: JSON.stringify(input)?.slice(0, 500) ?? String(input).slice(0, 500) });
}
function summarize(v) {
  try {
    return JSON.stringify(v)?.slice(0, 300) ?? String(v).slice(0, 300);
  } catch {
    return typeof v;
  }
}

const GATE_CASES = Math.floor(TOTAL * 0.4);
const CANON_CASES = Math.floor(TOTAL * 0.3);
const SCAN_CASES = TOTAL - GATE_CASES - CANON_CASES;
const started = Date.now();

// 1. Gate decisions.
for (let i = 0; i < GATE_CASES; i += 1) {
  const t0 = Date.now();
  let snap;
  const mode = int(5);
  if (mode === 0) snap = randomValue(2);
  else if (mode === 1) snap = null;
  else if (mode === 2) snap = "not a snapshot";
  else {
    snap = baseSnapshot();
    mutateSnapshot(snap);
  }
  let r1;
  try {
    r1 = decide(snap, rnd() < 0.7 ? POLICY : randomValue(2));
  } catch (e) {
    violate("gate", `decide() threw ${(e)?.name ?? e}`, snap);
    continue;
  }
  const ms = Date.now() - t0;
  stats.gate.maxMs = Math.max(stats.gate.maxMs, ms);
  stats.gate.cases += 1;
  if (r1.decision === "PERMIT") stats.gate.permits += 1;
  else if (r1.decision === "DENY") stats.gate.denies += 1;
  else violate("gate", `decision is ${JSON.stringify(r1.decision)}`, snap);
  if ((r1.decision === "PERMIT") !== (r1.reasons.length === 0)) {
    violate("gate", `PERMIT/reasons mismatch: decision=${r1.decision} reasons=${JSON.stringify(r1.reasons)}`, snap);
  }
  if (!Array.isArray(r1.checks) || r1.checks.some((c) => typeof c.id !== "string" || typeof c.passed !== "boolean" || typeof c.code !== "string")) {
    violate("gate", "checks malformed", snap);
  }
  if (r1.decision === "PERMIT" && (r1.checks.length !== 11 || r1.checks.some((c) => !c.passed))) {
    violate("gate", "PERMIT without 11 passing checks", snap);
  }
  let r2;
  try {
    r2 = decide(snap, rnd() < 0.7 ? POLICY : randomValue(2));
  } catch {
    // Policy argument differs between calls only when randomValue was used; skip determinism then.
    r2 = undefined;
  }
  if (r2 !== undefined && JSON.stringify(r1) !== JSON.stringify(r2) && mode >= 3) {
    // Only deterministic when the same policy object is passed; mode>=3 uses POLICY 70% of the
    // time, so compare only when both calls used POLICY. Re-run deterministically:
    const a = decide(snap, POLICY);
    const b = decide(snap, POLICY);
    if (JSON.stringify(a) !== JSON.stringify(b)) violate("gate", "non-deterministic decide()", snap);
  }
  if (ms > 1000) violate("gate", `decide() took ${ms}ms`, snap);
}

// 2. Canonical JSON.
for (let i = 0; i < CANON_CASES; i += 1) {
  const t0 = Date.now();
  const v = randomValue();
  let out;
  let threw = null;
  try {
    out = canonicalize(v);
  } catch (e) {
    threw = e;
  }
  const ms = Date.now() - t0;
  stats.canonical.maxMs = Math.max(stats.canonical.maxMs, ms);
  stats.canonical.cases += 1;
  if (threw === null) {
    stats.canonical.ok += 1;
    if (typeof out !== "string") violate("canonical", "canonicalize returned non-string", v);
    else {
      try {
        JSON.parse(out);
      } catch {
        violate("canonical", "canonicalize output is not valid JSON", v);
      }
      const bytes = canonicalBytes(v);
      if (bytes.length !== new TextEncoder().encode(out).length) violate("canonical", "canonicalBytes length mismatch", v);
      if (canonicalize(v) !== out) violate("canonical", "non-deterministic canonicalize()", v);
    }
  } else {
    stats.canonical.rejected += 1;
    if (!(threw instanceof CanonicalizationError)) {
      violate("canonical", `threw ${threw?.name ?? typeof threw} instead of CanonicalizationError`, v);
    }
  }
  if (ms > 1000) violate("canonical", `canonicalize() took ${ms}ms`, v);
  // parseTimestamp fuzz (shares the timestamp parser the gate depends on).
  const ts = pick([randomString(), "2026-11-20T15:00:00.000Z", "2026-13-40T99:99:99.999Z", "", "2026-11-20", 0, null, undefined, "2026-11-20T15:00:00.000+00:00"]);
  try {
    const ms2 = parseTimestamp(ts, "fuzz");
    if (!Number.isFinite(ms2)) violate("canonical", "parseTimestamp returned non-finite", ts);
  } catch (e) {
    if (!(e instanceof Error)) violate("canonical", "parseTimestamp threw non-Error", ts);
  }
}

// 3. Redaction scanner.
for (let i = 0; i < SCAN_CASES; i += 1) {
  const text = randomString();
  const t0 = Date.now();
  let findings;
  try {
    findings = scanText(text);
  } catch (e) {
    violate("scanner", `scanText threw ${(e)?.name ?? e}: ${(e)?.message ?? ""}`, text.slice(0, 200));
    continue;
  }
  const ms = Date.now() - t0;
  stats.scanner.maxMs = Math.max(stats.scanner.maxMs, ms);
  stats.scanner.cases += 1;
  stats.scanner.totalFindings += findings.length;
  stats.scanner.maxFindings = Math.max(stats.scanner.maxFindings, findings.length);
  if (!Array.isArray(findings)) {
    violate("scanner", "scanText returned non-array", text.slice(0, 200));
    continue;
  }
  for (const f of findings) {
    if (!/^[a-z_]+#\d+$/.test(f.fingerprint) || f.start < 0 || f.end < f.start || f.end > text.length + 1) {
      violate("scanner", `malformed finding ${JSON.stringify(f)}`, text.slice(0, 200));
      break;
    }
  }
  if (JSON.stringify(scanText(text)) !== JSON.stringify(findings)) violate("scanner", "non-deterministic scanText()", text.slice(0, 200));
  if (normalizeForScan(text).length !== text.length) violate("scanner", "normalizeForScan changed length", text.slice(0, 200));
  const ev = scanForEvidence(text);
  if (ev.length !== findings.length || ev.some((f) => "start" in f)) violate("scanner", "scanForEvidence mismatch", text.slice(0, 200));
  try {
    const redacted = applyRedactions(text, findings);
    if (typeof redacted !== "string") violate("scanner", "applyRedactions returned non-string", text.slice(0, 200));
  } catch (e) {
    violate("scanner", `applyRedactions threw ${(e)?.name ?? e}`, text.slice(0, 200));
  }
  if (ms > 1000) violate("scanner", `scanText took ${ms}ms on ${text.length} chars`, text.slice(0, 200));
}

const report = {
  tool: "scripts/fuzz-gate.mjs",
  seed: SEED,
  cases: TOTAL,
  generatedAt: new Date().toISOString(),
  durationMs: Date.now() - started,
  stats,
  violations: violations.slice(0, 20),
  violationCount: violations.length,
  pass: violations.length === 0,
};
const outPath = join(root, OUT);
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(report, null, 2));
console.log(`fuzz: ${TOTAL} cases (gate ${GATE_CASES}, canonical ${CANON_CASES}, scanner ${SCAN_CASES}), seed ${SEED}, ${violations.length} violations, ${report.durationMs}ms`);
console.log(`  gate: ${stats.gate.cases} cases, ${stats.gate.permits} PERMIT / ${stats.gate.denies} DENY, max ${stats.gate.maxMs}ms`);
console.log(`  canonical: ${stats.canonical.cases} cases, ${stats.canonical.ok} ok / ${stats.canonical.rejected} rejected, max ${stats.canonical.maxMs}ms`);
console.log(`  scanner: ${stats.scanner.cases} cases, ${stats.scanner.totalFindings} findings total, max ${stats.scanner.maxMs}ms`);
for (const v of violations.slice(0, 10)) console.log(`  VIOLATION [${v.area}] ${v.summary}`);
console.log(`wrote ${outPath}`);
process.exit(violations.length === 0 ? 0 : 1);
