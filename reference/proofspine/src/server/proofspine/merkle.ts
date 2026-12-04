/**
 * Merkle tree over an evidence package (RFC 6962 / RFC 9162 hashing).
 *
 * Leaves are the package's manifest entries in path order; each leaf is
 * SHA-256(0x00 || canonical({hash, path})), each node SHA-256(0x01 || left || right).
 * The root is signed in the manifest and in the export receipt, so any single
 * record can be shown to belong to the package with a short inclusion proof,
 * without revealing the rest of the package.
 */
import { createHash } from 'node:crypto';
import { canonicalize, type Hash } from './canonical.ts';
import type { ManifestEntry } from './records.ts';

const LEAF = Buffer.of(0x00);
const NODE = Buffer.of(0x01);

function sha256(...parts: Uint8Array[]): Buffer {
  const hash = createHash('sha256');
  for (const part of parts) hash.update(part);
  return hash.digest();
}

export function leafHash(entry: ManifestEntry): Buffer {
  return sha256(LEAF, Buffer.from(canonicalize({ hash: entry.hash, path: entry.path }), 'utf8'));
}

/** The largest power of two smaller than n (n ≥ 2). */
function split(n: number): number {
  let k = 1;
  while (k * 2 < n) k *= 2;
  return k;
}

export function treeHash(leaves: readonly Buffer[]): Buffer {
  if (leaves.length === 0) return sha256();
  if (leaves.length === 1) return leaves[0]!;
  const k = split(leaves.length);
  return sha256(NODE, treeHash(leaves.slice(0, k)), treeHash(leaves.slice(k)));
}

/** RFC 6962 PATH(m, D[n]): the sibling hashes from leaf m up to the root. */
export function auditPath(index: number, leaves: readonly Buffer[]): Buffer[] {
  if (leaves.length <= 1) return [];
  const k = split(leaves.length);
  return index < k
    ? [...auditPath(index, leaves.slice(0, k)), treeHash(leaves.slice(k))]
    : [...auditPath(index - k, leaves.slice(k)), treeHash(leaves.slice(0, k))];
}

/** RFC 9162 §2.1.3.2 inclusion proof verification. */
export function verifyInclusion(leaf: Buffer, index: number, size: number, path: readonly Buffer[], root: Buffer): boolean {
  if (index >= size) return false;
  let fn = index;
  let sn = size - 1;
  let r = leaf;
  for (const p of path) {
    if (sn === 0) return false;
    if (fn % 2 === 1 || fn === sn) {
      r = sha256(NODE, p, r);
      while (fn % 2 === 0 && fn !== 0) {
        fn = Math.floor(fn / 2);
        sn = Math.floor(sn / 2);
      }
    } else {
      r = sha256(NODE, r, p);
    }
    fn = Math.floor(fn / 2);
    sn = Math.floor(sn / 2);
  }
  return sn === 0 && r.equals(root);
}

export function merkleRoot(entries: readonly ManifestEntry[]): Hash {
  return `sha256:${treeHash(entries.map(leafHash)).toString('hex')}`;
}
