// Browser WebAuthn ceremonies (v20): base64url helpers plus the two flows the
// server supports (src/server/auth/webauthn.ts).
//
// Registration: POST /api/auth/webauthn/register/begin (step-up required),
// navigator.credentials.create with attestation "none", then
// POST /api/auth/webauthn/register/finish.
//
// Sign-in: POST /api/auth/webauthn/auth/begin with the account email, then
// navigator.credentials.get. The server's auth/begin returns no
// allowCredentials list, so sign-in uses discoverable credentials only; a
// non-discoverable credential registered on another device cannot sign in
// this way (see docs/KNOWN_LIMITATIONS.md, V20-UI-003). Registration from
// the Security page is unaffected.

import { get, post } from "./api";
import type { User } from "./types";

export function webauthnSupported(): boolean {
  return typeof window !== "undefined" && typeof window.PublicKeyCredential !== "undefined";
}

export function b64urlDecode(input: string): Uint8Array<ArrayBuffer> {
  const b64 = input.replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i) as number;
  return out;
}

export function b64urlEncode(data: Uint8Array | ArrayBuffer): string {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Sign in with a security key (discoverable credential). Returns the session. */
export async function webauthnSignIn(email: string): Promise<{ user: User; csrfToken: string }> {
  const begin = await post<{ challenge: string; rpId: string; timeout: number }>("/api/auth/webauthn/auth/begin", { email });
  const cred = (await navigator.credentials.get({
    publicKey: { challenge: b64urlDecode(begin.challenge), rpId: begin.rpId, timeout: begin.timeout, userVerification: "preferred" },
  })) as PublicKeyCredential | null;
  if (!cred) throw new Error("Security-key sign-in was cancelled.");
  const resp = cred.response as AuthenticatorAssertionResponse;
  return post<{ user: User; csrfToken: string }>("/api/auth/webauthn/auth/finish", {
    credentialId: b64urlEncode(cred.rawId),
    authenticatorData: b64urlEncode(resp.authenticatorData),
    clientDataJSON: b64urlEncode(resp.clientDataJSON),
    signature: b64urlEncode(resp.signature),
  });
}

/** Register a security key for the signed-in user. Step-up is required first. */
export async function registerWebAuthn(): Promise<{ credentialId: string }> {
  const begin = await post<{ challenge: string; rpId: string; userId: string; userName: string; timeout: number }>("/api/auth/webauthn/register/begin", {});
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge: b64urlDecode(begin.challenge),
      rp: { id: begin.rpId, name: "AgentCounselor" },
      user: { id: new TextEncoder().encode(begin.userId), name: begin.userName, displayName: begin.userName },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }],
      timeout: begin.timeout,
      attestation: "none",
      authenticatorSelection: { userVerification: "preferred" },
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new Error("Security-key registration was cancelled.");
  const resp = cred.response as AuthenticatorAttestationResponse;
  const transports = typeof resp.getTransports === "function" ? resp.getTransports() : [];
  return post<{ credentialId: string }>("/api/auth/webauthn/register/finish", {
    attestationObject: b64urlEncode(resp.attestationObject),
    clientDataJSON: b64urlEncode(resp.clientDataJSON),
    transports,
  });
}

/** Start OIDC sign-in: fetch the authorization URL and leave for the provider. */
export async function oidcStart(): Promise<void> {
  const res = await get<{ authorizationUrl: string }>("/api/auth/oidc/start");
  window.location.href = res.authorizationUrl;
}
