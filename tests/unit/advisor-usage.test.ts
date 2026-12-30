// CN-AI (26C) — per-call cost accounting, confirmed in code.
//
// AI_CONSOLIDATION.md §3 records the discipline: per-call
// accounting is recorded on the record's provenance. The advisor
// source is that provenance. Before this build the Anthropic
// adapter discarded the provider's usage block, so the accounting
// existed as discipline but not as data. These tests pin the
// capture: usage reported by the provider is recorded verbatim on
// the source; a response without a well-formed usage block records
// null (absent, never estimated); and the closed source validator
// accepts the accounting field while refusing malformed counts and
// any other new field.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { AnthropicAdvisor } from "../../src/server/advisor/anthropic-advisor.js";
import { checkAdvisorSource, type AdvisorMatter } from "../../src/server/advisor/types.js";

const matter: AdvisorMatter = {
  reference: "M-2026-001",
  title: "Synthetic matter",
  category: "housing",
  clientName: "Jordan Example",
  description: "Synthetic description for the cost-accounting test.",
};

const goodOutput = {
  summary: "Send the client an explanation of their rights.",
  rationale: "The notice period appears defective; a reviewer must verify local rules.",
  proposedActionType: "send_client_notice",
  proposedRecipientKind: "client",
  draftContent: "Dear Jordan Example, ...",
  risks: ["Local notice rules vary."],
};

function advisorReturning(body: unknown): AnthropicAdvisor {
  const fetchImpl = (async () =>
    ({
      ok: true,
      status: 200,
      json: async () => body,
      text: async () => JSON.stringify(body),
    }) as unknown as Response) as typeof fetch;
  return new AnthropicAdvisor({ apiKey: "test-key", model: "fixture-model", baseUrl: "http://127.0.0.1:9", fetchImpl });
}

describe("CN-AI per-call cost accounting (advisor usage)", () => {
  test("provider usage is recorded on the source provenance", async () => {
    const a = advisorReturning({
      id: "msg_usage_1",
      content: [{ type: "text", text: JSON.stringify(goodOutput) }],
      usage: { input_tokens: 1234, output_tokens: 456 },
    });
    const res = await a.recommend(matter);
    assert.deepEqual(res.source.usage, { inputTokens: 1234, outputTokens: 456 });
    assert.equal(res.source.providerRequestId, "msg_usage_1");
    // The recorded source round-trips through the closed validator.
    assert.deepEqual(checkAdvisorSource(JSON.parse(JSON.stringify(res.source))).usage, { inputTokens: 1234, outputTokens: 456 });
  });

  test("a response with no usage block records null, never an estimate", async () => {
    const a = advisorReturning({ id: "msg_usage_2", content: [{ type: "text", text: JSON.stringify(goodOutput) }] });
    const res = await a.recommend(matter);
    assert.equal(res.source.usage, null);
  });

  test("a malformed usage block records null", async () => {
    const a = advisorReturning({
      id: "msg_usage_3",
      content: [{ type: "text", text: JSON.stringify(goodOutput) }],
      usage: { input_tokens: "many", output_tokens: -1 },
    });
    const res = await a.recommend(matter);
    assert.equal(res.source.usage, null);
  });

  test("the closed validator accepts recorded usage and refuses malformed accounting", () => {
    const base = { kind: "anthropic", name: "anthropic-messages-api", version: "2023-06-01", isAiModel: true, model: "m", providerRequestId: "msg_1" };
    assert.deepEqual(checkAdvisorSource({ ...base, usage: { inputTokens: 1, outputTokens: 2 } }).usage, { inputTokens: 1, outputTokens: 2 });
    assert.equal(checkAdvisorSource({ ...base, usage: null }).usage, null);
    assert.equal(checkAdvisorSource(base).usage, undefined, "records written before the field existed remain valid");
    assert.throws(() => checkAdvisorSource({ ...base, usage: { inputTokens: -1, outputTokens: 2 } }), /usage counts are invalid/);
    assert.throws(() => checkAdvisorSource({ ...base, usage: { inputTokens: 1.5, outputTokens: 2 } }), /usage counts are invalid/);
    assert.throws(() => checkAdvisorSource({ ...base, usage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 } }), /unexpected field totalTokens/);
    assert.throws(() => checkAdvisorSource({ ...base, costUsd: 0.01 }), /unexpected field costUsd/);
  });
});
