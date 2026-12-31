import { Controller, Get, Post, Patch, Headers, Param, Body, HttpCode } from "@nestjs/common";
import { Id, SetEstimateSchema, TimeReportQuerySchema } from "@polka/contracts";
import { authenticate, bearer } from "../../identity/index.js";
import { readEstimate, setEstimate, timeReport } from "../application/estimates.use-case.js";
@Controller("api/v1")
export class EstimatesController {
  @Get("tasks/:id/estimate") async read(
    @Headers("authorization") h: string | undefined,
    @Param("id") id: string,
  ) {
    return readEstimate(await authenticate(bearer(h)), Id.parse(id));
  }
  @Patch("tasks/:id/estimate") async write(
    @Headers("authorization") h: string | undefined,
    @Param("id") id: string,
    @Body() v: unknown,
  ) {
    return setEstimate(await authenticate(bearer(h)), Id.parse(id), SetEstimateSchema.parse(v));
  }
  @Post("projects/:id/time-report") @HttpCode(200) async report(
    @Headers("authorization") h: string | undefined,
    @Param("id") id: string,
    @Body() v: unknown,
  ) {
    return timeReport(await authenticate(bearer(h)), Id.parse(id), TimeReportQuerySchema.parse(v));
  }
}
