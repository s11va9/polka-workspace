import { Body, Controller, Get, Headers, HttpCode, Post, Query } from "@nestjs/common";
import { MyWorkRequestSchema, PersonalStateSchema } from "@polka/contracts";
import { authenticate, bearer } from "../../identity/index.js";
import { myWork, personalItems, setPersonal } from "../application/personal.use-case.js";
@Controller("api/v1/me")
export class PersonalController {
  @Post("work") @HttpCode(200) async work(
    @Headers("authorization") h: unknown,
    @Body() body: unknown,
    @Query("includeColumns") includeColumns?: string,
  ) {
    return myWork(await authenticate(bearer(h)), MyWorkRequestSchema.parse(body), includeColumns === "true");
  }
  @Get("personal") async items(@Headers("authorization") h: unknown) {
    return personalItems(await authenticate(bearer(h)));
  }
  @Post("personal") @HttpCode(200) async set(@Headers("authorization") h: unknown, @Body() body: unknown) {
    return setPersonal(await authenticate(bearer(h)), PersonalStateSchema.parse(body));
  }
}
