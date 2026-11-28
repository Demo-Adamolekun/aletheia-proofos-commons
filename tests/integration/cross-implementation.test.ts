// The JavaScript and Python implementations must agree byte-for-byte on canonical JSON, the
// redaction scan and the release-gate decision for every input. This runs both on the same
// randomized inputs (fixed seed, so failures are reproducible) and compares the outputs.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { canonicalize } from "../../core/canonical.js";
import { decide } from "../../core/gate-decision.js";
import { scanForEvidence } from "../../core/redaction-scan.js";
import { defaultPolicyDefinition } from "../../core/policy.js";
import { packageRoot } from "../../src/server/app.js";

/** Small deterministic PRNG (mulberry32) so failures can be reproduced. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomSnapshot(r: () => number): Record<string, any> {
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)] as T;
  const bool = (p = 0.85) => r() < p;
  const ts = () => pick(["2026-11-19T15:00:00.000Z", "2026-11-20T15:00:00.000Z", "2026-11-21T15:00:00.000Z", "2026-11-20T14:59:59.999Z"]);
  const type = pick(["send_client_notice", "release_records_to_third_party", "submit_agency_filing", "wire_funds"]);
  const users = ["usr_a", "usr_b", "usr_c", "usr_d"];
  const roles = () => [pick(["reviewer", "caseworker", "auditor", "admin"]), ...(bool(0.3) ? ["reviewer"] : [])].filter((x, i, xs) => xs.indexOf(x) === i);
  const recipient = () => ({ kind: pick(["client", "third_party", "agency"]), name: "R", address: pick(["a@x.invalid", "b@x.invalid"]) });
  const actionRecipient = recipient();
  const approvals = Array.from({ length: Math.floor(r() * 4) }, (_, i) => ({
    id: `apr_${i}`,
    recordHash: "1".repeat(64),
    integrity: { recordHashValid: bool(0.95), chainEventPresent: bool(0.95) },
    actionId: bool(0.95) ? "act_1" : "act_2",
    actionRevision: pick([1, 2, 2, 2]),
    payloadHash: bool(0.9) ? "a".repeat(64) : "b".repeat(64),
    policyId: "release-policy",
    policyVersion: pick([1, 1, 1, 2]),
    reviewerId: pick(users),
    reviewerActive: bool(0.9),
    reviewerRoles: roles(),
    decision: bool(0.85) ? "approve" : "reject",
    createdAt: ts(),
    expiresAt: ts(),
    revoked: !bool(0.85),
  }));
  const consents = Array.from({ length: Math.floor(r() * 3) }, (_, i) => ({
    id: `cns_${i}`,
    recordHash: "3".repeat(64),
    integrity: { recordHashValid: bool(0.95), chainEventPresent: bool(0.95) },
    matterId: bool(0.95) ? "mat_1" : "mat_2",
    scope: [pick(["send_client_notice", "release_records_to_third_party", "submit_agency_filing"])],
    recipient: bool(0.7) ? actionRecipient : bool() ? recipient() : null,
    grantedAt: ts(),
    expiresAt: bool(0.6) ? null : ts(),
    revoked: !bool(0.85),
  }));
  const findings = Array.from({ length: Math.floor(r() * 3) }, (_, i) => {
    const category = pick(["phone", "email", "ssn", "date_of_birth"]);
    return { category, fingerprint: `${category}#${i + 1}` };
  });
  const reviews = Array.from({ length: Math.floor(r() * 3) }, (_, i) => ({
    id: `rdr_${i}`,
    recordHash: "2".repeat(64),
    integrity: { recordHashValid: bool(0.95), chainEventPresent: bool(0.95) },
    actionId: "act_1",
    actionRevision: pick([1, 2, 2]),
    payloadHash: bool(0.9) ? "a".repeat(64) : "b".repeat(64),
    reviewerId: pick(users),
    reviewerActive: bool(0.9),
    reviewerRoles: roles(),
    decision: bool(0.85) ? "cleared" : "changes_required",
    acknowledgedFingerprints: findings.filter(() => bool(0.8)).map((f) => f.fingerprint),
    createdAt: ts(),
  }));
  const phase = pick(["execute", "execute", "dispatch"]);
  return {
    schema: bool(0.98) ? "aletheia.gate-input/v1" : "aletheia.gate-input/v0",
    phase,
    evaluatedAt: bool(0.98) ? "2026-11-20T15:00:00.000Z" : "not-a-date",
    requester: { userId: pick(users), active: bool(0.9), roles: roles() },
    matter: { id: "mat_1", status: bool(0.9) ? "open" : "closed" },
    action: {
      id: "act_1",
      type,
      status: phase === "execute" ? pick(["submitted", "submitted", "draft", "cancelled"]) : pick(["executed", "executed", "delivered"]),
      revision: 2,
      payloadHash: "a".repeat(64),
      payloadIntact: bool(0.95),
      recipient: actionRecipient,
      proposedBy: pick(users),
    },
    policy: { policyId: "release-policy", version: 1, definitionHash: "f".repeat(64), active: bool(0.95), integrityVerified: bool(0.95), activatedAt: pick(["2026-11-01T00:00:00.000Z", "2026-11-01T00:00:00.000Z", "2026-11-20T14:30:00.000Z", "2026-11-20T15:00:00.000Z"]) },
    approvals,
    consents,
    redaction: { findings, reviews },
    execution: phase === "execute" ? (bool(0.9) ? { executionId: null, status: null } : { executionId: "exe_1", status: "pending_dispatch" }) : { executionId: "exe_1", status: pick(["pending_dispatch", "pending_dispatch", "delivered"]) },
  };
}

/** A snapshot that the default policy PERMITs, for any action type. */
function permittedSnapshot(type: "send_client_notice" | "release_records_to_third_party" | "submit_agency_filing"): Record<string, any> {
  const recipient = { send_client_notice: { kind: "client", name: "C", address: "c@x.invalid" }, release_records_to_third_party: { kind: "third_party", name: "T", address: "t@x.invalid" }, submit_agency_filing: { kind: "agency", name: "A", address: "https://agency.invalid/filings" } }[type];
  const approval = (id: string, reviewerId: string) => ({
    id, recordHash: "1".repeat(64), integrity: { recordHashValid: true, chainEventPresent: true }, actionId: "act_1", actionRevision: 2, payloadHash: "a".repeat(64),
    policyId: "release-policy", policyVersion: 1, reviewerId, reviewerActive: true, reviewerRoles: ["reviewer"], decision: "approve",
    createdAt: "2026-11-20T14:00:00.000Z", expiresAt: "2026-11-20T18:00:00.000Z", revoked: false,
  });
  return {
    schema: "aletheia.gate-input/v1", phase: "execute", evaluatedAt: "2026-11-20T15:00:00.000Z",
    requester: { userId: "usr_x", active: true, roles: ["reviewer"] },
    matter: { id: "mat_1", status: "open" },
    action: { id: "act_1", type, status: "submitted", revision: 2, payloadHash: "a".repeat(64), payloadIntact: true, recipient, proposedBy: "usr_p" },
    policy: { policyId: "release-policy", version: 1, definitionHash: "f".repeat(64), active: true, integrityVerified: true, activatedAt: "2026-11-01T00:00:00.000Z" },
    approvals: [approval("apr_1", "usr_a"), approval("apr_2", "usr_b")],
    consents: [{ id: "cns_1", recordHash: "3".repeat(64), integrity: { recordHashValid: true, chainEventPresent: true }, matterId: "mat_1", scope: [type], recipient, grantedAt: "2026-11-01T00:00:00.000Z", expiresAt: null, revoked: false }],
    redaction: {
      findings: [{ category: "phone", fingerprint: "phone#1" }],
      reviews: [{ id: "rdr_1", recordHash: "2".repeat(64), integrity: { recordHashValid: true, chainEventPresent: true }, actionId: "act_1", actionRevision: 2, payloadHash: "a".repeat(64), reviewerId: "usr_a", reviewerActive: true, reviewerRoles: ["reviewer"], decision: "cleared", acknowledgedFingerprints: ["phone#1"], createdAt: "2026-11-20T14:00:00.000Z" }],
    },
    execution: { executionId: null, status: null },
  };
}

/** Start from a permitted snapshot and change 0-2 facts at random, so both outcomes are well covered. */
function nearPermittedSnapshot(r: () => number): Record<string, any> {
  const types = ["send_client_notice", "release_records_to_third_party", "submit_agency_filing"] as const;
  const s = permittedSnapshot(types[Math.floor(r() * 3)] as (typeof types)[number]);
  const mutations: ((x: Record<string, any>) => void)[] = [
    (x) => (x.approvals[0].revoked = true),
    (x) => (x.approvals[1].reviewerId = x.approvals[0].reviewerId),
    (x) => (x.approvals[0].expiresAt = "2026-11-20T15:00:00.000Z"),
    (x) => (x.consents[0].revoked = true),
    (x) => (x.consents[0].recipient = null),
    (x) => (x.redaction.findings.push({ category: "email", fingerprint: "email#1" })),
    (x) => (x.redaction.reviews[0].reviewerId = x.action.proposedBy),
    (x) => (x.requester.roles = ["caseworker"]),
    (x) => (x.action.status = "draft"),
    (x) => (x.policy.integrityVerified = false),
    (x) => (x.approvals[0].decision = "reject"),
    (x) => Object.assign(x.approvals[0], { decision: "reject", expiresAt: "2026-11-20T14:30:00.000Z", reviewerActive: false, policyVersion: 2 }),
    (x) => (x.policy.activatedAt = "2026-11-20T14:30:00.000Z"),
    (x) => (x.approvals[1].integrity.chainEventPresent = false),
    (x) => (x.redaction.findings.push({ category: "ssn", fingerprint: "ssn#1" })),
  ];
  const k = Math.floor(r() * 3);
  for (let i = 0; i < k; i += 1) (mutations[Math.floor(r() * mutations.length)] as (x: Record<string, any>) => void)(s);
  return s;
}

function randomString(r: () => number): string {
  const pool = ["a", "Z", "é", "ÿ", " ", "😀", "\n", "\t", "\u0001", '"', "\\", "/", "￿", "\u0000", " ", "0"];
  return Array.from({ length: Math.floor(r() * 12) }, () => pool[Math.floor(r() * pool.length)]).join("");
}

function randomValue(r: () => number, depth = 0): unknown {
  const k = Math.floor(r() * (depth > 3 ? 4 : 7));
  switch (k) {
    case 0:
      return null;
    case 1:
      return r() < 0.5;
    case 2:
      return Math.floor((r() - 0.5) * 2 ** 40);
    case 3:
      return randomString(r);
    case 4:
      return Array.from({ length: Math.floor(r() * 4) }, () => randomValue(r, depth + 1));
    default: {
      const o: Record<string, unknown> = {};
      for (let i = 0; i < Math.floor(r() * 5); i += 1) o[randomString(r) || "k"] = randomValue(r, depth + 1);
      return o;
    }
  }
}

const SCAN_SNIPPETS = [
  "SSN 123-45-6789", "call (555) 201-3344", "+1 555.201.3344", "x@y.example", "card 4111 1111 1111 1111", "card 1234 5678 9012 3456",
  "DOB: 03/04/1980", "acct #00012345", "A123456789", "A-123-456-789", "lorem", "été", "😀", "555-2013344", "12-555-201-3344-9",
  // Formats and look-alike characters added after the independent review (see docs/CLAIMS_AND_EVIDENCE.md §12).
  "SSN 123456789", "SSN 123.45.6789", "123\u201145\u20116789", "\uff14\uff11\uff11\uff11 1111 1111 1111", "born on 01/02/1990",
  "routing/acct no: 1234-5678-90", "555\u00a0201\u00a03344", "social security number: 123456789", "a\uff20b.example",
  "4111.1111.1111.1111", "account" + " ".repeat(40) + "x", "\u0663\u0664\u0665-12-3456",
];

test("JavaScript and Python agree on 400 random gate decisions, 300 canonicalizations and 200 scans", () => {
  const r = rng(20261120);
  const policy = defaultPolicyDefinition();
  const cases: Record<string, unknown>[] = [];
  const expected: string[] = [];
  for (let i = 0; i < 400; i += 1) {
    const snapshot = i % 2 === 0 ? nearPermittedSnapshot(r) : randomSnapshot(r);
    cases.push({ kind: "decide", snapshot, policy });
    expected.push(canonicalize(decide(snapshot as any, policy)));
  }
  for (let i = 0; i < 300; i += 1) {
    const value = randomValue(r);
    cases.push({ kind: "canon", value });
    let out: string;
    try {
      out = canonicalize(value);
    } catch {
      out = "ERROR";
    }
    expected.push(out);
  }
  for (let i = 0; i < 200; i += 1) {
    const text = Array.from({ length: 1 + Math.floor(r() * 6) }, () => SCAN_SNIPPETS[Math.floor(r() * SCAN_SNIPPETS.length)]).join(r() < 0.5 ? " " : ", ");
    cases.push({ kind: "scan", text });
    expected.push(canonicalize(scanForEvidence(text)));
  }
  const decisions = expected.slice(0, 400).map((e) => JSON.parse(e).decision);
  assert.ok(decisions.includes("PERMIT") && decisions.includes("DENY"), "the random set exercises both outcomes");

  const dir = mkdtempSync(join(tmpdir(), "aletheia-xi-"));
  try {
    const file = join(dir, "cases.json");
    writeFileSync(file, JSON.stringify(cases));
    const res = spawnSync("python3", ["-I", join(packageRoot(), "tests", "fixtures", "py_batch.py"), file], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    assert.equal(res.status, 0, res.stderr);
    const actual = JSON.parse(res.stdout) as string[];
    assert.equal(actual.length, expected.length);
    for (let i = 0; i < expected.length; i += 1) {
      assert.equal(actual[i], expected[i], `case ${i} (${(cases[i] as { kind: string }).kind}) differs between implementations`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
