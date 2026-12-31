import { z } from "zod";
import { Id } from "../common.ts";

const Version = z.number().int().min(0).max(2147483647);
const Review = z.strictObject({
  decision: z.enum(["pending", "accepted", "changes_requested"]),
  criterion: z.string().trim().min(1).max(2000),
  actual: z.string().trim().min(1).max(2000).nullable(),
  evidenceUrl: z
    .url({ protocol: /^https?$/ })
    .max(2000)
    .nullable(),
});
export const SubmitMilestoneReviewSchema = z.strictObject({
  commandId: Id,
  expectedVersion: Version,
  payload: Review.refine(
    (value) => value.decision === "pending" || value.actual !== null,
    "Укажите фактический результат",
  ),
});
export const MilestoneReviewEntrySchema = Review.extend({
  version: Version.positive(),
  authorId: Id,
  authorName: z.string(),
  decidedAt: z.iso.datetime(),
});
export const MilestoneReviewsPageSchema = z.strictObject({
  entries: z.array(MilestoneReviewEntrySchema).max(20),
  nextBefore: Version.positive().nullable(),
});
export type SubmitMilestoneReview = z.infer<typeof SubmitMilestoneReviewSchema>;
export type MilestoneReviewEntry = z.infer<typeof MilestoneReviewEntrySchema>;
