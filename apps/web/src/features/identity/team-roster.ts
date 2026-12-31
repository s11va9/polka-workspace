import type { Colleague, Team } from "@polka/contracts";

// Reapply only the edits made in this dialog. A colleague who left in the
// meantime must not be added back just because they were in the original list.
export function reconcileTeam(base: Team, latest: Team, name: string, members: Colleague[]) {
  const original = new Set(base.members.map((p) => p.id));
  const selected = new Set(members.map((p) => p.id));
  const roster = new Map(
    latest.members.filter((p) => !original.has(p.id) || selected.has(p.id)).map((p) => [p.id, p]),
  );
  for (const person of members) {
    if (!original.has(person.id) && !roster.has(person.id)) roster.set(person.id, person);
  }
  return { name: name === base.name ? latest.name : name, members: [...roster.values()] };
}
