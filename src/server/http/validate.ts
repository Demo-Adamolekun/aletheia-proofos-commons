// Strict request-body validation. Every route declares exactly which fields it accepts. Unknown
// fields are rejected — and fields that look like authorization assertions get their own error
// code so that attempts to smuggle "humanApprovalValid: true" (the v16 defect) are visible.

import { AppError } from "../util.js";

export type Schema<T> = (value: unknown, path: string) => T;

/** Field names that assert authorization state. They are never accepted from a client. */
export const AUTHORIZATION_ASSERTION_FIELDS = new Set([
  "humanApprovalValid",
  "redactionCleared",
  "activeConsent",
  "authorizedRecipient",
  "authorizedPurpose",
  "criticalContradictionsResolved",
  "approved",
  "authorized",
  "authorization",
  "permit",
  "permitted",
  "releaseAllowed",
  "externalReleaseAllowed",
  "proofAuthorityGranted",
  "capability",
  "evaluation",
  "evaluationId",
  "approvals",
  "consents",
  "policy",
  "policyVersion",
  "gate",
  "decision",
  "status",
  "reviewerId",
  "reviewer",
  "actor",
  "verified",
  "roles",
  "executionId",
]);

export class ValidationError extends AppError {
  constructor(code: string, message: string, details: unknown) {
    super(400, code, message, details);
    this.name = "ValidationError";
  }
}

function fail(path: string, message: string): never {
  throw new ValidationError("VALIDATION_FAILED", `${path}: ${message}`, { path, message });
}

export const v = {
  string(opts: { min?: number; max: number; trim?: boolean; pattern?: RegExp }): Schema<string> {
    return (value, path) => {
      if (typeof value !== "string") fail(path, "must be a string");
      const s = opts.trim === false ? value : value.trim();
      if (s.length < (opts.min ?? 0)) fail(path, `must be at least ${opts.min ?? 0} characters`);
      if (value.length > opts.max) fail(path, `must be at most ${opts.max} characters`);
      if (opts.pattern && !opts.pattern.test(s)) fail(path, "has an invalid format");
      return opts.trim === false ? value : s;
    };
  },
  int(opts: { min: number; max: number }): Schema<number> {
    return (value, path) => {
      if (typeof value !== "number" || !Number.isSafeInteger(value) || value < opts.min || value > opts.max) {
        fail(path, `must be an integer from ${opts.min} to ${opts.max}`);
      }
      return value;
    };
  },
  bool(): Schema<boolean> {
    return (value, path) => {
      if (typeof value !== "boolean") fail(path, "must be true or false");
      return value;
    };
  },
  oneOf<T extends string>(values: readonly T[]): Schema<T> {
    return (value, path) => {
      if (typeof value !== "string" || !(values as readonly string[]).includes(value)) fail(path, `must be one of: ${values.join(", ")}`);
      return value as T;
    };
  },
  array<T>(item: Schema<T>, opts: { min?: number; max: number }): Schema<T[]> {
    return (value, path) => {
      if (!Array.isArray(value)) fail(path, "must be an array");
      if (value.length < (opts.min ?? 0) || value.length > opts.max) fail(path, `must have ${opts.min ?? 0} to ${opts.max} items`);
      return value.map((x, i) => item(x, `${path}[${i}]`));
    };
  },
  nullable<T>(inner: Schema<T>): Schema<T | null> {
    return (value, path) => (value === null ? null : inner(value, path));
  },
  isoDate(): Schema<string> {
    return (value, path) => {
      if (typeof value !== "string" || value.length > 40 || Number.isNaN(Date.parse(value))) fail(path, "must be an ISO-8601 date");
      return new Date(value).toISOString();
    };
  },
  object<S extends Record<string, Schema<unknown>>>(
    shape: S,
    optional: readonly (keyof S)[] = [],
  ): Schema<{ [K in keyof S]: ReturnType<S[K]> }> {
    return (value, path) => {
      if (typeof value !== "object" || value === null || Array.isArray(value)) fail(path, "must be an object");
      const record = value as Record<string, unknown>;
      const assertions: string[] = [];
      const unknown: string[] = [];
      for (const key of Object.keys(record)) {
        if (key === "__proto__" || key === "constructor" || key === "prototype") fail(`${path}.${key}`, "is not allowed");
        if (!(key in shape)) (AUTHORIZATION_ASSERTION_FIELDS.has(key) ? assertions : unknown).push(key);
      }
      if (assertions.length > 0) {
        throw new ValidationError(
          "AUTHORIZATION_ASSERTION_REJECTED",
          "Authorization state cannot be supplied by a client. The server derives it from its own records.",
          { fields: assertions.sort() },
        );
      }
      if (unknown.length > 0) throw new ValidationError("UNKNOWN_FIELDS", `Unrecognized field(s): ${unknown.sort().join(", ")}`, { fields: unknown.sort() });
      const out: Record<string, unknown> = {};
      for (const [key, schema] of Object.entries(shape)) {
        if (!(key in record) || record[key] === undefined) {
          if (optional.includes(key as keyof S)) continue;
          fail(`${path}.${key}`, "is required");
        }
        out[key] = schema(record[key], `${path}.${key}`);
      }
      return out as { [K in keyof S]: ReturnType<S[K]> };
    };
  },
};

/** An empty body: `{}` or no body at all. Anything else is rejected (including assertions). */
export const emptyBody: Schema<Record<string, never>> = (value, path) => {
  if (value === undefined) return {};
  return v.object({})(value, path) as Record<string, never>;
};

export function parse<T>(schema: Schema<T>, value: unknown): T {
  return schema(value, "body");
}
