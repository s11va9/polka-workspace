import { expect, test } from "vitest";
import { reconcileTeam } from "../../apps/web/src/features/identity/team-roster.js";

const person = (id: string, name = id) => ({ id, name, position: null });
const team = (name: string, ...members: ReturnType<typeof person>[]) => ({
  id: "team",
  ownerId: "owner",
  version: 1,
  name,
  members,
});
const owner = person("owner");
test("review keeps local additions and removals, retains new colleagues and never restores a departure", () => {
  const base = team("Старая", owner, person("left"), person("removed"));
  const latest = team("Новая", owner, person("removed"), person("joined"));
  expect(reconcileTeam(base, latest, base.name, [owner, person("left"), person("added")])).toEqual({
    name: latest.name,
    members: [owner, person("joined"), person("added")],
  });
});
test("review keeps a typed name and takes the newest details for the same addition", () => {
  const base = team("Старая", owner);
  const latest = team("Новая", owner, person("added", "Ольга"));
  expect(reconcileTeam(base, latest, "Моя команда", [owner, person("added")])).toEqual({
    name: "Моя команда",
    members: latest.members,
  });
});
