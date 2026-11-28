// SBOM / dependency inventory for Aletheia ProofOS v20.
//
// Produces evidence/v20/sbom.json: a manual dependencies inventory derived
// from package-lock.json (every installed package: name, version, resolved
// URL, integrity hash, direct-vs-transitive, dev-vs-prod). The project has no
// runtime npm dependencies (React is bundled into dist/web at build time),
// so the inventory is small; prefer the CycloneDX tool when it is available
// (see evidence/v19/build-sbom.log) and keep this inventory as the fallback
// that always works offline from the committed lockfile.
//
// Usage: node scripts/sbom.mjs [output-path]
//   (also: npm run sbom)

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outPath = process.argv[2] ?? join(root, "evidence", "v20", "sbom.json");

const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));
const direct = new Set([...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})]);
const devDirect = new Set(Object.keys(pkg.devDependencies ?? {}));

const components = [];
for (const [key, entry] of Object.entries(lock.packages ?? {})) {
  if (!key || key === "") continue; // the root "" entry is the project itself
  const name = key.replace(/^node_modules\//, "").replace(/\/node_modules\//g, "/");
  const isDev = Boolean(entry.dev);
  components.push({
    name,
    version: entry.version,
    direct: direct.has(name),
    dev: isDev,
    scope: direct.has(name) ? (devDirect.has(name) ? "dev-direct" : "prod-direct") : isDev ? "dev-transitive" : "prod-transitive",
    resolved: entry.resolved ?? null,
    integrity: entry.integrity ?? null,
    license: entry.license ?? null,
  });
}
components.sort((a, b) => a.name.localeCompare(b.name));

const sbom = {
  tool: "aletheia-proofos scripts/sbom.mjs (manual inventory from package-lock.json)",
  project: { name: pkg.name, version: pkg.version, lockfileVersion: lock.lockfileVersion },
  generatedAt: new Date().toISOString(),
  nodeEngines: pkg.engines,
  runtimeDependencies: Object.keys(pkg.dependencies ?? {}),
  summary: {
    totalPackages: components.length,
    direct: components.filter((c) => c.direct).length,
    transitive: components.filter((c) => !c.direct).length,
    devOnly: components.filter((c) => c.dev).length,
    prod: components.filter((c) => !c.dev).length,
  },
  components,
};

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, `${JSON.stringify(sbom, null, 2)}\n`);
console.log(`[sbom] wrote ${outPath}: ${components.length} packages (${sbom.summary.prod} prod, ${sbom.summary.devOnly} dev-only)`);
