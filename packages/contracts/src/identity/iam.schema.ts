import { z } from "zod";
import { Id, Version, nonEmpty, LanguageSchema } from "../common.ts";
import { PositionSchema } from "./acl.schema.ts";
// F-005: global roles and account type live in the application database, not in tokens.
export const GlobalRoleSchema = z.enum(["superuser", "admin", "user"]);
export const AccountTypeSchema = z.enum(["internal", "external"]);
export const LanguagePreferenceSchema = z.enum(["auto", ...LanguageSchema.options]);
export type LanguagePreference = z.infer<typeof LanguagePreferenceSchema>;
export const BrowserLanguageSchema = z.strictObject({ language: LanguageSchema });
export const ProfileSchema = z.object({
  id: Id,
  name: z.string(),
  organizationId: Id,
  globalRole: GlobalRoleSchema,
  accountType: AccountTypeSchema,
  email: z.string().nullable(),
  position: z.string().nullable(),
  // Old idempotency records don't contain a preference.
  language: LanguagePreferenceSchema.default("auto"),
  version: Version,
});
export const UpdateProfileSchema = z.strictObject({
  commandId: Id,
  expectedVersion: Version,
  payload: z
    .strictObject({
      position: PositionSchema.nullable().optional(),
      language: LanguagePreferenceSchema.optional(),
    })
    .refine(nonEmpty, "At least one field is required"),
});
// What administrators see about people: no projects, no content.
export const AdminUserSchema = z.strictObject({
  id: Id,
  name: z.string(),
  email: z.string().nullable(),
  globalRole: GlobalRoleSchema,
  accountType: AccountTypeSchema,
  enabled: z.boolean(),
  version: Version,
  createdAt: z.iso.datetime(),
});
export const UpdateUserSchema = z.strictObject({
  commandId: Id,
  expectedVersion: Version,
  payload: z
    .strictObject({
      enabled: z.boolean().optional(),
      globalRole: GlobalRoleSchema.optional(),
      accountType: AccountTypeSchema.optional(),
    })
    .refine(nonEmpty, "At least one field is required"),
});
// Journal entry: type, time, author and object IDs only — never names, text or content.
export const AuditEntrySchema = z.strictObject({
  id: Id,
  occurredAt: z.iso.datetime(),
  actorType: z.enum(["user", "system"]),
  actorId: Id.nullable(),
  action: z.string(),
  objectType: z.string(),
  objectId: Id,
  targetUserId: Id.nullable(),
  correlationId: Id.nullable(),
  reason: z.string().nullable(),
});
export const AuditPageSchema = z.strictObject({
  entries: z.array(AuditEntrySchema),
  next: z.string().nullable(),
});
export type GlobalRole = z.infer<typeof GlobalRoleSchema>;
export type AccountType = z.infer<typeof AccountTypeSchema>;
export type Profile = z.infer<typeof ProfileSchema>;
export type UpdateProfile = z.infer<typeof UpdateProfileSchema>;
export type AdminUser = z.infer<typeof AdminUserSchema>;
export type UpdateUser = z.infer<typeof UpdateUserSchema>;
export type AuditEntry = z.infer<typeof AuditEntrySchema>;
