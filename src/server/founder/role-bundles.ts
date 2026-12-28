// SPDX-License-Identifier: MPL-2.0
// FI-6 — Institutional role bundles and role-shaped surfaces.
//
// The nine institutional roles are named permission bundles over the
// existing four-role substrate (admin / caseworker / reviewer / auditor
// in src/server/auth/permissions.ts). No new substrate role is created
// except where enforcement semantics genuinely differ; the one such
// case identified in the founder-dependency audit is evaluator
// scoping, implemented here as an assignment check, not a new role.
// Display filtering is never the enforcement: every bundle permission
// is resolved through permissionsFor()/hasPermission() and is meant to
// be checked server-side on every route, exactly as substrate roles
// are checked today.

import {
  permissionsFor,
  type Permission,
  type Role,
} from "../auth/permissions.js";

export type RoleBundleId =
  | "executive-sponsor"
  | "institutional-administrator"
  | "department-manager"
  | "investigator"
  | "mediator"
  | "compliance-officer"
  | "decision-maker"
  | "independent-reviewer"
  | "external-evaluator";

export interface RoleBundle {
  readonly id: RoleBundleId;
  readonly label: string;
  readonly description: string;
  /** Substrate roles whose permissions this bundle draws on. */
  readonly substrateRoles: readonly Role[];
  /** Permissions explicitly withheld from this bundle even though a
   *  substrate role holds them. Withholding is applied after the
   *  substrate union, server-side. */
  readonly withheldPermissions: readonly Permission[];
  /** Home-surface sections for this bundle, in display order. A
   *  section is shown only when the bundle holds its permission. */
  readonly homeSections: readonly { id: string; permission: Permission }[];
  /** True when access is limited to explicitly assigned matters. */
  readonly assignmentScoped: boolean;
}

export const ROLE_BUNDLES: Readonly<Record<RoleBundleId, RoleBundle>> =
  Object.freeze({
    "executive-sponsor": {
      id: "executive-sponsor",
      label: "Executive sponsor",
      description:
        "Accountable sponsor for the institution's use of the platform; reads outcomes and audit records, holds no matter-working permissions.",
      substrateRoles: ["auditor"],
      withheldPermissions: [],
      homeSections: [
        { id: "verified-outcomes", permission: "audit.read" },
        { id: "evidence", permission: "evidence.read" },
      ],
      assignmentScoped: false,
    },
    "institutional-administrator": {
      id: "institutional-administrator",
      label: "Institutional administrator",
      description:
        "Configures the workspace, manages users, policies, grants and keys; the bundle that confirms an onboarding proposal (FI-1).",
      substrateRoles: ["admin"],
      withheldPermissions: [],
      homeSections: [
        { id: "configuration", permission: "policies.manage" },
        { id: "users-and-grants", permission: "users.manage" },
        { id: "audit", permission: "audit.read" },
      ],
      assignmentScoped: false,
    },
    "department-manager": {
      id: "department-manager",
      label: "Department manager",
      description:
        "Runs a department's matters day to day: creates and updates matters, schedules work, reads controls and resolutions.",
      substrateRoles: ["caseworker"],
      withheldPermissions: ["financial.import"],
      homeSections: [
        { id: "matters", permission: "matters.read" },
        { id: "actions", permission: "actions.create" },
        { id: "resolutions", permission: "resolutions.read" },
      ],
      assignmentScoped: false,
    },
    investigator: {
      id: "investigator",
      label: "Investigator",
      description:
        "Gathers and records evidence on assigned matters: creates recommendations and proposals, records consents, raises contradictions.",
      substrateRoles: ["caseworker"],
      withheldPermissions: ["actions.execute", "financial.import"],
      homeSections: [
        { id: "matters", permission: "matters.read" },
        { id: "evidence", permission: "evidence.read" },
        { id: "contradictions", permission: "contradictions.raise" },
      ],
      assignmentScoped: true,
    },
    mediator: {
      id: "mediator",
      label: "Mediator",
      description:
        "Works resolution paths on matters: reads and writes resolutions, records consents, raises contradictions for review.",
      substrateRoles: ["caseworker"],
      withheldPermissions: ["actions.execute", "financial.import"],
      homeSections: [
        { id: "matters", permission: "matters.read" },
        { id: "resolutions", permission: "resolutions.write" },
      ],
      assignmentScoped: true,
    },
    "compliance-officer": {
      id: "compliance-officer",
      label: "Compliance officer",
      description:
        "Oversees controls and the Constitution Engine: reads and manages controls, evaluates constitutions, reads refusals.",
      substrateRoles: ["admin"],
      withheldPermissions: [
        "users.manage",
        "keys.manage",
        "grants.manage",
        "admin.execute",
      ],
      homeSections: [
        { id: "controls", permission: "controls.read" },
        { id: "constitution", permission: "constitution.read" },
        { id: "refusals", permission: "refusals.read" },
      ],
      assignmentScoped: false,
    },
    "decision-maker": {
      id: "decision-maker",
      label: "Decision maker",
      description:
        "Decides proposals and approves actions within their authority; the human authority in the authorization chain.",
      substrateRoles: ["reviewer"],
      withheldPermissions: ["redaction.review"],
      homeSections: [
        { id: "pending-decisions", permission: "proposals.decide" },
        { id: "approvals", permission: "actions.approve" },
        { id: "matters", permission: "matters.read" },
      ],
      assignmentScoped: false,
    },
    "independent-reviewer": {
      id: "independent-reviewer",
      label: "Independent reviewer",
      description:
        "Reviews decisions they took no part in. Participation exclusion is enforced by canReviewMatter(), not by display filtering.",
      substrateRoles: ["reviewer"],
      withheldPermissions: [],
      homeSections: [
        { id: "reviews", permission: "proposals.decide" },
        { id: "evidence", permission: "evidence.read" },
        { id: "replay", permission: "replay.run" },
      ],
      assignmentScoped: false,
    },
    "external-evaluator": {
      id: "external-evaluator",
      label: "External evaluator",
      description:
        "Read-and-verify access scoped to explicitly assigned matters, with evidence export for the assigned scope only.",
      substrateRoles: ["auditor"],
      withheldPermissions: ["keys.read", "jobs.read"],
      homeSections: [
        { id: "assigned-matters", permission: "matters.read" },
        { id: "evidence", permission: "evidence.export" },
        { id: "replay", permission: "replay.run" },
      ],
      assignmentScoped: true,
    },
  });

export const ROLE_BUNDLE_LIST: readonly RoleBundle[] = Object.freeze(
  Object.values(ROLE_BUNDLES),
);

export function isRoleBundleId(value: unknown): value is RoleBundleId {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(ROLE_BUNDLES, value)
  );
}

/** Effective permissions for a bundle: substrate union minus the
 *  bundle's explicit withholdings. Pure and deterministic. */
export function bundlePermissions(bundleId: RoleBundleId): Set<Permission> {
  const bundle = ROLE_BUNDLES[bundleId];
  const out = permissionsFor(bundle.substrateRoles);
  for (const p of bundle.withheldPermissions) out.delete(p);
  return out;
}

export function bundleHasPermission(
  bundleId: RoleBundleId,
  permission: Permission,
): boolean {
  return bundlePermissions(bundleId).has(permission);
}

/** Fail-closed server-side gate for a route: an unknown bundle, or a
 *  bundle without the permission, is refused. */
export function requireBundlePermission(
  bundleId: unknown,
  permission: Permission,
): boolean {
  return isRoleBundleId(bundleId) && bundleHasPermission(bundleId, permission);
}

/** Assignment scoping: a scoped bundle may touch a matter only when the
 *  matter reference is in its explicit assignment list. Unscoped
 *  bundles are not limited by this check. Fail closed on bad input. */
export function bundleMayAccessMatter(
  bundleId: unknown,
  matterReference: unknown,
  assignedMatterReferences: readonly string[],
): boolean {
  if (!isRoleBundleId(bundleId)) return false;
  const bundle = ROLE_BUNDLES[bundleId];
  if (!bundle.assignmentScoped) return true;
  return (
    typeof matterReference === "string" &&
    assignedMatterReferences.includes(matterReference)
  );
}

/** Independent-review exclusion: a reviewer who participated in a
 *  matter (proposed, decided, acted, or supplied evidence, as recorded
 *  by the caller from the matter's own record) may not review it.
 *  Fail closed: unknown bundle or a non-reviewer bundle returns false. */
export function canReviewMatter(
  bundleId: unknown,
  actorId: unknown,
  participantIds: readonly string[],
): boolean {
  if (bundleId !== "independent-reviewer") return false;
  if (typeof actorId !== "string" || actorId === "") return false;
  return !participantIds.includes(actorId);
}

/** Role-shaped home surface: the sections this bundle actually holds
 *  the permissions for, in the bundle's display order. Presentation
 *  only — routes still enforce via requireBundlePermission(). */
export function homeSectionsFor(
  bundleId: RoleBundleId,
): readonly { id: string; permission: Permission }[] {
  const perms = bundlePermissions(bundleId);
  return ROLE_BUNDLES[bundleId].homeSections.filter((s) =>
    perms.has(s.permission),
  );
}
