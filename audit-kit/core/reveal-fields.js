// Aletheia ProofOS — RFC-071 Selective Disclosure: the Reveal artefact's
// shape constants (field allowlists and acceptance profiles).
//
// This module is deliberately free of any Node-only import: the browser
// verifier bundles core/verify-core.js, which imports these constants, so
// they must stay platform-neutral. The holder-side builder (which needs
// Node's crypto) lives in core/reveal.js and re-exports these constants.
// The Python verifier carries an identical copy of every value here; the
// parity vectors in tests/integration/selective-disclosure.test.ts keep
// the two implementations in lockstep.

export const REVEAL_SCHEMA = "aletheia.selective-reveal/v1";

/** Top-level fields of a reveal artefact — the complete allowlist. */
export const REVEAL_FIELDS = Object.freeze([
  "type", "schema", "packageRef", "manifestHash", "manifest", "checkpointRef", "checkpoint",
  "entry", "inclusionProof", "revealedBy", "createdAt",
]);

/** Fields of the revealed entry — the complete allowlist. */
export const REVEAL_ENTRY_FIELDS = Object.freeze(["collection", "entryRef", "content", "contentHash", "salt", "commitment"]);

/** Fields of a salted commitment carried by a reveal. */
export const REVEAL_COMMITMENT_FIELDS = Object.freeze(["alg", "salt", "hash", "length"]);

/** Fields of the inclusion proof — the complete allowlist. */
export const REVEAL_PROOF_FIELDS = Object.freeze(["entrySha256", "leafHash", "leafIndex", "path", "rootHash"]);

/** Fields of the carried checkpoint (a signed tree head). */
export const REVEAL_CHECKPOINT_FIELDS = Object.freeze(["schema", "treeSize", "rootHash", "timestamp", "signature"]);

/**
 * Acceptance profiles for reveals (RFC-071 rollout step 1): a profile that
 * does not name reveal acceptance treats a reveal as unverifiable-by-policy
 * — a statement about the profile, not a failure of the artefact. The
 * `public` profile is the public verification surface: it accepts no
 * reveals at all, because reveals are holder-to-verifier and directed,
 * never public. Identical table in the Python verifier.
 * @type {Record<string, { acceptsReveals: boolean, acceptsRedactedReveals: boolean }>}
 */
export const REVEAL_PROFILES = Object.freeze({
  standard: Object.freeze({ acceptsReveals: true, acceptsRedactedReveals: true }),
  public: Object.freeze({ acceptsReveals: false, acceptsRedactedReveals: false }),
});
