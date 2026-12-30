# Postmortem — Hosting outage of the public demonstration, clinic site, and evaluator instance, 2026-12-27 to 2026-12-29

**This is a public postmortem.** It records an operational failure of the project's own public surfaces, in the same place and at the same standard as the project's evaluation records. A system whose claim is that institutional records should remain verifiable after the fact keeps its own failure record verifiable too. It is blameless in form: it names systems, states, and decisions, not fault.

- **Incident:** the hosted projects were frozen by the hosting provider because the hosting account's credit balance was exhausted.
- **Surfaces affected:** the public demonstration (Aletheia ProofOS), the Santa Barbara Legal Clinic site, and the dedicated Brightfield evaluation instance — every public surface the project operates.
- **Window:** the freeze was in effect on 2026-12-27; full service was restored and verified on 2026-12-29 at 21:13 CST.
- **Cause class:** a billing/credit state on the single hosting account. This was not a defect in the Aletheia ProofOS software, and no project data was lost or altered by the freeze.

## Summary

On 2026-12-27 the hosting provider froze all of the project's hosted applications because the account balance stood at −$10.03. The demonstration, the clinic site, and the evaluator instance were unavailable together, because all three are hosted under the one account. During the outage the project published a demonstration-down fallback page (PR #388) and stated the outage plainly on its Since-the-LOI page. On 2026-12-29 the founder paid a top-up, and the same evening all three surfaces were republished and verified live at v23.0.0. The hosting plan renewed automatically the following day. The underlying condition — every public surface depending on one hosted account's credit state — is reduced by the measures below, not removed; see Limitations.

## Impact

- **Public demonstration:** unavailable from the freeze until 2026-12-29 21:13 CST. This window fell inside the Mozilla Fellowship evaluation period, when the demonstration is the project's primary evidence surface.
- **Clinic site:** unavailable over the same window.
- **Brightfield evaluation instance:** unavailable over the same window. The instance is the dedicated environment provisioned for the commissioned independent evaluation; its enrolment links, issued 2026-12-27, pointed at an instance that could not be reached until the republish.
- **Data:** none. The freeze suspended serving; it did not modify project data. The demonstration's database migration set was applied and verified as part of the restoration (below).

## Timeline

All times Central.

- **2026-12-27** — The hosting provider freezes the projects. The account balance stands at −$10.03. The demonstration, the clinic site, and the evaluator instance stop serving.
- **2026-12-27** — During the outage, the project publishes a demonstration-down fallback page (PR #388), and the Since-the-LOI page states that the live demo is temporarily offline while its hosting is restored. The founder's standing direction is set the same day: report actual outages, not platform warnings.
- **2026-12-29, 17:42** — The founder pays a $20 top-up himself ($21.95 total). The account balance stands at +$9.97 after the payment; the purchased credits expire 2027-06-28.
- **2026-12-29, 21:13** — Republish complete and verified. The demonstration is live at v23.0.0 with the PG-034 migration set (migrations 001–047) applied and verified; the clinic site is live; the evaluator instance is live at v23.0.0 after four hosting-local repairs (recorded under Resolution).
- **2026-12-30** — The hosting plan (Replit Core) renews automatically via Google Play at $21.94/month.

## Root cause

The hosting account's credit balance reached −$10.03, and the provider froze every project on the account. Two conditions made a billing state into a total outage:

1. **One account carries every surface.** The demonstration, the clinic site, and the evaluator instance are separate applications, but they share one hosting account, so one credit state suspended all of them at once.
2. **No serving fallback existed.** The fallback page published during the outage tells a visitor what happened and where the recorded evidence is; it does not serve the demonstration. Until the account was restored, there was no second path by which any surface could be reached.

## Detection

The outage was detected as the outage itself — the surfaces were down — and inspection of the hosting account showed the negative balance as the cause. Platform warnings had preceded the freeze; the practice in place at the time treated warnings as non-actionable, and the founder's direction since 2026-12-27 formalises that distinction in the other direction: warnings are not reported as incidents, and actual outages are. The gap this leaves is named in the action items: detection of a developing credit state depends on someone reading the account, and one of the watches intended to cover a related account cannot currently read its balance (action item 4).

## Resolution

Restoration required the account payment first; no code change could substitute for it. After the top-up, each surface was republished and verified rather than assumed back:

- The demonstration was republished at v23.0.0, and its PostgreSQL migration set (PG-034, migrations 001–047) was applied and verified against the production database.
- The clinic site was republished and verified live.
- The evaluator instance was republished at v23.0.0 after four hosting-local repairs: the Nix channel pinned to stable-25_05; the security-floors reconciliation applied; the key-service library secret corrected to its proper path; and the `forbid_change()` function restored from migration 001 so that migrations 044–047 could apply.

## What went well

- The outage was stated publicly and accurately while it was happening: the fallback page and the Since-the-LOI page said the demonstration was offline and why, rather than leaving a dead link.
- Restoration was verified surface by surface — migration set checked against the production database, each application confirmed live — instead of treating the provider's unfreeze as proof of recovery.
- The evaluator instance's restoration included the four latent hosting-local repairs, so the instance that came back is the instance the record describes.

## What did not go well

- A $10.03 negative balance suspended every public surface the project has, for the better part of three days, during the fellowship evaluation window. The size of the trigger and the size of the effect were out of proportion, and nothing in the project's own monitoring stood between them.
- The balance reached a freeze with no effective intervention beforehand. The account state was knowable before it became an outage; it was not being watched in a way that produced action.
- The restoration depended on the founder personally making a payment. That is a single-person dependency of the same kind as the single-account dependency, and it is recorded here rather than smoothed over.

## Action items

1. **Done — Demonstration-down fallback published.** A standing fallback page now exists and was used during this outage. Evidence: PR #388, merged; the fallback is part of the published site.
2. **Done — Balance restored and republish verified.** Evidence: the 2026-12-29 top-up (balance +$9.97 after payment) and the verified republish of 2026-12-29 21:13 CST recorded in the timeline.
3. **Done — Hosting plan on automatic renewal.** The Replit Core plan renewed automatically via Google Play on 2026-12-30 ($21.94/month), so a lapse of the plan itself no longer depends on a manual payment arriving in time. This reduces the recurrence risk of this freeze class; it does not remove the single-account dependency.
4. **In progress — Credit watch is stood up but blocked.** A scheduled watch over the AI provider account's credit exists. It is currently blocked on a console sign-in and cannot read the balance, so the class of failure in this postmortem — a credit state becoming an outage — is not yet covered by a working watch on any account. Stated plainly: the watch exists; the watch is not yet watching.
5. **In progress — CI watch operating.** A scheduled watch over the main branch's CI state exists and reports state changes, covering build health on the repository side. It does not cover hosting account state; no existing watch does.
6. **Proposed — A second serving path for the demonstration.** Evaluate hosting the demonstration, or a read-only verification surface, on a second provider or account, so that one account's credit state cannot take every surface down together. No work has started. Until this is done, the mitigation set is items 1–5, and the dependency stands.

## Limitations

Hosting remains a single-provider, single-account dependency today. The measures above reduce the risk of the same freeze recurring — automatic renewal, a fallback page, watches — and improve how an outage is detected, stated, and recovered from. They do not remove the dependency, and this postmortem does not claim otherwise. If the account is frozen again, the surfaces will go down again; what has changed is that the project will say so on a page built for the purpose, and the record of the first occurrence, including this document, will still be reachable in the repository.
