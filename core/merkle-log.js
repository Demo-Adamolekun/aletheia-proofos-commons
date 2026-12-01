// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Aletheia ProofOS v19 — RFC 9162-style signed Merkle transparency log (subset).
//
// Design (docs/CRYPTOGRAPHY.md §7, docs/EVIDENCE_FORMAT.md §11):
//   * Leaf hash:  SHA-256(0x00 || leafBytes)          (RFC 9162 §2.1.3.1)
//   * Node hash:  SHA-256(0x01 || left || right)      (RFC 9162 §2.1.3.2)
//   * Tree head:  {treeSize, rootHash} signed with Ed25519 over canonical JSON
//     {"schema":"aletheia.transparency-sth/v1","treeSize":n,"rootHash":hex,"timestamp":iso}
//     using the v1 signature domain prefix "aletheia-proofos/v1/signature\n".
//   * Inclusion proof: RFC 9162 §2.1.1 audit path (list of sibling hashes, leaf-first).
//   * Consistency proof: RFC 9162 §2.1.2 — this implementation returns the standard
//     subproof node list for (first, second) sizes and verifies it with the
//     RFC 9162 consistency algorithm (see verifyConsistency).
//   * Empty tree root is SHA-256 of the empty string (documented convention; RFC 9162
//     leaves the empty root undefined — verifiers must use this value).
//
// This module is dependency-free (WebCrypto-free: it takes a sha256 function so the
// server, the offline JS verifier and tests can all use it). The Python mirror is
// verifier/python/merkle_log.py; both are exercised against each other by the
// conformance corpus and by tests/unit/crypto-v19.test.ts.

/** @param {Uint8Array} data */
export function leafHashBytes(data) {
  return { prefix: 0x00, data };
}

/**
 * Compute the Merkle root of a list of leaf byte-arrays.
 * @param {Uint8Array[]} leaves raw leaf bytes (NOT pre-hashed)
 * @param {(data: Uint8Array) => Uint8Array} sha256 synchronous SHA-256 returning 32 bytes
 * @returns {Uint8Array} 32-byte root
 */
export function merkleRoot(leaves, sha256) {
  if (leaves.length === 0) return sha256(new Uint8Array(0));
  let level = leaves.map((leaf) => {
    const buf = new Uint8Array(leaf.length + 1);
    buf[0] = 0x00;
    buf.set(leaf, 1);
    return sha256(buf);
  });
  while (level.length > 1) {
    /** @type {Uint8Array[]} */
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      if (i + 1 === level.length) {
        next.push(/** @type {Uint8Array} */ (level[i])); // odd leaf is promoted unchanged (RFC 9162 §2.1.3.2)
      } else {
        const buf = new Uint8Array(65);
        buf[0] = 0x01;
        buf.set(/** @type {Uint8Array} */ (level[i]), 1);
        buf.set(/** @type {Uint8Array} */ (level[i + 1]), 33);
        next.push(sha256(buf));
      }
    }
    level = next;
  }
  return /** @type {Uint8Array} */ (level[0]);
}

/**
 * Largest power of 2 strictly less than n (RFC 9162 §2.1.1, k).
 * @param {number} n
 * @returns {number}
 */
function largestPowerOfTwoLessThan(n) {
  let k = 1;
  while (k * 2 < n) k *= 2;
  return k;
}

/**
 * Inclusion (audit) proof for leaf `index` in a tree of `treeSize` leaves.
 * Returns sibling hashes (Uint8Array) leaf-first, as in RFC 9162 §2.1.1.
 * @param {Uint8Array[]} leaves
 * @param {(data: Uint8Array) => Uint8Array} sha256
 * @param {number} index
 * @param {number} treeSize
 * @returns {Uint8Array[]}
 */
export function inclusionProof(leaves, sha256, index, treeSize) {
  if (index < 0 || index >= treeSize || treeSize > leaves.length) throw new Error("inclusion proof: index out of range");
  const leafHashes = leaves.slice(0, treeSize).map((leaf) => {
    const buf = new Uint8Array(leaf.length + 1);
    buf[0] = 0x00;
    buf.set(leaf, 1);
    return sha256(buf);
  });
  /** @type {Uint8Array[]} */
  const path = [];
  /** @type {(hashes: Uint8Array[], idx: number) => void} */
  const audit = (hashes, idx) => {
    const n = hashes.length;
    if (n === 1) return;
    const k = largestPowerOfTwoLessThan(n);
    if (idx < k) {
      audit(hashes.slice(0, k), idx);
      path.push(subtreeHash(hashes.slice(k), sha256));
    } else {
      audit(hashes.slice(k), idx - k);
      path.push(subtreeHash(hashes.slice(0, k), sha256));
    }
  };
  audit(leafHashes, index);
  return path;
}

/**
 * @param {Uint8Array[]} hashes
 * @param {(data: Uint8Array) => Uint8Array} sha256
 * @returns {Uint8Array}
 */
function subtreeHash(hashes, sha256) {
  if (hashes.length === 1) return /** @type {Uint8Array} */ (hashes[0]);
  return merkleRootFromHashes(hashes, sha256);
}

/**
 * @param {Uint8Array[]} hashes
 * @param {(data: Uint8Array) => Uint8Array} sha256
 * @returns {Uint8Array}
 */
function merkleRootFromHashes(hashes, sha256) {
  let level = hashes;
  while (level.length > 1) {
    /** @type {Uint8Array[]} */
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      if (i + 1 === level.length) next.push(/** @type {Uint8Array} */ (level[i]));
      else {
        const buf = new Uint8Array(65);
        buf[0] = 0x01;
        buf.set(/** @type {Uint8Array} */ (level[i]), 1);
        buf.set(/** @type {Uint8Array} */ (level[i + 1]), 33);
        next.push(sha256(buf));
      }
    }
    level = next;
  }
  return /** @type {Uint8Array} */ (level[0]);
}

/**
 * Verify an inclusion proof. `leaf` is the raw leaf bytes.
 * @param {Uint8Array} leaf
 * @param {(data: Uint8Array) => Uint8Array} sha256
 * @param {number} index
 * @param {number} treeSize
 * @param {Uint8Array[]} proof
 * @param {Uint8Array} expectedRoot
 * @returns {boolean}
 */
export function verifyInclusion(leaf, sha256, index, treeSize, proof, expectedRoot) {
  if (index < 0 || index >= treeSize) return false;
  const buf = new Uint8Array(leaf.length + 1);
  buf[0] = 0x00;
  buf.set(leaf, 1);
  let fn = index;
  let sn = treeSize - 1;
  let r = sha256(buf);
  for (const p of proof) {
    if (sn === 0) return false;
    if (fn % 2 === 1 || fn === sn) {
      // p is the left sibling
      const b = new Uint8Array(65);
      b[0] = 0x01;
      b.set(p, 1);
      b.set(r, 33);
      r = sha256(b);
      while (fn % 2 === 0 && fn !== 0) {
        fn = Math.floor(fn / 2);
        sn = Math.floor(sn / 2);
      }
    } else {
      const b = new Uint8Array(65);
      b[0] = 0x01;
      b.set(r, 1);
      b.set(p, 33);
      r = sha256(b);
    }
    fn = Math.floor(fn / 2);
    sn = Math.floor(sn / 2);
  }
  if (sn !== 0) return false;
  return equalBytes(r, expectedRoot);
}

/**
 * Fold a left-to-right list of (hash, size) complete-subtree blocks into a tree
 * root. Blocks are merged while the top two have equal size (binary-addition
 * stack), then the remaining stack — sizes strictly decreasing left to right —
 * is folded right-to-left. Verified against the level-by-level root for every
 * tree size 1..64 and every split (see tests/unit/crypto-v19.test.ts).
 * @param {{hash: Uint8Array, size: number}[]} blocks
 * @param {(data: Uint8Array) => Uint8Array} sha256
 * @returns {Uint8Array}
 */
export function foldBlocks(blocks, sha256) {
  if (blocks.length === 0) return sha256(new Uint8Array(0));
  /** @type {{hash: Uint8Array, size: number}[]} */
  const stack = [];
  for (const b of blocks) {
    stack.push({ hash: b.hash, size: b.size });
    while (
      stack.length >= 2 &&
      /** @type {{hash: Uint8Array, size: number}} */ (stack[stack.length - 1]).size === /** @type {{hash: Uint8Array, size: number}} */ (stack[stack.length - 2]).size
    ) {
      const r = /** @type {{hash: Uint8Array, size: number}} */ (stack.pop());
      const l = /** @type {{hash: Uint8Array, size: number}} */ (stack.pop());
      const buf = new Uint8Array(65);
      buf[0] = 0x01;
      buf.set(l.hash, 1);
      buf.set(r.hash, 33);
      stack.push({ hash: sha256(buf), size: l.size * 2 });
    }
  }
  let acc = /** @type {{hash: Uint8Array, size: number}} */ (stack[stack.length - 1]).hash;
  for (let i = stack.length - 2; i >= 0; i -= 1) {
    const buf = new Uint8Array(65);
    buf[0] = 0x01;
    buf.set(/** @type {{hash: Uint8Array, size: number}} */ (stack[i]).hash, 1);
    buf.set(acc, 33);
    acc = sha256(buf);
  }
  return acc;
}

/**
 * Binary decomposition of [start, end) into aligned power-of-two blocks.
 * @param {number} start
 * @param {number} end
 * @returns {{start: number, size: number}[]}
 */
export function decomposeRange(start, end) {
  /** @type {{start: number, size: number}[]} */
  const blocks = [];
  let s = start;
  while (s < end) {
    let size = 1;
    while (size * 2 <= end - s && s % (size * 2) === 0) size *= 2;
    blocks.push({ start: s, size });
    s += size;
  }
  return blocks;
}

/**
 * Root of the complete subtree covering leaves [start, start+size).
 * @param {Uint8Array[]} leaves
 * @param {(data: Uint8Array) => Uint8Array} sha256
 * @param {number} start
 * @param {number} size
 * @returns {Uint8Array}
 */
export function subtreeRoot(leaves, sha256, start, size) {
  if (size === 1) {
    const leaf = /** @type {Uint8Array} */ (leaves[start]);
    const buf = new Uint8Array(leaf.length + 1);
    buf[0] = 0x00;
    buf.set(leaf, 1);
    return sha256(buf);
  }
  return merkleRoot(leaves.slice(start, start + size), sha256);
}

/**
 * Consistency proof between tree sizes `first` and `second` (first < second).
 *
 * The proof is the node set of RFC 9162 §2.1.2, serialized explicitly as
 * left-to-right (start, size, hash) blocks of the refined decomposition of
 * [0, second) split at `first` — i.e. the decomposition of [0, first) followed
 * by the decomposition of [first, second). A verifier folds the prefix blocks
 * to the first root and all blocks to the second root (foldBlocks). The node
 * set is the same as an RFC 9162 consistency subproof; only the serialization
 * is explicit (start/size carried with each hash) instead of the RFC's
 * implicit interleaved order, so a byte-level RFC 9162 consumer must reorder.
 * Returns { first, second, nodes: [{start, size, hashHex}] }.
 * @param {Uint8Array[]} leaves
 * @param {(data: Uint8Array) => Uint8Array} sha256
 * @param {number} first
 * @param {number} second
 * @returns {{first: number, second: number, nodes: {start: number, size: number, hash: string}[]}}
 */
export function consistencyProof(leaves, sha256, first, second) {
  if (first < 1 || first >= second || second > leaves.length) throw new Error("consistency proof: invalid sizes");
  const blocks = [...decomposeRange(0, first), ...decomposeRange(first, second)];
  const nodes = blocks.map((b) => ({ start: b.start, size: b.size, hash: toHex(subtreeRoot(leaves, sha256, b.start, b.size)) }));
  return { first, second, nodes };
}

/**
 * Verify a consistency proof: the blocks must partition [0, second)
 * contiguously, split at `first`, fold (prefix) to firstRoot and (all) to
 * secondRoot. Returns false on any structural or hash mismatch.
 * @param {{first: number, second: number, nodes: {start: number, size: number, hash: string}[]}} proof
 * @param {Uint8Array} firstRoot
 * @param {Uint8Array} secondRoot
 * @param {(data: Uint8Array) => Uint8Array} sha256
 * @returns {boolean}
 */
export function verifyConsistency(proof, firstRoot, secondRoot, sha256) {
  try {
    const { first, second, nodes } = proof;
    if (!Number.isSafeInteger(first) || !Number.isSafeInteger(second) || first < 1 || first >= second) return false;
    if (!Array.isArray(nodes) || nodes.length === 0) return false;
    let expect = 0;
    let boundary = -1;
    for (let i = 0; i < nodes.length; i += 1) {
      const n = /** @type {{start: number, size: number, hash: string}} */ (nodes[i]);
      if (n.start !== expect || !Number.isSafeInteger(n.size) || n.size < 1 || (n.size & (n.size - 1)) !== 0) return false;
      if (typeof n.hash !== "string" || !/^[0-9a-f]{64}$/.test(n.hash)) return false;
      expect += n.size;
      if (expect === first) boundary = i + 1;
    }
    if (expect !== second || boundary < 1) return false;
    const blocks = nodes.map((n) => ({ hash: fromHex(n.hash), size: n.size }));
    if (!equalBytes(foldBlocks(blocks.slice(0, boundary), sha256), firstRoot)) return false;
    if (!equalBytes(foldBlocks(blocks, sha256), secondRoot)) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * @param {Uint8Array | null | undefined} a
 * @param {Uint8Array | null | undefined} b
 * @returns {boolean}
 */
export function equalBytes(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function toHex(bytes) {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * @param {string} hex
 * @returns {Uint8Array}
 */
export function fromHex(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}
