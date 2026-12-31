import { z } from "zod";
import { Id, Version, Label, nonEmpty } from "../common.ts";
// F-007: project roles and capabilities (docs/evidence/S01/roles-decision.md, permissions.md).
export const CapabilitySchema = z.enum([
  "read",
  "create",
  "edit_fields",
  "change_status",
  "manage_structure",
  "comment",
  "attach",
  "invite",
  "manage_members",
  "share",
  "export",
  "administer",
]);
export const ProjectRoleSchema = z.enum(["manager", "member", "guest"]);
// A manager may give a member these extra rights...
export const MemberGrantSchema = z.enum(["invite", "share", "export"]);
// ...or take these away (S00 "viewer" became a member without create/edit/status/structure).
export const MemberDenySchema = z.enum([
  "create",
  "edit_fields",
  "change_status",
  "manage_structure",
  "comment",
  "attach",
]);
export const PositionSchema = Label(120);
export const MemberSchema = z.strictObject({
  userId: Id,
  name: z.string(),
  role: ProjectRoleSchema,
  // Shown position: the project one if set, otherwise the profile one.
  position: z.string().nullable(),
  projectPosition: z.string().nullable(),
  granted: z.array(MemberGrantSchema),
  denied: z.array(MemberDenySchema),
  // A disabled account stays listed but does not count as an active manager.
  active: z.boolean(),
  version: Version,
});
export const UpdateMemberSchema = z.strictObject({
  commandId: Id,
  expectedVersion: Version,
  payload: z
    .strictObject({
      role: ProjectRoleSchema.optional(),
      granted: z.array(MemberGrantSchema).max(3).optional(),
      denied: z.array(MemberDenySchema).max(6).optional(),
      position: PositionSchema.nullable().optional(),
    })
    .refine(nonEmpty, "At least one field is required"),
});
export const RemoveMemberSchema = z.strictObject({ commandId: Id, expectedVersion: Version });
// An administrator restores leadership of a project that has no active manager, without seeing it.
export const AssignManagerSchema = z.strictObject({
  commandId: Id,
  payload: z.strictObject({ userId: Id, reason: Label(500) }),
});
export const UnmanagedProjectSchema = z.strictObject({ projectId: Id });
export type Capability = z.infer<typeof CapabilitySchema>;
export type ProjectRole = z.infer<typeof ProjectRoleSchema>;
export type MemberGrant = z.infer<typeof MemberGrantSchema>;
export type MemberDeny = z.infer<typeof MemberDenySchema>;
export type Member = z.infer<typeof MemberSchema>;
export type UpdateMember = z.infer<typeof UpdateMemberSchema>;
export type RemoveMember = z.infer<typeof RemoveMemberSchema>;
export type AssignManager = z.infer<typeof AssignManagerSchema>;
