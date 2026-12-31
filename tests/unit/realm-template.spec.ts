import { it, expect } from "vitest";
import { readFileSync } from "node:fs";
// F-005: the realm the stands import. The isolated check realm strips the demo role from its fixture
// users (they sign in with TOTP like everyone else), so the template's assignment is checked here.
const realm = JSON.parse(
  readFileSync(new URL("../../infra/keycloak/realm.template.json", import.meta.url), "utf8"),
) as {
  users: { username: string; realmRoles?: string[] }[];
  requiredActions: { alias: string; enabled: boolean; defaultAction: boolean }[];
};
it("enables temporary password changes without forcing every user to reset their password", () => {
  expect(realm.requiredActions.filter((action) => action.alias === "UPDATE_PASSWORD")).toEqual([
    expect.objectContaining({ providerId: "UPDATE_PASSWORD", enabled: true, defaultAction: false }),
  ]);
});
it("exempts only the shared demo accounts of the dev stand from the second factor", () => {
  const exempt = realm.users.filter((u) => u.realmRoles?.includes("polka-demo")).map((u) => u.username);
  expect(exempt.sort()).toEqual(["alice", "bob", "eve"]);
});
