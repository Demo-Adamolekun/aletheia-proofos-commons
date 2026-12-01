// Aletheia ProofOS v19 — signed Merkle transparency log (server side).
//
// Append-only log over evidence hashes. Each append produces a signed tree
// head (STH): { schema, treeSize, rootHash, timestamp } signed with Ed25519
// over the v1 signature domain (same envelope scheme as every signed record).
// Leaves are raw bytes supplied by the caller (normally the UTF-8 bytes of a
// manifest envelope hash). Persistence is a single JSON file holding leaf
// hashes (hex) plus the STH history; the file is rewritten atomically on
// append. This is a development-scale store, not a production log server:
// a production deployment would run the log as a separate service with its
// own key and independent witnesses (RFC 9162 §5). The log never sees
// document bodies — only hashes.

import { createHash, createPublicKey, verify as edVerify } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { canonicalize } from "../../../core/canonical.js";
import { consistencyProof, inclusionProof, merkleRoot, toHex, verifyConsistency, verifyInclusion } from "../../../core/merkle-log.js";
import { SIGNATURE_DOMAIN, domainForPurpose } from "../crypto/signing.js";
import type { Signer } from "../crypto/signer.js";

export const STH_SCHEMA = "aletheia.transparency-sth/v1";

export interface SignedTreeHead {
  schema: typeof STH_SCHEMA;
  treeSize: number;
  rootHash: string; // hex
  timestamp: string; // ISO-8601 UTC ms
  signature: { alg: "Ed25519"; keyId: string; signedAt: string; value: string; purpose?: string };
}

export interface TransparencyLogEntry {
  index: number;
  leafHash: string; // hex SHA-256 of the leaf bytes (not the Merkle leaf hash)
  sth: SignedTreeHead;
  inclusionProof: string[]; // hex sibling hashes, leaf-first
}

export function sha256Bytes(data: Uint8Array): Uint8Array {
  return new Uint8Array(createHash("sha256").update(data).digest());
}

export class TransparencyLog {
  private leaves: Uint8Array[] = [];
  private sthHistory: SignedTreeHead[] = [];

  constructor(
    private readonly filePath: string,
    private readonly signer: Signer,
  ) {
    if (existsSync(filePath)) {
      const parsed = JSON.parse(readFileSync(filePath, "utf8")) as { leaves: string[]; sthHistory: SignedTreeHead[] };
      this.leaves = parsed.leaves.map((h) => Buffer.from(h, "hex"));
      this.sthHistory = parsed.sthHistory;
    }
  }

  get treeSize(): number {
    return this.leaves.length;
  }

  rootHash(): string {
    return toHex(merkleRoot(this.leaves, sha256Bytes));
  }

  private persist(): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify({ leaves: this.leaves.map((l) => Buffer.from(l).toString("hex")), sthHistory: this.sthHistory }, null, 2));
    renameSync(tmp, this.filePath);
  }

  private signSth(nowIso: string): SignedTreeHead {
    const payload: { schema: typeof STH_SCHEMA; treeSize: number; rootHash: string; timestamp: string } = { schema: STH_SCHEMA, treeSize: this.leaves.length, rootHash: this.rootHash(), timestamp: nowIso };
    // F5: tree heads are checkpoint-purpose signatures under the checkpoint domain.
    const message = new TextEncoder().encode(domainForPurpose("checkpoint") + canonicalize({ alg: "Ed25519", keyId: this.signer.activeKeyId, payload, purpose: "checkpoint", signedAt: nowIso }));
    const { keyId, signature } = this.signer.sign(message);
    const sth: SignedTreeHead = { ...payload, signature: { alg: "Ed25519", keyId, signedAt: nowIso, value: signature.toString("base64url"), purpose: "checkpoint" } };
    this.sthHistory.push(sth);
    return sth;
  }

  /** Append a leaf; returns its index, the new STH and its inclusion proof. */
  append(leaf: Uint8Array, nowIso: string): TransparencyLogEntry {
    this.leaves.push(new Uint8Array(leaf));
    const sth = this.signSth(nowIso);
    const index = this.leaves.length - 1;
    const proof = inclusionProof(this.leaves, sha256Bytes, index, this.leaves.length).map((h) => toHex(h));
    this.persist();
    return { index, leafHash: createHash("sha256").update(leaf).digest("hex"), sth, inclusionProof: proof };
  }

  latestSth(): SignedTreeHead | null {
    return this.sthHistory[this.sthHistory.length - 1] ?? null;
  }

  inclusionProofFor(index: number): string[] {
    return inclusionProof(this.leaves, sha256Bytes, index, this.leaves.length).map((h) => toHex(h));
  }

  consistencyProofFor(first: number, second: number): { first: number; second: number; nodes: { start: number; size: number; hash: string }[] } {
    return consistencyProof(this.leaves, sha256Bytes, first, second);
  }
}

/** Verify an STH signature against a raw Ed25519 public key (base64url). */
export function verifySignedTreeHead(sth: SignedTreeHead, publicKeyB64u: string): boolean {
  try {
    const payload = { schema: sth.schema, treeSize: sth.treeSize, rootHash: sth.rootHash, timestamp: sth.timestamp };
    const message = sth.signature.purpose === "checkpoint"
      ? new TextEncoder().encode(domainForPurpose("checkpoint") + canonicalize({ alg: "Ed25519", keyId: sth.signature.keyId, payload, purpose: "checkpoint", signedAt: sth.signature.signedAt }))
      : new TextEncoder().encode(SIGNATURE_DOMAIN + canonicalize({ alg: "Ed25519", keyId: sth.signature.keyId, payload, signedAt: sth.signature.signedAt }));
    const key = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: publicKeyB64u }, format: "jwk" });
    return edVerify(null, message, key, Buffer.from(sth.signature.value, "base64url"));
  } catch {
    return false;
  }
}

export { verifyConsistency, verifyInclusion };

export function logFilePath(dataDir: string): string {
  return join(dataDir, "transparency-log.json");
}
