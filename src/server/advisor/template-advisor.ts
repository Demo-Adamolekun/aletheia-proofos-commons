// Deterministic template advisor.
//
// This is NOT an AI model and is labelled as such everywhere it appears (record source.isAiModel=false,
// UI badge). It exists so the full workflow can run without sending client data to a third party.
// Same input → same output.

import type { Advisor, AdvisorMatter, AdvisorOutput, AdvisorSource } from "./types.js";

const SOURCE: AdvisorSource = {
  kind: "template",
  name: "deterministic-template-advisor",
  version: "17.0.0",
  isAiModel: false,
  model: null,
  providerRequestId: null,
};

const NEXT_STEPS: Record<string, string> = {
  housing:
    "Gather the written notice you received from your landlord, your lease, and any rent receipts. Do not leave the unit unless a court orders it. We will review the notice for defects and contact you about next steps.",
  public_benefits:
    "Keep every letter you receive from the benefits agency. The deadline to request a hearing is usually short, so we recommend filing a hearing request now and gathering documents afterwards.",
  immigration:
    "Do not sign any document from an immigration agency before we review it with you. Keep copies of every notice and receipt you have received.",
  consumer:
    "Do not make payments on the disputed debt until we have reviewed the collection letter and your records. Keep every letter and note the dates of any phone calls.",
  family:
    "Keep copies of any court papers you have received and write down the dates of important events. We will review the papers and explain your options.",
  employment:
    "Keep your pay stubs, schedules and any written communication from your employer. Write down dates and what was said in conversations about the issue.",
  other: "Keep copies of all documents related to this issue. We will review them and contact you about next steps.",
};

export class TemplateAdvisor implements Advisor {
  readonly id = "template" as const;
  readonly label = "Deterministic template advisor (not an AI model)";
  readonly isAiModel = false;

  async recommend(matter: AdvisorMatter): Promise<{ output: AdvisorOutput; source: AdvisorSource }> {
    const agencyFiling = matter.category === "public_benefits";
    const steps = NEXT_STEPS[matter.category] ?? NEXT_STEPS["other"];
    const draftContent = agencyFiling
      ? [
          "REQUEST FOR FAIR HEARING",
          "",
          `Matter reference: ${matter.reference}`,
          `Claimant: ${matter.clientName}`,
          "",
          "The claimant requests a fair hearing to contest the agency's recent action described below.",
          "",
          `Summary of the dispute: ${matter.description}`,
          "",
          "The claimant asks that current benefits continue pending the hearing decision.",
          "",
          "Submitted by counsel for the claimant.",
        ].join("\n")
      : [
          `Dear ${matter.clientName},`,
          "",
          `Re: ${matter.title} (our reference ${matter.reference})`,
          "",
          "Thank you for contacting us. We have reviewed the information you provided:",
          "",
          matter.description,
          "",
          `Recommended next steps: ${steps}`,
          "",
          "This letter is general information about your matter. Please contact our office if anything has changed.",
          "",
          "Sincerely,",
          "Legal Services Staff",
        ].join("\n");
    const output: AdvisorOutput = {
      summary: agencyFiling
        ? "Prepare and file a fair-hearing request with the benefits agency, preserving continued benefits."
        : `Send the client a written explanation of next steps for this ${matter.category.replace("_", " ")} matter.`,
      rationale:
        "Template-based suggestion chosen by matter category. It has not analysed the facts; a staff member must " +
        "review the draft, verify every statement, and decide whether any action is appropriate.",
      proposedActionType: agencyFiling ? "submit_agency_filing" : "send_client_notice",
      proposedRecipientKind: agencyFiling ? "agency" : "client",
      draftContent,
      risks: [
        "Template text may not fit the specific facts of this matter.",
        "Deadlines and legal standards must be verified by a qualified reviewer.",
      ],
      // RFC-068: the one path this advisor can honestly frame. The template
      // has not analysed the facts, so its only candidate path is the
      // category-standard step, and its smallest lawful test is the staff
      // review that decides whether that step fits this matter at all.
      resolutionPaths: {
        materialUncertainty:
          "Whether the category-standard step for a " +
          matter.category.replace("_", " ") +
          " matter fits this matter's actual facts. The template advisor chooses by category only and has not analysed the facts, so this is the uncertainty its output cannot settle.",
        constraints: [
          "The advisor was shown the matter summary only; the run's retrieval snapshot (RFC-067) records exactly what that was.",
          "No deadline is recorded in the matter summary the advisor was shown; any deadline must be verified by the reviewer.",
        ],
        paths: [
          {
            hypothesis: `The category-standard step fits this matter: ${agencyFiling ? "filing the fair-hearing request preserves the client's position" : "the client benefits from the written next-steps explanation now"}.`,
            smallestLawfulTest: {
              step: "A staff member reads the matter file and confirms the category and the proposed step against the facts, before anything is sent or filed.",
              lawfulBasis: "Internal review by the matter's own staff. The test makes no external contact, files nothing, and commits the client to nothing.",
              expectedEvidence: "The reviewer's confirmation or correction of the category and the step, recorded on the matter.",
            },
            riskBudget: {
              scopeOfEffect: "This recommendation only. The test itself has no external effect.",
              reversible: true,
              irreversibilityStatement: null,
              witnessClass: null,
            },
            predictedEffects: [
              "The category question is settled by a person who has read the file, before any external step is taken.",
              "If the step does not fit, the reviewer records that here instead of the misfit surfacing after a letter is sent or a filing is made.",
            ],
            critique:
              "The template has not read the matter's documents and cannot weigh unusual facts. If the category is wrong, or the facts are atypical, the standard step may be wrong or unsafe; the test exists to catch exactly that, and a reviewer who finds a misfit should select none of the paths and record their own.",
          },
        ],
        escalationRequiredRole: null,
      },
      // RFC-072: the material claims this output relies on. The one
      // record-fact asserted — the matter's category, which chose the
      // template — is bound to the matter the advisor was shown (named by
      // its reference, the identifier the advisor is given). The output's
      // other load-bearing statement, that the template has not analysed
      // the facts, is honestly marked unsupported: no source in the
      // snapshot could bind it, and resemblance is not binding.
      claims: [
        {
          statement: `This matter is recorded under the ${matter.category.replace("_", " ")} category, which is what selected this template.`,
          sourceRefs: [matter.reference],
          marker: null,
        },
        {
          statement: "The template advisor has not analysed the facts of this matter; its suggestion follows from the category alone.",
          sourceRefs: [],
          marker: "unsupported",
        },
      ],
    };
    return { output, source: SOURCE };
  }
}
