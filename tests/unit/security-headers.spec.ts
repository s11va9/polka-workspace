import { it, expect } from "vitest";
import { contentSecurityPolicy, frameAncestors } from "../../apps/web/src/security-headers.js";
// F-008: the policy follows the deployment's runtime origins and forbids framing by default.
const config = {
  uploadURL: "https://storage.polka.example",
  apiURL: "https://polka.example/api",
  eventsURL: "wss://polka.example/api/v1/events",
  collabURL: "wss://collab.polka.example/collab",
  oidcAuthority: "https://sso.example/realms/polka",
  oidcClientId: "polka-web",
};
it("allows only this deployment's own origins and no framing", () => {
  const policy = contentSecurityPolicy(config);
  expect(policy).toContain("script-src 'self';");
  expect(policy).toContain(
    "connect-src 'self' https://polka.example wss://polka.example wss://collab.polka.example https://sso.example https://storage.polka.example;",
  );
  expect(policy).toContain("frame-ancestors 'none'");
  expect(policy).toContain("object-src 'none'");
  expect(policy).not.toContain("unsafe-eval");
});
it("lets only explicitly agreed origins frame the application", () => {
  expect(contentSecurityPolicy(config, frameAncestors("https://portal.example"))).toContain(
    "frame-ancestors https://portal.example;",
  );
  expect(() => frameAncestors("https://portal.example 'unsafe-inline'")).toThrow(/origins/);
  expect(() => frameAncestors("*")).toThrow(/origins/);
});

it("permits the configured storage origin while keeping arbitrary external origins blocked", () => {
  const policy = contentSecurityPolicy(config);
  expect(policy).toContain("https://storage.polka.example");
  expect(policy).not.toContain("http:");
  expect(policy).not.toContain("connect-src *");
});
