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
// implemented. The page says so in the banner, the lede, and every card.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REGISTRY = join(ROOT, "docs", "rfcs", "registry.json");
const OUT = join(ROOT, "site", "rfcs.html");

const esc = (s) =>
  String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

function render(registry) {
  const cards = registry.rfcs
    .map(
      (r) => `        <article class="rfc-card" id="${esc(r.id.toLowerCase())}">
          <div class="rfc-card-head">
            <h3><span class="rfc-num">${esc(r.id)}</span> — <span class="rfc-title">${esc(r.title)}</span></h3>
          </div>
          <ul class="rfc-meta">
            <li><span class="rfc-meta-label">Tier</span> ${esc(r.tierLabel)}</li>
            <li><span class="rfc-meta-label">Maturity</span> ${esc(r.maturityLabel)}</li>
            <li><span class="rfc-meta-label">Status</span> ${esc(r.status)}</li>
          </ul>
          <p class="rfc-summary">${esc(r.description)}</p>${r.substrate ? `
          <div class="rfc-substrate">
            <p class="rfc-substrate-label">What exists in v22 today</p>
            <p>${esc(r.substrate.exists)} ${esc(r.substrate.notImplemented)} (${r.substrate.citations.map(esc).join(", ")})</p>
          </div>` : ""}
        </article>`,
    )
    .join('\n        <hr class="rfc-divider">\n');
  const index = registry.rfcs
    .map(
      (r) => `          <li><a href="#${esc(r.id.toLowerCase())}"><strong>${esc(r.id)}</strong> — ${esc(r.title)}</a></li>`,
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
<meta name="description" content="The RFC series for Aletheia ProofOS Commons: ${registry.rfcs.length} specifications, all at maturity M1 — Specified, not implemented in v22 (RFC-031). Generated from the RFC documents in the repository.">
<link rel="stylesheet" href="styles.css">
</head>
<body>

<div class="status-banner">
  <div class="wrap">
    <p><strong>DEVELOPMENT BUILD — NOT PRODUCTION READY.</strong>
    An early development version: pilot use with made-up example data only.
    <a href="index.html#limits">Read the limits</a> before using this software.</p>
  </div>
</div>

<header class="site-head">
  <div class="wrap">
    <h1>Specifications (RFCs)</h1>
    <p class="version">Aletheia ProofOS Commons v22 &middot; Steward: Santa Barbara Legal Clinic &middot; <a href="index.html">&larr; Back to the landing page</a></p>
    <p class="lede">The RFC series specifies proposed extensions to the Proof Spine. <strong>Every RFC below is a specification at maturity M1 — Specified, not implemented in v22</strong> (the maturity system is itself <a href="https://github.com/Demo-Adamolekun/aletheia-proofos-commons/blob/main/docs/rfcs/031-abstraction-maturity-levels.md">RFC-031</a>). Nothing on this page is running functionality, and a specification's presence here is not a feature claim. These documents are the design backlog for the future system: they are intended to be built, in the order their tiers set out — some next, some first as careful trials, one deliberately outside the core software — and each one becomes part of the system only when it has been built, tested, and evidenced. This page is generated from the <a href="https://github.com/Demo-Adamolekun/aletheia-proofos-commons/tree/main/docs/rfcs">RFC documents in the repository</a>; the same registry is served by the application itself at <code>GET /api/rfcs</code> and shown in the app's Specifications view.</p>
    <p class="lede"><strong>What sits behind these specifications:</strong> the RFCs are the designs Santa Barbara Legal Clinic has chosen to publish. Product development continues privately alongside them &mdash; the commercial product, Aletheia ProofOS AgentCounselor, is built on proprietary ChessmanOS technology that is not open source and is not described here beyond what each published RFC states. New designs are staged privately and published selectively, on the clinic&rsquo;s schedule; invention disclosures for the proprietary work are recorded in a dated internal register.</p>
    <nav class="main-nav" aria-label="Main">
      <a href="index.html">Landing page</a>
      <a href="evidence.html">Verify it yourself</a>
      <a href="explorer.html">Proof Explorer</a>
      <a href="dashboard.html">Evidence dashboard</a>
      <a href="sandbox.html">Accountability Sandbox</a>
      <a href="partners.html">Founding partners</a>
      <a href="pilot.html">Pilot program</a>
      <a href="rfcs.html">Specifications (RFCs)</a>
      <a href="https://github.com/Demo-Adamolekun/aletheia-proofos-commons">GitHub repository</a>
    </nav>
  </div>
</header>

<main class="wrap">

  <section>
    <h2>The registry</h2>
    <p>${esc(registry.governingNote)}</p>
    <nav class="rfc-index" aria-label="RFC index">
      <p class="rfc-index-label">Index — jump to an RFC</p>
      <ul>
${index}
      </ul>
    </nav>
    <div class="rfc-list">
${cards}
    </div>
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
