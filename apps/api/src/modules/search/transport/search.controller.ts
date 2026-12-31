import { Controller, Get, Headers, Query } from "@nestjs/common";
import { SearchQuerySchema } from "@polka/contracts";
import { authenticate, bearer } from "../../identity/index.js";
import { search } from "../application/search.use-case.js";
@Controller("api/v1/search")
export class SearchController {
  @Get() async query(@Headers("authorization") h: unknown, @Query() query: unknown) {
    return search(await authenticate(bearer(h)), SearchQuerySchema.parse(query));
  }
}
