/**
 * Signing keys the application cannot hold.
 *
 * The application gets a KeyService: it can ask for a signature, and it can
 * publish public keys, but it can never read a private key. In production
 * this interface is meant to be backed by a separate key service in front of
 * a hardware security module or KMS (for example over PKCS#11), which is not
 * part of this codebase. This file provides only the in-process development
 * implementation, and that refuses to start in production.
 *
 * Two purposes are kept apart: `records` keys sign Proof Spine records,
 * `revocations` keys sign revocation lists. Revoking a records key
 * invalidates everything it signed.
 */
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign as ed25519Sign, type KeyObject } from 'node:crypto';
import { sha256Hex } from './canonical.ts';

export type KeyPurpose = 'records' | 'revocations';
export const KEY_PURPOSES: readonly KeyPurpose[] = ['records', 'revocations'];

export interface Signature {
  readonly alg: 'Ed25519';
  readonly keyId: string;
  /** 64-byte Ed25519 signature, lowercase hex. */
  readonly value: string;
}

export interface TrustedKey {
  readonly keyId: string;
  /** 32-byte Ed25519 public key, lowercase hex. */
  readonly publicKey: string;
  readonly purposes: readonly KeyPurpose[];
}

/** The public keys a verifier chooses to trust. */
export interface TrustFile {
  readonly format: 'proofspine-trust/1';
  readonly keys: readonly TrustedKey[];
}

export interface KeyService {
  sign(purpose: KeyPurpose, message: Uint8Array): Signature;
  keyIdFor(purpose: KeyPurpose): string;
  trustFile(): TrustFile;
}

export function keyIdOf(publicKeyHex: string): string {
  return `ed25519:${sha256Hex(Buffer.from(publicKeyHex, 'hex')).slice(0, 16)}`;
}

const PKCS8_ED25519_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');

export interface DevKeyServiceOptions {
  /** 32-byte seeds, for reproducible demo keys. Random keys are generated when omitted. */
  readonly seeds?: Partial<Record<KeyPurpose, Uint8Array>>;
  /** Defaults to NODE_ENV. */
  readonly environment?: string;
}

/** In-process keys for development, tests and the demo. Refuses to start in production. */
export function createDevKeyService(options: DevKeyServiceOptions = {}): KeyService {
  const environment = options.environment ?? process.env.NODE_ENV ?? 'development';
  if (environment === 'production') {
    throw new Error(
      'refusing to start: in production the application must not hold signing keys; provide a KeyService backed by an HSM or KMS',
    );
  }
  const held = new Map<KeyPurpose, { keyId: string; publicKey: string; privateKey: KeyObject }>();
  for (const purpose of KEY_PURPOSES) {
    const seed = options.seeds?.[purpose];
    if (seed !== undefined && seed.length !== 32) throw new Error('an Ed25519 seed is 32 bytes');
    const privateKey = seed
      ? createPrivateKey({ key: Buffer.concat([PKCS8_ED25519_PREFIX, seed]), format: 'der', type: 'pkcs8' })
      : generateKeyPairSync('ed25519').privateKey;
    const { x } = createPublicKey(privateKey).export({ format: 'jwk' });
    if (typeof x !== 'string') throw new Error('could not export the Ed25519 public key');
    const publicKey = Buffer.from(x, 'base64url').toString('hex');
    held.set(purpose, { keyId: keyIdOf(publicKey), publicKey, privateKey });
  }
  const key = (purpose: KeyPurpose) => {
    const found = held.get(purpose);
    if (!found) throw new Error(`no key for purpose ${purpose}`);
    return found;
  };
  return Object.freeze({
    sign(purpose: KeyPurpose, message: Uint8Array): Signature {
      const { keyId, privateKey } = key(purpose);
      return { alg: 'Ed25519', keyId, value: ed25519Sign(null, message, privateKey).toString('hex') };
    },
    keyIdFor(purpose: KeyPurpose): string {
      return key(purpose).keyId;
    },
    trustFile(): TrustFile {
      return {
        format: 'proofspine-trust/1',
        keys: KEY_PURPOSES.map((purpose) => ({ keyId: key(purpose).keyId, publicKey: key(purpose).publicKey, purposes: [purpose] })),
      };
    },
  });
}
