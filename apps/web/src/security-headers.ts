import type { RuntimeConfig } from "./runtime-config.js";
// F-008 (S00 follow-up): Content-Security-Policy of the web server. Scripts come only from this origin;
// the browser talks only to this deployment's API, realtime, document and sign-in origins taken from
// the runtime configuration; nobody may frame ПОЛКА unless POLKA_FRAME_ANCESTORS names agreed origins.
// Inline styles stay allowed: the editor and positioned menus set them, and with images and
// connections limited to known origins they cannot carry data out.
export function frameAncestors(value: string | undefined): string[] {
  const origins = (value ?? "").split(/\s+/).filter(Boolean);
  for (const origin of origins)
    if (!/^https?:\/\/[a-z0-9.-]+(:\d{1,5})?$/i.test(origin))
      throw new Error("POLKA_FRAME_ANCESTORS must list http(s) origins separated by spaces");
  return origins;
}
export function contentSecurityPolicy(config: RuntimeConfig, ancestors: string[] = []) {
  const origin = (url: string) => new URL(url).origin;
  const connect = [
    ...new Set(
      [config.apiURL, config.eventsURL, config.collabURL, config.oidcAuthority, config.uploadURL].map(origin),
    ),
  ];
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self' ${connect.join(" ")}`,
    // oidc-client-ts may renew a session in a hidden frame of the sign-in server.
    `frame-src ${origin(config.oidcAuthority)} https://www.youtube-nocookie.com`,
    `frame-ancestors ${ancestors.length ? ancestors.join(" ") : "'none'"}`,
    "form-action 'self'",
    "base-uri 'self'",
    "object-src 'none'",
  ].join("; ");
}
