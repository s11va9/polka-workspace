import { TaskClocksSchema, TaskClockCommandSchema, type TaskClockCommand } from "@polka/contracts";
import {
  ExportRunSchema,
  BrowserLanguageSchema,
  ExportListSchema,
  ExportCreateSchema,
  ExportCancelSchema,
  ExportTargetSchema,
  type ExportCreate,
  type ExportCancel,
  type ExportTarget,
} from "@polka/contracts";
import { SearchQuerySchema, SearchResultSchema, type SearchQuery } from "@polka/contracts";
import {
  RecurrenceSchema,
  RecurrenceListSchema,
  RecurrenceHistorySchema,
  RecurrenceCreateSchema,
  RecurrenceCommandSchema,
  RecurrencePreviewSchema,
  RecurrenceDatesSchema,
  type RecurrenceCreate,
  type RecurrenceCommand,
  type RecurrencePattern,
} from "@polka/contracts";
import {
  WorkTemplateCardSchema,
  WorkTemplateSchema,
  WorkTemplateListSchema,
  WorkTemplateSaveSchema,
  WorkTemplateUpdateSchema,
  WorkTemplateApplySchema,
  WorkTemplateResultSchema,
  type WorkTemplateSave,
  type WorkTemplateUpdate,
  type WorkTemplateApply,
} from "@polka/contracts";
import {
  EstimateSchema,
  SetEstimateSchema,
  TimeReportSchema,
  TimeReportQuerySchema,
  type SetEstimate,
  type TimeReportQuery,
} from "@polka/contracts";
import {
  type CreateTimeEntry,
  type CorrectTimeEntry,
  CreateTimeEntrySchema,
  CorrectTimeEntrySchema,
} from "@polka/contracts";
import {
  ActiveTimerSchema,
  TimeEntriesSchema,
  TimeCommandResultSchema,
  TimeEntrySchema,
} from "@polka/contracts";
import {
  GanttQuerySchema,
  GanttPageSchema,
  ScheduleOverviewSchema,
  type ScheduleOverviewQuery,
  type GanttQuery,
} from "@polka/contracts";
import {
  MilestoneReviewsPageSchema,
  MilestoneReviewEntrySchema,
  SubmitMilestoneReviewSchema,
  type SubmitMilestoneReview,
} from "@polka/contracts";
import { CalendarQuerySchema, type CalendarQuery } from "@polka/contracts";
import {
  DatabaseViewListSchema,
  DatabaseViewDetailSchema,
  DatabaseViewDataSchema,
  DatabaseViewResultSchema,
  type DatabaseViewCreate,
  type DatabaseViewCommand,
  type DatabaseViewQuery,
  DatabaseListSchema,
  DatabaseSourcesSchema,
  DatabaseSchema,
  DatabaseResultSchema,
  DatabaseRecordPageSchema,
  DatabaseRecordResultSchema,
  type DatabaseCreate,
  type DatabaseCommand,
  type DatabaseRecordCreate,
  type DatabaseRecordCommand,
  type DatabaseRecordsQuery,
  TemplateListSchema,
  TemplateSchema,
  TemplateResultSchema,
  TemplateCloneSchema,
  TemplateCreateResultSchema,
  type TemplateQuery,
  type SaveTemplate,
  type PageFromTemplate,
  DocumentCommentListSchema,
  DocumentCommentDetailSchema,
  DocumentCommentResultSchema,
  type DocumentCommentCommand,
  DocumentVersionListSchema,
  DocumentVersionSchema,
  DocumentVersionResultSchema,
  type DocumentVersionCommand,
  NotificationPageSchema,
  NotificationPreferenceSchema,
  NotificationMuteResultSchema,
  NotificationReadResultSchema,
  FileRecordSchema,
  FileUploadTicketSchema,
  FilePageSchema,
  ChatPageSchema,
  ChatResultSchema,
  type ChatQuery,
  BoardSchema,
  ColumnSchema,
  BoardResultSchema,
  BoardSnapshotSchema,
  BoardPageSchema,
  MoveResultSchema,
  TaskLifecycleResultSchema,
  TaskHistoryPageSchema,
  type Language,
  FieldDefinitionSchema,
  TaskLinksSchema,
  LinkResultSchema,
  LinkedTargetSchema,
  TaskStructureSchema,
  TaskSchema,
  TaskCardSchema,
  ProjectSchema,
  ProjectSummarySchema,
  ProjectTeamSchema,
  TeamSchema,
  TeamContactsSchema,
  TeamResultSchema,
  TeamCommandSchema,
  PersonProfileSchema,
  ProfileSchema,
  MemberSchema,
  AdminUserSchema,
  AuditPageSchema,
  UnmanagedProjectSchema,
  ProjectInvitationSchema,
  MyInvitationSchema,
  InvitationDecisionSchema,
  AccountRequestSchema,
  z,
  PageCardSchema,
  PageChildrenSchema,
  PageResultSchema,
  PageReferencesSchema,
  type PageChildrenQuery,
  type PageCreate,
  type PageCommand,
  PersonalItemSchema,
  PersonalStateResultSchema,
  MyWorkPageSchema,
  TaskQueryPageSchema,
  SavedViewSchema,
  SaveViewResultSchema,
  BulkTasksResultSchema,
} from "@polka/contracts";
import type { operations } from "./openapi.gen.js";
export class ApiError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message: string,
    public readonly requestId?: string,
  ) {
    super(message);
  }
}
type CreateInput = operations["createTask"]["requestBody"]["content"]["application/json"];
type UpdateInput = operations["updateTask"]["requestBody"]["content"]["application/json"];
type Input<K extends keyof operations> = operations[K] extends {
  requestBody: { content: { "application/json": infer T } };
}
  ? T
  : never;
const path = (value: string) => encodeURIComponent(value);
export class PolkaClient {
  async createExport(input: ExportCreate) {
    return ExportRunSchema.parse(
      await this.request("/api/v1/exports", "POST", ExportCreateSchema.parse(input)),
    );
  }
  async getExport(id: string) {
    return ExportRunSchema.parse(await this.request("/api/v1/exports/" + path(id)));
  }
  async exports(input: ExportTarget) {
    const target = ExportTargetSchema.parse(input);
    return ExportListSchema.parse(await this.request("/api/v1/exports?" + new URLSearchParams(target)));
  }
  async cancelExport(id: string, input: ExportCancel) {
    return ExportRunSchema.parse(
      await this.request("/api/v1/exports/" + path(id) + "/cancel", "POST", ExportCancelSchema.parse(input)),
    );
  }
  async downloadExport(id: string) {
    const response = await fetch(this.baseURL + "/api/v1/exports/" + path(id) + "/download", {
      signal: AbortSignal.timeout(180000),
      headers: { Authorization: "Bearer " + (await this.token()) },
    });
    if (!response.ok) {
      const data = await response.json().catch(() => null);
      const error = z.object({ code: z.string(), message: z.string() }).safeParse(data);
      throw new ApiError(
        error.success ? error.data.code : "export_unavailable",
        response.status,
        error.success ? error.data.message : "Не удалось скачать выгрузку",
      );
    }
    return response.blob();
  }

  constructor(
    private readonly baseURL: string,
    private readonly token: () => Promise<string>,
  ) {}
  async search(input: SearchQuery) {
    const parsed = SearchQuerySchema.parse(input);
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(parsed)) query.set(key, String(value));
    return SearchResultSchema.parse(await this.request(`/api/v1/search?${query}`));
  }
  async request(path: string, method = "GET", body?: unknown): Promise<unknown> {
    const response = await fetch(this.baseURL + path, {
      method,
      signal: AbortSignal.timeout(10000),
      headers: { Authorization: "Bearer " + (await this.token()), "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const headerRequestId = response.headers.get("X-Request-ID") ?? undefined;
    let data: unknown;
    try {
      data = await response.json();
    } catch {
      throw new ApiError(
        response.ok ? "invalid_response" : "unexpected_error",
        response.status,
        response.ok ? "Некорректный ответ сервера" : "Не удалось выполнить запрос",
        headerRequestId,
      );
    }
    if (!response.ok) {
      const error = z
        .object({ code: z.string(), message: z.string(), requestId: z.string().max(128).optional() })
        .safeParse(data);
      throw new ApiError(
        error.success ? error.data.code : "unexpected_error",
        response.status,
        error.success ? error.data.message : "Не удалось выполнить запрос",
        error.success ? (error.data.requestId ?? headerRequestId) : headerRequestId,
      );
    }
    return data;
  }
  async files(projectId: string, taskId?: string, cursor?: string) {
    const q = new URLSearchParams({ projectId });
    if (taskId) q.set("taskId", taskId);
    if (cursor) q.set("cursor", cursor);
    return FilePageSchema.parse(await this.request(`/api/v1/uploads?${q}`));
  }
  async pageFiles(pageId: string, cursor?: string) {
    const q = new URLSearchParams({ pageId });
    if (cursor) q.set("cursor", cursor);
    return FilePageSchema.parse(await this.request(`/api/v1/uploads?${q}`));
  }
  async file(id: string) {
    return FileRecordSchema.parse(await this.request(`/api/v1/uploads/${path(id)}`));
  }
  async startUpload(input: Input<"startUpload">) {
    return FileUploadTicketSchema.parse(await this.request("/api/v1/uploads", "POST", input));
  }
  async completeUpload(id: string, input: Input<"completeUpload">) {
    return FileRecordSchema.parse(await this.request(`/api/v1/uploads/${path(id)}/complete`, "POST", input));
  }
  async abortUpload(id: string, input: Input<"abortUpload">) {
    return FileRecordSchema.parse(await this.request(`/api/v1/uploads/${path(id)}/abort`, "POST", input));
  }
  async deleteFile(id: string, input: Input<"deleteFile">) {
    return FileRecordSchema.parse(await this.request(`/api/v1/uploads/${path(id)}/delete`, "POST", input));
  }
  async downloadFile(id: string) {
    const response = await fetch(this.baseURL + `/api/v1/uploads/${path(id)}/content`, {
      headers: { Authorization: "Bearer " + (await this.token()) },
      signal: AbortSignal.timeout(60000),
    });
    if (!response.ok) {
      const parsed = z
        .object({ code: z.string(), message: z.string() })
        .safeParse(await response.json().catch(() => null));
      throw new ApiError(
        parsed.success ? parsed.data.code : "unexpected_error",
        response.status,
        parsed.success ? parsed.data.message : "Не удалось скачать файл",
      );
    }
    if (response.headers.get("content-type")?.split(";")[0] !== "application/octet-stream")
      throw new ApiError("invalid_response", 502, "Некорректный ответ при скачивании");
    return response.blob();
  }
  async boards(projectId: string) {
    return z.array(BoardSchema).parse(await this.request(`/api/v1/projects/${path(projectId)}/boards`));
  }
  async configureBoard(projectId: string, input: Input<"configureBoard">) {
    return BoardResultSchema.parse(
      await this.request(`/api/v1/projects/${path(projectId)}/board-commands`, "POST", input),
    );
  }
  async boardColumns(id: string) {
    return z.array(ColumnSchema).parse(await this.request(`/api/v1/boards/${path(id)}/columns`));
  }
  async board(id: string, focus?: string) {
    return BoardSnapshotSchema.parse(
      await this.request(`/api/v1/boards/${path(id)}${focus ? "?focus=" + path(focus) : ""}`),
    );
  }
  async columnPage(id: string, column: string, version: number, cursor?: string, before?: string) {
    return BoardPageSchema.parse(
      await this.request(
        `/api/v1/boards/${path(id)}/columns/${path(column)}/tasks?version=${version}${cursor ? "&cursor=" + path(cursor) : before ? "&before=" + path(before) : ""}`,
      ),
    );
  }
  async movePlacement(id: string, input: Input<"movePlacement">) {
    return MoveResultSchema.parse(await this.request(`/api/v1/tasks/${path(id)}/placement`, "POST", input));
  }
  async readChat(id: string, input: ChatQuery = {}) {
    const q = new URLSearchParams();
    if (input.before !== undefined) q.set("before", String(input.before));
    if (input.threadId) q.set("threadId", input.threadId);
    return ChatPageSchema.parse(await this.request(`/api/v1/tasks/${path(id)}/chat?${q}`));
  }
  async chatCommand(id: string, input: Input<"chatCommand">) {
    return ChatResultSchema.parse(await this.request(`/api/v1/tasks/${path(id)}/chat`, "POST", input));
  }
  async recurrence(id: string) {
    return RecurrenceSchema.parse(await this.request(`/api/v1/recurrences/${path(id)}`));
  }
  async recurrences(projectId: string, cursor?: string) {
    return RecurrenceListSchema.parse(
      await this.request(
        `/api/v1/projects/${path(projectId)}/recurrences${cursor ? "?cursor=" + path(cursor) : ""}`,
      ),
    );
  }
  async createRecurrence(projectId: string, input: RecurrenceCreate) {
    return RecurrenceSchema.parse(
      await this.request(
        `/api/v1/projects/${path(projectId)}/recurrences`,
        "POST",
        RecurrenceCreateSchema.parse(input),
      ),
    );
  }
  async commandRecurrence(id: string, input: RecurrenceCommand) {
    return RecurrenceSchema.parse(
      await this.request(`/api/v1/recurrences/${path(id)}`, "PATCH", RecurrenceCommandSchema.parse(input)),
    );
  }
  async recurrenceHistory(id: string) {
    return RecurrenceHistorySchema.parse(await this.request(`/api/v1/recurrences/${path(id)}/history`));
  }
  async previewRecurrence(pattern: RecurrencePattern, from: string) {
    return RecurrenceDatesSchema.parse(
      await this.request(
        "/api/v1/recurrences/preview",
        "POST",
        RecurrencePreviewSchema.parse({ pattern, from }),
      ),
    );
  }
  async workTemplates(projectId: string, cursor?: string) {
    return WorkTemplateListSchema.parse(
      await this.request(
        `/api/v1/projects/${path(projectId)}/work-templates${cursor ? "?cursor=" + path(cursor) : ""}`,
      ),
    );
  }
  async workTemplate(id: string, revisionId?: string) {
    return WorkTemplateSchema.parse(
      await this.request(
        `/api/v1/work-templates/${path(id)}${revisionId ? "?revisionId=" + path(revisionId) : ""}`,
      ),
    );
  }
  async saveWorkTemplate(projectId: string, input: WorkTemplateSave) {
    return WorkTemplateCardSchema.parse(
      await this.request(
        `/api/v1/projects/${path(projectId)}/work-templates`,
        "POST",
        WorkTemplateSaveSchema.parse(input),
      ),
    );
  }
  async updateWorkTemplate(id: string, input: WorkTemplateUpdate) {
    return WorkTemplateCardSchema.parse(
      await this.request(
        `/api/v1/work-templates/${path(id)}`,
        "PATCH",
        WorkTemplateUpdateSchema.parse(input),
      ),
    );
  }
  async applyWorkTemplate(id: string, input: WorkTemplateApply) {
    return WorkTemplateResultSchema.parse(
      await this.request(
        `/api/v1/work-templates/${path(id)}/apply`,
        "POST",
        WorkTemplateApplySchema.parse(input),
      ),
    );
  }
  async estimate(id: string) {
    return EstimateSchema.parse(await this.request(`/api/v1/tasks/${path(id)}/estimate`));
  }
  async milestoneReviews(id: string, before?: number) {
    return MilestoneReviewsPageSchema.parse(
      await this.request(
        `/api/v1/tasks/${path(id)}/milestone-reviews${before === undefined ? "" : "?before=" + String(before)}`,
      ),
    );
  }
  async submitMilestoneReview(id: string, input: SubmitMilestoneReview) {
    return MilestoneReviewEntrySchema.parse(
      await this.request(
        `/api/v1/tasks/${path(id)}/milestone-reviews`,
        "POST",
        SubmitMilestoneReviewSchema.parse(input),
      ),
    );
  }
  async setEstimate(id: string, input: SetEstimate) {
    return EstimateSchema.parse(
      await this.request(`/api/v1/tasks/${path(id)}/estimate`, "PATCH", SetEstimateSchema.parse(input)),
    );
  }
  async timeReport(id: string, input: TimeReportQuery) {
    return TimeReportSchema.parse(
      await this.request(
        `/api/v1/projects/${path(id)}/time-report`,
        "POST",
        TimeReportQuerySchema.parse(input),
      ),
    );
  }
  async taskClocks(id: string) {
    return TaskClocksSchema.parse(await this.request(`/api/v1/tasks/${path(id)}/clocks`));
  }
  async commandTaskClock(id: string, input: TaskClockCommand) {
    return TaskClocksSchema.parse(
      await this.request(
        `/api/v1/tasks/${path(id)}/clocks/commands`,
        "POST",
        TaskClockCommandSchema.parse(input),
      ),
    );
  }
  async activeTimer() {
    return ActiveTimerSchema.parse(await this.request("/api/v1/time/active"));
  }
  async taskTime(id: string, cursor?: string) {
    return TimeEntriesSchema.parse(
      await this.request(
        `/api/v1/tasks/${path(id)}/time${cursor ? "?cursor=" + encodeURIComponent(cursor) : ""}`,
      ),
    );
  }
  async startTimer(id: string, input: Input<"startTimer">) {
    return TimeCommandResultSchema.parse(
      await this.request(`/api/v1/tasks/${path(id)}/time/start`, "POST", input),
    );
  }
  async commandTimer(id: string, input: Input<"commandTimer">) {
    return TimeCommandResultSchema.parse(
      await this.request(`/api/v1/time/timers/${path(id)}/commands`, "POST", input),
    );
  }
  async createTimeEntry(id: string, input: CreateTimeEntry) {
    return TimeEntrySchema.parse(
      await this.request(
        `/api/v1/tasks/${path(id)}/time/entries`,
        "POST",
        CreateTimeEntrySchema.parse(input),
      ),
    );
  }
  async timeEntry(id: string) {
    return TimeEntrySchema.parse(await this.request(`/api/v1/time/entries/${path(id)}`));
  }
  async correctTimeEntry(id: string, input: CorrectTimeEntry) {
    return TimeEntrySchema.parse(
      await this.request(`/api/v1/time/entries/${path(id)}`, "PATCH", CorrectTimeEntrySchema.parse(input)),
    );
  }
  async scheduleOverview(projectId: string, input: ScheduleOverviewQuery) {
    return ScheduleOverviewSchema.parse(
      await this.request(`/api/v1/projects/${path(projectId)}/schedule-overview`, "POST", input),
    );
  }
  async ganttTasks(projectId: string, input: GanttQuery) {
    return GanttPageSchema.parse(
      await this.request(`/api/v1/projects/${path(projectId)}/gantt`, "POST", GanttQuerySchema.parse(input)),
    );
  }
  async calendarTasks(projectId: string, input: CalendarQuery) {
    return TaskQueryPageSchema.parse(
      await this.request(
        `/api/v1/projects/${path(projectId)}/calendar`,
        "POST",
        CalendarQuerySchema.parse(input),
      ),
    );
  }
  async queryTasks(projectId: string, input: Input<"queryTasks">) {
    return TaskQueryPageSchema.parse(
      await this.request(`/api/v1/projects/${path(projectId)}/task-query`, "POST", input),
    );
  }
  async savedViews(projectId: string) {
    return z.array(SavedViewSchema).parse(await this.request(`/api/v1/projects/${path(projectId)}/views`));
  }
  async saveView(projectId: string, input: Input<"saveView">) {
    return SaveViewResultSchema.parse(
      await this.request(`/api/v1/projects/${path(projectId)}/view-commands`, "POST", input),
    );
  }
  async bulkTasks(projectId: string, input: Input<"bulkTasks">) {
    return BulkTasksResultSchema.parse(
      await this.request(`/api/v1/projects/${path(projectId)}/task-bulk`, "POST", input),
    );
  }
  async myWork(input: Input<"myWork">) {
    return MyWorkPageSchema.parse(await this.request("/api/v1/me/work?includeColumns=true", "POST", input));
  }
  async personalItems() {
    return z.array(PersonalItemSchema).parse(await this.request("/api/v1/me/personal"));
  }
  async setPersonal(input: Input<"setPersonal">) {
    return PersonalStateResultSchema.parse(await this.request("/api/v1/me/personal", "POST", input));
  }
  async notifications(cursor?: string) {
    return NotificationPageSchema.parse(
      await this.request("/api/v1/me/notifications" + (cursor ? "?cursor=" + path(cursor) : "")),
    );
  }
  async notificationPreferences() {
    return NotificationPreferenceSchema.parse(await this.request("/api/v1/me/notifications/preferences"));
  }
  async updateNotificationPreferences(input: Input<"updateNotificationPreferences">) {
    return NotificationPreferenceSchema.parse(
      await this.request("/api/v1/me/notifications/preferences", "POST", input),
    );
  }
  async notificationMutes(projectId: string) {
    return z
      .array(NotificationMuteResultSchema)
      .parse(await this.request(`/api/v1/me/notifications/mutes/${path(projectId)}`));
  }
  async setNotificationMute(input: Input<"setNotificationMute">) {
    return NotificationMuteResultSchema.parse(
      await this.request("/api/v1/me/notifications/mutes", "POST", input),
    );
  }
  async readNotification(id: string, input: Input<"readNotification">) {
    return NotificationReadResultSchema.parse(
      await this.request(`/api/v1/me/notifications/${path(id)}/read`, "POST", input),
    );
  }
  async projectSummaries() {
    return z.array(ProjectSummarySchema).parse(await this.request("/api/v1/shelf/summaries"));
  }
  async myTeams() {
    return z.array(TeamSchema).parse(await this.request("/api/v1/teams"));
  }
  async teamContacts(q: string) {
    return TeamContactsSchema.parse(await this.request("/api/v1/teams/contacts?q=" + path(q)));
  }
  async changeTeam(input: Input<"changeTeam">) {
    return TeamResultSchema.parse(
      await this.request("/api/v1/teams", "POST", TeamCommandSchema.parse(input)),
    );
  }
  async projectTeams(projectId: string) {
    return z.array(ProjectTeamSchema).parse(await this.request(`/api/v1/projects/${path(projectId)}/teams`));
  }
  async personProfile(id: string) {
    return PersonProfileSchema.parse(await this.request("/api/v1/people/" + path(id)));
  }
  async profile() {
    return ProfileSchema.parse(await this.request("/api/v1/me"));
  }
  async rememberBrowserLanguage(input: Input<"rememberBrowserLanguage">) {
    return BrowserLanguageSchema.parse(
      await this.request("/api/v1/me/browser-language", "POST", BrowserLanguageSchema.parse(input)),
    );
  }
  async projects() {
    return z.array(ProjectSchema).parse(await this.request("/api/v1/projects"));
  }
  async tasks(projectId: string) {
    return z
      .array(TaskSchema)
      .parse(await this.request("/api/v1/tasks?projectId=" + encodeURIComponent(projectId)));
  }
  async taskHistory(id: string, cursor?: string, language?: Language) {
    const query = new URLSearchParams();
    if (cursor) query.set("cursor", cursor);
    if (language) query.set("language", language);
    return TaskHistoryPageSchema.parse(
      await this.request(`/api/v1/tasks/${path(id)}/history` + (query.size ? "?" + query : "")),
    );
  }
  async taskLifecycle(id: string, input: Input<"taskLifecycle">) {
    return TaskLifecycleResultSchema.parse(
      await this.request(`/api/v1/tasks/${path(id)}/lifecycle`, "POST", input),
    );
  }
  async taskRecovery(projectId: string, state: "archived" | "deleted", cursor?: string) {
    return z
      .array(TaskSchema)
      .parse(
        await this.request(
          `/api/v1/projects/${path(projectId)}/task-recovery?state=${state}${cursor ? "&cursor=" + path(cursor) : ""}`,
        ),
      );
  }
  async taskLinks(id: string) {
    return TaskLinksSchema.parse(await this.request(`/api/v1/tasks/${path(id)}/links?includeStatus=true`));
  }
  async editTaskLinks(id: string, input: Input<"editTaskLinks">) {
    return LinkResultSchema.parse(await this.request(`/api/v1/tasks/${path(id)}/links`, "POST", input));
  }
  async pageTemplates(input: TemplateQuery = {}) {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(input)) if (v) q.set(k, v);
    return TemplateListSchema.parse(await this.request("/api/v1/page-templates?" + q));
  }
  async pageTemplate(id: string) {
    return TemplateSchema.parse(await this.request("/api/v1/page-templates/" + path(id)));
  }
  async savePageTemplate(id: string, input: SaveTemplate) {
    return TemplateResultSchema.parse(
      await this.request(`/api/v1/pages/${path(id)}/templates`, "POST", input),
    );
  }
  async createPageFromTemplate(input: PageFromTemplate) {
    return TemplateCreateResultSchema.parse(await this.request("/api/v1/pages/from-template", "POST", input));
  }
  async templateClone(id: string) {
    return TemplateCloneSchema.parse(await this.request(`/api/v1/page-template-clones/${path(id)}`));
  }
  async continueTemplateClone(id: string) {
    return TemplateCloneSchema.parse(
      await this.request(`/api/v1/page-template-clones/${path(id)}/continue`, "POST", {}),
    );
  }
  async cancelTemplateClone(id: string, commandId: string) {
    return TemplateCloneSchema.parse(
      await this.request(`/api/v1/page-template-clones/${path(id)}/cancel`, "POST", { commandId }),
    );
  }
  async databaseViews(hostPageId: string) {
    return DatabaseViewListSchema.parse(
      await this.request("/api/v1/database-views?hostPageId=" + path(hostPageId)),
    );
  }
  async databaseView(id: string) {
    return DatabaseViewDetailSchema.parse(await this.request("/api/v1/database-views/" + path(id)));
  }
  async createDatabaseView(input: DatabaseViewCreate) {
    return DatabaseViewResultSchema.parse(await this.request("/api/v1/database-views", "POST", input));
  }
  async changeDatabaseView(id: string, input: DatabaseViewCommand) {
    return DatabaseViewResultSchema.parse(
      await this.request("/api/v1/database-views/" + path(id) + "/commands", "POST", input),
    );
  }
  async queryDatabaseView(id: string, input: DatabaseViewQuery) {
    return DatabaseViewDataSchema.parse(
      await this.request("/api/v1/database-views/" + path(id) + "/query", "POST", input),
    );
  }
  async createViewRecord(id: string, input: DatabaseRecordCreate) {
    return DatabaseRecordResultSchema.parse(
      await this.request("/api/v1/database-views/" + path(id) + "/records", "POST", input),
    );
  }
  async changeViewRecord(id: string, rid: string, input: DatabaseRecordCommand) {
    return DatabaseRecordResultSchema.parse(
      await this.request(
        "/api/v1/database-views/" + path(id) + "/records/" + path(rid) + "/commands",
        "POST",
        input,
      ),
    );
  }
  async databaseSources(hostPageId: string, q: string, offset: number) {
    const query = new URLSearchParams({ hostPageId, q, offset: String(offset) });
    return DatabaseSourcesSchema.parse(await this.request(`/api/v1/databases/sources?${query}`));
  }
  async databases(sourcePageId: string) {
    return DatabaseListSchema.parse(
      await this.request("/api/v1/databases?sourcePageId=" + path(sourcePageId)),
    );
  }
  async database(id: string) {
    return DatabaseSchema.parse(await this.request("/api/v1/databases/" + path(id)));
  }
  async createDatabase(input: DatabaseCreate) {
    return DatabaseResultSchema.parse(await this.request("/api/v1/databases", "POST", input));
  }
  async changeDatabase(id: string, input: DatabaseCommand) {
    return DatabaseResultSchema.parse(
      await this.request("/api/v1/databases/" + path(id) + "/commands", "POST", input),
    );
  }
  async databaseRecords(id: string, input: DatabaseRecordsQuery) {
    const query = new URLSearchParams({
      archived: input.archived,
      ...(input.cursor ? { cursor: input.cursor } : {}),
    });
    return DatabaseRecordPageSchema.parse(
      await this.request("/api/v1/databases/" + path(id) + "/records?" + query),
    );
  }
  async createDatabaseRecord(id: string, input: DatabaseRecordCreate) {
    return DatabaseRecordResultSchema.parse(
      await this.request("/api/v1/databases/" + path(id) + "/records", "POST", input),
    );
  }
  async changeDatabaseRecord(id: string, rid: string, input: DatabaseRecordCommand) {
    return DatabaseRecordResultSchema.parse(
      await this.request(
        "/api/v1/databases/" + path(id) + "/records/" + path(rid) + "/commands",
        "POST",
        input,
      ),
    );
  }
  async pageChildren(input: PageChildrenQuery = {}) {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(input)) if (v) q.set(k, v);
    return PageChildrenSchema.parse(await this.request("/api/v1/pages?" + q));
  }
  async page(id: string) {
    return PageCardSchema.parse(await this.request("/api/v1/pages/" + path(id)));
  }
  async createPage(input: PageCreate) {
    return PageResultSchema.parse(await this.request("/api/v1/pages", "POST", input));
  }
  async editPage(id: string, input: PageCommand) {
    return PageResultSchema.parse(await this.request(`/api/v1/pages/${path(id)}/commands`, "POST", input));
  }
  async pageLinks(id: string, includeTaskStatus = false) {
    return PageReferencesSchema.parse(
      await this.request(
        `/api/v1/pages/${path(id)}/links${includeTaskStatus ? "?includeTaskStatus=true" : ""}`,
      ),
    );
  }
  async pageComments(id: string, cursor?: string) {
    return DocumentCommentListSchema.parse(
      await this.request(`/api/v1/pages/${path(id)}/comments${cursor ? `?cursor=${path(cursor)}` : ""}`),
    );
  }
  async pageComment(pageId: string, id: string, cursor?: string) {
    return DocumentCommentDetailSchema.parse(
      await this.request(
        `/api/v1/pages/${path(pageId)}/comments/${path(id)}${cursor ? `?cursor=${path(cursor)}` : ""}`,
      ),
    );
  }
  async editPageComment(id: string, input: DocumentCommentCommand) {
    return DocumentCommentResultSchema.parse(
      await this.request(`/api/v1/pages/${path(id)}/comments/commands`, "POST", input),
    );
  }
  async pageVersions(id: string, cursor?: string) {
    return DocumentVersionListSchema.parse(
      await this.request(`/api/v1/pages/${path(id)}/versions${cursor ? "?cursor=" + path(cursor) : ""}`),
    );
  }
  async pageVersion(id: string, versionId: string) {
    return DocumentVersionSchema.parse(
      await this.request(`/api/v1/pages/${path(id)}/versions/${path(versionId)}`),
    );
  }
  async editPageVersion(id: string, input: DocumentVersionCommand) {
    return DocumentVersionResultSchema.parse(
      await this.request(`/api/v1/pages/${path(id)}/versions/commands`, "POST", input),
    );
  }
  async pageReferences(projectId: string, cursor?: string, term?: string) {
    const query = new URLSearchParams();
    if (cursor) query.set("cursor", cursor);
    if (term) query.set("q", term);
    return z
      .array(LinkedTargetSchema)
      .parse(await this.request(`/api/v1/projects/${path(projectId)}/pages${query.size ? "?" + query : ""}`));
  }
  async taskStructure(ref: string) {
    return TaskStructureSchema.parse(await this.request("/api/v1/tasks/" + path(ref) + "/structure"));
  }
  async editChecklist(id: string, input: Input<"editChecklist">) {
    return TaskStructureSchema.parse(
      await this.request("/api/v1/tasks/" + path(id) + "/checklist", "POST", input),
    );
  }
  async task(ref: string) {
    return TaskCardSchema.parse(await this.request("/api/v1/tasks/" + path(ref)));
  }
  async createTask(input: CreateInput) {
    return TaskCardSchema.parse(await this.request("/api/v1/tasks", "POST", input));
  }
  async updateTask(id: string, input: UpdateInput) {
    return TaskCardSchema.parse(await this.request("/api/v1/tasks/" + path(id), "PATCH", input));
  }
  async followTask(id: string, input: Input<"followTask">) {
    return TaskCardSchema.parse(
      await this.request("/api/v1/tasks/" + path(id) + "/followers", "POST", input),
    );
  }
  async updateProfile(input: Input<"updateProfile">) {
    return ProfileSchema.parse(await this.request("/api/v1/me", "PATCH", input));
  }
  async createProject(input: Input<"createProject">) {
    return ProjectSchema.parse(await this.request("/api/v1/projects", "POST", input));
  }
  async orderShelf(input: Input<"orderShelf">) {
    return z.array(ProjectSchema).parse(await this.request("/api/v1/shelf/order", "POST", input));
  }
  async updateProject(id: string, input: Input<"updateProject">) {
    return ProjectSchema.parse(await this.request("/api/v1/projects/" + path(id), "PATCH", input));
  }
  // F-011: custom fields of a project; values are part of updateTask.
  async fields(projectId: string) {
    return z
      .array(FieldDefinitionSchema)
      .parse(await this.request(`/api/v1/projects/${path(projectId)}/fields`));
  }
  async createField(projectId: string, input: Input<"createField">) {
    return FieldDefinitionSchema.parse(
      await this.request(`/api/v1/projects/${path(projectId)}/fields`, "POST", input),
    );
  }
  async updateField(projectId: string, fieldId: string, input: Input<"updateField">) {
    return FieldDefinitionSchema.parse(
      await this.request(`/api/v1/projects/${path(projectId)}/fields/${path(fieldId)}`, "PATCH", input),
    );
  }
  async orderFields(projectId: string, input: Input<"orderFields">) {
    return z
      .array(FieldDefinitionSchema)
      .parse(await this.request(`/api/v1/projects/${path(projectId)}/field-order`, "POST", input));
  }
  async members(projectId: string) {
    return z.array(MemberSchema).parse(await this.request(`/api/v1/projects/${path(projectId)}/members`));
  }
  async updateMember(projectId: string, userId: string, input: Input<"updateMember">) {
    return MemberSchema.parse(
      await this.request(`/api/v1/projects/${path(projectId)}/members/${path(userId)}`, "PATCH", input),
    );
  }
  async removeMember(projectId: string, userId: string, input: Input<"removeMember">) {
    await this.request(`/api/v1/projects/${path(projectId)}/members/${path(userId)}/remove`, "POST", input);
  }
  async users() {
    return z.array(AdminUserSchema).parse(await this.request("/api/v1/admin/users"));
  }
  async updateUser(id: string, input: Input<"updateUser">) {
    return AdminUserSchema.parse(await this.request("/api/v1/admin/users/" + path(id), "PATCH", input));
  }
  async audit(cursor?: string) {
    return AuditPageSchema.parse(
      await this.request("/api/v1/admin/audit" + (cursor ? "?cursor=" + path(cursor) : "")),
    );
  }
  async invite(projectId: string, input: Input<"createInvitation">) {
    return ProjectInvitationSchema.parse(
      await this.request(`/api/v1/projects/${path(projectId)}/invitations`, "POST", input),
    );
  }
  async projectInvitations(projectId: string) {
    return z
      .array(ProjectInvitationSchema)
      .parse(await this.request(`/api/v1/projects/${path(projectId)}/invitations`));
  }
  async revokeInvitation(projectId: string, invitationId: string, input: Input<"revokeInvitation">) {
    return ProjectInvitationSchema.parse(
      await this.request(
        `/api/v1/projects/${path(projectId)}/invitations/${path(invitationId)}/revoke`,
        "POST",
        input,
      ),
    );
  }
  async myInvitations() {
    return z.array(MyInvitationSchema).parse(await this.request("/api/v1/invitations"));
  }
  async acceptInvitation(id: string, input: Input<"acceptInvitation">) {
    return InvitationDecisionSchema.parse(
      await this.request(`/api/v1/invitations/${path(id)}/accept`, "POST", input),
    );
  }
  async declineInvitation(id: string, input: Input<"declineInvitation">) {
    return InvitationDecisionSchema.parse(
      await this.request(`/api/v1/invitations/${path(id)}/decline`, "POST", input),
    );
  }
  async accountRequests() {
    return z.array(AccountRequestSchema).parse(await this.request("/api/v1/admin/account-requests"));
  }
  async unmanagedProjects() {
    return z.array(UnmanagedProjectSchema).parse(await this.request("/api/v1/admin/projects/unmanaged"));
  }
  async assignManager(projectId: string, input: Input<"assignManager">) {
    await this.request(`/api/v1/admin/projects/${path(projectId)}/manager`, "POST", input);
  }
}
