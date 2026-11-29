// scripts/generate-rfcs-site.mjs
//
// Generates site/rfcs.html from docs/rfcs/registry.json (which is itself
// generated from docs/rfcs/ by scripts/generate-rfc-registry.mjs). The page
// is derived, never hand-written, so it cannot drift from the registry:
// titles, descriptions, tiers, and maturity labels are copied from the
// registry data.
//
//   node scripts/generate-rfcs-site.mjs           regenerate site/rfcs.html
//   node scripts/generate-rfcs-site.mjs --check   exit 1 if the committed
//                                                 page differs (drift gate)
//
// Maturity discipline (RFC-031): every RFC is M1 — Specified, not
// implemented. The page says so in the banner, the lede, and every row.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REGISTRY = join(ROOT, "docs", "rfcs", "registry.json");
const OUT = join(ROOT, "site", "rfcs.html");

const esc = (s) =>
  String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

function render(registry) {
  const rows = registry.rfcs
    .map(
      (r) => `        <tr>
          <th scope="row">${esc(r.id)}</th>
          <td>${esc(r.title)}<div>${esc(r.description)}</div>${r.substrate ? `<div class="fineprint">Partial substrate in v22: ${esc(r.substrate.exists)} ${esc(r.substrate.notImplemented)} (${r.substrate.citations.map(esc).join(", ")})</div>` : ""}</td>
          <td>${esc(r.tierLabel)}</td>
          <td>${esc(r.maturityLabel)}</td>
          <td>${esc(r.status)}</td>
        </tr>`,
    )
    .join("\n");
  const concepts = registry.concepts
    .map(
      (c) => `        <tr>
          <th scope="row">${esc(c.name)}</th>
          <td>${esc(c.maturityLabel)}</td>
          <td>${esc(c.note)}</td>
        </tr>`,
    )
    .join("\n");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Specifications (RFCs) — Aletheia ProofOS Commons v22</title>
<meta name="description" content="The RFC series for Aletheia ProofOS Commons: 31 specifications, all at maturity M1 — Specified, not implemented in v22 (RFC-031). Generated from the RFC documents in the repository.">
<link rel="stylesheet" href="styles.css">
</head>
<body>

<div class="status-banner">
  <div class="wrap">
    <p><strong>DEVELOPMENT BUILD — NOT PRODUCTION READY (NO-GO).</strong>
    Classification C: pilot with synthetic data only.
    <a href="index.html#limits">Read the limits</a> before using this software.</p>
  </div>
</div>

<header class="site-head">
  <div class="wrap">
    <h1>Specifications (RFCs)</h1>
    <p class="version">Aletheia ProofOS Commons v22 &middot; Steward: Santa Barbara Legal Clinic &middot; <a href="index.html">&larr; Back to the landing page</a></p>
    <p class="lede">The RFC series specifies proposed extensions to the Proof Spine. <strong>Every RFC below is a specification at maturity M1 — Specified, not implemented in v22</strong> (the maturity system is itself <a href="https://github.com/Demo-Adamolekun/aletheia-proofos-commons/blob/main/docs/rfcs/031-abstraction-maturity-levels.md">RFC-031</a>). Nothing on this page is running functionality, and a specification's presence here is not a feature claim. This page is generated from the <a href="https://github.com/Demo-Adamolekun/aletheia-proofos-commons/tree/main/docs/rfcs">RFC documents in the repository</a>; the same registry is served by the application itself at <code>GET /api/rfcs</code> and shown in the app's Specifications view.</p>
    <nav class="main-nav" aria-label="Main">
      <a href="index.html">Landing page</a>
      <a href="evidence.html">Verify it yourself</a>
      <a href="explorer.html">Proof Explorer</a>
      <a href="dashboard.html">Evidence dashboard</a>
      <a href="sandbox.html">Accountability Sandbox</a>
      <a href="partners.html">Founding partners</a>
      <a href="rfcs.html">Specifications (RFCs)</a>
      <a href="https://github.com/Demo-Adamolekun/aletheia-proofos-commons">GitHub repository</a>
    </nav>
  </div>
</header>

<main class="wrap">

  <section>
    <h2>The registry</h2>
    <p>${esc(registry.governingNote)}</p>
    <table class="table" >
      <thead>
        <tr><th>RFC</th><th>Title</th><th>Tier</th><th>Maturity</th><th>Status</th></tr>
      </thead>
      <tbody>
${rows}
      </tbody>
    </table>
  </section>

  <section>
    <h2>Named concepts (M0)</h2>
    <p>These concepts are named in RFC-031 but have no complete specification. They are recorded at M0 so the lowest tier is on record; they may not be computed, displayed as values, or exported.</p>
    <table class="table" >
      <thead>
        <tr><th>Concept</th><th>Maturity</th><th>Note</th></tr>
      </thead>
      <tbody>
${concepts}
      </tbody>
    </table>
    <p class="fineprint">Generated by scripts/generate-rfcs-site.mjs from docs/rfcs/registry.json, which is generated from the RFC documents by scripts/generate-rfc-registry.mjs. If this page and the documents ever disagree, the documents govern and the page is stale.</p>
  </section>

</main>

</body>
</html>
`;
}

function main() {
  const registry = JSON.parse(readFileSync(REGISTRY, "utf8"));
  const html = render(registry);
  if (process.argv.includes("--check")) {
    if (!existsSync(OUT) || readFileSync(OUT, "utf8") !== html) {
      console.error("[rfcs-site] DRIFT: site/rfcs.html differs from a fresh generation from docs/rfcs/registry.json");
      process.exit(1);
    }
    console.log("[rfcs-site] OK: site/rfcs.html matches the registry");
    return;
  }
  writeFileSync(OUT, html);
  console.log(`[rfcs-site] wrote site/rfcs.html (${registry.rfcs.length} RFCs, ${registry.concepts.length} M0 concepts)`);
}

main();
