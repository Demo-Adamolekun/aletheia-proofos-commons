// The advisor tool surface.
//
// The advisor — any language-model adapter behind the Advisor interface
// (Anthropic is the first) — may act on the world only through the tools
// registered here. The registry is the whole of its reach:
//
//   read      Integrity Graph reads (matter, controls, evidence,
//             decisions), workflow/matter status, Concordance definition
//             lookups, Learning Loop outcome reads. Reads return
//             recorded state; they change nothing.
//   compute   Scientific-layer calls (intervention-effect measurement,
//             Resolution Book optimization) through the typed science
//             client. Computations return numbers with their
//             uncertainty; they change nothing.
//   recommend recommendation.prepare_action — the one tool whose
//             product is a proposal. It validates the proposal against
//             the advisor output contract and records it as a PENDING
//             action proposal. It cannot carry the action out.
//
// There is no execute tool, and the kind union has no execute member:
// the boundary is in the type, not in a prompt. A proposed action takes
// effect only when a human authorizes it through the Proof Spine /
// Governed Execution, by the ordinary action flow — and when that
// happens, the outcome and its proof record flow back to the advisor
// through the same read tools (decisions, evidence) it already has.
//
// The host port below is what the application implements over its
// store. It deliberately exposes no method that executes, approves,
// releases, or dispatches anything, so no tool built on it can either.

import { AppError } from "../util.js";
import { checkAdvisorOutput, type AdvisorOutput } from "./types.js";
import {
  AdvisorScienceClient,
  checkCandidates,
  checkObservations,
  type InterventionEffectResult,
  type ResolutionOptimizeResult,
} from "./science-client.js";

export type AdvisorToolKind = "read" | "compute" | "recommend";

/** The application's side of the boundary. Read and prepare only — see the header. */
export interface AdvisorToolHost {
  getMatter(input: { matterId: string }): Promise<unknown>;
  listControls(input: { matterId: string }): Promise<unknown>;
  listEvidence(input: { matterId: string }): Promise<unknown>;
  listDecisions(input: { matterId: string }): Promise<unknown>;
  getWorkflowStatus(input: { matterId: string }): Promise<unknown>;
  lookupDefinition(input: { term: string }): Promise<unknown>;
  listOutcomes(input: { matterId?: string; interventionId?: string }): Promise<unknown>;
  /**
   * Record a validated advisor proposal as a pending action. Preparing
   * is not executing: the record waits for a human authorization
   * through the Proof Spine, and this method must never carry the
   * proposed action out.
   */
  preparePendingAction(input: { matterId: string; proposal: AdvisorOutput }): Promise<{ proposalId: string; status: "pending_human_authorization" }>;
}

export interface AdvisorTool {
  readonly name: string;
  readonly kind: AdvisorToolKind;
  readonly description: string;
  run(host: AdvisorToolHost, rawInput: unknown): Promise<unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function matterIdInput(rawInput: unknown): { matterId: string } {
  if (!isRecord(rawInput) || typeof rawInput["matterId"] !== "string" || rawInput["matterId"].length === 0) {
    throw new AppError(400, "INVALID_TOOL_INPUT", "tool input requires a matterId");
  }
  return { matterId: rawInput["matterId"] };
}

function readTool(name: string, description: string, call: (host: AdvisorToolHost, input: { matterId: string }) => Promise<unknown>): AdvisorTool {
  return {
    name,
    kind: "read",
    description,
    run: (host, rawInput) => call(host, matterIdInput(rawInput)),
  };
}

export function buildAdvisorTools(science: AdvisorScienceClient): AdvisorTool[] {
  const tools: AdvisorTool[] = [
    readTool("integrity_graph.matter", "Read one matter from the Integrity Graph: its recorded state, category, and status.", (h, i) => h.getMatter(i)),
    readTool("integrity_graph.controls", "Read the controls recorded against a matter.", (h, i) => h.listControls(i)),
    readTool("integrity_graph.evidence", "Read the evidence records attached to a matter.", (h, i) => h.listEvidence(i)),
    readTool("integrity_graph.decisions", "Read the decisions recorded on a matter, including the outcomes of actions a human authorized — the channel by which results flow back to the advisor.", (h, i) => h.listDecisions(i)),
    readTool("workflow.status", "Read a matter's workflow status: where it stands in the governed workflow and what is waiting on whom.", (h, i) => h.getWorkflowStatus(i)),
    {
      name: "concordance.lookup",
      kind: "read",
      description: "Look up a term's recorded definition in Concordance.",
      run: (host, rawInput) => {
        if (!isRecord(rawInput) || typeof rawInput["term"] !== "string" || rawInput["term"].length === 0) {
          throw new AppError(400, "INVALID_TOOL_INPUT", "tool input requires a term");
        }
        return host.lookupDefinition({ term: rawInput["term"] });
      },
    },
    {
      name: "learning_loop.outcomes",
      kind: "read",
      description: "Read recorded intervention outcomes from the Learning Loop — the observations the measurement tool consumes.",
      run: (host, rawInput) => {
        if (!isRecord(rawInput)) throw new AppError(400, "INVALID_TOOL_INPUT", "tool input must be an object");
        const out: { matterId?: string; interventionId?: string } = {};
        if (rawInput["matterId"] !== undefined) {
          if (typeof rawInput["matterId"] !== "string") throw new AppError(400, "INVALID_TOOL_INPUT", "matterId must be a string");
          out.matterId = rawInput["matterId"];
        }
        if (rawInput["interventionId"] !== undefined) {
          if (typeof rawInput["interventionId"] !== "string") throw new AppError(400, "INVALID_TOOL_INPUT", "interventionId must be a string");
          out.interventionId = rawInput["interventionId"];
        }
        return host.listOutcomes(out);
      },
    },
    {
      name: "science.intervention_effect",
      kind: "compute",
      description:
        "Measure an intervention's effect from recorded outcomes (COP/AODA measurement path): group descriptives, Welch's test, Hedges' g, a bootstrap interval, and the covariate-adjusted OLS estimate, computed by the Advisor Science Service.",
      run: async (_host, rawInput) => {
        if (!isRecord(rawInput)) throw new AppError(400, "INVALID_TOOL_INPUT", "tool input must be an object");
        const observations = checkObservations(rawInput["observations"]);
        const seed = rawInput["seed"];
        if (seed !== undefined && (typeof seed !== "number" || !Number.isInteger(seed))) throw new AppError(400, "INVALID_TOOL_INPUT", "seed must be an integer");
        const result = await science.interventionEffect({ observations, seed: seed as number | undefined });
        if (!result.ok) throw new AppError(503, "SCIENCE_UNAVAILABLE", `intervention-effect measurement is unavailable: ${result.reason} (${result.detail})`);
        const value: InterventionEffectResult = result.value;
        return value;
      },
    },
    {
      name: "science.resolution_optimize",
      kind: "compute",
      description:
        "Recommend a Resolution Book portfolio: the set of candidate interventions that maximises uncertainty-adjusted benefit under a budget and a portfolio risk cap, computed by the Advisor Science Service. A recommendation only — adoption is a human decision in the governed workflow.",
      run: async (_host, rawInput) => {
        if (!isRecord(rawInput)) throw new AppError(400, "INVALID_TOOL_INPUT", "tool input must be an object");
        const candidates = checkCandidates(rawInput["candidates"]);
        const budget = rawInput["budget"];
        const riskCap = rawInput["riskCap"];
        const uncertaintyPenalty = rawInput["uncertaintyPenalty"];
        if (typeof budget !== "number") throw new AppError(400, "INVALID_TOOL_INPUT", "budget must be a number");
        if (typeof riskCap !== "number") throw new AppError(400, "INVALID_TOOL_INPUT", "riskCap must be a number");
        if (uncertaintyPenalty !== undefined && typeof uncertaintyPenalty !== "number") throw new AppError(400, "INVALID_TOOL_INPUT", "uncertaintyPenalty must be a number");
        const result = await science.resolutionOptimize({ candidates, budget, riskCap, uncertaintyPenalty: uncertaintyPenalty as number | undefined });
        if (!result.ok) throw new AppError(503, "SCIENCE_UNAVAILABLE", `resolution optimization is unavailable: ${result.reason} (${result.detail})`);
        const value: ResolutionOptimizeResult = result.value;
        return value;
      },
    },
    {
      name: "recommendation.prepare_action",
      kind: "recommend",
      description:
        "Prepare a proposed action as a pending action proposal. The proposal is validated against the advisor output contract and recorded as pending; it takes effect only if a human authorizes it through the Proof Spine / Governed Execution. This tool cannot execute the action, and no tool can.",
      run: async (host, rawInput) => {
        if (!isRecord(rawInput)) throw new AppError(400, "INVALID_TOOL_INPUT", "tool input must be an object");
        const { matterId } = matterIdInput(rawInput);
        let proposal: AdvisorOutput;
        try {
          proposal = checkAdvisorOutput(rawInput["proposal"]);
        } catch (err) {
          throw new AppError(400, "INVALID_TOOL_INPUT", err instanceof Error ? err.message : "proposal is invalid");
        }
        const record = await host.preparePendingAction({ matterId, proposal });
        if (record.status !== "pending_human_authorization") {
          throw new AppError(500, "BOUNDARY_VIOLATION", "the host did not record the proposal as pending human authorization");
        }
        return {
          proposalId: record.proposalId,
          status: record.status,
          note: "Prepared as a pending proposal. Only a human authorization through the Proof Spine can carry it out; the outcome and its proof record will be readable through integrity_graph.decisions and integrity_graph.evidence.",
        };
      },
    },
  ];
  return tools;
}

/** The tool names, in registry order — the advisor's complete reach. */
export function advisorToolNames(tools: readonly AdvisorTool[]): string[] {
  return tools.map((t) => t.name);
}

/**
 * Dispatch one tool call. Unknown tools are refused, and a tool whose
 * kind is outside the read/compute/recommend union is refused before it
 * runs — the dispatch enforces the boundary even if a future registry
 * entry is mis-declared.
 */
export async function runAdvisorTool(tools: readonly AdvisorTool[], host: AdvisorToolHost, name: string, rawInput: unknown): Promise<unknown> {
  const tool = tools.find((t) => t.name === name);
  if (!tool) throw new AppError(400, "UNKNOWN_TOOL", `unknown advisor tool: ${name}`);
  if (tool.kind !== "read" && tool.kind !== "compute" && tool.kind !== "recommend") {
    throw new AppError(500, "BOUNDARY_VIOLATION", `advisor tool ${name} declares a forbidden kind`);
  }
  return tool.run(host, rawInput);
}
