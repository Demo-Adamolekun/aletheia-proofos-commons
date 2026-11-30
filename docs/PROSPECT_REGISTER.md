# Prospect Register — Aletheia ProofOS Commons v22

**Status of this page: research only. Read this first.**

None of the organizations listed below is a partner, pilot participant, endorser, funder, or interested party. None has been contacted. None has expressed interest. Inclusion here is a research hypothesis only — an organization we think *might* be worth approaching, after the owner authorizes contact, because its public mission overlaps with this project. Do not quote this register as evidence of any relationship.

**What this project is, in one paragraph.** Aletheia ProofOS Commons v22 is an open-source (MPL-2.0) reference implementation, stewarded by the Santa Barbara Legal Clinic, for verifiable, authorization-bound proof systems. It lets a small organization approve a consequential action — such as releasing a document or a decision — and later prove who approved what, on what evidence, and under which policy, without depending on the original system or a vendor to verify it. Its governing principle is: "The brain may improve; the Proof Spine must authorize." AI may recommend; people decide; the Proof Spine enforces the authorization and preserves the evidence.

**Honest limits — every entry below is subject to these.** Weighted score 8.39 (the project’s own score out of 10). An early development version — development-only / pilot with synthetic (made-up example) data only. Not approved for production. CI fully green twice (runs #31 and #37, both 10/10, Trivy gate passed). 573/574 tests, mutation 55/55, server coverage 95.15% line / 85.11% branch, client coverage 86.9% branch locally (NOT CI-verified). Landing site live at https://demo-adamolekun.github.io/aletheia-proofos-commons/. Release v22.0.0 live. No pilot partners exist. No hosted live demo app exists (the demo is verified locally only; `docker compose up` has never run anywhere). Participation requires: no fees, no replacement of existing AI infrastructure, no confidential client information, no production deployment, and no endorsement before evaluation. A Mozilla Fellowship Letter of Intent is in progress, due December 17, 2026 — it has not been awarded.

**How this register was checked.** Each organization was verified live on 2026-11-29 by web search against its own site or a corroborating public source. Each entry gives a source link. No organization was included on training memory alone. Organizations that could not be verified live were not counted. Count: **34 verified prospects** — Tier 1: 10, Tier 2: 14, Tier 3: 10. No organization is listed as unverified.

**How to read an entry.** Each entry evaluates the same ten points, in short form:

- *Mission alignment* — does its stated mission overlap with verifiable, authorization-bound AI use in public-interest work?
- *AI-governance interest* — published work on AI governance, with evidence, or "none found" where no such work was found in the check.
- *Independent-verification relevance* — why an independent verifier, rather than a vendor's own word, matters to this organization.
- *Capacity* — rough size and ability to take part in a small, time-boxed pilot.
- *Research potential* — what could be learned or published from working together.
- *Public-interest significance* — who benefits if the idea works.
- *Likely barriers* — the most plausible reasons it would say no, or move slowly.
- *Contribution to the specification* — what it could add to the open specification (requirements, test cases, failure modes, wording).
- *Value of participation* — what it would get out of taking part.
- *Tier and angle* — priority tier with a one-line reason; Tier-1 entries also carry a differentiated outreach angle.

## Prospecting framework

### Sequencing — who first, and why

1. **First: the legal-aid technology bridge (Tier 1, legal aid).** Start with Scale Justice (formerly Pro Bono Net) and the Stanford Legal Design Lab. Both already build and evaluate AI tools *for* legal aid, both work directly with legal aid organizations, and both can judge the idea on its merits without needing to run it themselves first. A conversation with either one tests the core claim — that small legal organizations need proof they can check themselves — against the people who know that sector best.
2. **Second: a funder-convener and a national association.** The Legal Services Corporation and the National Legal Aid & Defender Association come next, because they set standards and reach many small programs at once. They are slower and more formal, so they should be approached only after the first conversations have sharpened the invitation. Do not approach them cold with an unfinished pitch.
3. **Third: independent AI-accountability researchers.** AI Now Institute, DataKind, and the Citizen Lab. They are the natural independent checkers of the verification claim itself, and their criticism is more valuable than their praise. Approach them as reviewers first, partners second.
4. **Fourth: civic-tech practitioners.** Code for America and the Legal Aid Foundation of Los Angeles — organizations that ship working tools to real users and can say whether the pilot burden is realistic.
5. **Then Tier 2, in category order:** digital-rights and AI-governance groups, then the security and privacy community, then further legal aid programs.
6. **Last: Tier 3.** Larger research institutes, international groups, and small local programs. Small local programs are listed last not because they matter less — they are the intended beneficiaries — but because they have the least spare capacity, and the pilot should be de-risked with larger, better-resourced organizations before asking a small program for its time.

### What "qualified" means

A prospect is qualified for outreach when **all** of the following are true:

- Its public mission overlaps with access to justice, responsible AI, digital rights, civic technology, or independent security research.
- It has a named person or team who could evaluate a technical proposal (not just a general inbox).
- It could take part without using confidential client information, without a production deployment, and without paying a fee.
- It can spare roughly 2–4 hours a month for one quarter for review calls and written feedback.
- It understands, in writing, that this is an early development version, synthetic data only, not approved for real use, and that participation is not an endorsement.

A prospect is **not** qualified if it would need a production deployment, real client data, a procurement process, a fee, or an endorsement to take part — or if it only wants a finished product. Those organizations may still be useful later, as readers of the specification, but they are not pilot prospects now.

### How an expression of interest would be handled

1. The organization replies to the introductory email (see `docs/outreach/INTRO_EMAIL.md`). The reply is acknowledged within five working days, with the Executive Overview and the honest-limits statement attached.
2. A 30-minute introductory call, with a written agenda sent in advance. No recording without consent. No commitment is asked for on the call.
3. If interest continues, the organization receives the Technical Overview and the Pilot Brief, and is invited to a guided demonstration using the local demo and the real verifiers (see `docs/outreach/DEMO_SCRIPT.md`). The demonstration uses synthetic data only.
4. If it wishes to proceed, it completes the expression-of-interest questionnaire (see `docs/outreach/EOI_QUESTIONNAIRE.md`, which points to `docs/pilot/`). The questionnaire asks about capacity, constraints, and what it would want to test — it is not a commitment.
5. The three founding-partner places (see `docs/outreach/PARTNERSHIP_INVITATION.md`) are offered only after the questionnaire, only to organizations that meet the qualification test above, and only with the owner's explicit authorization per organization.
6. Any organization may withdraw at any point, for any reason, with no explanation required, and any material it shared for evaluation is returned or deleted at its request.
7. Nothing the organization says in evaluation is quoted publicly without its written permission. No logo, name, or quote is used in any public material without written permission.

### The contact rule

**No contact happens without the owner's explicit authorization per organization.** This register is not a mailing list and not an approval to email anyone. Before any organization is contacted, the owner must approve that specific organization, the specific person to write to, and the specific message. A general "go ahead and contact them" does not cover a new organization. If the owner has not approved an organization by name, it is not contacted — however promising it looks here.

---

## Tier 1 — Best first outreach candidates (10)

### 1. Scale Justice (formerly Pro Bono Net) — United States (New York / San Francisco)

- **Source:** https://www.probono.net/programs/lhi/ and https://www.lawnext.com/2026/03/pro-bono-net-the-a2j-technology-pioneer-rebrands-as-scale-justice-to-reflect-its-evolving-mission.html — checked 2026-11-29.
- **What it does:** Nonprofit founded in 1998 that builds technology for the legal aid sector — LawHelp.org, LawHelp Interactive (online legal document assembly), Justicia Lab for immigrant-justice tools. Rebranded as Scale Justice in 2026.
- **Mission alignment:** Very high. Its whole purpose is technology that helps legal aid organizations serve more people with fewer resources — the exact setting this project is built for.
- **AI-governance interest:** Direct and current. Its Justicia Lab builds digital legal tools; its leadership includes access-to-justice researchers. Evidence: the LawNext rebrand report (2026) describes its focus on digital innovation for justice.
- **Independent-verification relevance:** High. It ships tools used by hundreds of thousands of people a year; if an AI-assisted tool produces a wrong document, the harm is real and hard to trace. A checkable proof trail is directly relevant to its work.
- **Capacity:** Medium-large nonprofit, 25+ years of operation, national reach across 30 states.
- **Research potential:** High. A joint evaluation could produce a publishable account of what verifiable authorization looks like in a legal-aid document workflow.
- **Public-interest significance:** High. Improvements here reach low-income people facing eviction, debt, and immigration problems.
- **Likely barriers:** It has its own mature platforms and roadmap; a small external project must fit around them. Staff time is scarce.
- **Contribution to the specification:** Document-assembly workflows, failure modes in self-help legal tools, and what "good enough to pilot" means for legal aid.
- **Value of participation:** Early sight of a verification approach it could adopt or reject on evidence, plus a concrete test case for its own AI-governance thinking.
- **Tier 1 — the most natural first conversation in the legal-aid technology world.**
- **Differentiated angle:** "Your document-assembly tools already decide what a self-represented person files. Help us define what proof a legal aid program should be able to demand — and independently check — before an AI-assisted draft is released."

### 2. Stanford Legal Design Lab — United States (Stanford Law School, California)

- **Source:** https://www.legaltechdesign.com/ and https://law.stanford.edu/press/empowering-legal-aid/ — checked 2026-11-29.
- **What it does:** A research and development lab at Stanford Law School that uses human-centered design to improve access to justice. Its 2026–2027 tracks are AI and Access to Justice, and Justice System Innovation. It runs the Legal Help Commons (shared infrastructure for the access-to-justice sector) and JusticeBench (evaluation of AI systems for civil legal help).
- **Mission alignment:** Very high. It is building the shared infrastructure and evaluation standards for legal-help AI — the same layer this project aims to contribute to.
- **AI-governance interest:** Direct and current. Gates Foundation grant for AI co-pilots for eviction defense (with the Legal Aid Foundation of Los Angeles) and re-entry debt; JusticeBench benchmarks for AI legal-help systems.
- **Independent-verification relevance:** Very high. JusticeBench exists because legal-help AI needs independent evaluation; a proof spine that records authorization and evidence is a complementary mechanism, not a competing one.
- **Capacity:** University lab with faculty, students, and foundation funding; able to review and to convene.
- **Research potential:** Very high. A natural co-author for evaluation criteria and for a published critique of the verification claims.
- **Public-interest significance:** High. Its standards work shapes what legal aid programs across the country adopt.
- **Likely barriers:** Academic calendar and existing funded projects; it will judge the work strictly and may decline if the evidence is thin.
- **Contribution to the specification:** Evaluation benchmarks, conformance standards, and the Legal Help Commons reference architecture.
- **Value of participation:** A working, open-source verification mechanism to test against its benchmarks, and a concrete case for its standards work.
- **Tier 1 — the strongest research partner for the evaluation question itself.**
- **Differentiated angle:** "JusticeBench asks whether legal-help AI works. We ask a narrower question: can a legal aid program prove, afterwards and without our help, that a release was authorized? Test that claim against your benchmarks and tell us where it fails."

### 3. Legal Services Corporation (LSC) — United States (Washington, DC)

- **Source:** https://www.lsc.gov/about-lsc — checked 2026-11-29.
- **What it does:** Established by Congress in 1974; the largest funder of civil legal aid in the United States, funding 129 independent legal aid organizations. It does not provide legal services directly.
- **Mission alignment:** High. It exists to expand equal access to justice for low-income Americans — the population this project is built to serve.
- **AI-governance interest:** Evidenced. LSC runs a Technology Initiative Grants program and has funded legal-aid technology, including Pro Bono Net's LawHelp Interactive. Its grantees are actively experimenting with AI tools.
- **Independent-verification relevance:** High. As a funder, it needs ways to tell whether a grantee's AI-assisted workflow is trustworthy without taking a vendor's word for it.
- **Capacity:** Large federal funder with staff, grant programs, and convening power; slow-moving by design.
- **Research potential:** Medium. More valuable as a standards-setter and convener than as a hands-on research partner.
- **Public-interest significance:** Very high. Anything it endorses as a practice reaches 129 programs.
- **Likely barriers:** Federal funding restrictions on grantees, formal processes, long decision times, and a need for caution about appearing to endorse a product. It will not move quickly.
- **Contribution to the specification:** What a funder would need to see before it could recommend a verification practice to grantees.
- **Value of participation:** A no-cost, no-endorsement way to examine a verification approach its grantees may encounter anyway.
- **Tier 1 — reach and standard-setting power no other prospect offers.**
- **Differentiated angle:** "Your grantees are being offered AI tools now, with no common way to check what was authorized. Before any funding question arises, help us write down what a funder should be able to verify — so the standard exists before the market sets it."

### 4. National Legal Aid & Defender Association (NLADA) — United States (Washington, DC)

- **Source:** https://www.nlada.org/about-nlada — checked 2026-11-29.
- **What it does:** America's oldest and largest nonprofit association devoted to excellence in legal services for people who cannot afford counsel, founded in 1911. It serves as the collective voice for civil legal aid and public defense providers, offering advocacy, training, and technical assistance.
- **Mission alignment:** High. It represents the whole equal-justice community this project is built for.
- **AI-governance interest:** None found in the check as a published AI-governance program; its focus is standards, training, and advocacy for the field. That gap is itself the opportunity.
- **Independent-verification relevance:** High. Its members are the programs that would have to live with an AI-assisted workflow's mistakes.
- **Capacity:** National association with a large membership network and training infrastructure.
- **Research potential:** Medium. Strong as a convener and as a source of practitioner requirements; less likely to co-author technical research.
- **Public-interest significance:** Very high. Its membership spans civil legal aid and public defense nationwide.
- **Likely barriers:** Broad membership means many competing priorities; a technical pilot may struggle for attention without a clear practitioner benefit.
- **Contribution to the specification:** Practitioner requirements — what frontline programs actually need from a verification record, in plain language.
- **Value of participation:** A member-informed view of whether verifiable authorization solves a problem its members recognize.
- **Tier 1 — the field's own association; practitioner requirements come from here.**
- **Differentiated angle:** "Your members are the people who would have to explain an AI-assisted decision to a client. Ask them what proof they would need to do that honestly — and let their answers set the requirements, not ours."

### 5. AI Now Institute — United States (New York)

- **Source:** https://ainowinstitute.org/research-areas — checked 2026-11-29.
- **What it does:** Independent nonprofit research institute studying the social implications of AI, founded at NYU in 2017 and independent since 2022. It accepts no funding from technology companies. Its research areas include accountability, labor, healthcare, biometrics, and inequality.
- **Mission alignment:** High. Its accountability work is the intellectual home of the question this project asks: who can check an AI system, and how?
- **AI-governance interest:** Direct and central. It published an early framework for algorithmic impact assessments for public agencies, calling for public disclosure and external expert review of AI systems.
- **Independent-verification relevance:** Very high. Its work argues that accountability requires independent scrutiny, not self-certification — which is the premise of this project.
- **Capacity:** Small (2–10 staff on public listings), research-focused, highly selective about engagements.
- **Research potential:** Very high. A critical review from AI Now would carry weight; a joint paper on verification in consequential workflows is plausible if the work survives scrutiny.
- **Public-interest significance:** High. Its reports shape policy debate on AI accountability.
- **Likely barriers:** Small team, high demand, and a skeptical stance toward technical fixes for accountability problems. It may conclude the approach is insufficient — and that would be a useful result.
- **Contribution to the specification:** A rigorous critique of what verification can and cannot prove, and where the specification overclaims.
- **Value of participation:** A concrete, working system to test its accountability framework against, rather than a vendor's slide deck.
- **Tier 1 — the sharpest independent critic available; invite the criticism.**
- **Differentiated angle:** "You have argued that accountability needs external review, not self-certification. Here is a system that claims to make external review possible. We would rather have your verdict that it falls short than a polite endorsement — test it as an accountability mechanism and tell us where it fails."

### 6. DataKind — United States (Brooklyn, NY; global chapters)

- **Source:** https://www.linkedin.com/company/datakind and https://www.datakind.org/ (via LinkedIn profile) — checked 2026-11-29.
- **What it does:** Global nonprofit founded in 2012 that pairs data scientists with social-impact organizations. It builds data and AI tools for frontline health, humanitarian action, climate, economic opportunity, and education, and maintains open-source tools including the Data Observation Toolkit (a recognized Digital Public Good).
- **Mission alignment:** High. It builds AI and data tools for nonprofits that cannot afford to simply trust a vendor.
- **AI-governance interest:** Direct. Its work includes AI products for social impact, open-source tooling, and membership of the Partnership on AI. It thinks about responsible deployment in practice, not just in principle.
- **Independent-verification relevance:** High. Its partner organizations need to know whether an AI-assisted output can be trusted and traced.
- **Capacity:** Medium (11–50 staff), with a large volunteer network of data scientists.
- **Research potential:** High. A joint pilot could test the proof spine in a real nonprofit data workflow and produce a practical case study.
- **Public-interest significance:** High. Its tools serve organizations working on health, humanitarian response, and economic mobility.
- **Likely barriers:** It has its own product roadmap and partner commitments; a new collaboration must earn its place.
- **Contribution to the specification:** Practical requirements from nonprofit AI deployments, and test cases from real social-sector workflows.
- **Value of participation:** A verification layer it could reuse across its own tools, evaluated before any commitment.
- **Tier 1 — the most practical nonprofit AI builder on the list.**
- **Differentiated angle:** "You ship AI tools to nonprofits that cannot hire their own auditors. Help us test whether a small organization can verify an AI-assisted decision itself, using only the evidence package — no vendor, no specialist, no trust required."

### 7. The Citizen Lab — Canada (University of Toronto, Munk School)

- **Source:** https://citizenlab.ca/wp-content/uploads/2018/05/18033-Citizen-Lab-booklet-p-E.pdf — checked 2026-11-29.
- **What it does:** Interdisciplinary laboratory at the Munk School of Global Affairs & Public Policy, University of Toronto, founded in 2001. It researches digital security, human rights, and global security, investigating digital espionage against civil society, internet filtering, and transparency and accountability mechanisms.
- **Mission alignment:** High. Its mission is evidence-based research on cybersecurity issues associated with human rights concerns, independent of government or corporate interests.
- **AI-governance interest:** Direct in the accountability sense: its transparency-and-accountability research stream examines the mechanisms that hold corporations and state agencies to account for personal data and surveillance.
- **Independent-verification relevance:** Very high. Independent verification is its method — it publishes peer-reviewed, evidence-based research that others can check.
- **Capacity:** University research lab with a strong publication record and international recognition.
- **Research potential:** Very high. A joint study of the verifier, the evidence format, and the threat model would be a genuine research contribution.
- **Public-interest significance:** Very high. Its work protects journalists, human rights defenders, and civil society groups.
- **Likely barriers:** Its agenda is set by surveillance and targeted-threat research; a legal-aid verification tool is adjacent, not central, to its current work. It is selective and busy.
- **Contribution to the specification:** Threat modeling, adversarial review, and the standard of evidence an independent lab would demand.
- **Value of participation:** A new verification mechanism to stress-test, and a case study in applying independent verification to AI-assisted institutional decisions.
- **Tier 1 — the strongest independent security-research reviewer.**
- **Differentiated angle:** "You verify claims about surveillance that powerful actors deny. Apply that same standard to our claim that a release can be verified without trusting us — try to break the evidence package, and publish what you find either way."

### 8. Code for America — United States (San Francisco / national)

- **Source:** https://codeforamerica.org/about-us/vision-and-values/ — checked 2026-11-29.
- **What it does:** Civic-tech nonprofit founded in 2009 that works with government and community organizations to build digital tools and services, change policies, and improve programs — including benefits access (GetCalFresh, MNBenefits), record clearance (Clear My Record), and tax filing help.
- **Mission alignment:** High. It builds digital services for people who have been left out, and it works in the same spirit: technology that serves people who cannot afford to trust it blindly.
- **AI-governance interest:** None found in the check as a published AI-governance program; its focus is delivery of public services. Its Safety Net Innovation Lab works on modernizing benefits administration.
- **Independent-verification relevance:** Medium-high. Its tools make consequential determinations about benefits and records; a verifiable record of who authorized what would matter to the agencies and people it serves.
- **Capacity:** Large, well-funded civic-tech nonprofit with engineering and policy teams.
- **Research potential:** Medium. More valuable as a practitioner reviewer of the pilot burden than as a research co-author.
- **Public-interest significance:** Very high. Its tools reach millions of people claiming benefits and clearing records.
- **Likely barriers:** Its priorities are set by government partnerships; a small open-source project must show a clear fit with a live program.
- **Contribution to the specification:** What a government-facing civic-tech team needs from a verification record, and where the pilot burden would be too high.
- **Value of participation:** An early look at a verification approach that could strengthen trust in its own AI-assisted services.
- **Tier 1 — the civic-tech practitioner who can judge whether the pilot is realistic.**
- **Differentiated angle:** "Your tools decide whether someone gets food assistance or a cleared record. If an AI step were added to one of those flows, what proof would the person affected need? Help us build the answer before the question is forced on you."

### 9. Legal Aid Foundation of Los Angeles (LAFLA) — United States (Los Angeles, CA)

- **Source:** https://www.immigrationadvocates.org/legaldirectory/organization.392639 and https://www.lafla.org/ (via directory listing) — checked 2026-11-29.
- **What it does:** Nonprofit law firm founded in 1929, the front-line law firm for poor and low-income people in greater Los Angeles. It provides direct representation, systems change, and community education across housing, family, immigration, benefits, and consumer law.
- **Mission alignment:** Very high. A large, working legal aid program — the kind of organization this project is built for.
- **AI-governance interest:** Direct and current. It is the legal-aid partner in the Stanford Legal Design Lab's Gates-funded AI co-pilot project for eviction defense, so it is already evaluating AI assistance in live casework.
- **Independent-verification relevance:** High. Eviction defense is consequential work; a wrong or unauthorized AI-assisted draft has immediate human cost.
- **Capacity:** Large legal aid program (reported revenue about $57 million in 2023), with staff across multiple offices.
- **Research potential:** Medium-high. A pilot in eviction defense would be a strong real-world test, if it ever got that far — and only with synthetic data first.
- **Public-interest significance:** Very high. It serves one of the largest low-income populations in the country.
- **Likely barriers:** Caseload pressure is intense; any pilot must not add work to frontline staff. It will rightly demand proof of safety before touching a live workflow.
- **Contribution to the specification:** Real eviction-defense workflow requirements, and the failure modes that matter most to clients.
- **Value of participation:** A verification mechanism designed around its own AI co-pilot experience, evaluated on its terms.
- **Tier 1 — the working legal aid program already testing AI co-pilots.**
- **Differentiated angle:** "You are already building AI co-pilots for eviction defense with Stanford. We are building the other half of that problem: the proof that a co-pilot's draft was authorized by a human, on stated evidence. Judge whether that proof is worth having — and what it would have to contain for your attorneys to rely on it."

### 10. Berkman Klein Center for Internet & Society — United States (Harvard University, Cambridge, MA)

- **Source:** https://cyber.harvard.edu/ (via https://hls.harvard.edu/today/berkman-klein-center/) — checked 2026-11-29.
- **What it does:** Interdisciplinary research center at Harvard University, founded in 1997, dedicated to exploring, understanding, and shaping the digitally networked environment. Its community of scholars, practitioners, technologists, and advocates conducts research, builds tools and platforms, and educates.
- **Mission alignment:** High. It studies internet governance, privacy, and the public interest in digital systems.
- **AI-governance interest:** Direct. Its research covers AI, platform governance, and digital public infrastructure, including the Institute for Rebooting Social Media and the Assembly program.
- **Independent-verification relevance:** High. Its work on governance and accountability needs mechanisms, not just principles.
- **Capacity:** Large university center with fellows, staff, and a global network.
- **Research potential:** Very high. Fellowship programs and interdisciplinary research make it a natural home for a verification study.
- **Public-interest significance:** High. Its research shapes law, policy, and technology design.
- **Likely barriers:** Fellowship cycles are annual and competitive; a cold approach outside those cycles may wait a long time.
- **Contribution to the specification:** Governance design, institutional analysis, and the policy case for independent verification.
- **Value of participation:** A working system to study, and a concrete case for its governance research.
- **Tier 1 — the governance research center that can place this work in a wider frame.**
- **Differentiated angle:** "Your center asks how digital institutions should be governed. We have built one small governance mechanism — a release gate that cannot be bypassed by the AI that advises it. Study it as an institutional design, not as a product pitch, and tell us what governance problem it does and does not solve."


---

## Tier 2 — Strong candidates, after Tier 1 (14)

### 11. Electronic Frontier Foundation (EFF) — United States (San Francisco, CA)

- **Source:** http://www.eff.org/about — checked 2026-11-29.
- **What it does:** Leading nonprofit defending civil liberties in the digital world since 1990, through impact litigation, policy analysis, grassroots activism, and technology development. Mission: technology should support freedom, justice, and innovation for all.
- **Mission alignment:** High. Privacy, free expression, and user control over technology are core to verifiable systems.
- **AI-governance interest:** Direct. EFF works on AI, surveillance, and algorithmic decision-making, including the risks of opaque automated systems.
- **Independent-verification relevance:** High. It distrusts claims that cannot be checked independently — the same stance this project takes.
- **Capacity:** Large, well-resourced digital-rights organization.
- **Research potential:** Medium. More likely a critical reviewer than a co-author.
- **Public-interest significance:** Very high.
- **Likely barriers:** Broad agenda; a legal-aid verification tool is one of many things competing for attention. It will be skeptical of any claim that a technical mechanism solves an accountability problem.
- **Contribution to the specification:** Privacy and civil-liberties review, and a check on overclaiming.
- **Value of participation:** A concrete verification mechanism to evaluate against its own standards.
- **Tier 2 — a demanding reviewer; approach after the Tier-1 conversations sharpen the case.**

### 12. Access Now — Global (New York; offices in San José, Brussels, Berlin, Tunis, Delhi, Nairobi, Manila)

- **Source:** https://www.accessnow.org/about-us/ — checked 2026-11-29.
- **What it does:** Global nonprofit defending and extending the digital rights of people and communities at risk, through a 24/7 Digital Security Helpline, the RightsCon summit, grants to grassroots organizations, and advocacy.
- **Mission alignment:** High. It serves people at risk from surveillance and censorship — people who need proof they can trust.
- **AI-governance interest:** Direct. Its work includes generative AI, spyware, encryption, and human-rights-based regulation of emerging technologies.
- **Independent-verification relevance:** High. Its helpline and grants work depends on being able to verify what happened to a person's device or data.
- **Capacity:** Global, distributed team.
- **Research potential:** Medium. Strong as a field reviewer; less likely to run a pilot.
- **Public-interest significance:** Very high.
- **Likely barriers:** Its priorities are set by urgent threats to people at risk; a legal-aid tool from California may seem distant.
- **Contribution to the specification:** Requirements from high-risk contexts — what verification must survive when the adversary is a state.
- **Value of participation:** A verification approach it could point grassroots groups toward, once tested.
- **Tier 2 — global digital-rights reach; relevance is through the helpline and grants lens.**

### 13. AlgorithmWatch — Germany / Switzerland (Berlin; Zurich)

- **Source:** https://algorithmwatch.org/en/transparency/ and https://www.algorithm.watch/ — checked 2026-11-29.
- **What it does:** Nonprofit research and advocacy organization founded in 2017 that evaluates and sheds light on automated decision-making systems in Germany, Switzerland, and the EU. It does investigative journalism, policy advocacy, and participatory research on algorithmic systems.
- **Mission alignment:** High. Algorithmic accountability is its core work.
- **AI-governance interest:** Direct and central. It works on the EU AI Act, the Digital Services Act, algorithmic discrimination, and AI transparency and auditing.
- **Independent-verification relevance:** Very high. It exists to check automated systems independently.
- **Capacity:** Small-medium (about 25 staff across the German and Swiss entities).
- **Research potential:** High. A European perspective on verification, and a possible collaborator on AI Act-related evaluation.
- **Public-interest significance:** High.
- **Likely barriers:** EU focus; a US legal-aid pilot may not fit its program. Small team.
- **Contribution to the specification:** EU AI Act alignment, audit methodology, and what "transparency" must mean in practice.
- **Value of participation:** A working verification system to test against European accountability standards.
- **Tier 2 — the European algorithmic-accountability specialist.**

### 14. Partnership on AI — United States (San Francisco, CA; global partners)

- **Source:** https://www.partnershiponai.org/ (via https://casrai.org/guides/partnership-on-ai-explained) — checked 2026-11-29.
- **What it does:** Multi-stakeholder nonprofit founded in 2016 that convenes industry, academic, civil-society, and media organizations to work on responsible AI. Mission: bringing diverse voices together so AI advances positive outcomes for people and society. It maintains the AI Incident Database and publishes best practices.
- **Mission alignment:** Medium-high. Responsible AI is its purpose, but it works at the level of best practice across sectors.
- **AI-governance interest:** Direct and central — fairness, transparency, accountability, AI safety, labor, and media integrity programs.
- **Independent-verification relevance:** Medium-high. Its best-practice work needs concrete mechanisms, not just principles.
- **Capacity:** Medium (11–50 staff), with 100+ partner organizations.
- **Research potential:** Medium. Useful as a convener and as a route to wider discussion.
- **Public-interest significance:** High.
- **Likely barriers:** Membership-based; a small project may need a member sponsor to get attention. It is not a pilot operator.
- **Contribution to the specification:** Best-practice framing and connections to other accountability efforts.
- **Value of participation:** A concrete case study for its fairness, transparency, and accountability program.
- **Tier 2 — a convener, not a pilot operator; useful for wider discussion.**

### 15. Center for Democracy & Technology (CDT) — United States (Washington, DC; Brussels)

- **Source:** https://cdt.org/topics/artificial-intelligence/ — checked 2026-11-29.
- **What it does:** Nonpartisan nonprofit founded in 1994 fighting to advance civil rights and civil liberties in the digital age. Its AI Governance Lab works on AI in government benefits, hiring, housing, schools, and elections, and on how AI is tested, used, and governed.
- **Mission alignment:** High. Its AI Governance Lab is directly concerned with AI in public benefits and other consequential decisions.
- **AI-governance interest:** Direct and current. CDT publishes on AI testing, guardrails, and state AI legislation, and was named to the commission created by Colorado's AI law.
- **Independent-verification relevance:** High. Its work on AI in benefits decisions is exactly the kind of consequential workflow this project addresses.
- **Capacity:** Medium-large, with US and EU teams.
- **Research potential:** High. A joint analysis of verification in public-benefits AI would be a strong publication.
- **Public-interest significance:** Very high.
- **Likely barriers:** Policy-focused; it may prefer to review the work than to join a pilot.
- **Contribution to the specification:** Policy requirements for AI in government services, and the legal standard a verification record would need to meet.
- **Value of participation:** A working verification mechanism to test against its policy recommendations.
- **Tier 2 — strong on AI in public benefits; approach as a policy reviewer first.**

### 16. Data & Society Research Institute — United States (New York, NY)

- **Source:** https://datasociety.net/about/ — checked 2026-11-29.
- **What it does:** Independent nonprofit research institute founded in 2014 studying the social, political, and economic implications of data-centric technologies, automation, and AI. Programs include AI on the Ground and the Algorithmic Impact Methods Lab (AIMLab), which develops empirical, participatory methods for algorithmic impact assessment.
- **Mission alignment:** High. Its impact-assessment work is the research counterpart to this project's verification work.
- **AI-governance interest:** Direct and central. AIMLab develops methods for real AI governance, not paper compliance.
- **Independent-verification relevance:** Very high. It asks how accountability can be tested empirically — the same question this project tries to answer technically.
- **Capacity:** Medium (about 60 staff).
- **Research potential:** Very high. A joint study of verification as an impact-assessment method is a natural fit.
- **Public-interest significance:** High.
- **Likely barriers:** Research agenda is set by its own programs; it will be selective.
- **Contribution to the specification:** Empirical methods for assessing AI systems, and a critique of what technical verification can and cannot show.
- **Value of participation:** A working system to study with its methods.
- **Tier 2 — a natural research partner for the assessment question.**

### 17. Ada Lovelace Institute — United Kingdom (London)

- **Source:** https://www.adalovelaceinstitute.org/about/our-strategy/ — checked 2026-11-29.
- **What it does:** Independent research institute established by the Nuffield Foundation in 2018, with a mission to ensure data and AI work for people and society. It convenes diverse voices, builds evidence on social impacts, and influences policy and practice.
- **Mission alignment:** High. People and society at the center of AI decisions is its stated aim.
- **AI-governance interest:** Direct and central — AI regulation, public participation, AI in public services, and AI assurance.
- **Independent-verification relevance:** High. Its work on AI assurance and on public participation in AI governance needs concrete mechanisms.
- **Capacity:** Medium, well-funded research institute.
- **Research potential:** High. A UK/European perspective on verification and assurance.
- **Public-interest significance:** High.
- **Likely barriers:** UK focus; a US legal-aid pilot is outside its main program. It works through research, not pilots.
- **Contribution to the specification:** Assurance frameworks, public-participation methods, and UK regulatory alignment.
- **Value of participation:** A concrete verification mechanism to evaluate against its assurance research.
- **Tier 2 — the UK assurance and participation specialist.**

### 18. Mozilla Foundation — United States / Global

- **Source:** https://www.mozilla.org/en-US/ and https://foundation.mozilla.org/ (via Mozilla's trustworthy-AI pages) — checked 2026-11-29.
- **What it does:** Nonprofit behind the Mozilla project, focused on trustworthy AI — defined by personal agency and corporate accountability. It funds builders, runs fellowships, and supports open-source, trustworthy AI.
- **Mission alignment:** High. Open-source, trustworthy AI is its mission; this project is an open-source attempt at trustworthy AI in a public-interest setting.
- **AI-governance interest:** Direct and central.
- **Independent-verification relevance:** High. Its trustworthy-AI work needs mechanisms that let people check what an AI system did.
- **Capacity:** Large foundation with fellowship and grant programs.
- **Research potential:** Medium. More relevant as a funder and convening force than as a research partner.
- **Public-interest significance:** Very high.
- **Likely barriers:** **Important:** a Mozilla Fellowship Letter of Intent for this project is already in progress (due December 17, 2026, not awarded). Any approach to the Foundation must be coordinated with that application and must not duplicate or confuse it. Do not treat the Foundation as a cold prospect while the LOI is pending.
- **Contribution to the specification:** Trustworthy-AI framing and fellowship-community feedback.
- **Value of participation:** A working open-source project that embodies its trustworthy-AI aims, available for evaluation.
- **Tier 2 — listed for completeness; do not approach separately while the LOI is pending.**

### 19. OWASP Foundation (Open Worldwide Application Security Project) — United States / Global (Wilmington, DE)

- **Source:** http://OWASP.org/about — checked 2026-11-29.
- **What it does:** Nonprofit foundation founded in 2001, the world's largest nonprofit dedicated to improving software security through open-source collaboration, education, and innovation. Its projects, tools, documents, and chapters are free and open.
- **Mission alignment:** Medium-high. Secure software is a precondition for trustworthy verification; its community is the natural audience for a security review.
- **AI-governance interest:** Growing. OWASP publishes on AI security (including the OWASP Top 10 for LLM Applications) and on secure software in general.
- **Independent-verification relevance:** High. Its community can independently test the security claims — which is exactly what this project needs before any production claim.
- **Capacity:** Large global volunteer community; small paid staff.
- **Research potential:** Medium. Most valuable as a source of independent security review and as a channel to security practitioners.
- **Public-interest significance:** High.
- **Likely barriers:** It is a community, not a pilot partner; engagement would be through a chapter, a project, or a conference, not a partnership agreement.
- **Contribution to the specification:** Security review, threat modeling, and secure-coding standards.
- **Value of participation:** A real open-source security project to review, and a case study in authorization-bound design.
- **Tier 2 — the security community to invite to review the work, not to pilot it.**

### 20. OpenMined — United States / Global (New York, NY)

- **Source:** https://www.nist.gov/news-events/news/2026/03/announcement-caisi-signs-crada-openmined-enable-secure-ai-evaluations and https://openmined.org/ (via LinkedIn profile) — checked 2026-11-29.
- **What it does:** Nonprofit open-source community founded in 2017 building privacy-preserving AI infrastructure (PySyft, federated learning, differential privacy, encrypted computation). It enables external scrutiny of AI systems without exposing sensitive data, and works with AI safety institutes on privacy-preserving evaluations.
- **Mission alignment:** High. Privacy-preserving external scrutiny is the closest existing work to this project's verification goal.
- **AI-governance interest:** Direct and central — privacy-preserving audits of AI systems, including double-blind evaluations of frontier models.
- **Independent-verification relevance:** Very high. Its whole purpose is letting outsiders check a system without seeing its private data.
- **Capacity:** Small-medium (11–50 staff), with a large open-source community.
- **Research potential:** Very high. A joint exploration of verification *without* data disclosure would be a genuine research contribution.
- **Public-interest significance:** High.
- **Likely barriers:** Its focus is frontier-model evaluation and privacy-enhancing technologies; a legal-aid workflow is a different scale and setting.
- **Contribution to the specification:** Privacy-preserving verification techniques and evaluation design.
- **Value of participation:** A complementary verification mechanism — authorization-bound proof plus privacy-preserving audit — to compare and combine.
- **Tier 2 — the closest technical cousin; a research conversation, not a pilot.**

### 21. Future of Privacy Forum (FPF) — United States (Washington, DC; Brussels; Singapore; Tel Aviv)

- **Source:** https://fpf.org/issue/ai-ml/ — checked 2026-11-29.
- **What it does:** Global nonprofit founded in 2008 that brings together academics, civil society, government, and industry to evaluate the societal, policy, and legal implications of data use. Its Center for Artificial Intelligence works on AI policy, regulation, and governance.
- **Mission alignment:** Medium-high. Data protection and AI governance are its core work.
- **AI-governance interest:** Direct and current — FPF Center for AI, privacy-enhancing technologies, and AI in schools, health, and employment.
- **Independent-verification relevance:** Medium-high. Its members need practical ways to demonstrate responsible AI use.
- **Capacity:** Medium (11–50 staff), with 220+ members.
- **Research potential:** Medium. Useful as a policy reviewer and convener.
- **Public-interest significance:** High.
- **Likely barriers:** Membership-based and industry-facing; a small open-source project may need a member introduction.
- **Contribution to the specification:** Privacy and data-protection requirements for a verification record.
- **Value of participation:** A concrete verification mechanism to assess against its AI governance guidance.
- **Tier 2 — a policy convener; useful for the privacy angle.**

### 22. Legal Aid Chicago — United States (Chicago, IL)

- **Source:** https://legalaidchicago.org/get-help/how-can-we-help/ — checked 2026-11-29.
- **What it does:** Nonprofit providing free civil legal representation to residents of Chicago and suburban Cook County with limited income, in family safety, housing, money and debt, employment, health and disability, and immigration matters.
- **Mission alignment:** Very high. A large, working legal aid program — the intended user of this project.
- **AI-governance interest:** None found in the check as a published AI-governance program. That is normal for a frontline program; the interest would be practical, not programmatic.
- **Independent-verification relevance:** High. Its attorneys need to be able to stand behind AI-assisted work for clients.
- **Capacity:** Large legal aid program (about 84 attorneys).
- **Research potential:** Medium. A practitioner pilot, if it ever got that far, would be valuable — but only after the approach is proven with synthetic data.
- **Public-interest significance:** Very high.
- **Likely barriers:** Caseload pressure; no spare capacity for an unproven tool; it will need strong evidence before engaging.
- **Contribution to the specification:** Frontline requirements from a large urban legal aid program.
- **Value of participation:** Early sight of a verification approach built for programs like its own.
- **Tier 2 — a strong practitioner prospect, after the approach is better proven.**

### 23. Lone Star Legal Aid — United States (Houston / East Texas)

- **Source:** https://www.lonestarlegal.org/news/2026/08/how-lone-star-legal-aid-can-help-you/ — checked 2026-11-29.
- **What it does:** Nonprofit law firm providing free civil legal services to low-income people across 72 counties in east, southeast, and northeast Texas (and 4 counties in Arkansas). One of the largest legal aid providers in the nation.
- **Mission alignment:** Very high. Large-scale legal aid for people in poverty, including rural communities.
- **AI-governance interest:** Direct and current in practice. Its news pages report work since December 2024 developing three chatbot tools (Juris, LSLAsks, Navi) with Technology Initiative Grant funding to enhance legal access and organizational efficiency.
- **Independent-verification relevance:** High. It is already deploying AI-assisted tools; verification of what those tools produce is an immediate need.
- **Capacity:** Large, multi-office program.
- **Research potential:** Medium-high. A comparison of its chatbot experience with a verification approach would be instructive.
- **Public-interest significance:** Very high.
- **Likely barriers:** Large service area and heavy caseload; a pilot would need to fit around live chatbot work.
- **Contribution to the specification:** Requirements from a program already running AI-assisted intake tools.
- **Value of participation:** A verification layer designed around the exact problem it is already facing.
- **Tier 2 — already building legal-aid chatbots; verification is its next question.**

### 24. California Rural Legal Assistance (CRLA) — United States (Modesto, CA; 18 offices statewide)

- **Source:** https://crla.org/about-crla — checked 2026-11-29.
- **What it does:** Nonprofit law firm founded in 1966 providing free civil legal services to low-income residents of California's rural counties, through 18 offices from the Mexican border to Northern California. Mission: to dismantle unjust systems through community lawyering.
- **Mission alignment:** Very high. Rural, low-income, and farmworker communities are among the least served by legal technology — and the most in need of tools they can trust.
- **AI-governance interest:** None found in the check as a published AI-governance program.
- **Independent-verification relevance:** High. Its clients face language, distance, and access barriers; a wrong AI-assisted document is harder to catch and costlier to fix.
- **Capacity:** Large (201–500 staff).
- **Research potential:** Medium. A rural perspective on verification requirements would be distinctive.
- **Public-interest significance:** Very high.
- **Likely barriers:** Geographic spread makes coordination harder; staff time is committed to direct services.
- **Contribution to the specification:** Rural and multilingual requirements, and what verification must look like when the client cannot easily return to the office.
- **Value of participation:** A verification approach tested against rural legal aid realities.
- **Tier 2 — the rural legal-aid perspective no other prospect offers.**

---

## Tier 3 — Worth approaching later, or as readers and reviewers (10)

### 25. Stanford Institute for Human-Centered AI (Stanford HAI) — United States (Stanford, CA)

- **Source:** https://hai.stanford.edu/news/stanford-merges-ai-and-data-science-efforts-under-single-institute — checked 2026-11-29.
- **What it does:** Stanford University institute founded in 2019 (now merged with Stanford Data Science) with a mission to advance AI research, education, policy, and practice to improve the human condition. It has 400+ scholars and a large industry affiliates program.
- **Mission alignment:** Medium-high. Human-centered AI is its purpose, but it works at research scale.
- **AI-governance interest:** Direct. Its pillars include examining and shaping AI's societal impact through evidence-based research.
- **Independent-verification relevance:** Medium. It studies AI's impact; a verification mechanism is one piece of that picture.
- **Capacity:** Very large.
- **Research potential:** High, if a faculty member takes an interest.
- **Public-interest significance:** High.
- **Likely barriers:** Very large institute; a small project needs a specific faculty champion to be noticed. It is not a pilot operator.
- **Contribution to the specification:** Research framing and evaluation design.
- **Value of participation:** A working verification system to study.
- **Tier 3 — large and research-focused; needs a faculty champion, not a cold email.**

### 26. mySociety — United Kingdom

- **Source:** https://research.mysociety.org/html/impact-report-2025/ — checked 2026-11-29.
- **What it does:** UK registered charity founded in 2003 that builds digital tools to make it easier for citizens to participate in democracy, hold governments accountable, and access public services — TheyWorkForYou, FixMyStreet, WhatDoTheyKnow, and the Alaveteli freedom-of-information software used worldwide.
- **Mission alignment:** Medium-high. Accountability through open digital tools is its core work.
- **AI-governance interest:** None found in the check as a published AI-governance program; its chair's 2025 impact report notes that new technologies need effective oversight and accountability mechanisms designed into them.
- **Independent-verification relevance:** Medium-high. Its freedom-of-information tools depend on being able to prove what a public body said and when.
- **Capacity:** Small charity.
- **Research potential:** Medium. A UK civic-tech perspective on verification.
- **Public-interest significance:** High.
- **Likely barriers:** Small team, UK focus, and its own service commitments.
- **Contribution to the specification:** Requirements from freedom-of-information and democratic-accountability tools.
- **Value of participation:** A verification approach it could consider for its own accountability tools.
- **Tier 3 — small, respected civic-tech charity; a reviewer, not a first pilot.**

### 27. TechSoup — United States (San Francisco, CA; global network)

- **Source:** https://about.techsoup.org/who-we-are — checked 2026-11-29.
- **What it does:** Nonprofit founded in 1987 that serves as a bridge between the social sector and technology products, services, funding, and knowledge. It works with nonprofits in 234 countries and territories through a global network.
- **Mission alignment:** Medium-high. It exists to help nonprofits use technology well — the audience this project is built for.
- **AI-governance interest:** None found in the check as a published AI-governance program; its focus is technology access, training, and validation services for nonprofits.
- **Independent-verification relevance:** Medium. Its validation services verify that an organization is a legitimate nonprofit; a verification mechanism for AI-assisted work is adjacent.
- **Capacity:** Large global network.
- **Research potential:** Low-medium. More useful as a distribution channel to nonprofits than as a research partner.
- **Public-interest significance:** Very high, through its reach to 1.3 million organizations.
- **Likely barriers:** It is a marketplace and capacity-builder, not a pilot operator; it would need a clear reason to feature an unproven tool.
- **Contribution to the specification:** What small nonprofits can realistically adopt, and what would stop them.
- **Value of participation:** Early sight of a tool built for its audience.
- **Tier 3 — reach is enormous; fit is indirect. A later conversation about distribution, not a pilot.**

### 28. ABA Center for Innovation — United States (Chicago, IL)

- **Source:** http://qa.americanbar.org/groups/centers_commissions/center-for-innovation/ — checked 2026-11-29.
- **What it does:** The American Bar Association's center for collaborative thinking about transforming the US justice system through law and technology. It runs the AI and the Practice of Law Summit, the Innovation Trends Report, and (with LSC) the Legal Tech for a Change project connecting legal aid providers with free legal technology.
- **Mission alignment:** High. Access to justice through legal technology is its purpose.
- **AI-governance interest:** Direct. Its Task Force on Law and AI addressed the impact of AI on the practice of law, including trustworthy and responsible development and use.
- **Independent-verification relevance:** Medium-high. Its Legal Tech for a Change work vets technology for legal aid programs — a vetting process this project could inform.
- **Capacity:** Part of the ABA; small center with a large network.
- **Research potential:** Medium.
- **Public-interest significance:** High.
- **Likely barriers:** It works through the ABA's structures; engagement is likely to be through an event or a publication, not a pilot.
- **Contribution to the specification:** What the organized bar would need to see before recommending a verification practice.
- **Value of participation:** A concrete verification approach to assess for its legal-tech work.
- **Tier 3 — a standards and convening body; approach through its events or publications.**

### 29. Oxford Internet Institute (OII) — United Kingdom (University of Oxford)

- **Source:** https://www.oii.ox.ac.uk/ — checked 2026-11-29.
- **What it does:** Multidisciplinary research and teaching department at the University of Oxford, dedicated to exploring the implications of emerging technologies — including AI, machine learning, and autonomous agents — for how people live, work, and govern.
- **Mission alignment:** Medium-high. Its research covers AI governance, ethics, and information governance and security.
- **AI-governance interest:** Direct. Research groups include Governing in the Age of AI and the Reasoning with Machines AI Lab (benchmarking and evaluating AI systems).
- **Independent-verification relevance:** Medium-high. Its evaluation research is directly relevant.
- **Capacity:** University department, about 40 faculty and research staff.
- **Research potential:** High, if a researcher takes an interest.
- **Public-interest significance:** High.
- **Likely barriers:** UK academic setting; a small US project needs a specific researcher to champion it.
- **Contribution to the specification:** Evaluation methods and governance analysis.
- **Value of participation:** A working verification system to study.
- **Tier 3 — strong research fit, but needs a specific academic champion.**

### 30. Amnesty International Security Lab — Global (London / Berlin)

- **Source:** https://securitylab.amnesty.org/get-help/ — checked 2026-11-29.
- **What it does:** The technical research arm of Amnesty International. It investigates and documents rights abuses linked to spyware and surveillance technology, develops open-source forensic tools (including the Mobile Verification Toolkit), and supports civil society helplines and forensic partnerships.
- **Mission alignment:** Medium-high. Independent technical verification of surveillance claims is its method.
- **AI-governance interest:** Direct in the surveillance and digital-threats sense; its focus is spyware and targeted digital attacks rather than AI-assisted workflows.
- **Independent-verification relevance:** Very high. Its forensic methodology is the gold standard for independent verification in hostile conditions.
- **Capacity:** Small, specialized lab within a large organization.
- **Research potential:** Medium. A methodological conversation would be valuable; a joint pilot is unlikely.
- **Public-interest significance:** Very high.
- **Likely barriers:** Its agenda is set by urgent surveillance threats; a legal-aid verification tool is outside its core work.
- **Contribution to the specification:** Forensic standards and the discipline of evidence handling under adversarial conditions.
- **Value of participation:** A new verification mechanism to assess from a forensic standpoint.
- **Tier 3 — a methodological reviewer, not a pilot partner.**

### 31. Consumer Reports Digital Lab — United States (Yonkers, NY)

- **Source:** https://www.consumerreports.org/media-room/press-releases/2019/06/consumer-reports-launches-digital-lab-to-usher-in-new-era-of-digital-consumer-rights311/ — checked 2026-11-29.
- **What it does:** The digital arm of Consumer Reports, the nonprofit advocacy organization. The Digital Lab researches, rates, and reports on companies' products and practices affecting data privacy, security, transparency, and fair competition, and develops the Digital Standard for privacy-respecting products.
- **Mission alignment:** Medium. Consumer protection through independent testing is its method — the same method this project invites.
- **AI-governance interest:** Direct in the consumer sense: privacy, security, and transparency of digital products, including AI features.
- **Independent-verification relevance:** High. Independent testing is what it does; a verifiable proof trail is a mechanism it could evaluate.
- **Capacity:** Large nonprofit with testing labs and investigative journalists.
- **Research potential:** Medium. A testing perspective on verification claims would be useful.
- **Public-interest significance:** High.
- **Likely barriers:** Its focus is consumer products, not legal-aid workflows; a pilot is unlikely.
- **Contribution to the specification:** Testing methodology and what a consumer-facing verification claim would need to be credible.
- **Value of participation:** A verification mechanism to test with its methods.
- **Tier 3 — an independent-testing reviewer; not a pilot prospect.**

### 32. Community Legal Aid SoCal (CLA SoCal) — United States (Santa Ana, CA)

- **Source:** https://www.communitylegalsocal.org/help-yourself/ — checked 2026-11-29.
- **What it does:** Nonprofit providing free legal advice, counseling, and representation to low-income individuals and seniors in Orange County and southeast Los Angeles County since 1958. It runs self-help centers inside courthouses and free workshops on eviction, debt, and other civil matters.
- **Mission alignment:** Very high. A working legal aid program serving low-income communities.
- **AI-governance interest:** None found in the check as a published AI-governance program.
- **Independent-verification relevance:** High. Its self-help centers serve people without lawyers; AI-assisted help there needs to be checkable.
- **Capacity:** Medium-large regional program.
- **Research potential:** Medium. A practitioner pilot, if it ever got that far, would be valuable.
- **Public-interest significance:** High.
- **Likely barriers:** Frontline caseload; no spare capacity for an unproven tool.
- **Contribution to the specification:** Self-help and courthouse-based requirements.
- **Value of participation:** A verification approach built for programs like its own.
- **Tier 3 — a solid practitioner prospect for a later phase, once the pilot is de-risked.**

### 33. Inland Counties Legal Services (ICLS) — United States (Riverside, CA)

- **Source:** https://www.lsc.gov/about-lsc/careers/lsc-grantee-job-opportunities/grantee-job-posting/inland-counties-legal-services-seeks-lead-housing-attorney and https://www.inlandlegal.org/ (via LSC listing) — checked 2026-11-29.
- **What it does:** Nonprofit legal aid organization serving low-income residents of Riverside and San Bernardino Counties for more than 60 years, in housing, family, consumer, immigration, health, public benefits, elder abuse, and domestic violence matters. It has 65 attorneys and 44 paralegals on staff.
- **Mission alignment:** Very high. A large regional legal aid program serving an underserved area.
- **AI-governance interest:** None found in the check as a published AI-governance program.
- **Independent-verification relevance:** High.
- **Capacity:** Medium-large.
- **Research potential:** Medium.
- **Public-interest significance:** High.
- **Likely barriers:** Frontline caseload; a pilot would need to be very light.
- **Contribution to the specification:** Requirements from a two-county inland program, including housing and benefits work.
- **Value of participation:** A verification approach built for programs like its own.
- **Tier 3 — a later-phase practitioner prospect; approach after the pilot is proven elsewhere.**

### 34. Legal Aid Foundation of Santa Barbara County — United States (Santa Barbara, CA)

- **Source:** https://www.probono.net/oppsguide/organization.76323 and http://www.lafsbc.org/ — checked 2026-11-29.
- **What it does:** Small nonprofit providing free legal services in civil matters to low-income people, seniors, and victims of domestic violence and elder abuse in Santa Barbara County. Mission: to ensure equal and meaningful access to the civil justice system for county residents at or below the poverty level, those facing language or disability barriers, seniors, and victims of abuse. In a recent reporting year it closed 735 cases, assisted 8,718 self-represented litigants through Legal Resource Centers, and recovered or eliminated over $3 million in amounts for clients.
- **Mission alignment:** Very high. A small, local legal aid program — the size of organization this project is most directly built for.
- **AI-governance interest:** None found in the check as a published AI-governance program.
- **Independent-verification relevance:** High. A small program has no in-house technologist to check an AI tool's claims; independent verification matters most here.
- **Capacity:** Small. This is both the reason it matters and the reason it should not be approached first — it has the least spare time.
- **Research potential:** Medium. A small-program pilot would be the strongest test of the claim that verification is usable by organizations that cannot afford to simply trust.
- **Public-interest significance:** High, locally.
- **Likely barriers:** Very limited staff time; any pilot must be minimal and must not interfere with client work.
- **Contribution to the specification:** What a small program can actually adopt — the usability floor for the whole project.
- **Value of participation:** A verification tool designed for programs its size, evaluated on its terms, at no cost.
- **Tier 3 — the intended beneficiary, listed last deliberately: approach only after the pilot is de-risked with better-resourced organizations, and only with explicit authorization.**

---

## Summary table

| # | Organization | Type | Location | Tier |
|---|---|---|---|---|
| 1 | Scale Justice (formerly Pro Bono Net) | Legal aid technology | US — NY / SF | 1 |
| 2 | Stanford Legal Design Lab | University research center | US — California | 1 |
| 3 | Legal Services Corporation | Funder | US — Washington, DC | 1 |
| 4 | National Legal Aid & Defender Association | National association | US — Washington, DC | 1 |
| 5 | AI Now Institute | Responsible-AI research | US — New York | 1 |
| 6 | DataKind | Nonprofit AI builder | US — New York / global | 1 |
| 7 | The Citizen Lab | Security research lab | Canada — Toronto | 1 |
| 8 | Code for America | Civic tech | US — national | 1 |
| 9 | Legal Aid Foundation of Los Angeles | Legal aid program | US — California | 1 |
| 10 | Berkman Klein Center | University research center | US — Massachusetts | 1 |
| 11 | Electronic Frontier Foundation | Digital rights | US — California | 2 |
| 12 | Access Now | Digital rights | Global | 2 |
| 13 | AlgorithmWatch | AI accountability | Germany / Switzerland | 2 |
| 14 | Partnership on AI | Responsible-AI convener | US — California / global | 2 |
| 15 | Center for Democracy & Technology | Tech policy | US — Washington, DC / EU | 2 |
| 16 | Data & Society Research Institute | Research institute | US — New York | 2 |
| 17 | Ada Lovelace Institute | AI research institute | UK — London | 2 |
| 18 | Mozilla Foundation | Trustworthy-AI funder | US / global | 2 |
| 19 | OWASP Foundation | Security community | US / global | 2 |
| 20 | OpenMined | Privacy-preserving AI | US / global | 2 |
| 21 | Future of Privacy Forum | Privacy / AI policy | US / global | 2 |
| 22 | Legal Aid Chicago | Legal aid program | US — Illinois | 2 |
| 23 | Lone Star Legal Aid | Legal aid program | US — Texas | 2 |
| 24 | California Rural Legal Assistance | Legal aid program | US — California | 2 |
| 25 | Stanford HAI | University research institute | US — California | 3 |
| 26 | mySociety | Civic tech charity | UK | 3 |
| 27 | TechSoup | Nonprofit technology | US / global | 3 |
| 28 | ABA Center for Innovation | Legal innovation | US — Illinois | 3 |
| 29 | Oxford Internet Institute | University research department | UK — Oxford | 3 |
| 30 | Amnesty International Security Lab | Security research lab | Global | 3 |
| 31 | Consumer Reports Digital Lab | Consumer testing | US — New York | 3 |
| 32 | Community Legal Aid SoCal | Legal aid program | US — California | 3 |
| 33 | Inland Counties Legal Services | Legal aid program | US — California | 3 |
| 34 | Legal Aid Foundation of Santa Barbara County | Legal aid program (small) | US — California | 3 |

**Counts:** 34 verified prospects. Tier 1: 10. Tier 2: 14. Tier 3: 10. Unverified organizations counted: 0. Organizations contacted: 0. Organizations that are partners: 0.

**Categories covered:** legal aid organizations (9), public-interest law (NLADA, ABA Center for Innovation, Stanford Legal Design Lab), nonprofits (throughout), university research centers (Stanford Legal Design Lab, Berkman Klein, Stanford HAI, Oxford Internet Institute), responsible-AI initiatives (AI Now, Partnership on AI, Ada Lovelace, Mozilla Foundation, FPF), digital-rights organizations (EFF, Access Now, CDT), civic tech (Code for America, mySociety, TechSoup), independent cybersecurity research groups (Citizen Lab, OWASP, OpenMined, Amnesty Security Lab), and organizations experimenting with consequential AI-assisted workflows (LAFLA, Lone Star Legal Aid, DataKind, Code for America).

**Geographic spread:** United States (28, across California, New York, Washington DC, Illinois, Texas), Canada (1), United Kingdom (3), Germany/Switzerland (1), global (Access Now, Partnership on AI, Mozilla Foundation, OWASP, OpenMined, FPF, TechSoup, Amnesty Security Lab). Small-organization prospects included: Legal Aid Foundation of Santa Barbara County, Inland Counties Legal Services, Community Legal Aid SoCal, mySociety, AlgorithmWatch, AI Now Institute.

**Maintenance note.** This register is a snapshot checked on 2026-11-29. Before any organization is contacted, re-check that it still exists, that the source link still works, and that the owner has authorized contact with that specific organization. Remove or update any entry that no longer checks out. Do not add an organization to this register without a live check date and a source link.

*Prepared 2026-11-29. Research and drafting only. Nothing in this file is a partnership, an endorsement, or a contact.*
