import { mkdir, writeFile, readFile, lstat } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { parseEnv } from "node:util";
import demo from "./demo.json" with { type: "json" };

async function exists(path) {
  try {
    const info = await lstat(path);
    if (info.isSymbolicLink()) throw new Error("Use regular files for the local demo");
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

await exists(".local");
await exists(".local/keycloak");
if (await exists(".local/server")) throw new Error("Keep the demo separate from the server installation");
const haveEnv = await exists(".env");
const haveRealm = await exists(".local/keycloak/realm.json");
if (!haveEnv && haveRealm) throw new Error("Existing demo realm found. Restore the original .env file");
const current = haveEnv ? parseEnv(await readFile(".env", "utf8")) : undefined;
if (current && (current.IDENTITY_DB_PASSWORD || current.MINIO_ROOT_USER === "polka-admin")) {
  throw new Error("Use an empty directory for the demo");
}
if (current && !current.POLKA_DEMO_PASSWORD) throw new Error("Incomplete demo configuration");
// Older installations already contain Russian sample data. Seed language is
// independent of UI preferences and can only be chosen on first installation.
const language = current ? (current.POLKA_DEMO_LANGUAGE ?? "ru") : (process.env.POLKA_DEMO_LANGUAGE ?? "en");
if (!Object.hasOwn(demo, language)) throw new Error("POLKA_DEMO_LANGUAGE must be en, ru or zh-CN");
if (current && haveRealm) {
  console.log("Existing demo credentials and realm retained");
  process.exit(0);
}
await mkdir(".local", { recursive: true, mode: 0o700 });
await mkdir(".local/keycloak", { recursive: true });
await mkdir(".local/secrets", { recursive: true });
const password = () => randomBytes(24).toString("hex");
const values = current ?? {
  POLKA_DEMO_LANGUAGE: language,
  POSTGRES_PASSWORD: password(),
  MINIO_ROOT_USER: "polka-local-admin",
  MINIO_ROOT_PASSWORD: password(),
  POLKA_DEMO_PASSWORD: password(),
  KC_BOOTSTRAP_ADMIN_USERNAME: "polka-admin",
  KC_BOOTSTRAP_ADMIN_PASSWORD: password(),
};
const template = await readFile("infra/keycloak/realm.template.json", "utf8");
const realm = JSON.parse(
  template.replaceAll('"${POLKA_DEMO_PASSWORD}"', () => JSON.stringify(values.POLKA_DEMO_PASSWORD)),
);
for (const user of realm.users) {
  user.firstName = demo[language].people[user.username];
  user.lastName = demo[language].brand;
}
if (!haveEnv) {
  await writeFile(
    ".env",
    Object.entries(values)
      .map(([k, v]) => k + "=" + v)
      .join("\n") + "\n",
    { flag: "wx", mode: 0o600 },
  );
}
await writeFile(".local/keycloak/realm.json", JSON.stringify(realm, null, 2) + "\n", {
  flag: "wx",
  mode: 0o644,
});
console.log("Demo configuration ready. Credentials are not printed");
