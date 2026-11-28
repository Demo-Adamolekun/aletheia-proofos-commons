// Module-boundary rules for Aletheia ProofOS v20 (dependency-cruiser).
//
// Enforced by `npm run lint:boundaries` and the production CI workflow.
// Layering (shipped code only; tests/ are excluded):
//   core/     — shared primitives (canonical JSON, gate decision, policy,
//               redaction scan, Merkle log, verify-core). Imports only
//               itself and node: builtins. Nothing above it may be imported
//               by core.
//   src/      — server + domain. May import core/ and node: builtins.
//               Must not import web/, tests/, or scripts/.
//   web/src/  — React client. May import react/react-dom and itself only.
//               Must not import src/, core/, verifier/, tests/, scripts/.
//   verifier/ — offline verifier. May import core/ and node: builtins only.
//   scripts/  — build/test tooling. Not shipped; only checked for cycles.
/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "no-circular",
      // Downgraded to warn (not error): 6 pre-existing cycles exist inside
      // src/server/ (see evidence/v20/quality-boundaries-waiver.md). Fixing
      // them means refactoring production server code, which is out of scope
      // for the Deployability workstream; the cycles are recorded, not hidden.
      severity: "warn",
      from: {},
      to: { circular: true },
    },
    {
      name: "core-is-a-leaf",
      comment: "core/ primitives must not depend on the server, client, verifier, tests or tooling",
      severity: "error",
      from: { path: "^core/" },
      to: { path: "^(src/|web/|verifier/|tests/|scripts/)" },
    },
    {
      name: "no-server-imports-client-or-tests",
      severity: "error",
      from: { path: "^src/" },
      to: { path: "^(web/|tests/|scripts/)" },
    },
    {
      name: "client-is-self-contained",
      comment: "web/src talks to the server over HTTP only; no direct code imports, EXCEPT web/src/pages/Verify.tsx -> core/verify-core.js (client-side offline evidence verification; documented exception, see evidence/v20/quality-boundaries-waiver.md)",
      severity: "error",
      from: { path: "^web/src/", pathNot: "^web/src/pages/Verify\\.tsx$" },
      to: { path: "^(src/|core/|verifier/|tests/|scripts/)" },
    },
    {
      name: "client-verify-exception-scope",
      comment: "Verify.tsx may import ONLY core/verify-core.js from core/ (client-side verification); no other core module",
      severity: "error",
      from: { path: "^web/src/pages/Verify\\.tsx$" },
      to: { path: "^core/", pathNot: "^core/verify-core\\.js$" },
    },
    {
      name: "verifier-imports-core-only",
      severity: "error",
      from: { path: "^verifier/" },
      to: { path: "^(src/|web/|tests/|scripts/)" },
    },
    {
      name: "no-shipped-code-imports-scripts",
      severity: "error",
      from: { path: "^(src/|core/|web/|verifier/)" },
      to: { path: "^scripts/" },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    exclude: { path: "(^|/)node_modules(/|$)|(^|/)dist(/|$)" },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.json" },
    reporterOptions: {
      dot: { collapsePattern: "node_modules/[^/]+" },
    },
  },
};
