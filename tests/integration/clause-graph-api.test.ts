// Clause Integrity Graph (RFC-014) and Source Lineage Anchors (RFC-052) —
// API behaviour. The graph authorises nothing; relationships must cite
// Proof Packets that resolve in the same tenant; anchors pin extracted
// text to an exact source version and verify mechanically; the
// anchor-stale set derives exactly from source supersession records.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";
import { putContentAsync } from "../../src/server/domain/contents.js";

const SOURCE_BODY = "The fee for late payment is 25 dollars per month.\nThe notice period is 30 days.";

async function seedGraph(admin: { post: (path: string, body: unknown) => Promise<{ status: number; body: any }> }) {
  const packet = await admin.post("/api/graph/nodes", { nodeId: "PK_1_v1", nodeType: "proof_packet", fields: { kind: "approval" } });
  assert.equal(packet.status, 201, JSON.stringify(packet.body));
  const clause = await admin.post("/api/graph/nodes", { nodeId: "CL_1_v1", nodeType: "clause", fields: { title: "Late fee" } });
  assert.equal(clause.status, 201, JSON.stringify(clause.body));
  const kase = await admin.post("/api/graph/nodes", { nodeId: "CASE_1_v1", nodeType: "case", fields: {} });
  assert.equal(kase.status, 201, JSON.stringify(kase.body));
}

test("graph routes require a session and the graph permissions", async () => {
  const env = await startTestEnv();
  try {
    const anon = await env.client().get("/api/graph");
    assert.equal(anon.status, 401);
    const cw = await env.as("caseworker");
    assert.equal((await cw.get("/api/graph")).status, 403, "caseworkers do not hold graph.read");
    assert.equal((await cw.post("/api/graph/nodes", { nodeId: "X_v1", nodeType: "clause" })).status, 403);
    const auditor = await env.as("auditor");
    assert.equal((await auditor.get("/api/graph")).status, 200, "auditors hold graph.read");
    assert.equal((await auditor.post("/api/graph/nodes", { nodeId: "X_v1", nodeType: "clause" })).status, 403, "auditors do not hold graph.manage");
  } finally {
    await env.close();
  }
});

test("nodes: create, supersede, resolve latest and time-bound; cross-tenant parents refused", async () => {
  const env = await startTestEnv();
  try {
    const admin = await env.as("admin");
    await seedGraph(admin);
    const v2 = await admin.post("/api/graph/nodes", { nodeId: "CL_1_v2", nodeType: "clause", lineageParent: "CL_1_v1", fields: { title: "Late fee (revised)" } });
    assert.equal(v2.status, 201, JSON.stringify(v2.body));
    assert.equal(v2.body.node.versionId, 2);

    const detail = await admin.get("/api/graph/nodes/CL_1_v1");
    assert.equal(detail.status, 200);
    assert.equal(detail.body.node.nodeId, "CL_1_v2", "resolution returns the latest version in the chain");
    assert.deepEqual(
      detail.body.versions.map((n: { nodeId: string }) => n.nodeId),
      ["CL_1_v1", "CL_1_v2"],
    );

    const at = await admin.get("/api/graph/nodes/CL_1_v1?at=2000-01-01T00:00:00.000Z");
    assert.equal(at.status, 404, "no version existed before the chain began");

    const dup = await admin.post("/api/graph/nodes", { nodeId: "CL_1_v1", nodeType: "clause" });
    assert.equal(dup.status, 400);
    assert.equal(dup.body.error.code, "GRAPH_NODE_EXISTS");

    const badParent = await admin.post("/api/graph/nodes", { nodeId: "CL_9_v2", nodeType: "clause", lineageParent: "CL_9_v1" });
    assert.equal(badParent.status, 400);
    assert.equal(badParent.body.error.code, "GRAPH_LINEAGE_PARENT_MISSING");

    const badType = await admin.post("/api/graph/nodes", { nodeId: "ZZ_1_v1", nodeType: "spreadsheet" });
    assert.equal(badType.status, 400);
    assert.equal(badType.body.error.code, "GRAPH_NODE_TYPE_UNKNOWN");

    const otherTenant = await admin.post("/api/graph/nodes?tenant=other", { nodeId: "CL_2_v2", nodeType: "clause", lineageParent: "CL_1_v1" });
    assert.equal(otherTenant.status, 403, "a tenant outside the caller's memberships is refused before any lineage check");
  } finally {
    await env.close();
  }
});

test("edges: the packet-binding rule is enforced at write time", async () => {
  const env = await startTestEnv();
  try {
    const admin = await env.as("admin");
    await seedGraph(admin);

    const noEvidence = await admin.post("/api/graph/edges", { fromId: "CASE_1_v1", toId: "CL_1_v1", edgeType: "case_has_clause", evidence: [] });
    assert.equal(noEvidence.status, 400);
    assert.equal(noEvidence.body.error.code, "GRAPH_EVIDENCE_REQUIRED");

    const ghost = await admin.post("/api/graph/edges", { fromId: "CASE_1_v1", toId: "CL_1_v1", edgeType: "case_has_clause", evidence: ["PK_GHOST"] });
    assert.equal(ghost.status, 400);
    assert.equal(ghost.body.error.code, "GRAPH_EVIDENCE_UNRESOLVED");

    const notPacket = await admin.post("/api/graph/edges", { fromId: "CASE_1_v1", toId: "CL_1_v1", edgeType: "case_has_clause", evidence: ["CL_1_v1"] });
    assert.equal(notPacket.status, 400);
    assert.equal(notPacket.body.error.code, "GRAPH_EVIDENCE_UNRESOLVED", "evidence must resolve to a proof_packet node, not any node");

    const inferredNoConfidence = await admin.post("/api/graph/edges", { fromId: "CASE_1_v1", toId: "CL_1_v1", edgeType: "case_has_clause", evidence: ["PK_1_v1"], inferred: true });
    assert.equal(inferredNoConfidence.status, 400);
    assert.equal(inferredNoConfidence.body.error.code, "GRAPH_CONFIDENCE_REQUIRED");

    const ok = await admin.post("/api/graph/edges", { fromId: "CASE_1_v1", toId: "CL_1_v1", edgeType: "case_has_clause", evidence: ["PK_1_v1"] });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));

    const graph = await admin.get("/api/graph");
    assert.equal(graph.body.edges.length, 1);
    assert.equal(graph.body.graphVersion, 4, "three nodes plus one edge");
  } finally {
    await env.close();
  }
});

test("model view: confidential fields are redacted and the redaction leaves a receipt", async () => {
  const env = await startTestEnv();
  try {
    const admin = await env.as("admin");
    const created = await admin.post("/api/graph/nodes", {
      nodeId: "CL_7_v1",
      nodeType: "clause",
      sensitivity: "internal",
      fields: { title: "Fees", account: "123-45" },
      fieldSensitivity: { account: "restricted" },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const view = await admin.post("/api/graph/nodes/CL_7_v1/model-view", { purpose: "test preview" });
    assert.equal(view.status, 200, JSON.stringify(view.body));
    assert.equal(view.body.node.fields.account, "[redacted]");
    assert.equal(view.body.node.fields.title, "Fees");
    assert.deepEqual(view.body.redactedFields, ["account"]);
    assert.ok(view.body.receiptId.startsWith("rcpt_"));
    const receipts = await env.app.context.store.get<{ n: number }>("SELECT COUNT(*) AS n FROM graph_redaction_receipts");
    assert.equal(Number(receipts?.n), 1);
  } finally {
    await env.close();
  }
});

async function seedMatterAndSource(env: Awaited<ReturnType<typeof startTestEnv>>) {
  const cw = await env.as("caseworker");
  const matter = await cw.post("/api/matters", { title: "SYNTHETIC anchor matter", category: "housing", clientName: "Jordan Example", description: "Synthetic test.", isSynthetic: true });
  assert.equal(matter.status, 201, JSON.stringify(matter.body));
  const matterId = matter.body.matter.id as string;
  const now = env.clock.now().toISOString();
  const hash = await putContentAsync(env.app.context.store, SOURCE_BODY, now);
  return { matterId, hash };
}

test("anchors: create against a pinned source version, verify to a match", async () => {
  const env = await startTestEnv();
  try {
    const { matterId, hash } = await seedMatterAndSource(env);
    const admin = await env.as("admin");
    const anchor = await admin.post(`/api/matters/${matterId}/anchors`, {
      sourceId: "lease",
      sourceContentHash: hash,
      location: { charStart: 0, charEnd: 49 },
      extractedText: "The fee for late payment is 25 dollars per month.",
      extractionMethod: "human",
      extractedByActorId: env.users.admin.id,
      packetId: "PK_1_v1",
    });
    assert.equal(anchor.status, 201, JSON.stringify(anchor.body));
    const verified = await admin.post(`/api/matters/${matterId}/anchors/${anchor.body.anchor.id}/verify`, {});
    assert.equal(verified.status, 201, JSON.stringify(verified.body));
    assert.equal(verified.body.verification.result, "match");

    const missing = await admin.post(`/api/matters/${matterId}/anchors`, {
      sourceId: "lease",
      sourceContentHash: "f".repeat(64),
      location: { charStart: 0, charEnd: 4 },
      extractedText: "The ",
      extractionMethod: "human",
      extractedByActorId: env.users.admin.id,
      packetId: "PK_1_v1",
    });
    assert.equal(missing.status, 400);
    assert.equal(missing.body.error.code, "ANCHOR_SOURCE_NOT_FOUND");
  } finally {
    await env.close();
  }
});

test("anchors: an extraction that differs from the source verifies to a mismatch; method discipline holds", async () => {
  const env = await startTestEnv();
  try {
    const { matterId, hash } = await seedMatterAndSource(env);
    const admin = await env.as("admin");
    const wrong = await admin.post(`/api/matters/${matterId}/anchors`, {
      sourceId: "lease",
      sourceContentHash: hash,
      location: { charStart: 0, charEnd: 49 },
      extractedText: "The fee for late payment is 99 dollars per month.",
      extractionMethod: "model",
      modelRunId: "run_test_1",
      packetId: "PK_1_v1",
    });
    assert.equal(wrong.status, 201, JSON.stringify(wrong.body));
    const verified = await admin.post(`/api/matters/${matterId}/anchors/${wrong.body.anchor.id}/verify`, {});
    assert.equal(verified.body.verification.result, "mismatch");

    const humanWithRun = await admin.post(`/api/matters/${matterId}/anchors`, {
      sourceId: "lease",
      sourceContentHash: hash,
      location: { charStart: 0, charEnd: 4 },
      extractedText: "The ",
      extractionMethod: "human",
      extractedByActorId: env.users.admin.id,
      modelRunId: "run_test_1",
      packetId: "PK_1_v1",
    });
    assert.equal(humanWithRun.status, 400);
    assert.equal(humanWithRun.body.error.code, "ANCHOR_METHOD_RUN_MISMATCH");

    const modelNoRun = await admin.post(`/api/matters/${matterId}/anchors`, {
      sourceId: "lease",
      sourceContentHash: hash,
      location: { charStart: 0, charEnd: 4 },
      extractedText: "The ",
      extractionMethod: "model",
      packetId: "PK_1_v1",
    });
    assert.equal(modelNoRun.status, 400);
    assert.equal(modelNoRun.body.error.code, "ANCHOR_MODEL_RUN_REQUIRED");
  } finally {
    await env.close();
  }
});

test("citations: extracted needs anchors, asserted needs words and forbids anchors", async () => {
  const env = await startTestEnv();
  try {
    const { matterId, hash } = await seedMatterAndSource(env);
    const admin = await env.as("admin");
    const anchor = await admin.post(`/api/matters/${matterId}/anchors`, {
      sourceId: "lease",
      sourceContentHash: hash,
      location: { lineStart: 2, lineEnd: 2 },
      extractedText: "The notice period is 30 days.",
      extractionMethod: "human",
      extractedByActorId: env.users.admin.id,
      packetId: "PK_1_v1",
    });
    assert.equal(anchor.status, 201, JSON.stringify(anchor.body));
    const anchorId = anchor.body.anchor.id as string;

    const noAnchor = await admin.post(`/api/matters/${matterId}/citations`, { subjectKind: "fact", subjectId: "F-1", basis: "extracted", anchorIds: [] });
    assert.equal(noAnchor.status, 400);
    assert.equal(noAnchor.body.error.code, "CITATION_ANCHOR_REQUIRED");

    const assertedWithAnchor = await admin.post(`/api/matters/${matterId}/citations`, { subjectKind: "fact", subjectId: "F-2", basis: "asserted", assertedBasis: "Client instruction", anchorIds: [anchorId] });
    assert.equal(assertedWithAnchor.status, 400);
    assert.equal(assertedWithAnchor.body.error.code, "CITATION_ASSERTED_WITH_ANCHORS");

    const assertedNoWords = await admin.post(`/api/matters/${matterId}/citations`, { subjectKind: "claim", subjectId: "C-1", basis: "asserted" });
    assert.equal(assertedNoWords.status, 400);
    assert.equal(assertedNoWords.body.error.code, "CITATION_BASIS_REQUIRED");

    const ok = await admin.post(`/api/matters/${matterId}/citations`, { subjectKind: "fact", subjectId: "F-3", basis: "extracted", anchorIds: [anchorId] });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
  } finally {
    await env.close();
  }
});

test("supersession: replacing a source version marks exactly its anchors and their citations stale", async () => {
  const env = await startTestEnv();
  try {
    const { matterId, hash } = await seedMatterAndSource(env);
    const admin = await env.as("admin");
    const now = env.clock.now().toISOString();
    const newHash = await putContentAsync(env.app.context.store, "The fee for late payment is 30 dollars per month.\nThe notice period is 30 days.", now);

    const mkAnchor = async (sourceHash: string, text: string) => {
      const res = await admin.post(`/api/matters/${matterId}/anchors`, {
        sourceId: "lease",
        sourceContentHash: sourceHash,
        location: { charStart: 0, charEnd: text.length },
        extractedText: text,
        extractionMethod: "human",
        extractedByActorId: env.users.admin.id,
        packetId: "PK_1_v1",
      });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      return res.body.anchor.id as string;
    };
    const staleAnchor = await mkAnchor(hash, "The fee for late payment is 25 dollars per month.");
    const freshAnchor = await mkAnchor(newHash, "The fee for late payment is 30 dollars per month.");
    const cite = await admin.post(`/api/matters/${matterId}/citations`, { subjectKind: "fact", subjectId: "F-9", basis: "extracted", anchorIds: [staleAnchor] });
    assert.equal(cite.status, 201);

    const before = await admin.get(`/api/matters/${matterId}/anchors`);
    assert.deepEqual(before.body.stale.anchors, []);

    const sup = await admin.post(`/api/matters/${matterId}/source-supersessions`, { sourceId: "lease", fromHash: hash, toHash: newHash, rationale: "Corrected fee schedule received" });
    assert.equal(sup.status, 201, JSON.stringify(sup.body));

    const after = await admin.get(`/api/matters/${matterId}/anchors`);
    assert.deepEqual(
      after.body.stale.anchors.map((a: { id: string }) => a.id),
      [staleAnchor],
    );
    assert.deepEqual(
      after.body.stale.citations.map((c: { subjectId: string }) => c.subjectId),
      ["F-9"],
    );
    assert.ok(!after.body.stale.anchors.some((a: { id: string }) => a.id === freshAnchor));
  } finally {
    await env.close();
  }
});
