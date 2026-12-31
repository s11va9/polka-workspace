import { readdir, readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
const inventory = new Map();
async function manifest(dir) {
  try {
    const p = JSON.parse(await readFile(path.join(dir, "package.json"), "utf8"));
    if (!p.name || !p.version || p.name.startsWith("@polka/")) return;
    inventory.set(p.name + "@" + p.version, {
      name: p.name,
      version: p.version,
      license: typeof p.license === "string" ? p.license : (p.license?.type ?? "UNKNOWN"),
      repository: typeof p.repository === "string" ? p.repository : (p.repository?.url ?? null),
    });
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}
for (const item of await readdir("node_modules/.pnpm", { withFileTypes: true })) {
  if (!item.isDirectory() || item.name === "node_modules") continue;
  const dir = path.join("node_modules/.pnpm", item.name, "node_modules");
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name.startsWith("@"))
      for (const scoped of await readdir(path.join(dir, entry.name)))
        await manifest(path.join(dir, entry.name, scoped));
    else if (!entry.name.startsWith(".")) await manifest(path.join(dir, entry.name));
  }
}
const output = [...inventory.values()].sort(
  (a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version),
);
await mkdir("docs/evidence/S00", { recursive: true });
await writeFile(
  "docs/evidence/S00/node-dependencies.json",
  JSON.stringify(
    {
      kind: "installed Node package license inventory; not an OCI/Go SBOM",
      node: process.version,
      packages: output,
    },
    null,
    2,
  ) + "\n",
);
console.log(
  "Inventory:",
  output.length,
  "packages;",
  output.filter((p) => p.license === "UNKNOWN").length,
  "unknown license entries",
);
