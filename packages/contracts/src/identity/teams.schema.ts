import { z } from "zod";
import { Id, Label, Version } from "../common.ts";

export const ColleagueSchema = z.strictObject({
  id: Id,
  name: z.string(),
  position: z.string().nullable(),
});
export const PersonProfileSchema = ColleagueSchema.extend({
  projectIds: z.array(Id),
  teams: z.array(z.strictObject({ id: Id, name: z.string() })),
});
export const TeamContactsSchema = z.strictObject({
  contacts: z.array(ColleagueSchema).max(50),
  more: z.boolean(),
});
export const TeamSchema = z.strictObject({
  id: Id,
  name: Label(80),
  ownerId: Id,
  version: Version,
  members: z.array(ColleagueSchema).max(200),
});
export const ProjectTeamSchema = z.strictObject({
  id: Id,
  name: Label(80),
  memberIds: z.array(Id).max(200),
});
const people = z
  .array(Id)
  .min(1)
  .max(200)
  .refine((ids) => new Set(ids).size === ids.length, "Участники не должны повторяться");
const roster = { name: Label(80), memberIds: people };
const target = { teamId: Id, expectedVersion: Version };
export const TeamCommandSchema = z.strictObject({
  commandId: Id,
  payload: z.discriminatedUnion("action", [
    z.strictObject({ action: z.literal("create"), ...roster }),
    z.strictObject({ action: z.literal("update"), ...target, ...roster }),
    z.strictObject({ action: z.literal("leave"), ...target }),
    z.strictObject({ action: z.literal("archive"), ...target }),
  ]),
});
export const TeamResultSchema = z.strictObject({ teamId: Id, version: Version });
export type Team = z.infer<typeof TeamSchema>;
export type Colleague = z.infer<typeof ColleagueSchema>;
export type PersonProfile = z.infer<typeof PersonProfileSchema>;
export type TeamCommand = z.infer<typeof TeamCommandSchema>;
export type ProjectTeam = z.infer<typeof ProjectTeamSchema>;
