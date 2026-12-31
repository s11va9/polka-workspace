import { z } from "@polka/contracts";
const url = (protocols: string[]) =>
  z.url().refine((value) => {
    const parsed = new URL(value);
    return protocols.includes(parsed.protocol) && !parsed.username && !parsed.password;
  }, "Invalid public service URL");
export const RuntimeConfigSchema = z.strictObject({
  apiURL: url(["http:", "https:"]),
  uploadURL: url(["http:", "https:"]),
  eventsURL: url(["ws:", "wss:"]),
  collabURL: url(["ws:", "wss:"]),
  oidcAuthority: url(["http:", "https:"]),
  oidcClientId: z.string().min(1).max(128),
});
export type RuntimeConfig = z.infer<typeof RuntimeConfigSchema>;
export function runtimeConfigFromEnvironment(environment: Record<string, string | undefined>): RuntimeConfig {
  const apiURL = environment.POLKA_PUBLIC_API_URL ?? "http://localhost:3000",
    api = new URL(apiURL);
  return RuntimeConfigSchema.parse({
    apiURL,
    uploadURL:
      environment.POLKA_PUBLIC_UPLOAD_URL ??
      (["localhost", "127.0.0.1"].includes(api.hostname) ? "http://localhost:8333" : api.origin),
    eventsURL: environment.POLKA_PUBLIC_EVENTS_URL ?? "ws://localhost:3000/api/v1/events",
    collabURL: environment.POLKA_PUBLIC_COLLAB_URL ?? "ws://localhost:1234",
    oidcAuthority: environment.POLKA_PUBLIC_OIDC_AUTHORITY ?? "http://localhost:8180/realms/polka-dev",
    oidcClientId: environment.POLKA_PUBLIC_OIDC_CLIENT_ID ?? "polka-web",
  });
}
let current: RuntimeConfig | undefined;
export function getRuntimeConfig(): RuntimeConfig {
  if (!current) throw new Error("Runtime configuration has not been loaded");
  return current;
}
export async function loadRuntimeConfig(): Promise<void> {
  const response = await fetch("/polka-config.json", {
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error("Runtime configuration is unavailable");
  current = RuntimeConfigSchema.parse(await response.json());
}
