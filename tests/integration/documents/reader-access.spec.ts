import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { afterAll, expect, test } from "vitest";
import { pool, transaction, type PoolClient } from "@polka/db";
import type { Actor } from "@polka/kernel";
import { pageReaders, requirePage } from "../../../packages/identity-port/src/index.js";
import { scratchProject, dropScratchProject, waitFor, FIXTURES } from "../../helpers.js";
afterAll(() => pool.end());
async function fixture(n = 4) {
  const actors: Actor[] = Array.from({ length: n }, () => ({
    id: randomUUID(),
    organizationId: FIXTURES.organization,
    globalRole: "user",
    accountType: "internal",
    sessionId: randomUUID(),
    expiresAt: Date.now() + 3600000,
  }));
  await pool.query(
    "INSERT INTO users(id,organization_id,name) SELECT id,$2,'Synthetic reader' FROM unnest($1::uuid[]) AS id",
    [actors.map((a) => a.id), FIXTURES.organization],
  );
  const f = await scratchProject(actors.map((a) => [a.id, "member"]));
  return {
    ...f,
    actors,
    async clean() {
      await dropScratchProject(f.projectId);
      await pool.query("DELETE FROM revoked_sessions WHERE sid=ANY($1::text[])", [
        actors.map((a) => a.sessionId),
      ]);
      await pool.query("DELETE FROM users WHERE id=ANY($1::uuid[])", [actors.map((a) => a.id)]);
    },
  };
}
function countQueries(c: PoolClient, add: () => void) {
  const wrapper = Object.create(c) as PoolClient;
  wrapper.query = ((...args: unknown[]) => {
    add();
    return Reflect.apply(c.query, c, args);
  }) as PoolClient["query"];
  return wrapper;
}
const percentile = (samples: number[], p: number) =>
  Number([...samples].sort((a, b) => a - b)[Math.ceil(samples.length * p) - 1]!.toFixed(2));
test("50 distinct database readers: measured per-socket current guards vs fresh bounded batch", async () => {
  const f = await fixture(50);
  const baselineMs: number[] = [],
    batchMs: number[] = [];
  let baselineQueries = 0,
    batchQueries = 0;
  try {
    for (let repeat = 0; repeat < 10; repeat++) {
      let queries = 0;
      let start = performance.now();
      const old = await Promise.all(
        f.actors.map(async (actor) => {
          const c = await pool.connect(),
            counted = countQueries(c, () => queries++);
          try {
            await counted.query("BEGIN");
            const access = await requirePage(actor, f.pageId, "read", counted);
            await counted.query("COMMIT");
            return access;
          } catch (e) {
            await counted.query("ROLLBACK");
            throw e;
          } finally {
            c.release();
          }
        }),
      );
      baselineMs.push(performance.now() - start);
      baselineQueries = queries;
      queries = 0;
      start = performance.now();
      const current = await transaction((c) =>
        pageReaders(
          f.actors,
          f.pageId,
          countQueries(c, () => queries++),
        ),
      );
      batchMs.push(performance.now() - start);
      batchQueries = queries;
      expect(current).toEqual(old);
      expect(baselineQueries).toBe(400);
      expect(batchQueries).toBe(6); // transaction helper also executes four statements outside wrapper
    }
    console.log(
      JSON.stringify({
        experiment: "F025-current-reader-guard",
        distinctDatabaseUsers: 50,
        sessions: 50,
        repetitions: 10,
        baseline: {
          sql: baselineQueries,
          p50Ms: percentile(baselineMs, 0.5),
          p95Ms: percentile(baselineMs, 0.95),
        },
        batch: {
          guardSql: batchQueries,
          transactionSql: 4,
          totalSql: batchQueries + 4,
          p50Ms: percentile(batchMs, 0.5),
          p95Ms: percentile(batchMs, 0.95),
        },
        limitation: "public port on real PostgreSQL; not a websocket load test",
      }),
    );
  } finally {
    await f.clean();
  }
});
test("current recipient policy: per-session/expiry, guest, disabled, organization, archive and personal owner", async () => {
  const f = await fixture();
  const [owner, guest, disabled, viewer] = f.actors as [Actor, Actor, Actor, Actor];
  try {
    await pool.query("UPDATE project_members SET role='guest' WHERE project_id=$1 AND user_id=$2", [
      f.projectId,
      guest.id,
    ]);
    await pool.query("UPDATE users SET enabled=false WHERE id=$1", [disabled.id]);
    await pool.query(
      "UPDATE project_members SET denied=ARRAY['edit_fields'] WHERE project_id=$1 AND user_id=$2",
      [f.projectId, viewer.id],
    );
    await pool.query("INSERT INTO revoked_sessions(sid,expires_at) VALUES($1,now()+interval '1 hour')", [
      owner.sessionId,
    ]);
    const valid = { ...owner, sessionId: randomUUID() };
    const inputs = [
      owner,
      valid,
      { ...valid, expiresAt: Date.now() - 1 },
      guest,
      disabled,
      viewer,
      { ...valid, organizationId: randomUUID(), globalRole: "superuser" as const },
    ];
    const access = await pageReaders(inputs, f.pageId);
    expect(access.map(Boolean)).toEqual([false, true, false, false, false, true, false]);
    expect(access[5]!.capabilities).not.toContain("edit_fields");
    await pool.query("UPDATE projects SET archived_at=now() WHERE id=$1", [f.projectId]);
    expect((await pageReaders([valid, viewer], f.pageId)).map((a) => a?.capabilities)).toEqual([
      ["read"],
      ["read"],
    ]);
    await pool.query("UPDATE pages SET archived_at=now() WHERE id=$1", [f.pageId]);
    expect(await pageReaders([valid, viewer], f.pageId)).toEqual([null, null]);
    await pool.query("UPDATE pages SET archived_at=NULL,project_id=NULL,owner_id=$2 WHERE id=$1", [
      f.pageId,
      valid.id,
    ]);
    expect((await pageReaders([valid, viewer], f.pageId)).map(Boolean)).toEqual([true, false]);
    await pool.query("UPDATE users SET account_type='external' WHERE id=$1", [valid.id]);
    expect(await pageReaders([valid], f.pageId)).toEqual([null]);
    await expect(
      pageReaders(
        Array.from({ length: 1001 }, () => valid),
        f.pageId,
      ),
    ).rejects.toThrow("page_reader_batch_too_large");
    expect(await pageReaders([], f.pageId)).toEqual([]);
  } finally {
    await pool.query("UPDATE pages SET project_id=$2,owner_id=NULL WHERE id=$1", [f.pageId, f.projectId]);
    await f.clean();
  }
});
test("one read batch checks each actor against exactly the requested page and project", async () => {
  const first = await fixture(1);
  const second = await fixture(1);
  const alice = first.actors[0]!;
  const bob = second.actors[0]!;
  const personal = randomUUID();
  try {
    await pool.query(
      "INSERT INTO pages(id,organization_id,owner_id,title) VALUES($1,$2,$3,'Personal test page')",
      [personal, alice.organizationId, alice.id],
    );
    await pool.query("UPDATE projects SET archived_at=now() WHERE id=$1", [second.projectId]);
    const mixed = await pageReaders(
      [alice, bob, alice, bob, alice, bob, alice, { ...alice, expiresAt: 0 }],
      [
        first.pageId,
        second.pageId,
        second.pageId,
        first.pageId,
        personal,
        personal,
        randomUUID(),
        first.pageId,
      ],
    );
    expect(mixed.map(Boolean)).toEqual([true, true, false, false, true, false, false, false]);
    expect(mixed[0]?.capabilities).toContain("edit_fields");
    expect(mixed[1]?.capabilities).toEqual(["read"]);
    expect(mixed[4]?.role).toBe("manager");
    await expect(pageReaders([alice, bob], [first.pageId])).rejects.toThrow("page_reader_batch_mismatch");
    const peers = await Promise.all([
      pageReaders([alice, bob], [first.pageId, second.pageId]),
      pageReaders([bob, alice], [second.pageId, first.pageId]),
    ]);
    expect(peers[0]).toEqual([...peers[1]].reverse());
    await pool.query("INSERT INTO revoked_sessions(sid,expires_at) VALUES($1,now()+interval '1 hour')", [
      alice.sessionId,
    ]);
    const replacement = { ...alice, sessionId: randomUUID() };
    const sessions = await pageReaders(
      [alice, replacement, bob, alice, replacement],
      [first.pageId, first.pageId, second.pageId, personal, personal],
    );
    expect(sessions.map(Boolean)).toEqual([false, true, true, false, true]);
    await pool.query("UPDATE users SET enabled=false WHERE id=$1", [bob.id]);
    await pool.query("UPDATE users SET account_type='external' WHERE id=$1", [alice.id]);
    expect(await pageReaders([bob, replacement], [second.pageId, personal])).toEqual([null, null]);
  } finally {
    await pool.query("DELETE FROM pages WHERE id=$1", [personal]);
    await second.clean();
    await first.clean();
  }
});

test.each(["logout", "membership", "disabled"])(
  "a %s commit while the batch waits is visible before authorization",
  async (kind) => {
    const f = await fixture(1),
      actor = f.actors[0]!;
    const blocker = await pool.connect();
    let guarded: Promise<unknown> | undefined,
      pid = 0;
    try {
      await blocker.query("BEGIN");
      if (kind === "logout") {
        await blocker.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
          `polka:session:${actor.sessionId}`,
        ]);
        await blocker.query(
          "INSERT INTO revoked_sessions(sid,expires_at) VALUES($1,now()+interval '1 hour')",
          [actor.sessionId],
        );
      } else if (kind === "membership")
        await blocker.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
          f.projectId,
          actor.id,
        ]);
      else await blocker.query("UPDATE users SET enabled=false WHERE id=$1", [actor.id]);
      guarded = transaction(async (c) => {
        pid = (await c.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
        return pageReaders([actor], f.pageId, c);
      });
      await waitFor(
        async () =>
          !!pid &&
          (await pool.query("SELECT 1 FROM pg_stat_activity WHERE pid=$1 AND wait_event_type='Lock'", [pid]))
            .rowCount === 1,
        4000,
      );
      await blocker.query("COMMIT");
      expect(await guarded).toEqual([null]);
    } finally {
      await blocker.query("ROLLBACK");
      blocker.release();
      await guarded?.catch(() => undefined);
      await f.clean();
    }
  },
);

test("the sender guard holds project archive state until commit; archived source cannot accept another write", async () => {
  const f = await fixture(1),
    actor = f.actors[0]!;
  const writer = await pool.connect(),
    archiver = await pool.connect();
  let archive: Promise<unknown> | undefined;
  try {
    await writer.query("BEGIN");
    await requirePage(actor, f.pageId, "edit_fields", writer);
    const pid = (await archiver.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
    archive = archiver.query("UPDATE projects SET archived_at=now() WHERE id=$1", [f.projectId]);
    await waitFor(
      async () =>
        (await pool.query("SELECT 1 FROM pg_stat_activity WHERE pid=$1 AND wait_event_type='Lock'", [pid]))
          .rowCount === 1,
      4000,
    );
    await writer.query("COMMIT");
    await archive;
    await expect(requirePage(actor, f.pageId, "edit_fields")).rejects.toMatchObject({ status: 403 });
    expect((await pageReaders([actor], f.pageId))[0]!.capabilities).toEqual(["read"]);
  } finally {
    await writer.query("ROLLBACK");
    writer.release();
    await archive?.catch(() => undefined);
    archiver.release();
    await f.clean();
  }
});
