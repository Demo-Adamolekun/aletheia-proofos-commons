# Mobile — M1 device half · M5 · M6

State record for the three open mobile items (checklist §I;
programme record in `PHASE1-CONTINUATION`). Written plainly,
because the standing fact governs everything below:

**No installable build exists, and nothing in this document or in
the M5/M6 deliverables makes one installable.** There is no APK,
no AAB, no IPA, no TestFlight or Play internal-testing build, and
no store listing. M2/M3/M4 are merged (real verification over the
pinned corpus, strict fail-closed, under Node in CI). What follows
does not change that sentence; it closes the parts of M5 and M6
that do not require a device, a toolchain, or a store account, and
states exactly what remains for the parts that do.

## M1 device half — NOT DONE, and not closable in this environment

Still open, unchanged: Hermes runtime execution of the bundle,
on-device TextDecoder behaviour/polyfill pinning, on-device
performance and memory, and the import size gate. Every one of
these requires an Android toolchain and a device or emulator.
This environment has neither, and none was improvised.

The device-half protocol, ready to run when a toolchain exists
(each step's result is recorded in this document's run table —
empty until a real run happens):

1. Install the Android SDK / build-tools at the versions pinned by
   the Expo configuration in `mobile/app.json`; record versions.
2. Build a debug APK from a clean checkout (`eas build` local or
   `expo run:android`); record the artifact hash. A debug build is
   a device-half test artifact, **not** a distribution build.
3. Install on one physical device and one emulator (record models
   and OS versions); launch; run the full Verify flow on every
   pinned-corpus sample in strict mode.
4. Record, per sample: Hermes execution success/failure, the
   TextDecoder conformance cases from the M1 spike suite, wall
   time and peak memory for the flagship verification, and the
   import size gate measurement for the largest corpus package.
5. Any divergence between on-device and Node/CI outcomes is a
   defect recorded here with its trace — never silently absorbed.

Run table: **no runs. No device or emulator has executed this app.**

## M5 — validation: executable half built, device half open

Built (staged with this record; lands with it):
`tests/unit/mobile-m5-validation.test.ts` —

- adversarial: every catalogued tamper fails closed on the
  flagship with its named check failing; any byte-changing tamper
  invalidates every other sample; no sample verifies against
  empty trust material; truncated and byte-flipped package bytes
  never verify (parse error or failed verification, never a valid
  result);
- accessibility, static half: no label-less interactive element
  in any screen (source-level check).

Not covered, and not claimed: on-device accessibility (TalkBack /
VoiceOver traversal, on-hardware contrast, touch-target
measurement), on-device performance, Hermes-specific behaviour.
Those ride the M1 device half above.

## M6 — internal distribution preparation: prepared, not distributable

Prepared here, as preparation only:

- **Build route (chosen, not executed):** EAS internal distribution
  for Android first (the programme's Android-first phasing), iOS
  internal distribution preserved as a path, not a build.
- **Prerequisites, all Demo's and none held by this build:**
  an Expo account, an Apple Developer account and a Google Play
  account (store/developer accounts are Demo's to create and
  authorize — TECH-SELECTION §6 open item 7); signing credentials
  generated and held in EAS/Expo custody, never in this repository;
  a decision on the internal tester list.
- **Pre-distribution checklist (unchecked until the accounts
  exist):** bundle identifiers confirmed in `mobile/app.json`;
  version/build numbers set deliberately, not by default; the
  app's own copy states Classification C / synthetic-data-only
  posture (it already does — More screen); privacy disclosures
  drafted from what the app actually does (offline verification,
  no account, no network calls in the verification flow);
  distribution limited to named internal testers.
- **Explicit non-claims:** no build has been produced, signed,
  uploaded, or distributed; no account has been created; nothing
  here is a store submission or a release.

## Register note

CR-046 (mobile) is the register entry these items belong to. Its
known-limitations text already states the true position ("M1
device half, M5, and M6 are open; no installable build exists or
is claimed"). The transition proposed by this build is recorded in
the build's LANDING.md — recorded, not applied: the register moves
only when the landing PR that carries M5's suite is merged, and
the M1/M6 sentences stay in the limitations verbatim.
