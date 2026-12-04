// Small shared utilities: clock, identifiers, errors.

import { randomBytes, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** Source of time. Authorization code never calls `new Date()` directly, so tests can control time. */
export interface Clock {
  now(): Date;
}

export const systemClock: Clock = { now: () => new Date() };

/** A clock whose time only moves when told to. Used by tests; never by the production entry point. */
export class ManualClock implements Clock {
  private ms: number;
  constructor(start: Date | string = "2026-11-20T15:00:00.000Z") {
    this.ms = new Date(start).getTime();
  }
  now(): Date {
    return new Date(this.ms);
  }
  advanceSeconds(seconds: number): void {
    this.ms += seconds * 1000;
  }
  set(value: Date | string): void {
    this.ms = new Date(value).getTime();
  }
}

export function iso(date: Date): string {
  return date.toISOString();
}

/** Opaque identifier with a type prefix, e.g. "act_3f1c9d…". */
export function newId(prefix: string): string {
  return `${prefix}_${randomUUID().replaceAll("-", "")}`;
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/**
 * An error that is safe to show to the client. `code` is stable and machine-readable;
 * `message` is human-readable and must not contain secrets or internal details.
 */
export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;
  constructor(status: number, code: string, message: string, details: unknown = undefined) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const notFound = (what: string) => new AppError(404, "NOT_FOUND", `${what} was not found.`);
export const forbidden = (message = "You do not have permission to perform this action.") => new AppError(403, "FORBIDDEN", message);
export const conflict = (code: string, message: string, details?: unknown) => new AppError(409, code, message, details);
export const badRequest = (code: string, message: string, details?: unknown) => new AppError(400, code, message, details);

/** Raised when a dependency the server cannot safely operate without is unavailable. */
export class ServiceUnavailableError extends AppError {
  constructor(code: string, message: string) {
    super(503, code, message);
    this.name = "ServiceUnavailableError";
  }
}

/**
 * Whether an error means the database is unavailable (connection refused or
 * lost, lock/statement timeout, closed pool). Both the store layer and the
 * Postgres adapter map such errors to DATABASE_UNAVAILABLE, matching the
 * SQLite Database class, which throws DATABASE_UNAVAILABLE when closed or
 * busy (SQLITE_BUSY). A lock timeout is the Postgres equivalent of
 * SQLITE_BUSY: it fails closed, it is not retried like a serialization
 * failure (ADR 010 covers 40001/40P01/23505 only).
 */
export function isDatabaseUnavailableError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /ECONNREFUSED|ENOTFOUND|Connection terminated|Connection ended|timeout|timed out|server closed|not connected/i.test(message);
}

/** The directory containing package.json (works from src/ via tsc output in dist/src/server). */
export function packageRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "package.json")) && existsSync(join(dir, "migrations"))) return dir;
    dir = dirname(dir);
  }
  throw new Error("Cannot locate the package root (package.json + migrations/).");
}
