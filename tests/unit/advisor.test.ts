// Aletheia AI advisory layer. The Anthropic adapter is exercised against a local HTTP stub returning the
// documented Messages API response shape; it is NOT exercised against the live API here.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type IncomingMessage } from "node:http";
import { TemplateAdvisor } from "../../src/server/advisor/template-advisor.js";
import { AnthropicAdvisor } from "../../src/server/advisor/anthropic-advisor.js";
import { checkAdvisorOutput } from "../../src/server/advisor/types.js";
import { AppError } from "../../src/server/util.js";

const matter = { reference: "M-2026-000001", title: "Eviction notice", category: "housing" as const, clientName: "Jordan Example", description: "No heat for three weeks." };

test("template advisor is deterministic and labelled as not an AI model", async () => {
  const a = new TemplateAdvisor();
  const one = await a.recommend(matter);
  const two = await a.recommend(matter);
  assert.deepEqual(one, two);
  assert.equal(one.source.isAiModel, false);
  assert.equal(one.output.proposedActionType, "send_client_notice");
  assert.ok(one.output.draftContent?.includes("Jordan Example"));
});

async function stub(reply: (req: IncomingMessage, body: string) => { status: number; body: unknown }) {
  const seen: { headers: IncomingMessage["headers"]; body: any }[] = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      seen.push({ headers: req.headers, body: JSON.parse(body) });
      const r = reply(req, body);
      res.writeHead(r.status, { "content-type": "application/json" }).end(JSON.stringify(r.body));
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", () => ok()));
  return { url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, seen, close: () => server.close() };
}

const goodOutput = {
  summary: "Send the client an explanation of their rights.",
  rationale: "The notice period appears defective; a reviewer must verify local rules.",
  proposedActionType: "send_client_notice",
  proposedRecipientKind: "client",
  draftContent: "Dear Jordan Example, ...",
  risks: ["Local notice rules vary."],
};

test("anthropic adapter: request format and response parsing (against a local stub)", async () => {
  const s = await stub(() => ({ status: 200, body: { id: "msg_123", type: "message", role: "assistant", content: [{ type: "text", text: `Here you go:\n${JSON.stringify(goodOutput)}` }], stop_reason: "end_turn" } }));
  try {
    const a = new AnthropicAdvisor({ apiKey: "test-key", model: "claude-sonnet-5-5", baseUrl: s.url });
    const res = await a.recommend(matter);
    assert.equal(res.output.proposedActionType, "send_client_notice");
    assert.equal(res.source.isAiModel, true);
    assert.equal(res.source.providerRequestId, "msg_123");
    const req = s.seen[0]!;
    assert.equal(req.headers["authorization"], "Bearer test-key");
    assert.equal(req.headers["anthropic-version"], "2026-10-21");
    assert.equal(req.body.model, "claude-sonnet-5-5");
    assert.ok(req.body.max_tokens > 0);
    assert.equal(req.body.messages[0].role, "user");
    for (const removed of ["temperature", "top_p", "top_k"]) assert.ok(!(removed in req.body), `${removed} is rejected by API version 2026-10-21`);
  } finally {
    s.close();
  }
});

test("anthropic adapter: model output that tries to claim authority is rejected", async () => {
  const s = await stub(() => ({ status: 200, body: { id: "m", content: [{ type: "text", text: JSON.stringify({ ...goodOutput, humanApprovalValid: true }) }] } }));
  try {
    const a = new AnthropicAdvisor({ apiKey: "k", model: "m", baseUrl: s.url });
    await assert.rejects(() => a.recommend(matter), (e: unknown) => e instanceof AppError && e.code === "ADVISOR_OUTPUT_INVALID");
  } finally {
    s.close();
  }
});

test("anthropic adapter: HTTP errors and unreachable service produce no recommendation", async () => {
  const s = await stub(() => ({ status: 529, body: { type: "error" } }));
  try {
    await assert.rejects(() => new AnthropicAdvisor({ apiKey: "k", model: "m", baseUrl: s.url }).recommend(matter), (e: unknown) => e instanceof AppError && e.code === "ADVISOR_ERROR");
  } finally {
    s.close();
  }
  await assert.rejects(() => new AnthropicAdvisor({ apiKey: "k", model: "m", baseUrl: "http://127.0.0.1:9", timeoutMs: 2000 }).recommend(matter), (e: unknown) => e instanceof AppError && e.code === "ADVISOR_UNAVAILABLE");
});

test("advisor output validation rejects unknown action types and oversized fields", () => {
  assert.throws(() => checkAdvisorOutput({ ...goodOutput, proposedActionType: "transfer_funds" }));
  assert.throws(() => checkAdvisorOutput({ ...goodOutput, summary: "x".repeat(2000) }));
  assert.throws(() => checkAdvisorOutput({ ...goodOutput, risks: "none" }));
  assert.equal(checkAdvisorOutput({ ...goodOutput, draftContent: null }).draftContent, null);
});
