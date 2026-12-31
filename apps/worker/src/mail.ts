import { NotificationTransportError, type NotificationMail } from "@polka/notification-delivery";
import nodemailer from "nodemailer";
import type { InvitationMail } from "@polka/identity-port";
// SMTP transport from SMTP_HOST/SMTP_PORT/SMTP_FROM (Mailpit on the stands until a corporate SMTP):
// SMTP_SECURE=1 for implicit TLS, SMTP_USER/SMTP_PASSWORD when the server needs a login. Without
// SMTP_HOST nothing is sent and invitations stay visible in the application only.
export function mailSender(environment: Record<string, string | undefined>) {
  if (!environment.SMTP_HOST) return null;
  const transport = nodemailer.createTransport({
    host: environment.SMTP_HOST,
    port: Number(environment.SMTP_PORT ?? 25),
    secure: environment.SMTP_SECURE === "1",
    requireTLS: environment.SMTP_REQUIRE_TLS === "1",
    // One exchange stays well inside the delivery claim lease (5 minutes, identity-port).
    connectionTimeout: 20_000,
    greetingTimeout: 20_000,
    socketTimeout: 60_000,
    ...(environment.SMTP_USER
      ? { auth: { user: environment.SMTP_USER, pass: environment.SMTP_PASSWORD ?? "" } }
      : {}),
  });
  const from = environment.SMTP_FROM ?? "Polka <polka@localhost>";
  return async (mail: InvitationMail) => {
    await transport.sendMail({ from, to: mail.to, subject: mail.subject, text: mail.text });
  };
}

// Notifications keep a stable Message-ID and distinguish provably pre-acceptance SMTP failures.
export function notificationMailSender(environment: Record<string, string | undefined>) {
  if (!environment.SMTP_HOST) return null;
  const transport = nodemailer.createTransport({
    host: environment.SMTP_HOST,
    port: Number(environment.SMTP_PORT ?? 25),
    secure: environment.SMTP_SECURE === "1",
    requireTLS: environment.SMTP_REQUIRE_TLS === "1",
    connectionTimeout: 20000,
    greetingTimeout: 20000,
    socketTimeout: 60000,
    ...(environment.SMTP_USER
      ? { auth: { user: environment.SMTP_USER, pass: environment.SMTP_PASSWORD ?? "" } }
      : {}),
  });
  return async (mail: NotificationMail) => {
    try {
      await transport.sendMail({ ...mail, from: environment.SMTP_FROM ?? "Polka <polka@localhost>" });
    } catch (error) {
      const e = error as { code?: string; command?: string; responseCode?: number; syscall?: string };
      const safe =
        ["EDNS", "EAUTH", "EENVELOPE"].includes(e.code ?? "") ||
        e.syscall === "connect" ||
        (typeof e.responseCode === "number" && e.responseCode >= 400 && e.responseCode < 600);
      throw new NotificationTransportError(safe);
    }
  };
}
