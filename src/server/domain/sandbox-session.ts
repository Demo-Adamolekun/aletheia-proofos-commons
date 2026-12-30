// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// Sandbox session isolation and reset (SB-1; SANDBOX-SPEC §5, the
// hard isolation rule). Each sandbox session is its own tenant scope
// under a reserved tenant class; the platform's tenant isolation is
// the boundary, and this module is the only way to obtain one:
//
//   * Sandbox tenants are created ONLY under the `sandbox` tenant
//     class, and only by createSandboxSession().
//   * loadPackIntoSession() refuses any target whose tenant class is
//     not `sandbox`, and any session id not created by
//     createSandboxSession() — the seed-financial-demo production
//     guard generalized, as the spec directs. There is no code path
//     from a sandbox session to a non-sandbox tenant.
//   * Sessions cannot see each other: a read addressed to another
//     session's id is refused.
//   * resetSandboxSession() discards the session's tenant data
//     entirely — session-created records are dropped, never archived
//     into any shared store — and re-initializes from (pack version,
//     seed) byte-identically.
//
// The session registry is the session authority for the hosting
// process; the store is injectable so the machinery is testable
// without a database. Materialization into the session is the one
// code path shared by the CLI and any future route surface.

import { ALDER_CREEK_PACK } from "./sandbox-alder-creek.js";
import { generatePack, type SandboxPack, type SandboxPackDefinition } from "./sandbox-pack.js";
import { UNIVERSITY_PACK } from "./sandbox-university.js";

export const SANDBOX_TENANT_CLASS = "sandbox";

/** A refused sandbox operation. Refusals are the enforcement surface
 * of the isolation rule, so they are a distinct error type callers
 * (and tests) can assert on. */
export class SandboxRefusalError extends Error {
  readonly code = "SANDBOX_REFUSAL";
  constructor(message: string) {
    super(message);
    this.name = "SandboxRefusalError";
  }
}

/** A target a caller asks to load into or reset. Both fields are
 * checked against the session's issued scope; a caller cannot widen
 * its own target. */
export interface SandboxTenantTarget {
  sessionId: string;
  tenantId: string;
  tenantClass: string;
}

export interface SandboxSession {
  sessionId: string;
  packId: string;
  packVersion: string;
  seed: number;
  tenantId: string;
  tenantClass: typeof SANDBOX_TENANT_CLASS;
  /** Role assumption v1 (SPEC-SB1 §Session): a session property
   * selecting among the roles the pack's authority data names. It
   * grants nothing outside the session. (FI-6 bundle alignment is a
   * recorded follow-up.) */
  assumedRole: string | null;
  /** The loaded pack, or null until loadPackIntoSession runs. */
  pack: SandboxPack | null;
  /** Records created inside the session. Discarded entirely on
   * reset; never archived into any shared store. */
  sessionRecords: Record<string, unknown>[];
}

interface StoredSession extends SandboxSession {
  definition: SandboxPackDefinition;
}

export interface SandboxSessionStore {
  nextSessionNumber(): number;
  put(session: StoredSession): void;
  get(sessionId: string): StoredSession | undefined;
}

export class InMemorySandboxSessionStore implements SandboxSessionStore {
  private readonly sessions = new Map<string, StoredSession>();
  private counter = 0;
  nextSessionNumber(): number {
    this.counter += 1;
    return this.counter;
  }
  put(session: StoredSession): void {
    this.sessions.set(session.sessionId, session);
  }
  get(sessionId: string): StoredSession | undefined {
    return this.sessions.get(sessionId);
  }
}

/** The hosting process's session registry. */
export const sandboxSessionStore: SandboxSessionStore = new InMemorySandboxSessionStore();

const PACK_DEFINITIONS: ReadonlyMap<string, SandboxPackDefinition> = new Map([
  [ALDER_CREEK_PACK.packId, ALDER_CREEK_PACK],
  [UNIVERSITY_PACK.packId, UNIVERSITY_PACK],
]);

export function resolveSandboxPackDefinition(packId: string): SandboxPackDefinition {
  const definition = PACK_DEFINITIONS.get(packId);
  if (!definition) throw new SandboxRefusalError(`unknown sandbox pack "${packId}"`);
  return definition;
}

export function sandboxPackIds(): string[] {
  return [...PACK_DEFINITIONS.keys()];
}

/** Create a sandbox session: an isolated tenant scope under the
 * reserved sandbox tenant class. This is the ONLY way a sandbox
 * tenant comes into existence. The pack is not loaded yet — loading
 * goes through the guarded load path. */
export function createSandboxSession(store: SandboxSessionStore, packId: string, seed: number): SandboxSession {
  const definition = resolveSandboxPackDefinition(packId);
  if (!Number.isSafeInteger(seed) || seed < 0) {
    throw new SandboxRefusalError(`sandbox session seed must be a non-negative integer, got ${seed}`);
  }
  const sessionId = `sandbox-session:${packId}:${store.nextSessionNumber()}`;
  const session: StoredSession = {
    sessionId,
    packId,
    packVersion: definition.version,
    seed,
    tenantId: `sandbox-tenant:${sessionId}`,
    tenantClass: SANDBOX_TENANT_CLASS,
    assumedRole: null,
    pack: null,
    sessionRecords: [],
    definition,
  };
  store.put(session);
  return session;
}

function requireSession(store: SandboxSessionStore, sessionId: string): StoredSession {
  const session = store.get(sessionId);
  if (!session) {
    throw new SandboxRefusalError(`session "${sessionId}" was not created by createSandboxSession; refusing`);
  }
  return session;
}

/** The isolation guard shared by load and reset: the target must be
 * a session this registry created, under the reserved sandbox tenant
 * class, at exactly the tenant scope the session was issued. */
function requireSandboxTarget(store: SandboxSessionStore, target: SandboxTenantTarget): StoredSession {
  if (target.tenantClass !== SANDBOX_TENANT_CLASS) {
    throw new SandboxRefusalError(
      `refusing to touch tenant class "${target.tenantClass}": sandbox operations are confined to the reserved "${SANDBOX_TENANT_CLASS}" tenant class`,
    );
  }
  const session = requireSession(store, target.sessionId);
  if (target.tenantId !== session.tenantId) {
    throw new SandboxRefusalError(`target tenant "${target.tenantId}" is not the tenant scope issued to session "${target.sessionId}"; refusing`);
  }
  return session;
}

/** Load the session's pack into its tenant scope — the one
 * materialization code path (the Section 10 discipline). Refuses
 * any non-sandbox target and any session not created by
 * createSandboxSession(). */
export function loadPackIntoSession(store: SandboxSessionStore, target: SandboxTenantTarget): SandboxSession {
  const session = requireSandboxTarget(store, target);
  session.pack = generatePack(session.definition, session.seed);
  return session;
}

/** Read a session's state. A session may read only its own scope:
 * a read addressed to another session's id is refused. */
export function readSessionState(store: SandboxSessionStore, requestingSessionId: string, targetSessionId: string): SandboxSession {
  if (requestingSessionId !== targetSessionId) {
    throw new SandboxRefusalError(`session "${requestingSessionId}" cannot see session "${targetSessionId}"; sessions are isolated`);
  }
  return requireSession(store, targetSessionId);
}

/** Append a record created inside the session. It lives only in the
 * session's scope and is discarded by reset. */
export function addSessionRecord(store: SandboxSessionStore, sessionId: string, record: Record<string, unknown>): SandboxSession {
  const session = requireSession(store, sessionId);
  session.sessionRecords.push(record);
  return session;
}

/** Reset a session to the pack's initialized state: the session's
 * tenant data is discarded entirely (no archival into any shared
 * store) and the pack is re-initialized from (pack version, seed)
 * byte-identically. Refuses the same targets load refuses. */
export function resetSandboxSession(store: SandboxSessionStore, target: SandboxTenantTarget): SandboxSession {
  const session = requireSandboxTarget(store, target);
  const initialHash = session.pack?.manifest.packHash ?? null;
  session.sessionRecords = [];
  session.assumedRole = null;
  session.pack = generatePack(session.definition, session.seed);
  if (initialHash !== null && session.pack.manifest.packHash !== initialHash) {
    throw new Error(`sandbox reset for session "${session.sessionId}" did not reproduce the initial state`);
  }
  return session;
}

/** Assume one of the roles the pack's authority data names. The
 * assumption is a session property only; it grants nothing outside
 * the session. Roles the pack does not name are refused. */
export function assumeSandboxRole(store: SandboxSessionStore, sessionId: string, role: string): SandboxSession {
  const session = requireSession(store, sessionId);
  const named = new Set([
    ...session.definition.authority.propose,
    ...session.definition.authority.approve,
    ...session.definition.authority.execute,
    ...session.definition.authority.review,
  ]);
  if (!named.has(role)) {
    throw new SandboxRefusalError(`role "${role}" is not named in the authority data of pack "${session.packId}"; refusing`);
  }
  session.assumedRole = role;
  return session;
}
