import { randomUUID, createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import WebSocket from "ws";
import { pool, transaction } from "@polka/db";
import { loadDocument } from "@polka/document-storage";
import {
  TaskCardSchema,
  BoardSnapshotSchema,
  TaskQueryPageSchema,
  GanttPageSchema,
  SearchResultSchema,
} from "@polka/contracts";
import {
  token,
  request,
  command,
  collab,
  insertDocumentProbe,
  durable,
  waitFor,
  FIXTURES,
  apiURL,
} from "../helpers.js";
const statePath = ".local/evidence/load-state.json";
const output = ".local/evidence/load-result.json";
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
function check(value: unknown, reason: string): asserts value {
  if (!value) throw new Error(reason);
}
check(
  process.env.APP_ENV === "test" &&
    /^polka-check(?:-[a-z0-9]+(?:-[a-z0-9]+)*)?$/u.test(process.env.POLKA_LOAD_PROJECT ?? "") &&
    apiURL === "http://api:3000",
  "isolated_test_contour_required",
);
type Scope = { projectId: string; pageId: string; boardId: string; sampleTaskId: string; taskCount: number };
type Dataset = {
  version: 1;
  taskCount: number;
  projects: Scope[];
  users?: { id: string; username: string }[];
};
const spec = { all: [], any: [], sort: { field: "dueDate", direction: "asc" } };
async function setup() {
  try {
    const existing = JSON.parse(await readFile(statePath, "utf8")) as Dataset;
    check(existing.version === 1 && existing.taskCount === 100000, "dataset_version");
    const n = (
      await pool.query("SELECT count(*)::int AS n FROM tasks WHERE project_id=ANY($1::uuid[])", [
        existing.projects.map((p) => p.projectId),
      ])
    ).rows[0].n;
    check(n >= 100000, "dataset_map_does_not_match_database");
    console.log(JSON.stringify({ datasetAlreadyPresent: true, syntheticTasks: n }));
    return;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const dataset: Dataset = { version: 1, taskCount: 100000, projects: [] };
  const client = await pool.connect();
  try {
    await client.query("CREATE EXTENSION IF NOT EXISTS pg_stat_statements");
    await client.query("BEGIN");
    await client.query("SET LOCAL statement_timeout='5min'");
    const base = Number(
      (
        await client.query("SELECT last_number FROM task_sequences WHERE organization_id=$1 FOR UPDATE", [
          FIXTURES.organization,
        ])
      ).rows[0].last_number,
    );
    let allocated = 0;
    for (let i = 0; i < 100; i++) {
      const f = { projectId: randomUUID(), pageId: randomUUID() };
      await client.query("INSERT INTO projects(id,organization_id,name) VALUES($1,$2,$3)", [
        f.projectId,
        FIXTURES.organization,
        "MVP F038 synthetic project " + i,
      ]);
      await client.query(
        "INSERT INTO project_members(project_id,user_id,role) VALUES($1,$2,'manager'),($1,$3,'member')",
        [f.projectId, FIXTURES.alice, FIXTURES.bob],
      );
      await client.query("INSERT INTO pages(id,organization_id,project_id,title) VALUES($1,$2,$3,$4)", [
        f.pageId,
        FIXTURES.organization,
        f.projectId,
        "MVP F038 synthetic document " + i,
      ]);
      await client.query("UPDATE projects SET name=$2 WHERE id=$1", [
        f.projectId,
        "MVP F038 synthetic project " + String(i).padStart(3, "0"),
      ]);
      const board = (await client.query("SELECT id FROM project_boards WHERE project_id=$1", [f.projectId]))
        .rows[0].id as string;
      const columns = (
        await client.query(
          "SELECT id,state FROM board_columns WHERE board_id=$1 AND position<>2 ORDER BY position",
          [board],
        )
      ).rows as { id: string; state: string }[];
      const count = i === 0 ? 50000 : i <= 5 ? 506 : 505;
      check(columns.length === 3, "fixture_columns");
      await client.query(
        `INSERT INTO tasks(id,organization_id,project_id,board_id,column_id,board_rank,number,title,status,priority,created_by,start_date,due_date)
        SELECT gen_random_uuid(),$1,$2,$3,($4::uuid[])[1+(n%3)::int],n*1024,$5::bigint+n,
        'F038 synthetic task '||($5::bigint+n)||' release milestone',($6::text[])[1+(n%3)::int],
        (ARRAY['low','medium','high'])[1+(n%3)::int],$7,CURRENT_DATE+(n%28)::int,CURRENT_DATE+(n%28)::int+2
        FROM generate_series(1,$8::int) n`,
        [
          FIXTURES.organization,
          f.projectId,
          board,
          columns.map((c) => c.id),
          base + allocated,
          columns.map((c) => c.state),
          FIXTURES.alice,
          count,
        ],
      );
      allocated += count;
      const id = (
        await client.query("SELECT id FROM tasks WHERE project_id=$1 ORDER BY number LIMIT 1", [f.projectId])
      ).rows[0].id as string;
      dataset.projects.push({ ...f, boardId: board, sampleTaskId: id, taskCount: count });
    }
    check(allocated === 100000, "dataset_count");
    await client.query("UPDATE task_sequences SET last_number=$2 WHERE organization_id=$1", [
      FIXTURES.organization,
      base + allocated,
    ]);
    await client.query("COMMIT");
    await client.query(
      "ANALYZE tasks; ANALYZE projects; ANALYZE project_members; ANALYZE board_columns; ANALYZE project_boards",
    );
    await writeFile(statePath, JSON.stringify(dataset, null, 2) + "\n", { mode: 0o600 });
    console.log(
      JSON.stringify({
        syntheticTasks: allocated,
        projects: 100,
        largestProject: 50000,
        schemaTriggersEnabled: true,
        bulkSqlSyntheticFixture: true,
      }),
    );
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
async function prepareUsers() {
  const d = JSON.parse(await readFile(statePath, "utf8")) as Dataset;
  const base = process.env.KC_ADMIN_URL ?? "http://keycloak:8080";
  // Creating 100 accounts on a small runner can outlast the first admin session.
  let bearer = "";
  let renewAt = 0;
  const admin = async (path: string, init: RequestInit = {}) => {
    const now = performance.now();
    if (now >= renewAt) {
      const auth = await fetch(base + "/realms/master/protocol/openid-connect/token", {
        method: "POST",
        body: new URLSearchParams({
          grant_type: "password",
          client_id: "admin-cli",
          username: process.env.KC_BOOTSTRAP_ADMIN_USERNAME!,
          password: process.env.KC_BOOTSTRAP_ADMIN_PASSWORD!,
        }),
      });
      check(auth.ok, "fixture_admin_login");
      const session = (await auth.json()) as { access_token: string; expires_in: number };
      bearer = session.access_token;
      renewAt = now + (session.expires_in - 5) * 1000;
    }
    return fetch(base + "/admin/realms/polka-dev" + path, {
      ...init,
      headers: { Authorization: "Bearer " + bearer, "Content-Type": "application/json" },
    });
  };
  d.users = [];
  for (let n = 0; n < 100; n++) {
    const username = "mvp-load-" + String(n).padStart(3, "0");
    const found = await admin("/users?username=" + username + "&exact=true");
    check(found.ok, "fixture_account_lookup");
    const existing = (await found.json()) as { id: string }[];
    let id = existing[0]?.id;
    if (!id) {
      const r = await admin("/users", {
        method: "POST",
        body: JSON.stringify({
          username,
          enabled: true,
          email: username + "@polka.test",
          emailVerified: true,
          firstName: "MVP",
          lastName: username,
          requiredActions: [],
          credentials: [
            { type: "password", value: process.env.POLKA_DEMO_PASSWORD!, temporary: false },
            {
              type: "otp",
              userLabel: "load-fixture",
              secretData: JSON.stringify({ value: process.env.POLKA_TOTP_SECRET! }),
              credentialData: JSON.stringify({
                subType: "totp",
                digits: 6,
                counter: 0,
                period: 30,
                algorithm: "HmacSHA1",
              }),
            },
          ],
        }),
      });
      check(r.status === 201, "fixture_account_create");
      id = r.headers.get("location")?.split("/").pop();
    }
    check(id && /^[0-9a-f-]{36}$/u.test(id), "fixture_account_id");
    const credentials = await admin("/users/" + id + "/credentials");
    check(credentials.ok, "fixture_credentials_lookup");
    check(
      ((await credentials.json()) as { type: string }[]).some((c) => c.type === "otp"),
      "fixture_totp_actually_persisted",
    );
    // Existing enrolled-account workload: administrator prepares only these synthetic accounts.
    // Realm MFA and anti-bruteforce policies stay unchanged; OTP remains required at token issuance.
    const completed = await admin("/users/" + id, {
      method: "PUT",
      body: JSON.stringify({ requiredActions: [] }),
    });
    check(completed.status === 204, "fixture_pre_enrolled_account");
    await pool.query(
      "INSERT INTO users(id,organization_id,name) VALUES($1,$2,$3) ON CONFLICT(id) DO NOTHING",
      [id, FIXTURES.organization, "F038 synthetic " + username],
    );
    await pool.query(
      "INSERT INTO project_members(project_id,user_id,role) SELECT unnest($1::uuid[]),$2,$3 ON CONFLICT(project_id,user_id) DO NOTHING",
      [d.projects.map((p) => p.projectId), id, n < 80 ? "manager" : "member"],
    );
    d.users.push({ id, username });
    await writeFile(statePath, JSON.stringify(d, null, 2) + "\n", { mode: 0o600 });
  }
  console.log(
    JSON.stringify({
      independentTestAccounts: d.users.length,
      normalTotpCredentials: true,
      bruteForceProtectionPreserved: true,
      secretsInState: false,
    }),
  );
}
type Sample = { kind: string; phase: string; ms: number; status: number; bytes: number };
type Frame = {
  type: string;
  event?: { correlationId: string; scopeId: string; eventId: string; occurredAt: string };
};
const samples: Sample[] = [],
  sends = new Map<string, { at: number; origin: number }>(),
  deliveries = new Map<string, number>();
const confirmed = new Map<string, string>(),
  attempts: string[] = [],
  docAcks: number[] = [];
const sockets: WebSocket[] = [],
  editors: ReturnType<typeof collab>[] = [];
let stopping = false;
let steadyAt = Infinity,
  leakedEvents = 0,
  unexpectedErrors = 0,
  closedSockets = 0,
  activeMin = 100;
async function measured(kind: string, jwt: string, path: string, method = "GET", body?: unknown) {
  const at = performance.now();
  let status = 0,
    data: unknown = null,
    bytes = 0;
  try {
    const r = await fetch(apiURL + path, {
      method,
      headers: { Authorization: "Bearer " + jwt, "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(15000),
    });
    status = r.status;
    const raw = await r.text();
    bytes = Buffer.byteLength(raw);
    data = JSON.parse(raw);
  } catch {
    status = 0;
  }
  samples.push({
    kind,
    phase: at >= steadyAt ? "steady" : "warm",
    ms: performance.now() - at,
    status,
    bytes,
  });
  if (status !== 200 && status !== 201) unexpectedErrors++;
  return { status, data };
}
async function connect(jwt: string, index: number, scopes: Set<string>) {
  const socket = new WebSocket(apiURL.replace(/^http/u, "ws") + "/api/v1/events");
  sockets.push(socket);
  let ready = false;
  socket.on("message", (raw) => {
    const f = JSON.parse(String(raw)) as Frame;
    if (f.type === "ready") ready = true;
    if (f.event && scopes.has(f.event.scopeId)) {
      if (index === 100) leakedEvents++;
      const sent = sends.get(f.event.correlationId);
      if (sent && sent.origin !== index && !deliveries.has(f.event.correlationId))
        deliveries.set(f.event.correlationId, performance.now() - sent.at);
    }
  });
  socket.on("close", () => {
    if (!stopping) closedSockets++;
  });
  await new Promise<void>((resolve, reject) => {
    socket.once("open", resolve);
    socket.once("error", reject);
  });
  socket.send(JSON.stringify({ token: jwt }));
  await waitFor(() => Promise.resolve(ready), 15000);
  return socket;
}
function percentile(values: number[], p: number) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return Math.round(sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)]! * 100) / 100;
}
function summary(values: number[]) {
  return {
    n: values.length,
    p50: percentile(values, 0.5),
    p95: percentile(values, 0.95),
    p99: percentile(values, 0.99),
    max: values.length ? Math.max(...values) : null,
  };
}
async function run() {
  const started = new Date().toISOString(),
    d = JSON.parse(await readFile(statePath, "utf8")) as Dataset;
  check(d.projects.length === 100, "dataset_projects");
  const duration = Number(process.env.POLKA_LOAD_SECONDS ?? 180);
  check(Number.isInteger(duration) && duration >= 30 && duration <= 240, "duration_30_to_240");
  const scopes = new Set(d.projects.map((p) => p.projectId));
  check(d.users?.length === 100, "100_independent_accounts_required");
  const jwt: string[] = [];
  for (let n = 0; n < 100; n += 10)
    jwt.push(...(await Promise.all(Array.from({ length: 10 }, (_, i) => token(d.users![n + i]!.username)))));
  const sids = new Set(
    jwt.map(
      (t) => (JSON.parse(Buffer.from(t.split(".")[1]!, "base64url").toString()) as { sid: string }).sid,
    ),
  );
  check(sids.size === 100, "100_distinct_real_sessions_required");
  const subjects = new Set(
    jwt.map(
      (t) => (JSON.parse(Buffer.from(t.split(".")[1]!, "base64url").toString()) as { sub: string }).sub,
    ),
  );
  check(subjects.size === 100, "100_distinct_identities_required");
  for (let n = 0; n < 100; n += 10)
    await Promise.all(jwt.slice(n, n + 10).map((t, i) => connect(t, n + i, scopes)));
  const eve = await token("eve");
  await connect(eve, 100, scopes);
  const big = d.projects[0]!;
  check((await request(`/api/v1/tasks/${big.sampleTaskId}`, eve)).status === 404, "negative_task_acl");
  const deniedSearch = SearchResultSchema.parse(
    await (await request("/api/v1/search?q=F038&kind=task", eve)).json(),
  );
  check(deniedSearch.items.length === 0 && deniedSearch.total === 0, "negative_search_acl");
  const baseline = TaskCardSchema.parse(
    await (await request(`/api/v1/tasks/${big.sampleTaskId}`, jwt[0]!)).json(),
  );
  const casBodies = Array.from({ length: 20 }, () => command({ priority: "high" }, baseline.version));
  const cas = await Promise.all(
    casBodies.map((body, i) => request(`/api/v1/tasks/${baseline.id}`, jwt[i]!, "PATCH", body)),
  );
  check(
    cas.filter((r) => r.status === 200).length === 1 && cas.filter((r) => r.status === 409).length === 19,
    "one_cas_winner",
  );
  const winner = cas.findIndex((r) => r.status === 200);
  check(
    (await request(`/api/v1/tasks/${baseline.id}`, jwt[winner]!, "PATCH", casBodies[winner])).status === 200,
    "cas_receipt_replay",
  );
  const before = Number(
    (
      await pool.query("SELECT count(*) AS n FROM tasks WHERE project_id=ANY($1::uuid[])", [
        Array.from(scopes),
      ])
    ).rows[0].n,
  );
  check(before >= 100000, "dataset_100k");
  for (let n = 0; n < 10; n++) {
    const editor = collab(jwt[n]!, big.pageId);
    editors.push(editor);
    await waitFor(() => Promise.resolve(editor.provider.synced));
  }
  await pool.query("SELECT pg_stat_statements_reset()");
  steadyAt = performance.now() + 15000;
  const end = steadyAt + duration * 1000;
  const expectedMarkers: string[] = [];
  let finalDocumentSeq = 0,
    documentHash = "",
    countsSql: unknown = null;
  const minimum = setInterval(() => {
    activeMin = Math.min(
      activeMin,
      sockets.slice(0, 100).filter((s) => s.readyState === WebSocket.OPEN).length,
    );
  }, 1000);
  const progress = setInterval(
    () =>
      console.log(
        JSON.stringify({
          phase: performance.now() >= steadyAt ? "steady" : "warm",
          samples: samples.length,
          errors: unexpectedErrors,
          acknowledged: confirmed.size,
          durableAcks: docAcks.length,
          openClients: sockets.slice(0, 100).filter((s) => s.readyState === WebSocket.OPEN).length,
        }),
      ),
    30000,
  );
  try {
    await Promise.all([
      ...jwt.map(async (t, index) => {
        await pause(index * 50);
        let iteration = 0;
        while (performance.now() < end && !stopping) {
          const cycle = performance.now(),
            p = index % 10 === 0 ? big : d.projects[1 + (index % 99)]!,
            mode = (index + iteration) % 20;
          if (mode < 8) {
            const r =
              mode % 2 === 0
                ? await measured("board", t, `/api/v1/boards/${p.boardId}`)
                : await measured("table", t, `/api/v1/projects/${p.projectId}/task-query`, "POST", {
                    spec,
                    limit: 50,
                  });
            if (r.status === 200) {
              if (mode % 2 === 0) BoardSnapshotSchema.parse(r.data);
              else TaskQueryPageSchema.parse(r.data);
            }
          } else if (mode < 12) {
            await measured("task", t, `/api/v1/tasks/${p.sampleTaskId}`);
          } else if (mode < 15) {
            const r = await measured(
              "search",
              t,
              "/api/v1/search?" +
                new URLSearchParams({
                  q: iteration % 2 === 0 ? "release" : "F038",
                  kind: "task",
                  projectId: p.projectId,
                  limit: "20",
                }),
            );
            if (r.status === 200) SearchResultSchema.parse(r.data);
          } else if (mode < 18) {
            await measured("page", t, `/api/v1/pages/${p.pageId}`);
          } else if (mode === 18) {
            await measured("calendar", t, `/api/v1/projects/${p.projectId}/calendar`, "POST", {
              spec,
              from: new Date().toISOString().slice(0, 10),
              to: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
              limit: 50,
            });
          } else {
            const r = await measured("gantt", t, `/api/v1/projects/${p.projectId}/gantt`, "POST", {
              spec,
              limit: 50,
            });
            if (r.status === 200) GanttPageSchema.parse(r.data);
          }
          if ((index + iteration) % 4 === 0) {
            const body = command({
              projectId: p.projectId,
              title: "F038 acknowledged mutation " + index + "-" + iteration,
            });
            attempts.push(body.commandId);
            sends.set(body.commandId, { at: performance.now(), origin: index });
            const r = await measured("create", t, "/api/v1/tasks", "POST", body);
            if (r.status === 201) {
              const task = TaskCardSchema.parse(r.data);
              confirmed.set(body.commandId, task.id);
              if (iteration % 5 === 0) {
                const repeated = await measured("create-replay", t, "/api/v1/tasks", "POST", body);
                check(
                  repeated.status === 201 && TaskCardSchema.parse(repeated.data).id === task.id,
                  "exact_cid_repeat",
                );
              }
            }
          }
          iteration++;
          await pause(Math.max(0, 5000 - (performance.now() - cycle)));
        }
      }),
      ...editors.map(async (editor, index) => {
        let n = 0;
        while (performance.now() < end && !stopping) {
          const at = performance.now(),
            marker = "F038_EDITOR_" + index + "_" + n++ + "_" + randomUUID();
          expectedMarkers.push(marker);
          insertDocumentProbe(editor.document, marker);
          await waitFor(() => Promise.resolve(!editor.provider.hasUnsyncedChanges), 15000);
          await durable(editor.provider);
          if (at >= steadyAt) docAcks.push(performance.now() - at);
          await pause(Math.max(0, 2000 - (performance.now() - at)));
        }
      }),
    ]);
    await waitFor(
      () => Promise.resolve(Array.from(confirmed.keys()).every((id) => deliveries.has(id))),
      15000,
    );
    for (const editor of editors) await durable(editor.provider);
    const text = editors[0]!.document.getXmlFragment("default").toJSON();
    await waitFor(
      () => Promise.resolve(editors.every((e) => e.document.getXmlFragment("default").toJSON() === text)),
      15000,
    );
    for (const marker of expectedMarkers) check(text.split(marker).length === 2, "exactly_one_crdt_marker");
    await transaction(async (c) => {
      const loaded = await loadDocument(c, big.pageId);
      try {
        const saved = loaded.document.getXmlFragment("default").toJSON();
        check(saved === text, "persisted_crdt_matches_all_editors");
        finalDocumentSeq = Number(loaded.seq);
        documentHash = createHash("sha256").update(saved).digest("hex");
      } finally {
        loaded.document.destroy();
      }
    });
    const ids = Array.from(confirmed.values());
    check(new Set(ids).size === ids.length, "no_duplicate_effects");
    const receipts = (
      await pool.query(
        "SELECT command_id,result->>'id' AS id FROM idempotency_records WHERE command_id=ANY($1::uuid[])",
        [attempts],
      )
    ).rows as { command_id: string; id: string }[];
    check(
      receipts.length === attempts.length && receipts.every((r) => confirmed.get(r.command_id) === r.id),
      "receipt_effect_reconciliation",
    );
    const after = Number(
      (
        await pool.query("SELECT count(*) AS n FROM tasks WHERE project_id=ANY($1::uuid[])", [
          Array.from(scopes),
        ])
      ).rows[0].n,
    );
    check(after - before === confirmed.size, "all_acknowledged_tasks_exist_once");
    const stored = Number(
      (await pool.query("SELECT count(*) AS n FROM tasks WHERE id=ANY($1::uuid[])", [ids])).rows[0].n,
    );
    check(stored === ids.length, "no_lost_acknowledged_tasks");
    const journal = Number(
      (
        await pool.query(
          `SELECT count(*) AS n FROM (
             SELECT event->>'correlationId' FROM outbox_events
             WHERE event->>'correlationId'=ANY($1::text[])
             GROUP BY event->>'correlationId' HAVING count(*)=1
           ) AS single_events`,
          [attempts],
        )
      ).rows[0].n,
    );
    check(journal === attempts.length, "one_outbox_event_each_create");
    check(
      leakedEvents === 0 && activeMin === 100 && closedSockets === 0,
      "realtime_current_scope_and_connections",
    );
    countsSql = (
      await pool.query(
        "SELECT query,calls,round(total_exec_time::numeric,2) AS total_ms,round(mean_exec_time::numeric,2) AS mean_ms,round(max_exec_time::numeric,2) AS max_ms,rows,shared_blks_hit,shared_blks_read,temp_blks_written FROM pg_stat_statements WHERE dbid=(SELECT oid FROM pg_database WHERE datname=current_database()) ORDER BY total_exec_time DESC LIMIT 25",
      )
    ).rows;
    const perEndpoint = Object.fromEntries(
      Array.from(new Set(samples.map((s) => s.kind))).map((kind) => [
        kind,
        summary(samples.filter((s) => s.kind === kind && s.phase === "steady").map((s) => s.ms)),
      ]),
    );
    const steadySamples = samples.filter((s) => s.phase === "steady");
    const result = {
      started,
      finished: new Date().toISOString(),
      syntheticDataset: {
        tasks: 100000,
        projects: 100,
        largest: 50000,
        totalTasksBefore: before,
        totalTasksAfter: after,
      },
      sessions: {
        distinctOidc: 100,
        subjects: subjects.size,
        activeWebSockets: 100,
        minimum: activeMin,
        closed: closedSockets,
        extraUnauthorizedObserver: 1,
        editors: 10,
      },
      profile: {
        warmSeconds: 15,
        steadySeconds: duration,
        thinkTimeMs: 5000,
        editIntervalMs: 2000,
        readMix: "40%board/table,20%task,15%search,15%page,10%calendar/gantt",
        writeMix: "25%cycles create task plus bounded CID replays; separate20-wayCAS",
        client: "Node HTTP+ws+real Hocuspocus, not100GUI browsers",
      },
      http: {
        samples: samples.length,
        steadySamples: steadySamples.length,
        unexpectedErrors,
        steadyRps: steadySamples.length / duration,
        perEndpoint,
        statusCounts: Object.fromEntries(
          Array.from(new Set(samples.map((s) => s.status))).map((status) => [
            status,
            samples.filter((s) => s.status === status).length,
          ]),
        ),
      },
      durable: summary(docAcks),
      deliveryDispatchToOtherClient: summary(Array.from(deliveries.values())),
      correctness: {
        casWinners: 1,
        expectedConflicts: 19,
        acknowledgedCommands: confirmed.size,
        reconciledReceipts: receipts.length,
        oneOutboxEventPerCreate: true,
        noLostAcknowledgedTasks: true,
        noDuplicateEffects: true,
        crdtMarkers: expectedMarkers.length,
        crdtUniqueMarkers: true,
        all10EditorsConverged: true,
        documentSeq: finalDocumentSeq,
        documentHash,
        reloadedDurableDocument: true,
        unauthorizedTask404: true,
        unauthorizedSearchEmpty: true,
        unauthorizedEventLeaks: 0,
      },
      sql: countsSql,
    };
    await writeFile(output, JSON.stringify(result, null, 2) + "\n", { mode: 0o600 });
    console.log(
      JSON.stringify({
        resultFile: output,
        unexpectedErrors,
        acknowledgedCommands: confirmed.size,
        crdtMarkers: expectedMarkers.length,
        activeMin,
      }),
    );
    check(unexpectedErrors === 0, "unexpected_http_errors_see_result");
  } finally {
    stopping = true;
    clearInterval(minimum);
    clearInterval(progress);
  }
}
try {
  if (process.argv[2] === "prepare") await setup();
  else if (process.argv[2] === "prepare-users") await prepareUsers();
  else if (process.argv[2] === "run") await run();
  else throw new Error("Expected prepare or run");
} catch (error) {
  await writeFile(
    ".local/evidence/load-failure.json",
    JSON.stringify(
      {
        error: error instanceof Error ? error.message : "load_failed",
        at: new Date().toISOString(),
        samples,
        acknowledged: confirmed.size,
        attempts: attempts.length,
        docAcks: summary(docAcks),
        activeMin,
        closedSockets,
        leakedEvents,
      },
      null,
      2,
    ) + "\n",
    { mode: 0o600 },
  );
  throw error;
} finally {
  stopping = true;
  for (const e of editors) e.close();
  for (const s of sockets) s.close();
  await pool.end();
}
