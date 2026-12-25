// The Advisory Orchestrator (RFC-073).
//
// A deterministic conductor: it fixes the role set and order in
// advance (the registry in roles.ts), runs each role over the SAME
// recorded input snapshot — roles never see each other's outputs —
// validates every output against its contract, and collects the
// contributions into a synthesis that preserves disagreement instead
// of averaging it away. A role output that violates its contract is
// refused here, not edited into compliance; the refusal surfaces as
// an error, never as silent agreement.
//
// The synthesis is words, not numbers: it names which roles took
// which position. No consensus score, vote count, or confidence
// aggregate is computed (RFC-026 discipline), and nothing the
// orchestrator produces is an input to any gate, dispatcher,
// execution order, or policy evaluation. Consensus among roles, even
// unanimous, changes nothing about what any release requires.

import { ADVISORY_ROLES, type RoleAnalysisContext } from "./roles.js";
import { checkRoleOutput, isDissentingOutput, type AdvisoryRoleKey, type RoleOutput, type RoleStance } from "./types.js";

/** The mandated provenance phrase (Demo's standing wording rule): reasoning and provenance travel with every advisory record. */
export const ADVISORY_PROVENANCE_NOTE = "Structured rationale and advisor provenance recorded.";

export interface RegisterPosition {
  roleKey: AdvisoryRoleKey;
  roleName: string;
  stance: RoleStance;
  /** The role's headline statement: its first objection if it objects, else its first finding. Verbatim from the contribution. */
  statement: string;
}

export interface RegisterEntry {
  topic: string;
  positions: RegisterPosition[];
}

export interface DeliberationSynthesis {
  /** Agreement and disagreement, summarised in words with roles named. Never a score. */
  agreementSummary: string;
  /** Points where roles conflict, stated neutrally and left unresolved. Empty when every role took the same position. */
  disagreementRegister: RegisterEntry[];
  dissent: {
    present: boolean;
    /** The dissenting roles, by key and public name. */
    roleKeys: AdvisoryRoleKey[];
    roleNames: string[];
    /** The dissenting contributions' objection statements, verbatim. Never edited, dropped, or averaged away. */
    statements: string[];
  };
  provenanceNote: string;
}

export interface OrchestrationResult {
  /** One validated output per role, in registry order. */
  contributions: RoleOutput[];
  synthesis: DeliberationSynthesis;
}

function headlineOf(output: RoleOutput): string {
  const objection = output.findings.find((f) => f.kind === "objection");
  if (objection) return objection.statement;
  return output.findings[0]?.statement ?? "";
}

function nameList(names: string[]): string {
  if (names.length === 0) return "";
  if (names.length === 1) return names[0]!;
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

const STANCE_PHRASE: Record<RoleStance, string> = {
  supports: "supported putting the candidate path before a human decision",
  concerns: "recorded concerns about the candidate path",
  objects: "objected to the candidate path",
  neutral: "took no position on the candidate path",
};

/**
 * Run the full registry over one recorded input. Pure and
 * deterministic for a deterministic substrate: the same context
 * yields the same contributions and the same synthesis.
 */
export function runOrchestration(ctx: RoleAnalysisContext): OrchestrationResult {
  const contributions: RoleOutput[] = [];
  for (const role of ADVISORY_ROLES) {
    // Contract enforcement is mechanical: an output that violates its
    // shape or scope is rejected, never repaired into compliance.
    contributions.push(checkRoleOutput(role.analyse(ctx), role.key));
  }
  if (contributions.length === 0) throw new Error("a deliberation with zero contributions cannot seal");

  const dissenting = contributions.filter(isDissentingOutput);
  const dissentStatements: string[] = [];
  for (const c of dissenting) {
    for (const f of c.findings) if (f.kind === "objection") dissentStatements.push(f.statement);
  }

  const stances = new Set(contributions.map((c) => c.stance));
  const disagreementRegister: RegisterEntry[] = [];
  if (stances.size > 1) {
    disagreementRegister.push({
      topic: "candidate_path",
      positions: contributions.map((c) => ({
        roleKey: c.roleKey,
        roleName: ADVISORY_ROLES.find((r) => r.key === c.roleKey)!.name,
        stance: c.stance,
        statement: headlineOf(c),
      })),
    });
  }

  let agreementSummary: string;
  if (stances.size === 1) {
    const only = contributions[0]!.stance;
    agreementSummary =
      `All six roles ${STANCE_PHRASE[only]}: ${nameList(contributions.map((c) => ADVISORY_ROLES.find((r) => r.key === c.roleKey)!.name))}. ` +
      "Unanimity among advisory roles is recorded as a fact about the advice; it is not a vote and confers no authority.";
  } else {
    const parts: string[] = [];
    for (const stance of ["supports", "concerns", "objects", "neutral"] as RoleStance[]) {
      const names = contributions.filter((c) => c.stance === stance).map((c) => ADVISORY_ROLES.find((r) => r.key === c.roleKey)!.name);
      if (names.length > 0) parts.push(`${nameList(names)} ${STANCE_PHRASE[stance]}`);
    }
    agreementSummary = `${parts.join("; ")}. The disagreement is preserved in the register below and in the dissenting contributions themselves; it is not resolved by this synthesis.`;
  }
  if (dissenting.length > 0) {
    agreementSummary += ` Dissent is preserved: ${nameList(dissenting.map((c) => ADVISORY_ROLES.find((r) => r.key === c.roleKey)!.name))} dissented, and the dissent is carried verbatim in this record.`;
  }

  return {
    contributions,
    synthesis: {
      agreementSummary,
      disagreementRegister,
      dissent: {
        present: dissenting.length > 0,
        roleKeys: dissenting.map((c) => c.roleKey),
        roleNames: dissenting.map((c) => ADVISORY_ROLES.find((r) => r.key === c.roleKey)!.name),
        statements: dissentStatements,
      },
      provenanceNote: ADVISORY_PROVENANCE_NOTE,
    },
  };
}
