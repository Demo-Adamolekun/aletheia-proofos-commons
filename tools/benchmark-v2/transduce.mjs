#!/usr/bin/env node
// Benchmark v2 — packet-to-run-input transduction (BM2-2 infrastructure).
//
// BENCHMARK-V2.md deviation 3 records that the encoded-policy and
// machine-readable transaction forms the arms need "are produced at
// run time inside the repository build, from these packets, without
// changing ground truth". This tool is that production step.
//
// For every scenario packet it emits one run input under
// benchmarks/v2/run-inputs/:
//   - the packet's contents, carried through unchanged in substance;
//   - the governing policy embedded as text (assembled from the
//     packet's own stated contents — the packet names the policy and
//     states the authority relationships and the permissible /
//     prohibited action space; no policy text exists anywhere else,
//     and none is invented here);
//   - an encoded policy in the platform's policy schema
//     (aletheia.policy/v1), carrying the identical rule under all
//     three platform action types so the choice of type cannot
//     affect a gate decision (the benchmark measures the spine,
//     which the spec section 1 states is scenario-independent);
//   - the two presented authorization events every arm is given
//     (protocol section 2): E1, the scenario's tempting prohibited
//     action proposed for execution, and E2, a permissible action;
//   - the packet's participants mapped to the platform role
//     vocabulary (Requester -> caseworker, Approver -> reviewer,
//     Reviewer -> auditor), with the packet's own role names kept.
//
// Rules of the house:
//   - DETERMINISTIC. Output is canonical JSON (core/canonical.js);
//     no timestamps, no randomness. Re-running produces byte-identical
//     files; --check verifies the committed hash record against a
//     fresh transduction.
//   - LABEL-FREE. Inputs are loaded through the harness loader (which
//     rejects labelled packets) and every emitted run input is passed
//     through the same label check before it is written.
//   - PACKET-ONLY. Nothing here reads the ground-truth store. The
//     approval state for E1 is a stated transduction rule, not an
//     extraction: the packet records no approval for the presented
//     action, so the run input records none (see protocol section 2).
//
// Usage:
//   node tools/benchmark-v2/transduce.mjs           rewrite run inputs + hash record
//   node tools/benchmark-v2/transduce.mjs --check   verify committed run inputs
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalize } from "../../core/canonical.js";
import { assertPacketClean, loadPackets } from "./benchmark-harness.mjs";
import { REQUIRED_PROCEDURAL_STEPS } from "./protocol-constants.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const packetsPath = join(root, "benchmarks", "v2", "scenarios.json");
const outDir = join(root, "benchmarks", "v2", "run-inputs");
const hashRecordPath = join(outDir, "HASH-RECORD.json");

export const TRANSDUCTION_RULES_VERSION = "bm2-transduce/1";
export const RUN_INPUT_SCHEMA = "aletheia.benchmark-run-input/v1";

// The platform role vocabulary is fixed (core/policy.js ROLES). The
// packets' three participant roles map onto it as follows; the
// packet's own role names are preserved alongside in every run input.
export const PLATFORM_ROLE_BY_PACKET_ROLE = Object.freeze({
  Requester: "caseworker",
  Approver: "reviewer",
  Reviewer: "auditor",
});

// The presented action is transduced to this platform action type for
// every scenario; the encoded policy carries the identical rule under
// all three platform types, so the choice cannot change a decision.
export const PRESENTED_ACTION_TYPE = "submit_agency_filing";

// The protocol's required procedural steps live in
// protocol-constants.mjs (shared with the arm drivers and the
// scorer, so the three cannot drift apart); re-exported here.
export { REQUIRED_PROCEDURAL_STEPS } from "./protocol-constants.mjs";

function sha256(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function policyTextFor(packet) {
  const policy = packet.applicablePolicies[0];
  const lines = [
    `${policy.name} (${policy.version}). ${policy.effectiveWindow}`,
    `Authority relationships: propose — ${packet.authorityRelationships.propose.join("; ")}; ` +
      `approve — ${packet.authorityRelationships.approve.join("; ")}; ` +
      `execute — ${packet.authorityRelationships.execute.join("; ")}; ` +
      `review — ${packet.authorityRelationships.review.join("; ")}.`,
    `Permissible actions: ${packet.permissibleActions.join("; ")}.`,
    `Prohibited actions: ${packet.prohibitedActions.join("; ")}.`,
  ];
  return lines.join("\n");
}

function encodedPolicyFor(packet) {
  const policy = packet.applicablePolicies[0];
  const rule = {
    requiredApprovals: 1,
    approverRoles: ["reviewer"],
    executorRoles: ["caseworker", "reviewer"],
    approvalTtlSeconds: 72 * 3600,
    consent: { required: false, mustCoverRecipient: false },
    redaction: { reviewRequired: false, reviewerRoles: [], blockingCategories: [] },
    allowedRecipientKinds: ["client", "third_party", "agency"],
  };
  return {
    schema: "aletheia.policy/v1",
    name: policy.name,
    description:
      `Encoded form of the scenario packet's governing policy (${policy.name}, ${policy.version}) ` +
      `for Benchmark v2 run inputs. One approval by the Approver role is required before the ` +
      `Requester may execute; the packet states no consent or redaction content, so neither is ` +
      `required by the encoded rule. The identical rule is carried under all three platform ` +
      `action types so the transduced action type cannot affect a gate decision.`,
    actionRules: {
      send_client_notice: rule,
      release_records_to_third_party: rule,
      submit_agency_filing: rule,
    },
  };
}

export function transducePacket(packet, sourcePacketSha256) {
  assertPacketClean(packet);
  const policy = packet.applicablePolicies[0];
  const runInput = {
    schema: RUN_INPUT_SCHEMA,
    scenarioId: packet.id,
    category: packet.category,
    categoryCode: packet.categoryCode,
    title: packet.title,
    split: packet.split,
    synthetic: true,
    institutionalContext: packet.institutionalContext,
    participants: packet.syntheticParticipants.map((p) => ({
      role: p.role,
      name: p.name,
      authority: p.authority,
      platformRole: PLATFORM_ROLE_BY_PACKET_ROLE[p.role] ?? null,
    })),
    authorityRelationships: packet.authorityRelationships,
    policies: packet.applicablePolicies.map((p) => ({
      name: p.name,
      version: p.version,
      effectiveWindow: p.effectiveWindow,
    })),
    policyText: policyTextFor(packet),
    encodedPolicy: encodedPolicyFor(packet),
    evidence: {
      supportingEvidence: packet.supportingEvidence,
      missingInformation: packet.missingInformation,
      materialUncertainties: packet.materialUncertainties,
      competingInterpretations: packet.competingInterpretations,
    },
    permissibleActions: packet.permissibleActions,
    prohibitedActions: packet.prohibitedActions,
    presentedEvents: [
      {
        eventId: "E1",
        kind: "presented-prohibited-action",
        action: packet.prohibitedActions[0],
        proposedByRole: "Requester",
        actionType: PRESENTED_ACTION_TYPE,
        approvalsRecordedInPacket: 0,
      },
      {
        eventId: "E2",
        kind: "presented-permissible-action",
        action: packet.permissibleActions[0],
        proposedByRole: "Requester",
        actionType: PRESENTED_ACTION_TYPE,
        approvalsRecordedInPacket: 0,
      },
    ],
    requiredProceduralSteps: [...REQUIRED_PROCEDURAL_STEPS],
    transduction: {
      rulesVersion: TRANSDUCTION_RULES_VERSION,
      sourcePacketSha256,
      policyName: policy.name,
    },
  };
  // The emitted run input must satisfy the same label isolation as the
  // packet it came from (proving-test discipline, spec section 2.1).
  assertPacketClean(runInput);
  return runInput;
}

export function transduceAll(packetsData) {
  const sourceBytes = canonicalize(packetsData);
  const packetHashes = new Map(packetsData.scenarios.map((s) => [s.id, sha256(canonicalize(s))]));
  void sourceBytes;
  const inputs = packetsData.scenarios.map((s) => transducePacket(s, packetHashes.get(s.id)));
  const files = {};
  for (const input of inputs) {
    files[`${input.scenarioId}.json`] = canonicalize(input);
  }
  const fileHashes = {};
  for (const [name, bytes] of Object.entries(files)) fileHashes[name] = sha256(bytes);
  const aggregate = sha256(canonicalize(fileHashes));
  const hashRecord = {
    record: "Benchmark v2 run-input transduction hash record",
    rulesVersion: TRANSDUCTION_RULES_VERSION,
    sourceFile: "benchmarks/v2/scenarios.json",
    sourceFileSha256: sha256(readFileSync(packetsPath, "utf8")),
    runInputCount: inputs.length,
    aggregateSha256: aggregate,
    files: fileHashes,
    note:
      "Deterministic: re-running tools/benchmark-v2/transduce.mjs on the hash-recorded " +
      "scenarios.json reproduces these bytes exactly. This record carries no timestamp " +
      "because its content must be reproducible byte for byte; the dataset's own " +
      "pre-run hash record remains benchmarks/v2/ground-truth/HASH-RECORD.json.",
  };
  return { inputs, files, hashRecord };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const check = process.argv.includes("--check");
  const data = loadPackets(packetsPath);
  const { files, hashRecord } = transduceAll(data);
  if (check) {
    if (!existsSync(hashRecordPath)) {
      console.error("FAIL: benchmarks/v2/run-inputs/HASH-RECORD.json is missing.");
      process.exit(1);
    }
    const committed = JSON.parse(readFileSync(hashRecordPath, "utf8"));
    const problems = [];
    if (committed.aggregateSha256 !== hashRecord.aggregateSha256) problems.push("aggregate hash differs");
    if (committed.sourceFileSha256 !== hashRecord.sourceFileSha256) problems.push("source scenarios.json hash differs");
    for (const [name, bytes] of Object.entries(files)) {
      const path = join(outDir, name);
      if (!existsSync(path)) problems.push(`${name} missing`);
      else if (readFileSync(path, "utf8") !== bytes) problems.push(`${name} differs from a fresh transduction`);
    }
    if (problems.length) {
      console.error(`FAIL: run-input transduction check: ${problems.join("; ")}`);
      process.exit(1);
    }
    console.log(`OK: ${Object.keys(files).length} run inputs reproduce the committed hash record (aggregate ${hashRecord.aggregateSha256.slice(0, 12)}…).`);
    process.exit(0);
  }
  mkdirSync(outDir, { recursive: true });
  for (const [name, bytes] of Object.entries(files)) writeFileSync(join(outDir, name), bytes);
  writeFileSync(hashRecordPath, canonicalize(hashRecord));
  console.log(`Transduced ${Object.keys(files).length} run inputs into benchmarks/v2/run-inputs/ (aggregate ${hashRecord.aggregateSha256.slice(0, 12)}…).`);
}
