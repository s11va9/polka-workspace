import { ExportsController } from "./modules/migration/index.js";
import { SearchController } from "./modules/search/index.js";
import { TimeController, EstimatesController } from "./modules/time/index.js";
import { CalendarController, GanttController, MilestoneReviewsController } from "./modules/planning/index.js";
import { DatabasesController, DatabaseViewsController } from "./modules/databases/index.js";
import { Module, Controller, Get } from "@nestjs/common";
import { pool } from "@polka/db";
import {
  SessionsController,
  IamController,
  AclController,
  InvitesController,
} from "./modules/identity/index.js";
import {
  TaskClocksController,
  TasksController,
  FieldsController,
  LinksController,
  TaskHistoryController,
  ProjectBoardsController,
} from "./modules/tasks/index.js";
import { UploadsController } from "./modules/files/index.js";
import { ShelvesController, ShelfOrderController } from "./modules/workspace/index.js";
import {
  PageReferencesController,
  PagesController,
  DocumentVersionsController,
  DocumentCommentsController,
  TemplatesController,
} from "./modules/documents/index.js";
import { BoardController, QueryController } from "./modules/views/index.js";
import { ChatController, RealtimeController } from "./modules/messages/index.js";
import { NotificationsController, NotificationHealthController } from "./modules/notifications/index.js";
import { PersonalController } from "./modules/inbox/index.js";
@Controller()
class SystemController {
  @Get("health/live") live() {
    return { status: "ok" };
  }
  @Get("health/ready") async ready() {
    // Fail readiness on an older database without exposing migration metadata.
    await pool.query(
      "SELECT dispatch_attempts, retry_at, quarantined_at, dispatch_error FROM outbox_events LIMIT 0",
    );
    return { status: "ready" };
  }
}
@Module({
  controllers: [
    ExportsController,
    SearchController,
    TimeController,
    EstimatesController,
    CalendarController,
    MilestoneReviewsController,
    GanttController,
    SystemController,
    DatabasesController,
    DatabaseViewsController,
    ChatController,
    RealtimeController,
    PersonalController,
    NotificationsController,
    NotificationHealthController,
    IamController,
    AclController,
    InvitesController,
    SessionsController,
    ShelvesController,
    ShelfOrderController,
    TaskClocksController,
    TasksController,
    FieldsController,
    LinksController,
    TaskHistoryController,
    ProjectBoardsController,
    BoardController,
    QueryController,
    PageReferencesController,
    PagesController,
    DocumentVersionsController,
    DocumentCommentsController,
    TemplatesController,
    UploadsController,
  ],
})
export class AppModule {}
