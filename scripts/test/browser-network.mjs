import { createServer as createTlsServer } from "node:tls";
import { readFileSync } from "node:fs";
import { createServer, connect } from "node:net";
import { spawn } from "node:child_process";
// Keep the real application's browser origins and JWT issuer intact while
// routing loopback ports to Compose services inside the browser test container.
const targets = [
  [4173, "web", 4173],
  [8180, "keycloak", 8080],
  [3000, "api", 3000],
  [1234, "collab", 1234],
  [8333, "minio", 9000],
];
const servers = [];
for (const [port, host, target] of targets) {
  const handle = (socket) => {
    const remote = connect({ host, port: target });
    socket.pipe(remote);
    remote.pipe(socket);
    socket.on("error", () => remote.destroy());
    remote.on("error", () => socket.destroy());
  };
  const server =
    process.env.POLKA_BROWSER_TLS === "1"
      ? createTlsServer(
          {
            key: readFileSync(process.env.POLKA_BROWSER_TLS_KEY),
            cert: readFileSync(process.env.POLKA_BROWSER_TLS_CERT),
          },
          handle,
        )
      : createServer(handle);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  servers.push(server);
}
const selected = process.argv.slice(2);
const child = spawn("pnpm", selected.length ? ["exec", "playwright", "test", ...selected] : ["test:e2e"], {
  stdio: "inherit",
});
child.on("exit", (code) => {
  for (const server of servers) server.close();
  process.exit(code ?? 1);
});
