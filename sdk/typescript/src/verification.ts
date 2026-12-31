// Aletheia Runtime SDK — verification module.
//
// Verification is the capability external parties most need without
// trusting the platform (API-SDK-SPEC §4: the Python client's first
// module wraps the same capability). This module exports a matter's
// verification package through the API and hands it to a verifier
// function the CALLER supplies — in practice the platform's
// standalone verifier. The SDK does not re-implement verification
// rules: duplicating them here would create a second, drifting
// definition of "verified". It transports the package and surfaces
// the verifier's verdict unchanged.

import type { RuntimeClient } from "./client.js";

export interface VerificationPackage {
  format: string;
  payload: unknown;
}

export type VerifierFn = (pkg: VerificationPackage) => Promise<{
  ok: boolean;
  claims: { name: string; outcome: string }[];
}>;

export async function exportAndVerify(
  client: RuntimeClient,
  matterId: string,
  verify: VerifierFn,
): Promise<{ ok: boolean; claims: { name: string; outcome: string }[] }> {
  const pkg = await client.exportVerificationPackage<VerificationPackage>(matterId);
  return verify(pkg);
}
