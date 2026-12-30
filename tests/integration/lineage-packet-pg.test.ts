// SPDX-License-Identifier: MPL-2.0
// RFC-074 LP-2 — Lineage Packet surfaces over HTTP against real
// PostgreSQL. Runs ONLY when ALETHEIA_TEST_POSTGRES_URL is set to a
// disposable database; otherwise the test passes with a recorded
// skip (same convention as the other *-pg suites). The SQLite twin
// is lineage-packet-api.test.ts:
// creating an action writes its first (intake) packet in the same
// transaction, citing the recommendation it was drafted from and
// that run's RFC-067 snapshot; a revision writes a draft-stage
// packet and submission a review-stage packet; the chain read
// returns the packets newest first with a clean chain verdict; the
// single-packet read resolves its citations; a tampered stored row
// fails closed; and a direct store append naming the wrong chain
// head is refused with a 409 conflict.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";
import { recordLineagePacket } from "../../src/server/domain/lineage-packet-store.js";
import { AppError } from "../../src/server/util.js";

const MATTER = {
  title: "SYNTHETIC lineage packet matter",
  category: "housing",
  clientName: "Synthetic Client",
  description: "Synthetic matter for the RFC-074 LP-2 integration suite.",
  isSynthetic: true,
};

test("lineage packets against PostgreSQL: producing-path writes, chain read, single-packet read, tamper fails closed, wrong-head append refused", async (t) => {
  const pgUrl = process.env["ALETHEIA_TEST_POSTGRES_URL"] ?? "";
  if (!pgUrl) {
    t.skip("ALETHEIA_TEST_POSTGRES_URL is not set; no real PostgreSQL was run in this environment.");
    return;
  }
  const env = await startTestEnv({ postgresUrl: pgUrl });
  try {
    const cw = await env.as("caseworker");
    const m = await cw.post("/api/matters", MATTER);
    assert.equal(m.status, 201, m.text);
    const matterId = m.body.matter.id as string;

    const rec = await cw.post(`/api/matters/${matterId}/recommendations`, {
      summary: "Synthetic suggestion",
      rationale: "Synthetic rationale",
      proposedActionType: "send_client_notice",
      proposedRecipientKind: "client",
      draftContent: "Synthetic draft body",
      risks: [],
    });
    assert.equal(rec.status, 201, rec.text);
    const recommendationId = rec.body.recommendation.id as string;

    const created = await cw.post(`/api/matters/${matterId}/actions`, {
      type: "send_client_notice",
      title: "Synthetic notice",
      recipient: { kind: "client", name: "Synthetic Client", address: "client@example.invalid" },
      content: "Synthetic notice body v1",
      recommendationId,
    });
    assert.equal(created.status, 201, created.text);
    const action = created.body.action;
    const actionId = action.id as string;

    const chain1 = await cw.get(`/api/matters/${matterId}/artifacts/${actionId}/packets`);
    assert.equal(chain1.status, 200, chain1.text);
    assert.equal(chain1.body.chain.chainOk, true, JSON.stringify(chain1.body.chain));
    assert.equal(chain1.body.chain.packets.length, 1);
    const first = chain1.body.chain.packets[0];
    assert.equal(first.stage, "intake");
    assert.equal(first.previousPacketHash, null);
    assert.equal(first.advisoryLineage.recommendationRef, recommendationId);
    assert.ok(first.inputLineage.snapshotHash, "the intake packet carries the source recommendation's RFC-067 snapshot hash");
    assert.equal(first.writerKind, "service");
    assert.equal(first.retrospective, false);

    const revised = await cw.patch(`/api/actions/${actionId}`, { content: "Synthetic notice body v2", expectedRevision: 1 });
    assert.equal(revised.status, 200, revised.text);
    const submitted = await cw.post(`/api/actions/${actionId}/submit`, { expectedRevision: 2 });
    assert.equal(submitted.status, 200, submitted.text);

    const chain2 = await cw.get(`/api/matters/${matterId}/artifacts/${actionId}/packets`);
    assert.equal(chain2.body.chain.chainOk, true, JSON.stringify(chain2.body.chain));
    assert.equal(chain2.body.chain.packets.length, 3);
    assert.deepEqual(
      chain2.body.chain.packets.map((p: { stage: string }) => p.stage),
      ["review", "draft", "intake"],
      "newest first, one packet per formation step",
    );

    const single = await cw.get(`/api/packets/${first.packetId}`);
    assert.equal(single.status, 200, single.text);
    assert.equal(single.body.packet.packetId, first.packetId);
    assert.equal(single.body.citations.ok, true, JSON.stringify(single.body.citations));

    // Wrong-head append is refused 409 (LINEAGE_CHAIN_HEAD_MISMATCH).
    const tenantId = "default";
    await assert.rejects(
      recordLineagePacket(env.app.context.store, tenantId, {
        packetId: "packet_wronghead",
        tenantId,
        matterId,
        artifactRef: actionId,
        artifactVersion: 4,
        stage: "draft",
        correlationId: "corr_wronghead",
        inputLineage: { sourceHashes: [first.outputHash], snapshotHash: null, configurationRef: "test:wrong-head" },
        advisoryLineage: { recommendationRef: null, traceHash: null, debatePackageHash: null, stressTestRef: null },
        humanLineage: { draftRevisionRefs: [], decisionRef: null },
        outputHash: first.outputHash,
        eventSpan: { fromSeq: 99, toSeq: 99 },
        previousPacketHash: first.packetHash,
        retrospective: false,
        writerKind: "service",
        createdAt: new Date().toISOString(),
      }),
      (e: unknown) => e instanceof AppError && e.status === 409 && e.code === "LINEAGE_CHAIN_HEAD_MISMATCH",
    );

    // A tampered stored row fails closed on read. The append-only
    // trigger is dropped first, simulating an attacker with raw
    // database write access — the sealed read is the control that
    // catches what the trigger cannot.
    const store = env.app.context.store;
    await store.run(store.kind === "postgres" ? "DROP TRIGGER lineage_packets_no_change ON lineage_packets" : "DROP TRIGGER lineage_packets_no_update");
    await store.run("UPDATE lineage_packets SET record_json = ? WHERE id = ?", '{"tampered":true}', first.packetId);
    const chain3 = await cw.get(`/api/matters/${matterId}/artifacts/${actionId}/packets`);
    assert.equal(chain3.status, 500, chain3.text);
    assert.equal(chain3.body.error.code, "LINEAGE_PACKET_INTEGRITY");
  } finally {
    await env.close();
  }
});
