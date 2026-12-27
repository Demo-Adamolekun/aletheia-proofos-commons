# Publication Template — Research Observatory

Every Observatory publication follows this structure. A section
that does not apply is stated as not applying, with the reason —
it is never silently omitted.

- **Title**
- **Registry record(s):** study id(s) this artefact reports, with
  registry status at publication. A claim in this artefact that no
  registry record supports is a defect.
- **Research question** (as registered — if the question changed,
  the change is a registry correction and is linked)
- **Methodology:** design, arms, instruments by name and version
- **Dataset provenance:** synthetic identity (generator version,
  split, seed) or external provenance with its four gate states
- **Measurement definitions:** dictionary / Index entries by id
  and version — never defined inline where the dictionary owns
  the measure
- **Analysis plan:** the registered plan and its hash; any
  deviation from the plan is listed here, by item
- **Software version:** repository commit or release the study
  ran on
- **Results:** including negative and null results, at the same
  prominence as positive results
- **Limitations:** mandatory, non-empty
- **Replication instructions:** dataset identity, commands,
  expected outputs, environment notes — sufficient for an
  independent party
- **Corrections:** links to any corrected prior version; a
  corrected original remains reachable and marked corrected

## Never-invent checklist (checked at publication review)

- [ ] No academic partnership is named that has not agreed to be
      named.
- [ ] No research participants are described who did not
      participate.
- [ ] The word "peer-reviewed" appears only where a review
      occurred and is recorded.
- [ ] The word "significant" appears only with the statistical
      test that supports it.
- [ ] The word "validated" appears only with the validation
      programme that supports it.
- [ ] Every result traces to a registry record and a run record.
