// Screen content for the Phase One app shell (PHASE1-PLAN M3).
//
// Source: the M3 content drafts (home, how-verification-works,
// known-limitations, about), public-facing language only. English only
// in this build, by design: Spanish arrives from the shared i18n
// extraction (mobile/src/i18n/*.json) — it is never a parallel
<<<<<<< HEAD
// hand translation, and no screen in this shell claims ES parity yet.
=======
// hand translation. The document content in this file is English-only;
// since M4 the Verify tab's verification flow renders from the shared
// locale files in English and Spanish, and no other screen claims ES
// parity yet.
>>>>>>> origin/main
// Suggested shared-i18n keys from the drafts are kept in comments.
//
// One draft item was overtaken by events and is corrected here, not
// copied: the known-limitations draft said strict (fail-closed) mode's
// authoritative definition was still pending upstream. It has since
// landed on main (fail-closed verifier mode, PR #42), so the item
// below states the merged rule.

export const APP_NAME = "AgentCounselor";
<<<<<<< HEAD
=======
/** The app version (mobile/package.json "version"). Release
 *  versioning aligns with the product version at M6; until then this
 *  constant mirrors the package file and is what verification
 *  reports print. */
export const APP_VERSION = "0.1.0";
>>>>>>> origin/main
export const APP_POWERED_BY = "Powered by Aletheia ProofOS Commons";
export const APP_TAGLINE =
  "Independent verification. Human authorization. Institutional accountability.";
export const CLASSIFICATION_NOTICE =
  "Development-stage software (Classification C). Demonstrated with synthetic data only. Not legal advice; does not practise law; no attorney–client relationship.";

export interface Section {
  heading?: string;
  body?: string[];
  bullets?: string[];
}

export const HOME: { proposition: string; sections: Section[]; actions: string[] } = {
  // [i18n: home.proposition]
  proposition: "Decisions you can prove, after the fact, without trusting the system that made them.",
  sections: [
    {
      // [i18n: home.whatItDoes]
      body: [
        "AgentCounselor verifies Aletheia evidence packages — signed records of an institutional decision and the approvals behind it — entirely on this device. You supply the package and the trust material you obtained independently; the app checks the signatures, the integrity of the records, and whether each recorded decision follows from its recorded inputs. No account, no server, and no trust in the institution that produced the package is required. Verification works offline.",
      ],
    },
    {
      // [i18n: home.whatItDoesNotDo]
      body: [
        "Verification is not authorization. This app verifies and replays recorded decisions; it never authorizes, approves, or executes anything. A valid result also does not establish that the underlying facts were true or that the decision itself was correct — see How verification works.",
      ],
    },
  ],
  // [i18n: home.action.*]
  actions: ["Verify a package", "Try a sample package", "Read how verification works"],
};

export const HOW_VERIFICATION_WORKS: Section[] = [
  {
    // [i18n: how.intro]
    body: [
      "An evidence package is a signed record of a decision: what was proposed, who approved it, under which policy, and what happened. Verification re-checks that record from first principles, on your device: the signatures are genuine for the keys you trust, nothing has changed since it was signed, the records are consistent with each other, and re-running the recorded decision inputs through the decision rules reproduces the recorded decision. You do not need the institution's server, database, or permission — and you do not need to trust the institution for any of these checks to mean something.",
    ],
  },
  {
    heading: "Six things that are easy to confuse — and must not be",
    // [i18n: how.distinctions]
    bullets: [
      "Cryptographic authenticity — the records really were signed by the keys named in them. Verification does establish this, for the keys you pinned.",
      "Evidence integrity — the records have not been altered since they were signed, and they are mutually consistent. Verification does establish this.",
      "Trust in signing authorities — the pinned keys really belong to the institution, and the timestamp authority is the one you intended. Verification cannot establish this for you: it depends entirely on whether you obtained the trust material through a channel you already trust.",
      "Correctness of institutional policy — the policy encoded in the package is a policy the institution chose to require. Verification checks that the recorded decision followed that policy; it does not establish that the policy was the right one, or what any law requires.",
      "Truthfulness of original evidence — the facts recorded in the package are assertions. Verification establishes they were recorded and signed, not that they are true.",
      "Correctness of the underlying decision — a recorded approval proves a decision was made and recorded in a particular way. It does not prove the decision was wise, lawful, or made in good faith.",
    ],
  },
  {
    heading: "Trust assumptions",
    // [i18n: how.trustAssumptions]
    body: [
      "Verification needs two inputs: the package (untrusted — anyone may hand it to you) and trust material (trusted — this is your anchor). Trust material comes in three forms:",
    ],
    bullets: [
      "A trusted-keys file, obtained through a channel you already trust. This is the strongest anchor: it carries each key's status, so a revoked key is rejected.",
      "A key fingerprint, obtained out-of-band. A fingerprint authenticates which key signed, but not that key's status: the status then comes from the package's own embedded keyset. A key the institution has since revoked would still verify in fingerprint-only mode. Use a trusted-keys file whenever revocation matters.",
      "A pinned timestamp-authority (TSA) root fingerprint, obtained out-of-band, for packages carrying a CMS timestamp token. With a pin, the timestamp chain must reach exactly that root. Without one, the chain is verified for internal consistency only, and the result is reported as unpinned.",
    ],
  },
  {
    heading: "Pinned vs embedded keys",
    // [i18n: how.embeddedKeys]
    body: [
      "Every package embeds a copy of the institution's keyset for convenience. Do not trust it. Anyone who forges a package can embed their own key. Verifying against the embedded keyset only shows internal consistency; that mode is labelled embedded-keys-UNTRUSTED and warned about, exactly as the command-line verifiers label it. Demonstration trust roots are labelled DEMONSTRATION at the point of use.",
    ],
  },
  {
    heading: "Ordinary and strict (fail-closed) modes",
    // [i18n: how.modes]
    body: [
      "Ordinary mode reports some trust gaps as warnings: an unbound or missing revocation list, an unpinned or self-asserted timestamp authority, a missing transparency-log entry or system chain, trust taken from the package itself. A package with warnings can still be reported valid — the warnings are part of the result and are never hidden.",
      "Strict (fail-closed) mode reports every warning as a failure instead — the package is invalid and the warned claim is unverified. The verification itself is unchanged: no step is added, removed, or loosened; only the severity of warnings changes. The one exception is the synthetic-data notice, which stays a warning in both modes because it classifies the package's contents rather than reporting a verification gap.",
<<<<<<< HEAD
      "Strict mode is the documented default in this app, changeable in Settings, and its state is printed on every verification report. The non-strict mode is labelled “educational — some checks reported as warnings”.",
=======
      "Strict mode is the documented default in this app, changeable on the Verify tab, and its state is printed on every verification report. The non-strict mode is labelled “educational — some checks reported as warnings”.",
>>>>>>> origin/main
    ],
  },
  {
    heading: "What a successful verification does NOT establish",
    // [i18n: how.resultLimits]
    body: [
      "“A valid result means: these records were signed by the trusted key(s), have not been altered since, are internally consistent, and each recorded decision follows deterministically from its recorded inputs. It does not mean the underlying facts are true or that every event was recorded (docs/CRYPTOGRAPHY.md section 6).”",
      "In particular, a valid result does not establish: that the recorded facts are true; that the people involved acted properly; that the institution complied with the law; that the server that produced the package was never compromised; or that the record is complete — an action taken outside the system leaves no record in it. Verification is not authorization: this app verifies and replays recorded decisions, and a valid signature is not proof a decision was correct.",
    ],
  },
];

export const KNOWN_LIMITATIONS: Section[] = [
  {
    // [i18n: limits.intro]
    body: ["These limits are part of the product, stated plainly. A verification result means what it means within them."],
  },
  {
    heading: "Limits of the evidence format and its verifiers",
    // [i18n: limits.*] — from docs/EVIDENCE_FORMAT.md
    bullets: [
      "No revocation checking on the timestamp chain. No OCSP or CRL checking is performed on the TSA certificate chain. A revoked TSA certificate that is still within its validity period is not detected.",
      "Single CMS signer. Exactly one timestamp-token signer is supported; multi-signer tokens are rejected.",
      "RSA-PSS is rejected. Timestamp-token signatures using RSA-PSS are not supported and are rejected as unsupported.",
      "Fingerprint-only mode does not check key revocation status. Pinning by fingerprint authenticates which key signed, but the key's status comes from the package's embedded keyset — a since-revoked key would still verify. Use a current trusted-keys file whenever revocation matters.",
      "Offline verification cannot establish current revocation status. Revocation information is only as current as the trusted-keys file or revocation list you imported.",
    ],
  },
  {
    heading: "Demonstration trust material",
    // [i18n: limits.demoTsa]
    bullets: [
      "The sample package's timestamp PKI is a demonstration/test root and is labelled DEMONSTRATION. The flagship sample package's CMS timestamp was minted from a synthetic test TSA PKI. Its root fingerprint is a test anchor, never a production trust anchor.",
    ],
  },
  {
    heading: "Status of this software",
    bullets: [
      // [i18n: limits.classification]
      "Classification C. This is development-stage software, demonstrated with synthetic data only. It is not legal advice, does not practise law, and creates no attorney–client relationship.",
      // [i18n: limits.accessibility]
      "No human accessibility evaluation has been run yet. Automated accessibility checks are part of the Phase One exit criteria and their results are recorded as automated-only. An independent human evaluation remains outstanding and is not claimed.",
      // [i18n: limits.strictMode] — corrected from the draft: the
      // fail-closed rule has landed upstream (PR #42) and is the
      // merged behaviour of the shared core this app bundles.
      "Strict (fail-closed) mode follows the merged reference rule: every warning except the synthetic-data notice is a failure. The shared verification core implements it, and the Python verifier implements the identical rule.",
    ],
  },
];

export const ABOUT: Section[] = [
  {
    heading: "Who makes this",
    // [i18n: about.relationship]
    body: [
      "The Santa Barbara Legal Clinic is the institution behind this app. AgentCounselor is its console and verification product. Aletheia ProofOS Commons is the open-source system underneath both — the evidence format, the decision gate, and the independent verifiers this app is built from. The Clinic is the first user of its own system; that relationship is disclosed, not hidden.",
    ],
  },
  {
    heading: "The boundary, in three lines",
    // [i18n: about.boundary]
    bullets: [
      "This app verifies and replays recorded decisions. It never authorizes anything.",
      "Verification is not authorization. A package that verifies has been shown to be authentic, unaltered, and internally consistent — nothing more.",
      "A valid signature is not proof a decision was correct. It proves which key signed the record, not that the decision was right, lawful, or made in good faith.",
    ],
  },
  {
    heading: "Licence and source",
    // [i18n: about.licence]
    body: [
      "Aletheia ProofOS Commons is published under the Mozilla Public License 2.0 (MPL-2.0). Source: https://github.com/Demo-Adamolekun/aletheia-proofos-commons",
    ],
  },
];

/** Bundled sample packages (mobile/conformance/corpus/) for the Verify
<<<<<<< HEAD
 *  tab's sample list. Import and verification land in M4; this list is
 *  the shell's record of what will be bundled. */
=======
 *  tab's sample list. Since M4 the Verify tab runs the first four —
 *  the flagship and the explorer set — through the shared verification
 *  core on-device; importing packages of your own is a later Phase
 *  One step. The specification samples remain conformance-corpus
 *  items, exercised by the harness rather than the Verify tab. */
>>>>>>> origin/main
export const SAMPLE_PACKAGES: { name: string; note: string }[] = [
  { name: "Flagship sample package", note: "Synthetic. CMS timestamp under a DEMONSTRATION test TSA root." },
  { name: "Explorer sample — valid", note: "Synthetic matter M-2026-096889." },
  { name: "Explorer sample — tampered", note: "Synthetic. One recorded decision altered after signing; verification fails." },
  { name: "Explorer sample — revoked key", note: "Synthetic. The signing key is revoked in the trusted-keys file; verification fails." },
  { name: "Specification samples", note: "The published spec vectors, positive and negative." },
];
