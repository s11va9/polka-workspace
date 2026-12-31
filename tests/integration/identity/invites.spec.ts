import { it, expect, afterAll } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import { pool } from "@polka/db";
import { MyInvitationSchema, ProjectInvitationSchema, ProjectSchema, z } from "@polka/contracts";
import { deliverInvitation, expireInvitations } from "../../../packages/identity-port/src/index.js";
import {
  request,
  token,
  FIXTURES,
  scratchProject,
  dropScratchProject,
  withGlobalRole,
  command,
  waitFor,
} from "../../helpers.js";
import { scratchAccount } from "../../keycloak-admin.js";
import { waitForMail } from "../../mail.js";
import { commitWhileWaiting } from "./locks.js";
afterAll(() => pool.end());
// F-093 (docs/evidence/S01/invitations-decision.md): invitations by verified email, no tokens.
const address = () => `invitee-${randomBytes(4).toString("hex")}@polka.test`;
const invite = (jwt: string, projectId: string, email: string, role = "member") =>
  request(`/api/v1/projects/${projectId}/invitations`, jwt, "POST", command({ email, role }));
const answer = (jwt: string, id: string, decision: "accept" | "decline") =>
  request(`/api/v1/invitations/${id}/${decision}`, jwt, "POST", { commandId: randomUUID() });
const mine = async (jwt: string) =>
  z.array(MyInvitationSchema).parse(await (await request("/api/v1/invitations", jwt)).json());
// Rows written directly, without an outbox event, so the running worker never picks them up.
async function seedInvitation(projectId: string, inviter: string, state: string) {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO invitations(id,organization_id,project_id,inviter_id,email,role,state,expires_at,decided_at)
     VALUES($1,$2,$3,$4,$5,'member',$6,now()+interval '1 day',CASE WHEN $6 IN ('pending','pending_account') THEN NULL ELSE now() END)`,
    [id, FIXTURES.organization, projectId, inviter, address(), state],
  );
  await pool.query("INSERT INTO invitation_deliveries(invitation_id) VALUES($1)", [id]);
  return id;
}
async function created(response: Response) {
  expect(response.status).toBe(201);
  return ProjectInvitationSchema.parse(await response.json());
}
it("invites an address without an account, mails it without the project and asks administrators for the account only", async () => {
  const scratch = await scratchProject([[FIXTURES.alice, "manager"]]);
  const email = address();
  const alice = await token("alice");
  const previous = (await pool.query("SELECT browser_language FROM users WHERE id=$1", [FIXTURES.alice]))
    .rows[0];
  try {
    expect((await request("/api/v1/me/browser-language", alice, "POST", { language: "ru" })).status).toBe(
      200,
    );
    const invitation = await created(await invite(alice, scratch.projectId, email));
    expect(invitation).toMatchObject({ email, role: "member", state: "pending_account" });
    expect(Date.parse(invitation.expiresAt) - Date.now()).toBeGreaterThan(6.9 * 24 * 3600 * 1000);
    const mail = await waitForMail(email, /Приглашение/);
    const project = await pool.query<{ name: string }>("SELECT name FROM projects WHERE id=$1", [
      scratch.projectId,
    ]);
    expect(mail.text).toContain("/invitations");
    expect(mail.text).toContain("Учётной записи для этого адреса пока нет");
    expect(mail.text).not.toContain(project.rows[0]!.name);
    expect(mail.text).not.toContain(scratch.projectId);
    await waitFor(async () => {
      const list = z
        .array(ProjectInvitationSchema)
        .parse(await (await request(`/api/v1/projects/${scratch.projectId}/invitations`, alice)).json());
      return list.find((i) => i.id === invitation.id)?.delivery === "sent";
    });
    await withGlobalRole(FIXTURES.eve, "admin", async () => {
      const response = await request("/api/v1/admin/account-requests", await token("eve"));
      const requests = (await response.json()) as { email: string; requestedBy: string }[];
      expect(requests).toContainEqual(expect.objectContaining({ email, requestedBy: FIXTURES.alice }));
      expect(JSON.stringify(requests)).not.toContain(scratch.projectId);
    });
    // The administrator creates the account; at its first sign-in the invitation waits for an answer.
    const account = await scratchAccount({ email });
    try {
      const list = await mine(account.token);
      expect(list).toEqual([
        expect.objectContaining({
          id: invitation.id,
          projectId: scratch.projectId,
          projectName: project.rows[0]!.name,
        }),
      ]);
      expect((await answer(account.token, invitation.id, "accept")).status).toBe(200);
      const shelf = z
        .array(ProjectSchema)
        .parse(await (await request("/api/v1/projects", account.token)).json());
      expect(shelf.find((p) => p.id === scratch.projectId)?.role).toBe("member");
      // Repeating the answer is harmless and creates nothing new.
      expect((await answer(account.token, invitation.id, "accept")).status).toBe(200);
      const members = await pool.query(
        "SELECT count(*)::int AS n FROM project_members WHERE project_id=$1 AND user_id=$2",
        [scratch.projectId, account.id],
      );
      expect(members.rows[0].n).toBe(1);
      await withGlobalRole(FIXTURES.eve, "admin", async () => {
        const requests = (await (
          await request("/api/v1/admin/account-requests", await token("eve"))
        ).json()) as {
          email: string;
        }[];
        expect(requests.map((r) => r.email)).not.toContain(email);
      });
      const journal = await pool.query(
        "SELECT action FROM audit_log WHERE object_id=$1 ORDER BY occurred_at",
        [invitation.id],
      );
      expect(journal.rows.map((r) => r.action)).toEqual(["invitation.created", "invitation.accepted"]);
    } finally {
      await account.remove();
    }
  } finally {
    await pool.query("UPDATE users SET browser_language=$2 WHERE id=$1", [
      FIXTURES.alice,
      previous.browser_language,
    ]);
    await dropScratchProject(scratch.projectId);
  }
});
it.each([
  ["en", "Project invitation from Polka", "Sign in with this email address"],
  ["ru", "Приглашение в Полку", "Войдите с этим адресом"],
  ["zh-CN", "波尔卡项目邀请", "请使用此邮箱登录"],
] as const)(
  "sends the invitation to the verified recipient in %s without disclosing project details",
  async (language, subject, action) => {
    const scratch = await scratchProject([[FIXTURES.alice, "manager"]]);
    const recipient = await scratchAccount();
    try {
      const me = await (await request("/api/v1/me", recipient.token)).json();
      expect(
        (await request("/api/v1/me/browser-language", recipient.token, "POST", { language: "ru" })).status,
      ).toBe(200);
      if (language !== "ru")
        expect(
          (await request("/api/v1/me", recipient.token, "PATCH", command({ language }, me.version))).status,
        ).toBe(200);
      const invitation = await created(
        await invite(await token("alice"), scratch.projectId, recipient.email),
      );
      const mail = await waitForMail(recipient.email);
      expect(mail.subject).toBe(subject);
      expect(mail.text).toContain(action);
      expect(mail.text).toContain(" UTC");
      expect(mail.text).toContain("/invitations");
      expect(mail.text).not.toContain(invitation.id);
      expect(mail.text).not.toContain(scratch.projectId);
    } finally {
      await recipient.remove();
      await dropScratchProject(scratch.projectId);
    }
  },
);
it("lets only the verified recipient answer and turns concurrent accepts into one membership", async () => {
  const scratch = await scratchProject([[FIXTURES.alice, "manager"]]);
  const recipient = await scratchAccount();
  const stranger = await scratchAccount();
  try {
    await request("/api/v1/me", recipient.token);
    const alice = await token("alice");
    const invitation = await created(await invite(alice, scratch.projectId, recipient.email, "guest"));
    expect(invitation.state).toBe("pending");
    expect(Date.parse(invitation.expiresAt) - Date.now()).toBeLessThan(72.1 * 3600 * 1000);
    expect(await mine(stranger.token)).toEqual([]);
    expect((await answer(stranger.token, invitation.id, "accept")).status).toBe(404);
    const results = await Promise.all([
      answer(recipient.token, invitation.id, "accept"),
      answer(recipient.token, invitation.id, "accept"),
    ]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    const members = await pool.query("SELECT role FROM project_members WHERE project_id=$1 AND user_id=$2", [
      scratch.projectId,
      recipient.id,
    ]);
    expect(members.rows).toEqual([{ role: "guest" }]);
    expect((await answer(recipient.token, invitation.id, "decline")).status).toBe(409);
  } finally {
    await dropScratchProject(scratch.projectId);
    await recipient.remove();
    await stranger.remove();
  }
});
it("lets only those with the invite right invite, never a member twice, and limits resends", async () => {
  const scratch = await scratchProject([
    [FIXTURES.alice, "manager"],
    [FIXTURES.bob, "member"],
  ]);
  try {
    const [alice, bob, eve] = await Promise.all([token("alice"), token("bob"), token("eve")]);
    await request("/api/v1/me", bob);
    const email = address();
    expect((await invite(bob, scratch.projectId, email)).status).toBe(403);
    expect((await invite(eve, scratch.projectId, email)).status).toBe(404);
    expect((await invite(alice, scratch.projectId, email, "manager")).status).toBe(400);
    expect((await invite(alice, scratch.projectId, "bob@polka.test")).status).toBe(409);
    await pool.query("UPDATE project_members SET granted='{invite}' WHERE project_id=$1 AND user_id=$2", [
      scratch.projectId,
      FIXTURES.bob,
    ]);
    const byBob = command({ email, role: "member" });
    const path = `/api/v1/projects/${scratch.projectId}/invitations`;
    const first = await created(await request(path, bob, "POST", byBob));
    // A retry of the same command returns the stored result while the right lasts.
    expect((await request(path, bob, "POST", byBob)).status).toBe(201);
    expect((await invite(alice, scratch.projectId, email)).status).toBe(429);
    await pool.query("UPDATE invitations SET created_at=created_at-interval '2 minutes' WHERE id=$1", [
      first.id,
    ]);
    const second = await created(await invite(alice, scratch.projectId, email, "guest"));
    const states = await pool.query(
      "SELECT id,state FROM invitations WHERE project_id=$1 AND email=$2 ORDER BY created_at",
      [scratch.projectId, email],
    );
    expect(states.rows).toEqual([
      { id: first.id, state: "revoked" },
      { id: second.id, state: "pending_account" },
    ]);
    await pool.query("UPDATE project_members SET granted='{}' WHERE project_id=$1 AND user_id=$2", [
      scratch.projectId,
      FIXTURES.bob,
    ]);
    expect((await request(path, bob, "POST", byBob)).status).toBe(403);
  } finally {
    await dropScratchProject(scratch.projectId);
  }
});
it("stops an invitation when it is revoked, declined, expired, the project archived or the inviter loses the right", async () => {
  const scratch = await scratchProject([
    [FIXTURES.alice, "manager"],
    [FIXTURES.bob, "member", { granted: ["invite"] }],
  ]);
  const people = await Promise.all([scratchAccount(), scratchAccount(), scratchAccount(), scratchAccount()]);
  try {
    for (const p of people) await request("/api/v1/me", p.token);
    const [alice, bob] = await Promise.all([token("alice"), token("bob")]);
    const [revoked, declined, expired, lost] = await Promise.all(
      people.map(async (p, i) => created(await invite(i === 3 ? bob : alice, scratch.projectId, p.email))),
    );
    // Revoked by the inviter.
    const revoke = await request(
      `/api/v1/projects/${scratch.projectId}/invitations/${revoked!.id}/revoke`,
      alice,
      "POST",
      { commandId: randomUUID(), expectedVersion: revoked!.version },
    );
    expect(revoke.status).toBe(200);
    expect((await answer(people[0]!.token, revoked!.id, "accept")).status).toBe(409);
    // Declined by the recipient.
    expect((await answer(people[1]!.token, declined!.id, "decline")).status).toBe(200);
    expect((await answer(people[1]!.token, declined!.id, "accept")).status).toBe(409);
    // Expired: refused at once, and the scheduled job closes it as the system.
    await pool.query("UPDATE invitations SET expires_at=created_at+interval '1 second' WHERE id=$1", [
      expired!.id,
    ]);
    await new Promise((resolve) => setTimeout(resolve, 1100));
    expect((await answer(people[2]!.token, expired!.id, "accept")).status).toBe(409);
    expect(await expireInvitations()).toBeGreaterThanOrEqual(1);
    const closed = await pool.query(
      "SELECT i.state,a.actor_type FROM invitations i JOIN audit_log a ON a.object_id=i.id AND a.action='invitation.expired' WHERE i.id=$1",
      [expired!.id],
    );
    expect(closed.rows).toEqual([{ state: "expired", actor_type: "system" }]);
    // The inviter lost the right between sending and accepting.
    await pool.query("UPDATE project_members SET granted='{}' WHERE project_id=$1 AND user_id=$2", [
      scratch.projectId,
      FIXTURES.bob,
    ]);
    expect((await answer(people[3]!.token, lost!.id, "accept")).status).toBe(409);
    // An archived project accepts nobody.
    await pool.query("UPDATE project_members SET granted='{invite}' WHERE project_id=$1 AND user_id=$2", [
      scratch.projectId,
      FIXTURES.bob,
    ]);
    await pool.query("UPDATE projects SET archived_at=now() WHERE id=$1", [scratch.projectId]);
    expect((await answer(people[3]!.token, lost!.id, "accept")).status).toBe(409);
    expect(await mine(people[3]!.token)).toEqual([]);
    const members = await pool.query("SELECT count(*)::int AS n FROM project_members WHERE project_id=$1", [
      scratch.projectId,
    ]);
    expect(members.rows[0].n).toBe(2);
  } finally {
    await dropScratchProject(scratch.projectId);
    for (const p of people) await p.remove();
  }
});
it("delivers mail only for live invitations of an allowed inviter and journals a final failure", async () => {
  const scratch = await scratchProject([
    [FIXTURES.alice, "manager"],
    [FIXTURES.bob, "member"],
  ]);
  const seed = (inviter: string, state: string) => seedInvitation(scratch.projectId, inviter, state);
  const sent: string[] = [];
  const send = async (mail: { to: string }) => {
    sent.push(mail.to);
  };
  try {
    expect(await deliverInvitation(await seed(FIXTURES.alice, "revoked"), send, "https://polka.test")).toBe(
      "skipped",
    );
    expect(await deliverInvitation(await seed(FIXTURES.bob, "pending"), send, "https://polka.test")).toBe(
      "skipped",
    );
    expect(sent).toEqual([]);
    const live = await seed(FIXTURES.alice, "pending");
    expect(await deliverInvitation(live, send, "https://polka.test")).toBe("sent");
    expect(sent).toHaveLength(1);
    const failing = await seed(FIXTURES.alice, "pending");
    const broken = async () => {
      throw new Error("smtp down");
    };
    for (let attempt = 1; attempt < 5; attempt++)
      await expect(deliverInvitation(failing, broken, "https://polka.test")).rejects.toThrow("retry");
    expect(await deliverInvitation(failing, broken, "https://polka.test")).toBe("failed");
    // A final failure stays final: a repeated job sends nothing and journals nothing new.
    expect(await deliverInvitation(failing, send, "https://polka.test")).toBe("failed");
    expect(sent).toHaveLength(1);
    const journal = await pool.query("SELECT actor_type,action FROM audit_log WHERE object_id=$1", [failing]);
    expect(journal.rows).toEqual([{ actor_type: "system", action: "mail.delivery_failed" }]);
    const attempts = await pool.query("SELECT attempts FROM invitation_deliveries WHERE invitation_id=$1", [
      failing,
    ]);
    expect(attempts.rows[0].attempts).toBe(5);
  } finally {
    await dropScratchProject(scratch.projectId);
  }
});
it("sends an invitation's mail once to concurrent workers and takes over a claim left by a dead one", async () => {
  const scratch = await scratchProject([[FIXTURES.alice, "manager"]]);
  const sent: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const slow = async (mail: { to: string }) => {
    sent.push(mail.to);
    await gate;
  };
  try {
    const id = await seedInvitation(scratch.projectId, FIXTURES.alice, "pending");
    const first = deliverInvitation(id, slow, "https://polka.test");
    await waitFor(async () => sent.length === 1);
    // While the first worker is sending, every other job finds the claim.
    const others = await Promise.all([1, 2, 3].map(() => deliverInvitation(id, slow, "https://polka.test")));
    expect(others).toEqual(["busy", "busy", "busy"]);
    release();
    expect(await first).toBe("sent");
    expect(await deliverInvitation(id, slow, "https://polka.test")).toBe("sent");
    expect(sent).toHaveLength(1);
    // A claim older than the lease belongs to a worker that died while sending.
    const orphan = await seedInvitation(scratch.projectId, FIXTURES.alice, "pending");
    await pool.query(
      "UPDATE invitation_deliveries SET state='sending',last_attempt_at=now()-interval '10 minutes' WHERE invitation_id=$1",
      [orphan],
    );
    expect(await deliverInvitation(orphan, slow, "https://polka.test")).toBe("sent");
    expect(sent).toHaveLength(2);
  } finally {
    release();
    await dropScratchProject(scratch.projectId);
  }
});
it("decides an invitation with the recipient and inviter as they are after waiting for the locks", async () => {
  const inviter = await scratchAccount();
  await request("/api/v1/me", inviter.token);
  const scratch = await scratchProject([[inviter.id, "manager"]]);
  const recipients: Awaited<ReturnType<typeof scratchAccount>>[] = [];
  try {
    // Each case: the invitation is live; another transaction holds the project and changes one fact
    // without committing; the accept authenticates, waits for the project, and sees the change.
    const attempt = async (
      change: (recipient: { id: string; token: string }) => string,
      expected: number,
    ) => {
      const recipient = await scratchAccount();
      recipients.push(recipient);
      await request("/api/v1/me", recipient.token);
      const invitation = await created(await invite(inviter.token, scratch.projectId, recipient.email));
      const response = await commitWhileWaiting(
        async (c) => {
          await c.query("SELECT 1 FROM projects WHERE id=$1 FOR UPDATE", [scratch.projectId]);
          await c.query(change(recipient));
        },
        () => answer(recipient.token, invitation.id, "accept"),
      );
      expect(response.status).toBe(expected);
      const member = await pool.query("SELECT 1 FROM project_members WHERE project_id=$1 AND user_id=$2", [
        scratch.projectId,
        recipient.id,
      ]);
      expect(member.rowCount).toBe(0);
    };
    const sid = (token: string) =>
      (JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString()) as { sid: string }).sid;
    await attempt((r) => `UPDATE users SET enabled=false WHERE id='${r.id}'`, 401);
    await attempt(
      (r) => `INSERT INTO revoked_sessions(sid,expires_at) VALUES('${sid(r.token)}',now()+interval '1 hour')`,
      401,
    );
    await attempt((r) => `UPDATE users SET email='moved-${randomUUID()}@polka.test' WHERE id='${r.id}'`, 404);
    await attempt((r) => `UPDATE users SET email_verified=false WHERE id='${r.id}'`, 404);
    await attempt(() => `UPDATE users SET enabled=false WHERE id='${inviter.id}'`, 409);
  } finally {
    await pool.query("UPDATE users SET enabled=true WHERE id=$1", [inviter.id]);
    await dropScratchProject(scratch.projectId);
    for (const r of recipients) await r.remove();
    await inviter.remove();
  }
});
