/**
 * Revocations. Individual Revocation records (an approval withdrawn, consent
 * withdrawn, a redaction review retracted) are supporting records the gate
 * reads. The signed RevocationList aggregates them, plus revoked keys, under a
 * monotonically increasing sequence number; every evidence package is bound to
 * the list current when it was exported, and verifiers accept a newer one.
 */
import type { Hash } from './canonical.ts';
import type { KeyService } from './keys.ts';
import { signRecord, type Revocation, type RevocationList, type SignedRecord } from './records.ts';

export class RevocationRegistry {
  #records: Revocation[] = [];
  #keys: { keyId: string; revokedAt: string; reason: string }[] = [];
  #sequence = 0;

  get records(): readonly Revocation[] {
    return this.#records;
  }

  get sequence(): number {
    return this.#sequence;
  }

  add(revocation: Revocation): void {
    this.#records.push(revocation);
    this.#sequence += 1;
  }

  revokeKey(keyId: string, revokedAt: string, reason: string): void {
    this.#keys.push({ keyId, revokedAt, reason });
    this.#sequence += 1;
  }

  isRevoked(hash: Hash): boolean {
    return this.#records.some((r) => r.targetHash === hash);
  }

  isKeyRevoked(keyId: string): boolean {
    return this.#keys.some((k) => k.keyId === keyId);
  }

  signedList(keys: KeyService, issuedAt: string): SignedRecord<RevocationList> {
    return signRecord(keys, 'revocations', {
      type: 'RevocationList',
      version: 1,
      sequence: this.#sequence,
      issuedAt,
      revokedKeys: [...this.#keys].sort((a, b) => (a.keyId < b.keyId ? -1 : a.keyId > b.keyId ? 1 : 0)),
      revokedRecords: this.#records
        .map((r) => ({ hash: r.targetHash, revokedAt: r.revokedAt, reason: r.reason }))
        .sort((a, b) => (a.hash < b.hash ? -1 : a.hash > b.hash ? 1 : 0)),
    });
  }
}
