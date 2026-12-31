// Run from the API container. Compose also waits for database, API and worker health.
import { setTimeout as delay } from "node:timers/promises";

const endpoints = new Map([
  ["web", "http://web:4173/polka-config.json"],
  ["keycloak", "http://keycloak:8080/realms/polka-dev/.well-known/openid-configuration"],
]);
const deadline = Date.now() + 180_000;
while (endpoints.size && Date.now() < deadline) {
  for (const [service, url] of endpoints) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(3000), redirect: "error" });
      if (response.ok && (await response.json())) endpoints.delete(service);
    } catch {
      // The service may have started before its HTTP routes are ready.
    }
  }
  if (endpoints.size) await delay(1500);
}
if (endpoints.size) {
  console.error(`Still waiting for ${[...endpoints.keys()].join(", ")}. Run sh scripts/compose.sh ps.`);
  process.exitCode = 1;
}
