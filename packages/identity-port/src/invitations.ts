import { pool, transaction } from "@polka/db";
import { SYSTEM_ACTOR } from "@polka/kernel";
import type { Language, LanguagePreference, ProjectRole } from "@polka/contracts";
import { deliveryLanguage } from "./language.js";
import { capabilities } from "./policy.js";
import { journal } from "./journal.js";
// F-093, the worker's side. Every delivery attempt re-checks the invitation and the inviter's current
// right to invite. The mail names the inviter but not the project: a mistyped address learns nothing
// about the project. Events without a person — delivery
// failure, expiry — are written by the system actor.
//
// One worker at a time sends an invitation's mail: it claims the delivery row ('sending') in a short
// transaction, sends outside it and records the outcome. A concurrent or repeated job finds the claim or
// a final state (sent, failed, skipped) and sends nothing. A claim older than CLAIM_LEASE belongs to a
// worker that died and is taken over. Mail is at least once, not exactly once: a worker that dies after
// the SMTP server accepted the mail but before recording it sends it again after the lease.
export type InvitationMail = { to: string; subject: string; text: string };
export type DeliveryOutcome = "sent" | "skipped" | "failed" | "busy";
const MAX_ATTEMPTS = 5;
// Longer than one SMTP exchange can take (apps/worker/src/mail.ts caps it at about a minute).
const CLAIM_LEASE = "5 minutes";
type Row = {
  organization_id: string;
  email: string;
  state: string;
  expires_at: Date;
  inviter_name: string;
  interface_language: LanguagePreference;
  browser_language: Language | null;
  recipient_language: LanguagePreference | null;
  recipient_browser: Language | null;
  inviter_enabled: boolean;
  role: ProjectRole | null;
  granted: string[] | null;
  denied: string[] | null;
  archived: boolean;
  delivery: string;
  claimed: boolean;
};
function invitationMessage(row: Row, origin: string) {
  const language = deliveryLanguage(
    row.recipient_language
      ? { interface_language: row.recipient_language, browser_language: row.recipient_browser }
      : undefined,
    deliveryLanguage(row),
  );
  const link = new URL("/invitations", origin).href;
  const pending = row.state === "pending_account";
  const until =
    row.expires_at.toLocaleString(language, {
      timeZone: "UTC",
      year: "numeric",
      day: "numeric",
      month: "long",
      hour: "2-digit",
      minute: "2-digit",
    }) + " UTC";
  if (language === "en")
    return {
      subject: "Project invitation from Polka",
      text: [
        "Hello,",
        "",
        `${row.inviter_name} invited you to a project in Polka.`,
        pending
          ? "There is no account for this email address yet. An administrator has received a request to create one. Once it is ready, sign in with this address to respond to the invitation."
          : "Sign in with this email address to view the invitation and respond.",
        link,
        "",
        `This invitation expires on ${until}.`,
        "If you were not expecting this invitation, you can ignore this email.",
      ].join("\n"),
    };
  if (language === "zh-CN")
    return {
      subject: "波尔卡项目邀请",
      text: [
        "你好！",
        "",
        `${row.inviter_name} 邀请你加入波尔卡中的一个项目。`,
        pending
          ? "此邮箱尚未关联账号。管理员已收到创建账号的请求。账号开通后，请使用此邮箱登录并回复邀请。"
          : "请使用此邮箱登录，查看并回复邀请。",
        link,
        "",
        `邀请有效期至 ${until}。`,
        "如果你不认识邀请人，可以忽略这封邮件。",
      ].join("\n"),
    };
  return {
    subject: "Приглашение в Полку",
    text: [
      "Здравствуйте!",
      "",
      `${row.inviter_name} приглашает вас в проект в Полке.`,
      pending
        ? "Учётной записи для этого адреса пока нет. Администратор получил запрос на её создание. Когда запись будет готова, войдите с этим адресом и ответьте на приглашение."
        : "Войдите с этим адресом, чтобы посмотреть приглашение и ответить на него.",
      link,
      "",
      `Приглашение действует до ${until}.`,
      "Если вы не ждали этого письма, просто проигнорируйте его.",
    ].join("\n"),
  };
}
// send is null when no SMTP server is configured: the invitation stays visible in the application.
// Throws to ask the queue for a retry; after MAX_ATTEMPTS the failure is final and journalled.
export async function deliverInvitation(
  id: string,
  send: ((mail: InvitationMail) => Promise<void>) | null,
  origin: string,
): Promise<DeliveryOutcome> {
  const claim = await transaction(async (c) => {
    const r = await c.query<Row>(
      `SELECT i.organization_id,i.email,i.state,i.expires_at,u.name AS inviter_name,u.enabled AS inviter_enabled,
         u.interface_language,u.browser_language,
         recipient.interface_language AS recipient_language,recipient.browser_language AS recipient_browser,
         m.role,m.granted,m.denied,p.archived_at IS NOT NULL AS archived,d.state AS delivery,
         d.state='sending' AND d.last_attempt_at > now()-interval '${CLAIM_LEASE}' AS claimed
       FROM invitation_deliveries d JOIN invitations i ON i.id=d.invitation_id JOIN users u ON u.id=i.inviter_id
         JOIN projects p ON p.id=i.project_id
         LEFT JOIN users recipient ON recipient.organization_id=i.organization_id AND recipient.email=i.email
           AND recipient.email_verified AND recipient.enabled
         LEFT JOIN project_members m ON m.project_id=i.project_id AND m.user_id=i.inviter_id
       WHERE d.invitation_id=$1 FOR UPDATE OF d`,
      [id],
    );
    const row = r.rows[0];
    if (!row) return "skipped" as const;
    if (row.delivery === "sent" || row.delivery === "failed" || row.delivery === "skipped")
      return row.delivery;
    if (row.claimed) return "busy" as const;
    const live = (row.state === "pending" || row.state === "pending_account") && row.expires_at > new Date();
    const allowed =
      row.inviter_enabled &&
      row.role !== null &&
      capabilities(row.role, row.granted ?? [], row.denied ?? [], row.archived).includes("invite");
    if (!live || !allowed || !send) {
      if (!send) console.error("invitation_mail_not_configured");
      await c.query("UPDATE invitation_deliveries SET state='skipped' WHERE invitation_id=$1", [id]);
      return "skipped" as const;
    }
    await c.query(
      "UPDATE invitation_deliveries SET state='sending',last_attempt_at=now() WHERE invitation_id=$1",
      [id],
    );
    return row;
  });
  if (typeof claim === "string") return claim;
  try {
    await send!({ to: claim.email, ...invitationMessage(claim, origin) });
  } catch {
    const final = await transaction(async (c) => {
      const attempts = (
        await c.query<{ attempts: number }>(
          "UPDATE invitation_deliveries SET attempts=attempts+1,state=CASE WHEN attempts+1>=$2 THEN 'failed' ELSE 'queued' END WHERE invitation_id=$1 RETURNING attempts",
          [id, MAX_ATTEMPTS],
        )
      ).rows[0]!.attempts;
      if (attempts < MAX_ATTEMPTS) return false;
      await journal(c, {
        organizationId: claim.organization_id,
        actor: SYSTEM_ACTOR,
        action: "mail.delivery_failed",
        objectType: "invitation",
        objectId: id,
      });
      return true;
    });
    if (!final) throw new Error("invitation_mail_retry");
    console.error("invitation_mail_failed");
    return "failed";
  }
  await pool.query(
    "UPDATE invitation_deliveries SET state='sent',attempts=attempts+1,sent_at=now() WHERE invitation_id=$1",
    [id],
  );
  return "sent";
}
// Closes invitations whose time ran out, in batches, each with a journal entry by the system actor.
// Accept checks the expiry itself, so a late run never lets an old invitation through.
export async function expireInvitations() {
  let expired = 0;
  for (;;) {
    const batch = await transaction(async (c) => {
      const r = await c.query<{ id: string; organization_id: string }>(
        "UPDATE invitations SET state='expired',decided_at=now(),version=version+1 WHERE id IN (SELECT id FROM invitations WHERE state IN ('pending','pending_account') AND expires_at<=now() ORDER BY expires_at LIMIT 500 FOR UPDATE SKIP LOCKED) RETURNING id,organization_id",
      );
      for (const row of r.rows)
        await journal(c, {
          organizationId: row.organization_id,
          actor: SYSTEM_ACTOR,
          action: "invitation.expired",
          objectType: "invitation",
          objectId: row.id,
        });
      return r.rows.length;
    });
    expired += batch;
    if (batch < 500) return expired;
  }
}
