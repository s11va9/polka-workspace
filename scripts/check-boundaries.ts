import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import ts from "typescript";
async function walk(dir: string): Promise<string[]> {
  const items = await readdir(dir, { withFileTypes: true });
  return (
    await Promise.all(
      items
        .filter((i) => i.name !== "node_modules" && i.name !== "dist")
        .map((i) =>
          i.isDirectory() ? walk(path.join(dir, i.name)) : Promise.resolve([path.join(dir, i.name)]),
        ),
    )
  ).flat();
}
// Deployable applications talk through packages and APIs, never through each other's files.
const appPackages: Record<string, string> = {
  "@polka/api": "api",
  "@polka/collab": "collab",
  "@polka/web": "web",
  "@polka/worker": "worker",
};
// The TypeScript scanner sees every module reference: import with or without bindings,
// export ... from, import(), require() and import = require(), but not comments or strings.
const specifiers = (source: string) =>
  ts.preProcessFile(source, true, true).importedFiles.map((f) => f.fileName);
export function violations(file: string, source: string): string[] {
  const errors: string[] = [];
  const owner = file.match(/modules\/([^/]+)\//)?.[1];
  const app = file.match(/^apps\/([^/]+)\//)?.[1];
  for (const imp of specifiers(source)) {
    const resolved = imp.startsWith(".") ? path.normalize(path.join(path.dirname(file), imp)) : imp;
    const imported = resolved.match(/modules\/([^/]+)\/(.*)/);
    if (owner && imported && imported[1] !== owner && imported[2] !== "index.js")
      errors.push(`${file}: private cross-module import ${imp}`);
    if (file.includes("/domain/") && /@nestjs|drizzle|react|infrastructure|transport/.test(imp))
      errors.push(`${file}: infrastructure dependency in domain ${imp}`);
    if (file.startsWith("apps/web/") && /apps\/api|@polka\/db/.test(resolved))
      errors.push(`${file}: backend dependency in web`);
    const target =
      resolved.match(/^apps\/([^/]+)\//)?.[1] ?? appPackages[imp.split("/").slice(0, 2).join("/")];
    if (target && target !== app)
      errors.push(`${file}: ${app ? "cross-app" : "package-to-app"} import ${imp}`);
  }
  return errors;
}
// The rules must keep catching known violations; a silent no-op check is worse than none.
const samples: [file: string, source: string, rule: string][] = [
  ["apps/collab/src/main.ts", 'import { a } from "../../api/src/modules/identity/index.js";', "cross-app"],
  ["apps/collab/src/main.ts", 'import "../../api/src/bootstrap.js";', "cross-app"],
  ["apps/collab/src/main.ts", 'export * from "../../api/src/realtime.js";', "cross-app"],
  ["apps/collab/src/main.ts", 'const m = await import("../../api/src/realtime.js");', "cross-app"],
  ["apps/worker/src/main.ts", 'const m = require("../../api/src/realtime.js");', "cross-app"],
  ["apps/worker/src/main.ts", 'import {\n  a,\n} from\n  "@polka/collab";', "cross-app"],
  ["apps/worker/src/main.ts", 'import { a } from "@polka/api";', "cross-app"],
  ["packages/editor/src/x.ts", 'import { a } from "../../../apps/web/src/auth.js";', "package-to-app"],
  ["apps/api/src/modules/tasks/x.ts", 'import { a } from "../identity/domain/x.js";', "private cross-module"],
  ["apps/web/src/x.ts", 'import { pool } from "@polka/db";', "backend dependency in web"],
];
for (const [file, source, rule] of samples)
  if (!violations(file, source).some((v) => v.includes(rule)))
    throw new Error(`Boundary self-test failed: ${rule} not detected in ${file}`);
for (const allowed of [
  'import { a } from "./modules/tasks/index.js";',
  '// import "../../collab/src/main.js";\nconst s = "import \'../../collab/src/main.js\'";',
])
  if (violations("apps/api/src/x.ts", allowed).length)
    throw new Error(`Boundary self-test failed: an allowed source was rejected: ${allowed}`);

const files = [...(await walk("apps")), ...(await walk("packages"))].filter((f) => /\.(ts|tsx)$/.test(f));
const errors = (await Promise.all(files.map(async (f) => violations(f, await readFile(f, "utf8"))))).flat();
if (errors.length) throw new Error(errors.join("\n"));
console.log(
  `PASS: module and application boundaries (${files.length} source files, ${samples.length} self-tests)`,
);
