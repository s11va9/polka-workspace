import { randomUUID } from "node:crypto";
import { afterAll, expect, test } from "vitest";
import { pool } from "@polka/db";
import {
  TeamContactsSchema,
  ProjectTeamSchema,
  TeamSchema,
  TeamResultSchema,
  PersonProfileSchema,
  z,
} from "@polka/contracts";
import { token, request, scratchProject, dropScratchProject, FIXTURES, command } from "../../helpers.js";

afterAll(() => pool.end());

test("parallel retries create one team and concurrent roster edits cannot overwrite each other", async () => {
  const jwt = await token();
  const name = "Параллельная работа " + randomUUID();
  const people = [FIXTURES.alice];
  const send = (payload: unknown) => request("/api/v1/teams", jwt, "POST", payload);
  const creation = command({ action: "create", name, memberIds: people });
  let teamId: string | undefined;
  try {
    const [first, retry] = await Promise.all([send(creation), send(creation)]);
    const created = TeamResultSchema.parse(await first.json());
    teamId = created.teamId;
    expect(await retry.json()).toEqual(created);
    expect(created.version).toBe(1);
    const edits = ["А", "Б"].map((suffix) =>
      command({ action: "update", teamId, expectedVersion: 1, name: name + suffix, memberIds: people }),
    );
    const responses = await Promise.all(edits.map(send));
    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    const winner = edits[responses.findIndex((r) => r.status === 200)]!;
    expect(await (await send(winner)).json()).toEqual({ teamId, version: 2 });
    expect((await send(command({ action: "leave", teamId, expectedVersion: 2 }))).status).toBe(404);
    const row = await pool.query("SELECT name, version FROM teams WHERE id=$1", [teamId]);
    expect(row.rows).toEqual([{ name: winner.payload.name, version: 2 }]);
    const audit = await pool.query("SELECT id FROM audit_log WHERE object_type='team' AND object_id=$1", [
      teamId,
    ]);
    expect(audit.rowCount).toBe(2);
  } finally {
    if (teamId) await pool.query("DELETE FROM teams WHERE id=$1", [teamId]);
  }
});

test("a global team crosses projects without granting a membership, hiding unrelated people and personal details", async () => {
  const joint = await scratchProject([
    [FIXTURES.alice, "manager"],
    [FIXTURES.bob, "member"],
  ]);
  const privateOne = await scratchProject([[FIXTURES.alice, "manager"]]);
  const [a, b, e] = await Promise.all([token(), token("bob"), token("eve")]);
  const roster = [FIXTURES.alice, FIXTURES.bob],
    name = "Лаборатория " + randomUUID().slice(0, 8);
  const post = (auth: string, input: unknown) => request("/api/v1/teams", auth, "POST", input);
  const change = command({ action: "create", name, memberIds: roster });
  const teams = async (auth: string) =>
    z.array(TeamSchema).parse(await (await request("/api/v1/teams", auth)).json());
  const byProject = async (projectId: string) =>
    z
      .array(ProjectTeamSchema)
      .parse(await (await request("/api/v1/projects/" + projectId + "/teams", a)).json());
  let key: string | undefined;
  try {
    const contacts = TeamContactsSchema.parse(await (await request("/api/v1/teams/contacts", a)).json());
    expect(contacts.contacts.map((x) => x.id)).toContain(FIXTURES.bob);
    expect(
      (await post(a, command({ action: "create", name, memberIds: [FIXTURES.alice, randomUUID()] }))).status,
    ).toBe(404);
    expect((await post(a, command({ action: "create", name, memberIds: [FIXTURES.bob] }))).status).toBe(400);
    const created = await post(a, change);
    expect(created.status).toBe(200);
    const result = TeamResultSchema.parse(await created.json());
    const teamId = (key = result.teamId);
    expect(await (await post(a, change)).json()).toEqual(result);
    expect((await post(a, command({ action: "create", name, memberIds: roster }))).status).toBe(409);
    expect((await teams(b)).find((t) => t.id === teamId)?.members).toHaveLength(2);
    expect((await teams(e)).some((t) => t.id === teamId)).toBe(false);
    expect((await byProject(joint.projectId)).find((t) => t.id === teamId)?.memberIds.sort()).toEqual(
      [...roster].sort(),
    );
    expect((await byProject(privateOne.projectId)).find((t) => t.id === teamId)?.memberIds).toEqual([
      FIXTURES.alice,
    ]);
    expect((await request("/api/v1/projects/" + privateOne.projectId + "/teams", b)).status).toBe(404);
    const profile = PersonProfileSchema.parse(
      await (await request("/api/v1/people/" + FIXTURES.alice, b)).json(),
    );
    expect(profile.projectIds).toContain(joint.projectId);
    expect(profile.projectIds).not.toContain(privateOne.projectId);
    expect(profile.teams.map((t) => t.id)).toContain(teamId);
    expect((await request("/api/v1/people/" + randomUUID(), a)).status).toBe(404);
    const edit = command({
      action: "update",
      teamId,
      expectedVersion: 1,
      name: name + " 2",
      memberIds: roster,
    });
    expect((await post(b, edit)).status).toBe(404);
    expect((await post(a, edit)).status).toBe(200);
    expect((await post(a, { ...edit, commandId: randomUUID() })).status).toBe(409);
    expect((await post(b, command({ action: "leave", teamId, expectedVersion: 2 }))).status).toBe(200);
    expect((await teams(b)).some((t) => t.id === teamId)).toBe(false);
    const archived = command({ action: "archive", teamId, expectedVersion: 3 });
    expect((await post(a, archived)).status).toBe(200);
    expect((await post(a, archived)).status).toBe(200);
    expect((await teams(a)).some((t) => t.id === teamId)).toBe(false);
    expect(
      (await pool.query("SELECT action FROM audit_log WHERE object_type='team' AND object_id=$1", [teamId]))
        .rowCount,
    ).toBe(4);
    expect(
      (
        await pool.query(
          "SELECT id FROM outbox_events WHERE event->>'eventType'='team.changed' AND event->>'aggregateId'=$1",
          [teamId],
        )
      ).rowCount,
    ).toBe(7);
  } finally {
    if (key) await pool.query("DELETE FROM teams WHERE id=$1", [key]);
    await dropScratchProject(joint.projectId);
    await dropScratchProject(privateOne.projectId);
  }
});
