import { describe, it, expect } from "vitest";
import { capabilities } from "../../packages/identity-port/src/policy.js";
import { assertUserChange, assertSuperuserRemains } from "../../apps/api/src/modules/identity/domain/iam.js";
import { nextMembership, assertManagerRemains } from "../../apps/api/src/modules/identity/domain/acl.js";
// F-005/F-007: the approved matrix (docs/evidence/S01/roles-decision.md) as pure rules.
describe("project capabilities", () => {
  it("gives a manager everything and a member the working set without invite/share/export", () => {
    expect(capabilities("manager")).toContain("manage_members");
    expect(capabilities("manager")).toContain("administer");
    expect(capabilities("member")).toEqual([
      "read",
      "create",
      "edit_fields",
      "change_status",
      "manage_structure",
      "comment",
      "attach",
    ]);
  });
  it("adds only grantable rights to a member, and an explicit denial wins", () => {
    expect(capabilities("member", ["invite", "administer"])).toContain("invite");
    expect(capabilities("member", ["administer", "manage_members"])).not.toContain("administer");
    expect(capabilities("member", [], ["create", "edit_fields"])).not.toContain("create");
    expect(capabilities("member", [], ["read"])).toContain("read");
  });
  it("gives a guest nothing at project level and leaves an archived project read-only", () => {
    expect(capabilities("guest")).toEqual([]);
    expect(capabilities("manager", [], [], true)).toEqual(["read", "administer"]);
    expect(capabilities("member", ["export"], [], true)).toEqual(["read"]);
  });
});
describe("global roles", () => {
  const user = { globalRole: "user" as const, enabled: true };
  const admin = { globalRole: "admin" as const, enabled: true };
  const superuser = { globalRole: "superuser" as const, enabled: true };
  it("lets an administrator manage only ordinary users and never hand out roles", () => {
    expect(() => assertUserChange("admin", user, { enabled: false })).not.toThrow();
    expect(() => assertUserChange("admin", user, { globalRole: "admin" })).toThrow(/суперпользователь/);
    expect(() => assertUserChange("admin", admin, { enabled: false })).toThrow(/суперпользователь/);
    expect(() => assertUserChange("user", user, { enabled: false })).toThrow(/администраторам/);
    expect(() => assertUserChange("superuser", admin, { globalRole: "user" })).not.toThrow();
  });
  it("keeps the last enabled superuser", () => {
    expect(() => assertSuperuserRemains(superuser, { enabled: false }, 0)).toThrow(/последнего/);
    expect(() => assertSuperuserRemains(superuser, { globalRole: "admin" }, 0)).toThrow(/последнего/);
    expect(() => assertSuperuserRemains(superuser, { enabled: false }, 1)).not.toThrow();
    expect(() => assertSuperuserRemains(superuser, { accountType: "internal" }, 0)).not.toThrow();
  });
});
describe("memberships", () => {
  const member = { role: "member" as const, granted: [], denied: [], position: null };
  it("keeps grants and denials for members only", () => {
    expect(nextMembership(member, { granted: ["invite"] }, null).granted).toEqual(["invite"]);
    expect(nextMembership({ ...member, granted: ["invite"] }, { role: "manager" }, null).granted).toEqual([]);
    expect(() => nextMembership(member, { role: "guest", denied: ["create"] }, null)).toThrow(/участнику/);
  });
  it("lets a manager fill in a position only while the profile has none", () => {
    expect(nextMembership(member, { position: "Аналитик" }, null).position).toBe("Аналитик");
    expect(() => nextMembership(member, { position: "Аналитик" }, "Инженер")).toThrow(/профиле/);
    expect(nextMembership({ ...member, position: "Аналитик" }, { position: null }, "Инженер").position).toBe(
      null,
    );
  });
  it("never lets the last active manager step down or leave", () => {
    const manager = { role: "manager" as const, active: true };
    expect(() => assertManagerRemains(manager, "member", 0)).toThrow(/руководитель/);
    expect(() => assertManagerRemains(manager, null, 0)).toThrow(/руководитель/);
    expect(() => assertManagerRemains(manager, "member", 1)).not.toThrow();
    expect(() => assertManagerRemains({ role: "manager", active: false }, null, 0)).not.toThrow();
  });
});
