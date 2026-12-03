// Aletheia ProofOS — RFC-071 Selective Disclosure: the Reveal artefact.
//
// A reveal is a holder-generated, verifier-checked artefact that discloses
// ONE entry of a sealed evidence package and proves — against the package's
// signed manifest and its transparency-log checkpoint — that the entry
// belongs to that exact package. Unrevealed entries stay unrevealed: the
// artefact carries the one entry (its content, or its content hash where
// the verifier already holds the content), the entry's binding to the
// manifest, the manifest's inclusion proof in the log, and — for a redacted
// item — that item's salt only. A reveal is not a release: it changes no
// record's state, satisfies no gate condition, and upgrades nothing; it
// proves membership and content, nothing more.
//
// This module holds the artefact shape (field allowlists — the leakage
// boundary), the acceptance profiles, and the holder-side builder. The
// verification itself lives in core/verify-core.js (verifyReveal) and is
// mirrored exactly in verifier/python/aletheia_verify.py; the parity
// vectors in tests/integration/selective-disclosure.test.ts run every
// vector through both.

import { createHash } from "node:crypto";
import { canonicalize } from "./canonical.js";
import { REVEAL_SCHEMA } from "./reveal-fields.js";

export { REVEAL_SCHEMA, REVEAL_FIELDS, REVEAL_ENTRY_FIELDS, REVEAL_COMMITMENT_FIELDS, REVEAL_PROOF_FIELDS, REVEAL_CHECKPOINT_FIELDS, REVEAL_PROFILES } from "./reveal-fields.js";

/** @param {unknown} value @returns {string} */
function sha256HexSync(value) {
  return createHash("sha256").update(/** @type {string} */ (canonicalize(value)), "utf8").digest("hex");
}

/**
 * Build a reveal artefact from a parsed evidence package (holder side).
 * The caller supplies the entry's content: for an ordinary entry, the
 * record itself (found in the package's records by its manifest hash); for
 * a redacted entry, the original value, its salt, and its salted
 * commitment. Throws on anything that cannot produce a well-formed reveal —
 * a holder who cannot produce the content (or, for a committed value, the
 * value behind the commitment) cannot reveal the entry.
 *
 * @param {{
 *   pkg: any,
 *   collection: string,
 *   entryId: string,
 *   content?: unknown,
 *   contentHash?: string | null,
 *   salt?: string | null,
 *   commitment?: any,
 *   revealedBy: string,
 *   nowIso: string,
 * }} input
 * @returns {any} the reveal artefact
 */
export function buildReveal(input) {
  const { pkg, collection, entryId } = input;
  const manifestPayload = pkg?.manifest?.payload;
  if (!manifestPayload || !Array.isArray(manifestPayload.entries)) throw new Error("buildReveal: the package has no manifest entries");
  const entry = manifestPayload.entries.find((/** @type {any} */ e) => e.collection === collection && e.id === entryId);
  if (!entry) throw new Error(`buildReveal: entry ${collection}:${entryId} is not in the package manifest`);
  const tl = pkg.transparencyLog;
  if (!tl || !tl.sth) throw new Error("buildReveal: the package has no transparency log — there is no checkpoint to anchor a reveal to");
  const content = input.content ?? null;
  const commitment = input.commitment ?? null;
  const salt = input.salt ?? (commitment ? commitment.salt : null);
  if (content === null && !input.contentHash && !commitment) {
    throw new Error("buildReveal: supply the entry's content, its content hash, or its salted commitment — a reveal with none of them proves nothing");
  }
  if (commitment && content === null) {
    throw new Error("buildReveal: revealing a committed (redacted) entry requires the original value — the commitment alone cannot be revealed");
  }
  const manifestHash = sha256HexSync(pkg.manifest);
  const leafHash = createHash("sha256")
    .update(Buffer.concat([Buffer.from([0]), Buffer.from(manifestHash, "utf8")]))
    .digest("hex");
  return {
    type: "selective_reveal",
    schema: REVEAL_SCHEMA,
    packageRef: manifestPayload.manifestId,
    manifestHash,
    manifest: pkg.manifest,
    checkpointRef: tl.sth.rootHash,
    checkpoint: tl.sth,
    entry: {
      collection,
      entryRef: entryId,
      content,
      contentHash: input.contentHash ?? null,
      salt,
      commitment,
    },
    inclusionProof: {
      entrySha256: entry.sha256,
      leafHash,
      leafIndex: tl.leafIndex,
      path: [...tl.inclusionProof],
      rootHash: tl.sth.rootHash,
    },
    revealedBy: input.revealedBy,
    createdAt: input.nowIso,
  };
}
