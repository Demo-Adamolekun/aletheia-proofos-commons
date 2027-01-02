// The seven-function console navigation model (CN-UX, 19A —
// docs/consolidation/UX_NAVIGATION.md §1 and §3).
//
// The console's principal navigation is the seven functions a user
// moves through — Discover, Understand, Deliberate, Authorize,
// Execute, Verify, Improve — not the platform's architectural names.
// Existing pages are grouped under the functions; pages are not
// rewritten, renamed, or moved by this model, they are placed.
// Architectural names (Proof Spine, Parliamentary Cognitive
// Architecture, AOCA) appear as section labels inside their
// function, never as top-level navigation.
//
// This module is the single source for the grouping: App.tsx
// renders the top bar from it, and the CN-UX test pins it against
// the page files on disk and the routes App.tsx dispatches, so a
// new page cannot land unplaced and a placed page cannot silently
// lose its route.

export interface NavLink {
  href: string;
  /** i18n key for the link label (web/src/i18n.tsx STRINGS). */
  labelKey: string;
  /** Permission the signed-in user must hold for the link to show;
   *  absent means the link shows for every signed-in user. */
  permission?: string;
  /** Alternative to `permission`: the link shows when the user
   *  holds any one of these permissions. */
  permissionsAny?: string[];
}

export interface NavFunction {
  id: "discover" | "understand" | "deliberate" | "authorize" | "execute" | "verify" | "improve";
  /** i18n key for the function label (nav.fn.*). */
  labelKey: string;
  /** Top-level links rendered in the top bar, in order. */
  links: NavLink[];
  /**
   * Page components (web/src/pages exports) that live under this
   * function, including subroute surfaces that have no top-level
   * link (the Action page is reached through a matter).
   */
  components: string[];
}

export const NAV_FUNCTIONS: NavFunction[] = [
  {
    id: "discover",
    labelKey: "nav.fn.discover",
    links: [{ href: "/guide", labelKey: "nav.guide" }],
    components: ["GuidePage"],
  },
  {
    id: "understand",
    labelKey: "nav.fn.understand",
    links: [
      { href: "/matters", labelKey: "nav.matters" },
      { href: "/portfolio", labelKey: "nav.portfolio", permission: "matters.read" },
      { href: "/graph", labelKey: "nav.graph", permission: "graph.read" },
      { href: "/compliance", labelKey: "nav.compliance", permission: "matters.read" },
    ],
    components: ["MattersPage", "MatterPage", "GraphPage", "PortfolioPage", "ReadinessChecklist", "ComplianceWorkspacePage"],
  },
  {
    id: "deliberate",
    labelKey: "nav.fn.deliberate",
    links: [{ href: "/policy", labelKey: "nav.policy" }],
    components: ["PolicyPage", "PolicyRules"],
  },
  {
    id: "authorize",
    labelKey: "nav.fn.authorize",
    // Authorization happens on a matter's action: the top-level
    // entry is the matters list, where the user picks the matter
    // whose action they will authorize. The Action page itself is
    // a subroute surface and carries no top-level link.
    links: [{ href: "/matters", labelKey: "nav.authorize" }],
    components: ["ActionPage", "GateChecklist"],
  },
  {
    id: "execute",
    labelKey: "nav.fn.execute",
    links: [{ href: "/controls", labelKey: "nav.controls", permission: "controls.read" }],
    components: ["ActionPage", "ControlsPage"],
  },
  {
    id: "verify",
    labelKey: "nav.fn.verify",
    links: [
      { href: "/verify", labelKey: "nav.verify" },
      { href: "/lab", labelKey: "nav.lab" },
      { href: "/specs", labelKey: "nav.specs" },
      { href: "/lineage", labelKey: "nav.lineage" },
      { href: "/audit", labelKey: "nav.audit", permissionsAny: ["audit.read", "jobs.read"] },
    ],
    components: ["VerifyPage", "VerificationLabPage", "SpecsPage", "LineagePage", "AuditPage"],
  },
  {
    id: "improve",
    labelKey: "nav.fn.improve",
    links: [
      { href: "/learning", labelKey: "nav.learning", permission: "learning.read" },
      { href: "/constitution", labelKey: "nav.constitution", permission: "constitution.read" },
      { href: "/security", labelKey: "nav.security" },
      { href: "/grants", labelKey: "nav.grants", permission: "grants.read" },
      { href: "/admin", labelKey: "nav.admin", permissionsAny: ["users.manage", "policies.manage", "keys.read"] },
    ],
    components: ["LearningPage", "ConstitutionPage", "SecurityPage", "MfaEnrolment", "GrantsPage", "AdminPage"],
  },
];

/**
 * Entry and account surfaces: not function surfaces (UX_NAVIGATION
 * §1). They are dispatched by App.tsx outside the function groups —
 * the demo and password-reset pages are public, the guide is both a
 * public entry and the Discover surface. The grievance guide is the
 * guided demo's second scenario, dispatched on its own public route
 * (App.tsx treats it under the same public shell as the guide) and
 * reached from the guide surface rather than the function groups.
 * The verification doorway is likewise a public entry: App.tsx maps
 * the /verify path to it before the session gate, so a recipient can
 * check a sealed copy with no account; the signed-in console's own
 * verification surface is VerifyPage, placed under Verify above.
 * The enrol page is likewise dispatched on its own public route: the
 * single-use enrolment link arrives out of band (ADR 040), so it is
 * reached from the link, not from any surface in the app.
 */
export const ENTRY_COMPONENTS: string[] = ["DemoPage", "RequestPasswordResetPage", "ResetPasswordPage", "GrievanceGuidePage", "DoorwayVerifyPage", "EnrolPage"];

/** Every top-level href the function navigation can render. */
export function navHrefs(): string[] {
  return [...new Set(NAV_FUNCTIONS.flatMap((f) => f.links.map((l) => l.href)))];
}
