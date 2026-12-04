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
    const a = new AnthropicAdvisor({ apiKey: "test-key", model: "claude-sonnet-4-5", baseUrl: s.url });
    const res = await a.recommend(matter);
    assert.equal(res.output.proposedActionType, "send_client_notice");
    assert.equal(res.source.isAiModel, true);
    assert.equal(res.source.providerRequestId, "msg_123");
    const req = s.seen[0]!;
    // A non-Anthropic base URL (here the local stub, like the Replit model-farm proxy) keeps the
    // Bearer scheme; api.anthropic.com itself uses x-api-key — pinned by the test below.
    assert.equal(req.headers["authorization"], "Bearer test-key");
    assert.equal(req.headers["x-api-key"], undefined);
    assert.equal(req.headers["anthropic-version"], "2023-06-01");
    assert.equal(req.body.model, "claude-sonnet-4-5");
    assert.ok(req.body.max_tokens > 0);
    assert.equal(req.body.messages[0].role, "user");
    for (const removed of ["temperature", "top_p", "top_k"]) assert.ok(!(removed in req.body), `${removed} must not be sent (the adapter sets no sampling parameters)`);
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
  const s = await stub(() => ({ status: 529, body: { type: "error", error: { type: "overloaded_error", message: "Overloaded" } } }));
  const logged: { message: string; fields?: Record<string, unknown> }[] = [];
  const logger = {
    info: () => {},
    warn: () => {},
    error: (message: string, fields?: Record<string, unknown>) => {
      logged.push({ message, fields });
    },
  };
  try {
    await assert.rejects(() => new AnthropicAdvisor({ apiKey: "k", model: "m", baseUrl: s.url, logger }).recommend(matter), (e: unknown) => e instanceof AppError && e.code === "ADVISOR_ERROR");
    // The upstream failure is logged server-side with its status and Anthropic error type.
    assert.equal(logged.length, 1);
    assert.equal(logged[0]!.fields?.status, 529);
    assert.equal(logged[0]!.fields?.errorType, "overloaded_error");
  } finally {
    s.close();
  }
  await assert.rejects(() => new AnthropicAdvisor({ apiKey: "k", model: "m", baseUrl: "http://127.0.0.1:9", timeoutMs: 2000, logger }).recommend(matter), (e: unknown) => e instanceof AppError && e.code === "ADVISOR_UNAVAILABLE");
});

test("advisor output validation rejects unknown action types and oversized fields", () => {
  assert.throws(() => checkAdvisorOutput({ ...goodOutput, proposedActionType: "transfer_funds" }));
  assert.throws(() => checkAdvisorOutput({ ...goodOutput, summary: "x".repeat(2000) }));
  assert.throws(() => checkAdvisorOutput({ ...goodOutput, risks: "none" }));
  assert.equal(checkAdvisorOutput({ ...goodOutput, draftContent: null }).draftContent, null);
});

test("anthropic adapter: an api.anthropic.com base URL uses the documented x-api-key header", async () => {
  let seenUrl = "";
  let seenHeaders: Record<string, string> = {};
  let seenBody: any;
  const fetchImpl: typeof fetch = async (input, init) => {
    seenUrl = String(input);
    seenHeaders = (init?.headers ?? {}) as Record<string, string>;
    seenBody = JSON.parse(String(init?.body ?? "{}"));
    return new Response(JSON.stringify({ id: "msg_9", type: "message", role: "assistant", content: [{ type: "text", text: JSON.stringify(goodOutput) }], stop_reason: "end_turn" }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const a = new AnthropicAdvisor({ apiKey: "test-key", model: "claude-sonnet-4-5", baseUrl: "https://api.anthropic.com", fetchImpl });
  const res = await a.recommend(matter);
  assert.equal(res.source.providerRequestId, "msg_9");
  assert.equal(seenUrl, "https://api.anthropic.com/v1/messages");
  assert.equal(seenHeaders["x-api-key"], "test-key");
  assert.ok(!("authorization" in seenHeaders), "the Bearer header must not be sent to api.anthropic.com");
  assert.equal(seenHeaders["anthropic-version"], "2023-06-01");
  assert.equal(seenBody.model, "claude-sonnet-4-5");
});

test("anthropic adapter: an explicit authScheme overrides the base-URL default", async () => {
  const s = await stub(() => ({ status: 200, body: { id: "msg_10", type: "message", role: "assistant", content: [{ type: "text", text: JSON.stringify(goodOutput) }], stop_reason: "end_turn" } }));
  try {
    const a = new AnthropicAdvisor({ apiKey: "test-key", model: "m", baseUrl: s.url, authScheme: "x-api-key" });
    await a.recommend(matter);
    const req = s.seen[0]!;
    assert.equal(req.headers["x-api-key"], "test-key");
    assert.equal(req.headers["authorization"], undefined);
  } finally {
    s.close();
  }
});

test("anthropic adapter: upstream error detail is logged server-side, never the key, and the client message stays generic", async () => {
  const s = await stub(() => ({ status: 400, body: { type: "error", error: { type: "invalid_request_error", message: "model: claude-sonnet-5-5 was not found" } } }));
  const logged: { message: string; fields?: Record<string, unknown> }[] = [];
  const logger = {
    info: () => {},
    warn: () => {},
    error: (message: string, fields?: Record<string, unknown>) => {
      logged.push({ message, fields });
    },
  };
  try {
    const a = new AnthropicAdvisor({ apiKey: "sk-test-SECRETKEY", model: "claude-sonnet-5-5", baseUrl: s.url, logger });
    await assert.rejects(
      () => a.recommend(matter),
      (e: unknown) => {
        assert.ok(e instanceof AppError);
        assert.equal(e.code, "ADVISOR_ERROR");
        assert.ok(e.message.includes("HTTP 400"));
        assert.ok(!e.message.includes("invalid_request_error"), "the client message must not carry upstream detail");
        return true;
      },
    );
    assert.equal(logged.length, 1);
    assert.equal(logged[0]!.fields?.status, 400);
    assert.equal(logged[0]!.fields?.errorType, "invalid_request_error");
    assert.match(String(logged[0]!.fields?.errorMessage), /was not found/);
    assert.ok(!JSON.stringify(logged).includes("sk-test-SECRETKEY"), "the API key must never appear in the log");
  } finally {
    s.close();
  }
});

test("anthropic adapter: an upstream error body without error fields still logs the status", async () => {
  const s = await stub(() => ({ status: 500, body: "upstream exploded" }));
  const logged: { message: string; fields?: Record<string, unknown> }[] = [];
  const logger = {
    info: () => {},
    warn: () => {},
    error: (message: string, fields?: Record<string, unknown>) => {
      logged.push({ message, fields });
    },
  };
  try {
    await assert.rejects(() => new AnthropicAdvisor({ apiKey: "k", model: "m", baseUrl: s.url, logger }).recommend(matter), (e: unknown) => e instanceof AppError && e.code === "ADVISOR_ERROR");
    assert.equal(logged.length, 1);
    assert.equal(logged[0]!.fields?.status, 500);
    assert.equal(logged[0]!.fields?.errorType, null);
    assert.equal(logged[0]!.fields?.errorMessage, null);
  } finally {
    s.close();
  }
});
