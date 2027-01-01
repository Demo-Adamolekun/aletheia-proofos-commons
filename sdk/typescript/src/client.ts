// Aletheia Runtime SDK — runtime client over the Institutional
// Intelligence API surface.
//
// SCOPE AND DEPENDENCY (recorded, not hidden): this SDK is the layer
// BEYOND API-1 / API-2 in the API/SDK specification's slice plan.
// API-1 (generated OpenAPI + contract tests + idempotency/pagination/
// error-envelope mechanism) and API-2 (scoped credentials, webhooks,
// developer sandbox, generated clients) are built in a parallel lane.
// This SDK is written against that specification's surface — the
// `/api/v1/` routes, the FI-4 error envelope, the cursor-pagination
// envelope, `Idempotency-Key` semantics — and its transport is
// injected, so it is fully testable against a synthetic transport
// with no server. Where the parallel lane's final generated types
// land, this layer re-binds to them; it does not duplicate the
// generated client, it wraps it with runtime ergonomics:
//
//   * scoped-credential bearer auth (credentials are issued in the
//     console, never via the API — the SDK holds one, it cannot
//     mint one; there is deliberately no credential-admin method);
//   * idempotency keys on every mutating call (generated when the
//     caller does not supply one; a key reused with a different body
//     surfaces the server's structured conflict, never a silent
//     retry);
//   * Retry-After-honouring bounded retries for 429 / transient 5xx
//     on idempotent calls only — a non-idempotent call is never
//     replayed automatically;
//   * cursor pagination as an async iterator over the one envelope;
//   * the authorization BLOCKED outcome as a first-class result
//     type, not an exception (API-SDK-SPEC §5, step 5).
//
// Synthetic data only: the SDK carries no sample payloads and its
// tests run entirely against an in-memory fake transport.

import { decodeErrorEnvelope, AletheiaApiError } from "./errors.js";

export type Transport = (req: {
  method: string;
  path: string;
  headers: Record<string, string>;
  body?: unknown;
}) => Promise<{ status: number; headers?: Record<string, string>; body: unknown }>;

export interface RuntimeClientOptions {
  baseUrl: string;
  /** Scoped API credential issued in the console (API-2). Held, never minted. */
  credential: string;
  transport?: Transport;
  /** Injectable for tests; defaults to crypto.randomUUID. */
  newIdempotencyKey?: () => string;
  /** Injectable for tests; defaults to a real timer. */
  sleep?: (ms: number) => Promise<void>;
  maxRetries?: number;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

/** The blocked outcome: a successful call, a DENY evaluation. */
export interface BlockedOutcome {
  kind: "blocked";
  decision: "DENY";
  checks: { name: string; outcome: string; detail?: string }[];
  missing: string[];
}

export type AuthorizationOutcome =
  | { kind: "authorized"; decision: "ALLOW"; record: unknown }
  | BlockedOutcome;

const fetchTransport: Transport = async (req) => {
  const res = await fetch(req.path, {
    method: req.method,
    headers: req.headers,
    body: req.body === undefined ? undefined : JSON.stringify(req.body),
  });
  const headers: Record<string, string> = {};
  res.headers.forEach((v, k) => (headers[k] = v));
  return { status: res.status, headers, body: await res.json().catch(() => null) };
};

export class RuntimeClient {
  readonly #base: string;
  readonly #credential: string;
  readonly #transport: Transport;
  readonly #newKey: () => string;
  readonly #sleep: (ms: number) => Promise<void>;
  readonly #maxRetries: number;

  constructor(opts: RuntimeClientOptions) {
    this.#base = opts.baseUrl.replace(/\/$/, "");
    this.#credential = opts.credential;
    this.#transport = opts.transport ?? fetchTransport;
    this.#newKey = opts.newIdempotencyKey ?? (() => crypto.randomUUID());
    this.#sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.#maxRetries = opts.maxRetries ?? 2;
  }

  async #call<T>(
    method: string,
    path: string,
    opts: { body?: unknown; idempotencyKey?: string } = {},
  ): Promise<T> {
    const mutating = method !== "GET" && method !== "HEAD";
    const key = mutating ? (opts.idempotencyKey ?? this.#newKey()) : undefined;
    let attempt = 0;
    for (;;) {
      const res = await this.#transport({
        method,
        path: `${this.#base}${path}`,
        headers: {
          authorization: `Bearer ${this.#credential}`,
          "content-type": "application/json",
          ...(key ? { "idempotency-key": key } : {}),
        },
        body: opts.body,
      });
      if (res.status >= 200 && res.status < 300) return res.body as T;
      const retryable = res.status === 429 || (res.status >= 500 && res.status < 600);
      // Retries replay the SAME idempotency key, and only when the
      // call is idempotent by construction (GET) or keyed (mutating
      // with a key — which every mutating call here is).
      if (retryable && attempt < this.#maxRetries) {
        attempt += 1;
        const retryAfter = Number(res.headers?.["retry-after"] ?? NaN);
        await this.#sleep(Number.isFinite(retryAfter) ? retryAfter * 1000 : 250 * attempt);
        continue;
      }
      throw decodeErrorEnvelope(res.status, res.body);
    }
  }

  // --- read resources (API-SDK-SPEC §2 domains, implemented routes only) ---

  getOrganization<T = unknown>(): Promise<T> {
    return this.#call<T>("GET", "/api/v1/organization");
  }

  listMatters<T = unknown>(cursor?: string): Promise<Page<T>> {
    const q = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
    return this.#call<Page<T>>("GET", `/api/v1/matters${q}`);
  }

  /** Iterate every page of a list endpoint over the one cursor envelope. */
  async *iterateMatters<T = unknown>(): AsyncGenerator<T> {
    let cursor: string | undefined;
    for (;;) {
      const page = await this.listMatters<T>(cursor);
      yield* page.items;
      if (!page.nextCursor) return;
      cursor = page.nextCursor;
    }
  }

  getMatter<T = unknown>(matterId: string): Promise<T> {
    return this.#call<T>("GET", `/api/v1/matters/${encodeURIComponent(matterId)}`);
  }

  exportVerificationPackage<T = unknown>(matterId: string): Promise<T> {
    return this.#call<T>(
      "GET",
      `/api/v1/matters/${encodeURIComponent(matterId)}/verification-package`,
    );
  }

  // --- authorization: the centrepiece (API-SDK-SPEC §5) ---

  /**
   * Evaluate an authorization request. A DENY is returned as a
   * `BlockedOutcome` value — it is a successful evaluation with
   * named checks and named missing requirements, not an error.
   * Clearing a block means satisfying those named requirements and
   * evaluating again; there is no SDK path around the gate.
   */
  async evaluateAuthorization(
    matterId: string,
    action: unknown,
    idempotencyKey?: string,
  ): Promise<AuthorizationOutcome> {
    const raw = await this.#call<{
      decision: string;
      checks?: { name: string; outcome: string; detail?: string }[];
      missing?: string[];
      record?: unknown;
    }>("POST", `/api/v1/matters/${encodeURIComponent(matterId)}/authorization:evaluate`, {
      body: action,
      idempotencyKey,
    });
    if (raw.decision === "DENY") {
      return {
        kind: "blocked",
        decision: "DENY",
        checks: raw.checks ?? [],
        missing: raw.missing ?? [],
      };
    }
    if (raw.decision === "ALLOW") {
      return { kind: "authorized", decision: "ALLOW", record: raw.record };
    }
    throw new AletheiaApiError(502, { code: "UNRECOGNISED_DECISION" });
  }
}
