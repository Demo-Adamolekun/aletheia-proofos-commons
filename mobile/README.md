# mobile/

Home of the Phase One AgentCounselor mobile app (PHASE1-PLAN §2): a new
top-level tree in this repository, so the app shares the web platform's
licence, provenance, conformance harness, and generated artifacts instead
of forking them. Phase One is the independent, offline verification build
— no sign-in, no server component. Everything here is Classification C /
development-only / synthetic data only.

Layout so far (Phase One M0.3 — the app shell itself lands in M3):

- `src/i18n/en.json`, `src/i18n/es.json` — the shared EN/ES locale data,
  consumed by the mobile app (and available to any other client).

## Generated files — do not hand-edit

`src/i18n/*.json` are GENERATED from the web client's string sources by
`scripts/generate-i18n-json.mjs`:

- `strings` ← the `STRINGS` table in `web/src/i18n.tsx`
- `messages` ← the gate reason / check / status label tables in
  `web/src/messages.ts`

To change a string, edit the source under `web/src/`, then regenerate:

```
node scripts/generate-i18n-json.mjs          # regenerate
node scripts/generate-i18n-json.mjs --check  # drift gate (also covered
                                              # by tests/unit/i18n-mobile.test.ts)
```

The generator is fail-closed: an en/es key or `{placeholder}` mismatch in
either source, an unparsable table, or a duplicate key aborts generation
without writing. Hand-edits to the JSON will fail the drift gate.
