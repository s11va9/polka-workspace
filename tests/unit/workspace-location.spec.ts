import { describe, expect, it } from "vitest";
import { workspaceSearch } from "../../apps/web/src/app/workspace-location.js";

describe("workspace deep links", () => {
  it("limits people and focused cards to their own destinations", () => {
    const project = "0b80f9e8-8726-45ec-a5eb-af1717c40510",
      board = "bec44e83-5623-4992-8678-afe0c4905ea3",
      id = "a6ded4e9-b232-473a-92e0-8d78e54b554b";
    const route = { project, board, view: "board", focus: id };
    expect(workspaceSearch(route)).toEqual(route);
    expect(workspaceSearch({ ...route, view: "list" })).not.toHaveProperty("focus");
    expect(workspaceSearch({ focus: id, board, view: "board" })).not.toHaveProperty("focus");
    expect(workspaceSearch({ ...route, focus: "broken" })).not.toHaveProperty("focus");
    expect(workspaceSearch({ section: "profile", person: id })).toEqual({ section: "profile", person: id });
    for (const section of ["overview", "teams", "mywork"])
      expect(workspaceSearch({ section, person: id })).toEqual({ section });
  });
  it("uses the last workspace only when no destination is specified", () => {
    expect(workspaceSearch({ view: "board" })).toEqual({ view: "board" });
    const project = "0b80f9e8-8726-45ec-a5eb-af1717c40510";
    expect(workspaceSearch({ project, board: "broken" })).toEqual({ project, board: "invalid" });
    for (const bad of [null, 1, "", ["wrong"], "broken"]) {
      expect(workspaceSearch({ project: bad }).project).toBe("invalid");
    }
  });
});
