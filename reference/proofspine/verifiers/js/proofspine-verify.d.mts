/** Types for proofspine-verify.mjs, for TypeScript callers. The verifier itself needs only Node.js. */

export declare const VERIFIER: string;

/** A problem with how the verifier was called (arguments, trust file): exit status 2. */
export declare class UsageError extends Error {}

export interface TrustedKey {
  readonly publicKey: string;
  readonly purposes: ReadonlySet<'records' | 'revocations'>;
}

/** The keys you choose to trust, by key id. */
export type Trust = ReadonlyMap<string, TrustedKey>;

export interface Check {
  readonly id: string;
  readonly status: 'pass' | 'gap' | 'fail';
  readonly detail: string;
}

export interface Report {
  readonly verifier: string;
  readonly kind: 'package' | 'inclusion';
  /** `gaps`: nothing failed, but something could not be checked. */
  readonly status: 'pass' | 'gaps' | 'fail';
  readonly failClosed: boolean;
  readonly subject: {
    readonly packageId: string;
    readonly matterId: string | null;
    readonly actionId: string | null;
    readonly manifestHash: string | null;
  } | null;
  readonly checks: readonly Check[];
}

export interface VerifyOptions {
  /** The current signed revocation list, as bytes. Without it, revocations after export are a gap. */
  readonly revocations?: Uint8Array | null;
  /** Treat every gap as a failure. */
  readonly failClosed?: boolean;
}

export interface GateResult {
  readonly decision: 'PERMIT' | 'DENY';
  readonly checks: readonly { readonly id: string; readonly pass: boolean; readonly reason: string }[];
}

export declare function loadTrust(bytes: Uint8Array): Trust;
export declare function evaluateGate(input: unknown): GateResult;
export declare function verifyPackage(bytes: Uint8Array, trust: Trust, options?: VerifyOptions): Report;
export declare function verifyInclusionProof(bytes: Uint8Array, trust: Trust, options?: VerifyOptions): Report;
/** Verify an evidence package or an inclusion proof, whichever the file is. */
export declare function verifyFile(bytes: Uint8Array, trust: Trust, options?: VerifyOptions): Report;
export declare function formatReport(file: string, report: Report): string;
