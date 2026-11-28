// Create node_modules symlinks for pnpm workspace packages (what `pnpm install` would do for workspace:* deps).
import { readFileSync, mkdirSync, symlinkSync, existsSync, readdirSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
const root = resolve(process.argv[2]);
const dirs = [...readdirSync(join(root, "packages")).map(d => join(root, "packages", d)), ...readdirSync(join(root, "apps")).map(d => join(root, "apps", d))];
const nm = join(root, "node_modules");
for (const d of dirs) {
  const pj = join(d, "package.json");
  if (!existsSync(pj)) continue;
  const name = JSON.parse(readFileSync(pj, "utf8")).name;
  const target = join(nm, name);
  mkdirSync(dirname(target), { recursive: true });
  if (!existsSync(target)) symlinkSync(d, target, "dir");
  console.log("linked", name);
}
