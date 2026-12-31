// Aletheia Runtime SDK — structured error decoding.
//
// The API error envelope is fixed by the API/SDK specification
// (API-SDK-SPEC §3): a machine `code` plus the FI-4 human-actionable
// fields (what / why / missing / who / next / preserved). The SDK
// decodes that envelope into a typed error; it never invents fields
// the server did not send — absent fields decode as undefined, not
// as plausible text.

export interface ApiErrorEnvelope {
  code: string;
  what?: string;
  why?: string;
  missing?: string[];
  who?: string;
  next?: string;
  preserved?: string;
}

export class AletheiaApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly envelope: ApiErrorEnvelope;

  constructor(status: number, envelope: ApiErrorEnvelope) {
    super(envelope.what ?? `Aletheia API error ${envelope.code} (HTTP ${status})`);
    this.name = "AletheiaApiError";
    this.status = status;
    this.code = envelope.code;
    this.envelope = envelope;
  }
}

export function decodeErrorEnvelope(status: number, body: unknown): AletheiaApiError {
  if (
    typeof body === "object" &&
    body !== null &&
    "code" in body &&
    typeof (body as { code: unknown }).code === "string"
  ) {
    const b = body as Record<string, unknown>;
    const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
    return new AletheiaApiError(status, {
      code: b["code"] as string,
      what: str(b["what"]),
      why: str(b["why"]),
      missing: Array.isArray(b["missing"])
        ? (b["missing"] as unknown[]).filter((x): x is string => typeof x === "string")
        : undefined,
      who: str(b["who"]),
      next: str(b["next"]),
      preserved: str(b["preserved"]),
    });
  }
  return new AletheiaApiError(status, { code: "UNSTRUCTURED_ERROR" });
}
