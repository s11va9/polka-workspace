import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
const paths = ["packages/contracts/openapi.json", "packages/api-client/src/openapi.gen.ts"];
const before = await Promise.all(paths.map((p) => readFile(p, "utf8")));
const result = spawnSync("pnpm", ["contracts:generate"], { stdio: "inherit" });
if (result.status !== 0) process.exit(result.status ?? 1);
const after = await Promise.all(paths.map((p) => readFile(p, "utf8")));
if (before.some((s, i) => s !== after[i])) throw new Error("Generated contracts are stale");
console.log("PASS: generated OpenAPI and SDK definitions are current");
