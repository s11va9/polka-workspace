// The unmodified MinIO Client runs separately. Pass secrets by environment
// or stdin only. A CLI diagnostic may contain credentials, so never log it.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const bucket = "polka-files";
const policy = fileURLToPath(new URL("./storage-policy.json", import.meta.url));
const root = { user: process.env.MINIO_ROOT_USER, password: process.env.MINIO_ROOT_PASSWORD };
const accounts = ["API", "WORKER"].map((service) => ({
  user: process.env[`${service}_S3_USER`],
  password: process.env[`${service}_S3_PASSWORD`],
}));

function fail(step) {
  console.error(`Storage setup failed at ${step}`);
  process.exit(1);
}

if (!root.user || !root.password || new Set([root.user, ...accounts.map((a) => a.user)]).size !== 3) {
  fail("distinct account names");
}
for (const { user, password } of accounts) {
  if (!/^[a-zA-Z0-9_-]{12,128}$/.test(user ?? "") || !/^[a-zA-Z0-9_-]{32,128}$/.test(password ?? "")) {
    fail("application credentials");
  }
}

function run(step, args, identity = root, input) {
  const url = new URL("http://minio:9000");
  url.username = identity.user;
  url.password = identity.password;
  const result = spawnSync("/usr/local/bin/mc", ["--json", ...args], {
    timeout: 15_000,
    input,
    env: {
      HOME: "/tmp",
      MC_CONFIG_DIR: "/tmp/mc",
      MC_HOST_store: url.href,
      MC_DISABLE_PAGER: "1",
      MC_DISABLE_UPDATE: "1",
    },
    stdio: ["pipe", "pipe", "pipe"],
    encoding: "utf8",
  });
  if (result.status !== 0 || result.error) fail(step);
  return result.stdout;
}

run("bucket creation", ["mb", "--ignore-existing", `store/${bucket}`]);
run("bucket policy", ["admin", "policy", "create", "store", bucket, policy]);
for (const account of accounts) {
  run("service account", ["admin", "user", "add", "store"], root, `${account.user}\n${account.password}\n`);
  run("policy assignment", ["admin", "policy", "attach", "store", bucket, "--user", account.user]);
  const info = run("policy check", ["admin", "user", "info", "store", account.user]);
  try {
    const { policyName, memberOf } = JSON.parse(info);
    if (policyName !== bucket || memberOf?.length) fail("unexpected policy or group");
  } catch {
    fail("user policy response");
  }
  run("application bucket access", ["stat", `store/${bucket}`], account);
}
console.log("Storage policies and application accounts verified.");
