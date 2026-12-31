// Run once after Vite has produced the final immutable assets and SPA entry.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

const dist = fileURLToPath(new URL("./dist/", import.meta.url));
const compressible = new Set([".html", ".js", ".css", ".svg", ".json", ".webmanifest", ".xml", ".txt"]);
for (const entry of readdirSync(dist, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile() || !compressible.has(extname(entry.name))) continue;
  const path = join(entry.parentPath, entry.name);
  const source = readFileSync(path);
  const br = brotliCompressSync(source, { params: { [constants.BROTLI_PARAM_QUALITY]: 7 } });
  const gz = gzipSync(source, { level: 9 });
  if (br.length < source.length) writeFileSync(path + ".br", br);
  if (gz.length < source.length) writeFileSync(path + ".gz", gz);
}
