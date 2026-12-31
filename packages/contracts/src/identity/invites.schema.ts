import { z } from "zod";
import { Id, Version } from "../common.ts";
// F-093 (docs/evidence/S01/invitations-decision.md): invitations by verified email, no tokens.
export const InvitationRoleSchema = z.enum(["member", "guest"]);
export const InvitationStateSchema = z.enum([
  "pending_account",
  "pending",
  "accepted",
  "declined",
  "revoked",
  "expired",
]);
export const DeliveryStateSchema = z.enum(["queued", "sending", "sent", "failed", "skipped"]);
export const InvitationEmailSchema = z.email().max(254);
export const CreateInvitationSchema = z.strictObject({
  commandId: Id,
  payload: z.strictObject({ email: InvitationEmailSchema, role: InvitationRoleSchema }),
});
// What the project's inviters see.
export const ProjectInvitationSchema = z.strictObject({
  id: Id,
  email: z.string(),
  role: InvitationRoleSchema,
  state: InvitationStateSchema,
  inviterId: Id,
  delivery: DeliveryStateSchema.nullable(),
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  version: Version,
});
export const RevokeInvitationSchema = z.strictObject({ commandId: Id, expectedVersion: Version });
// What the invited person sees after signing in with the verified address.
export const MyInvitationSchema = z.strictObject({
  id: Id,
  projectId: Id,
  projectName: z.string(),
  inviterName: z.string(),
  role: InvitationRoleSchema,
  expiresAt: z.iso.datetime(),
});
export const DecideInvitationSchema = z.strictObject({ commandId: Id });
export const InvitationDecisionSchema = z.strictObject({
  invitationId: Id,
  projectId: Id,
  state: z.enum(["accepted", "declined"]),
});
// Administrators see who asked for an account for which address — never the project.
export const AccountRequestSchema = z.strictObject({
  email: z.string(),
  requestedBy: Id,
  requestedAt: z.iso.datetime(),
});
export type InvitationRole = z.infer<typeof InvitationRoleSchema>;
export type InvitationState = z.infer<typeof InvitationStateSchema>;
export type CreateInvitation = z.infer<typeof CreateInvitationSchema>;
export type ProjectInvitation = z.infer<typeof ProjectInvitationSchema>;
export type RevokeInvitation = z.infer<typeof RevokeInvitationSchema>;
export type MyInvitation = z.infer<typeof MyInvitationSchema>;
export type DecideInvitation = z.infer<typeof DecideInvitationSchema>;
export type AccountRequest = z.infer<typeof AccountRequestSchema>;
