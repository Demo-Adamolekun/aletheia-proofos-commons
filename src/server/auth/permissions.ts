// Role-based permissions for API routes. These control who may *ask* for something.
// Whether a protected action may *run* is decided separately by the release gate, using the
// active policy (which names approver, executor and redaction-reviewer roles).

export type Role = "admin" | "caseworker" | "reviewer" | "auditor";
export const ROLE_LIST: readonly Role[] = ["admin", "caseworker", "reviewer", "auditor"];

export type Permission =
  | "matters.read"
  | "matters.create"
  | "matters.update"
  | "matters.finalize"
  | "recommendations.create"
  | "proposals.read"
  | "proposals.create"
  | "proposals.decide"
  | "actions.create"
  | "actions.update"
  | "actions.approve"
  | "actions.execute"
  | "redaction.review"
  | "consents.record"
  | "consents.revoke"
  | "contradictions.raise"
  | "contradictions.dispose"
  | "evidence.read"
  | "evidence.export"
  | "replay.run"
  | "audit.read"
  | "learning.read"
  | "learning.manage"
  | "grants.read"
  | "grants.manage"
  | "constitution.read"
  | "constitution.manage"
  | "constitution.evaluate"
  | "refusals.read"
  | "controls.read"
  | "controls.manage"
  | "graph.read"
  | "graph.write"
  | "resolutions.read"
  | "resolutions.write"
  | "aoda.read"
  | "aoda.write"
  | "executions.read"
  | "executions.write"
  | "financial.import"
  | "financial.evaluate"
  | "grievance.import"
  | "grievance.evaluate"
  | "grievance.review"
  | "reports.generate"
  | "jobs.read"
  | "jobs.schedule"
  | "users.manage"
  | "policies.manage"
  | "keys.read"
  | "keys.manage"
  | "admin.execute";

// grants.read is held by every role: the Reviewer Access Grants page is
// read-only visibility into who holds access, and the console's feature
// parity rule requires every feature be openable by the demo roles.
// grants.manage (issue / revoke) stays admin-only.
export const ROLE_PERMISSIONS: Readonly<Record<Role, readonly Permission[]>> = Object.freeze({
  admin: ["matters.read", "users.manage", "policies.manage", "audit.read", "learning.read", "learning.manage", "grants.read", "grants.manage", "constitution.read", "constitution.manage", "constitution.evaluate", "refusals.read", "controls.read", "controls.manage", "graph.read", "graph.write", "resolutions.read", "resolutions.write", "aoda.read", "aoda.write", "executions.read", "executions.write", "financial.import", "financial.evaluate", "grievance.import", "grievance.evaluate", "grievance.review", "reports.generate", "evidence.read", "evidence.export", "keys.read", "keys.manage", "jobs.read", "admin.execute", "proposals.read", "proposals.create", "proposals.decide"],
  caseworker: [
    "matters.read",
    "matters.create",
    "matters.update",
    "recommendations.create",
    "proposals.read",
    "proposals.create",
    "actions.create",
    "actions.update",
    "actions.execute",
    "consents.record",
    "consents.revoke",
    "contradictions.raise",
    "controls.read",
    "constitution.evaluate",
    "graph.read",
    "graph.write",
    "resolutions.read",
    "resolutions.write",
    "aoda.read",
    "aoda.write",
    "executions.read",
    "executions.write",
    "financial.import",
    "grievance.import",
    "reports.generate",
    "evidence.read",
    "grants.read",
    "jobs.schedule",
  ],
  reviewer: [
    "matters.read",
    "proposals.read",
    "proposals.decide",
    "actions.approve",
    "contradictions.raise",
    "contradictions.dispose",
    "redaction.review",
    "actions.execute",
    "consents.revoke",
    "controls.read",
    "constitution.evaluate",
    "graph.read",
    "graph.write",
    "resolutions.read",
    "resolutions.write",
    "aoda.read",
    "aoda.write",
    "executions.read",
    "executions.write",
    "evidence.read",
    "evidence.export",
    "grants.read",
    "replay.run",
    "matters.finalize",
    "grievance.review",
    "jobs.schedule",
  ],
  auditor: ["matters.read", "evidence.read", "evidence.export", "audit.read", "learning.read", "grants.read", "constitution.read", "refusals.read", "controls.read", "graph.read", "resolutions.read", "aoda.read", "executions.read", "financial.evaluate", "grievance.evaluate", "replay.run", "jobs.read", "keys.read", "proposals.read"],
});

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLE_LIST as readonly string[]).includes(value);
}

export function permissionsFor(roles: readonly string[]): Set<Permission> {
  const out = new Set<Permission>();
  for (const role of roles) if (isRole(role)) for (const p of ROLE_PERMISSIONS[role]) out.add(p);
  return out;
}

export function hasPermission(roles: readonly string[], permission: Permission): boolean {
  return permissionsFor(roles).has(permission);
}
