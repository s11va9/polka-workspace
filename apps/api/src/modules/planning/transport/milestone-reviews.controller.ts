import { Body, Controller, Get, Headers, Param, Post, Query } from "@nestjs/common";
import { Id, SubmitMilestoneReviewSchema, z } from "@polka/contracts";
import { authenticate, bearer } from "../../identity/index.js";
import { milestoneReviews, submitMilestoneReview } from "../application/milestone-reviews.use-case.js";

@Controller("api/v1/tasks/:id/milestone-reviews")
export class MilestoneReviewsController {
  @Get() async list(
    @Headers("authorization") auth: string | undefined,
    @Param("id") id: string,
    @Query("before") before: unknown,
  ) {
    return milestoneReviews(
      await authenticate(bearer(auth)),
      Id.parse(id),
      z.coerce.number().int().min(1).max(2147483647).optional().parse(before),
    );
  }
  @Post() async submit(
    @Headers("authorization") auth: string | undefined,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return submitMilestoneReview(
      await authenticate(bearer(auth)),
      Id.parse(id),
      SubmitMilestoneReviewSchema.parse(body),
    );
  }
}
