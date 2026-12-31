import { DomainError } from "@polka/kernel";
import type { InvitationState } from "@polka/contracts";
// F-093 rules (docs/evidence/S01/invitations-decision.md). Pure: times are passed in.
const HOUR = 3600 * 1000;
export const isLive = (state: InvitationState) => state === "pending" || state === "pending_account";
// 72 hours when the address already has an account, 7 days while an administrator has to create one.
export function expiresAt(state: "pending" | "pending_account", now: Date) {
  return new Date(now.getTime() + (state === "pending" ? 72 : 7 * 24) * HOUR);
}
// Protection against mail flooding: one invitation per project and address per minute.
export const RESEND_COOLDOWN_MS = 60 * 1000;
export function assertCooldown(lastSentAt: Date | undefined, now: Date) {
  if (lastSentAt && now.getTime() - lastSentAt.getTime() < RESEND_COOLDOWN_MS)
    throw new DomainError("rate_limited", 429, "Повторно отправить приглашение можно через минуту");
}
export function assertAnswerable(state: InvitationState, expires: Date, now: Date) {
  if (!isLive(state)) throw new DomainError("conflict", 409, "Приглашение больше не действует");
  if (expires.getTime() <= now.getTime()) throw new DomainError("conflict", 409, "Срок приглашения истёк");
}
