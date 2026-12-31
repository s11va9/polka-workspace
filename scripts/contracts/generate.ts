import {
  NumberTotalSchema,
  TaskClockSchema,
  TaskClocksSchema,
  TaskClockCommandSchema,
} from "@polka/contracts";
import { ExportRunSchema, ExportListSchema, ExportCreateSchema, ExportCancelSchema } from "@polka/contracts";
import { SearchQuerySchema, SearchItemSchema, SearchResultSchema } from "@polka/contracts";
import {
  RecurrenceSchema,
  RecurrenceCreateSchema,
  RecurrenceCommandSchema,
  RecurrenceListSchema,
  RecurrenceHistorySchema,
  RecurrencePreviewSchema,
  RecurrenceDatesSchema,
} from "@polka/contracts";
import {
  WorkTemplateCardSchema,
  WorkTemplateSchema,
  WorkTemplateListSchema,
  WorkTemplateSaveSchema,
  WorkTemplateUpdateSchema,
  WorkTemplateApplySchema,
  WorkTemplateResultSchema,
} from "@polka/contracts";
import {
  MilestoneReviewsPageSchema,
  MilestoneReviewEntrySchema,
  SubmitMilestoneReviewSchema,
} from "@polka/contracts";
import { EstimateSchema, SetEstimateSchema, TimeReportSchema, TimeReportQuerySchema } from "@polka/contracts";
import { writeFile, mkdir } from "node:fs/promises";
import openapiTS, { astToString } from "openapi-typescript";
import {
  z,
  TimeInstantSchema,
  RunningTimerSchema,
  ActiveTimerSchema,
  TimeEntrySchema,
  TimeCommandResultSchema,
  TimeEntriesSchema,
  StartTimerSchema,
  TimerCommandSchema,
  CreateTimeEntrySchema,
  CorrectTimeEntrySchema,
  CalendarQuerySchema,
  GanttQuerySchema,
  GanttPageSchema,
  ScheduleOverviewSchema,
  ScheduleOverviewQuerySchema,
  ScheduleEndpointSchema,
  ScheduleEdgeSchema,
  GanttDependencySchema,
  DatabaseViewSchema,
  DatabaseViewListSchema,
  DatabaseViewDetailSchema,
  DatabaseViewCreateSchema,
  DatabaseViewCommandSchema,
  DatabaseViewResultSchema,
  DatabaseViewQuerySchema,
  DatabaseViewDataSchema,
  DatabaseSchema,
  DatabaseListSchema,
  DatabaseSourcesSchema,
  DatabaseCreateSchema,
  DatabaseResultSchema,
  DatabaseCommandSchema,
  DatabaseRecordSchema,
  DatabaseRecordPageSchema,
  DatabaseRecordCreateSchema,
  DatabaseRecordResultSchema,
  DatabaseRecordCommandSchema,
  BuiltinTemplateSchema,
  TemplateCardSchema,
  TemplateListSchema,
  TemplateSchema,
  SaveTemplateSchema,
  TemplateResultSchema,
  TemplateCloneSchema,
  TemplateCreateResultSchema,
  CancelTemplateCloneSchema,
  ContinueTemplateCloneSchema,
  PageFromTemplateSchema,
  DocumentCommentMessageSchema,
  DocumentCommentThreadSchema,
  DocumentCommentListSchema,
  DocumentCommentDetailSchema,
  DocumentCommentCommandSchema,
  DocumentCommentResultSchema,
  DocumentVersionCardSchema,
  DocumentVersionListSchema,
  DocumentVersionSchema,
  DocumentVersionCommandSchema,
  DocumentVersionResultSchema,
  PageCardSchema,
  PageChildrenQuerySchema,
  PageChildrenSchema,
  PageCreateSchema,
  PageResultSchema,
  PageCommandSchema,
  PageReferencesSchema,
  NotificationCardSchema,
  NotificationPageSchema,
  NotificationPreferenceSchema,
  UpdateNotificationPreferenceSchema,
  MuteNotificationSchema,
  NotificationMuteResultSchema,
  ReadNotificationSchema,
  NotificationReadResultSchema,
  ChatMessageSchema,
  ChatQuerySchema,
  ChatPageSchema,
  ChatCommandSchema,
  ChatResultSchema,
  MyWorkPageSchema,
  MyWorkRequestSchema,
  PersonalItemSchema,
  PersonalStateSchema,
  PersonalStateResultSchema,
  QueryRequestSchema,
  QuerySpecSchema,
  TaskQueryPageSchema,
  SavedViewSchema,
  SaveViewSchema,
  SaveViewResultSchema,
  BulkTasksSchema,
  BulkTasksResultSchema,
  BoardSchema,
  ColumnSchema,
  BoardPageSchema,
  BoardSnapshotSchema,
  BoardCommandSchema,
  BoardResultSchema,
  MovePlacementSchema,
  MoveResultSchema,
  TaskLifecycleCommandSchema,
  TaskLifecycleResultSchema,
  TaskHistoryPageSchema,
  LanguageSchema,
  BrowserLanguageSchema,
  TaskLinksSchema,
  LinkCommandSchema,
  LinkResultSchema,
  LinkedTargetSchema,
  TaskStructureSchema,
  ChecklistCommandSchema,
  FieldDefinitionSchema,
  CreateFieldSchema,
  UpdateFieldSchema,
  OrderFieldsSchema,
  TaskSchema,
  TaskCardSchema,
  CreateTaskSchema,
  UpdateTaskSchema,
  FollowTaskSchema,
  RichBlockSchema,
  RichListItemSchema,
  ErrorSchema,
  ProjectSchema,
  ProjectSummarySchema,
  ProjectTeamSchema,
  TeamSchema,
  TeamContactsSchema,
  TeamCommandSchema,
  TeamResultSchema,
  PersonProfileSchema,
  ProfileSchema,
  EventSchema,
  FileUploadIntentSchema,
  FileCompleteIntentSchema,
  FileMutationIntentSchema,
  FileRecordSchema,
  FileUploadTicketSchema,
  FilePageSchema,
  UploadStartSchema,
  UploadCompleteSchema,
  UploadTicketSchema,
  UploadResultSchema,
  UpdateProfileSchema,
  AdminUserSchema,
  UpdateUserSchema,
  AuditPageSchema,
  CreateProjectSchema,
  UpdateProjectSchema,
  MemberSchema,
  UpdateMemberSchema,
  RemoveMemberSchema,
  AssignManagerSchema,
  UnmanagedProjectSchema,
  ShelfOrderSchema,
  CreateInvitationSchema,
  ProjectInvitationSchema,
  RevokeInvitationSchema,
  MyInvitationSchema,
  DecideInvitationSchema,
  InvitationDecisionSchema,
  AccountRequestSchema,
} from "@polka/contracts";
const schemas = {
  NumberTotal: NumberTotalSchema,
  TaskClock: TaskClockSchema,
  TaskClocks: TaskClocksSchema,
  TaskClockCommand: TaskClockCommandSchema,
  ExportRun: ExportRunSchema,
  ExportList: ExportListSchema,
  ExportCreate: ExportCreateSchema,
  ExportCancel: ExportCancelSchema,
  SearchQuery: SearchQuerySchema,
  SearchItem: SearchItemSchema,
  SearchResult: SearchResultSchema,
  WorkTemplateCard: WorkTemplateCardSchema,
  WorkTemplate: WorkTemplateSchema,
  WorkTemplateList: WorkTemplateListSchema,
  WorkTemplateSave: WorkTemplateSaveSchema,
  WorkTemplateUpdate: WorkTemplateUpdateSchema,
  WorkTemplateApply: WorkTemplateApplySchema,
  WorkTemplateResult: WorkTemplateResultSchema,

  BuiltinTemplate: BuiltinTemplateSchema,
  TemplateCard: TemplateCardSchema,
  TemplateList: TemplateListSchema,
  DatabaseView: DatabaseViewSchema,
  DatabaseViewList: DatabaseViewListSchema,
  DatabaseViewDetail: DatabaseViewDetailSchema,
  DatabaseViewCreate: DatabaseViewCreateSchema,
  DatabaseViewCommand: DatabaseViewCommandSchema,
  DatabaseViewResult: DatabaseViewResultSchema,
  DatabaseViewQuery: DatabaseViewQuerySchema,
  MilestoneReviewsPage: MilestoneReviewsPageSchema,
  MilestoneReviewEntry: MilestoneReviewEntrySchema,
  SubmitMilestoneReview: SubmitMilestoneReviewSchema,
  Estimate: EstimateSchema,
  SetEstimate: SetEstimateSchema,
  TimeReport: TimeReportSchema,
  TimeReportQuery: TimeReportQuerySchema,
  TimeInstant: TimeInstantSchema,
  RunningTimer: RunningTimerSchema,
  ActiveTimer: ActiveTimerSchema,
  TimeEntry: TimeEntrySchema,
  TimeCommandResult: TimeCommandResultSchema,
  TimeEntries: TimeEntriesSchema,
  StartTimer: StartTimerSchema,
  TimerCommand: TimerCommandSchema,
  CreateTimeEntry: CreateTimeEntrySchema,
  CorrectTimeEntry: CorrectTimeEntrySchema,
  CalendarQuery: CalendarQuerySchema,
  GanttQuery: GanttQuerySchema,
  GanttPage: GanttPageSchema,
  ScheduleOverview: ScheduleOverviewSchema,
  ScheduleOverviewQuery: ScheduleOverviewQuerySchema,
  ScheduleEndpoint: ScheduleEndpointSchema,
  ScheduleEdge: ScheduleEdgeSchema,
  GanttDependency: GanttDependencySchema,
  DatabaseViewData: DatabaseViewDataSchema,
  Database: DatabaseSchema,
  DatabaseList: DatabaseListSchema,
  DatabaseSources: DatabaseSourcesSchema,
  DatabaseCreate: DatabaseCreateSchema,
  DatabaseResult: DatabaseResultSchema,
  DatabaseCommand: DatabaseCommandSchema,
  DatabaseRecord: DatabaseRecordSchema,
  DatabaseRecordPage: DatabaseRecordPageSchema,
  DatabaseRecordCreate: DatabaseRecordCreateSchema,
  DatabaseRecordResult: DatabaseRecordResultSchema,
  DatabaseRecordCommand: DatabaseRecordCommandSchema,
  Template: TemplateSchema,
  SaveTemplate: SaveTemplateSchema,
  TemplateResult: TemplateResultSchema,
  TemplateClone: TemplateCloneSchema,
  TemplateCreateResult: TemplateCreateResultSchema,
  CancelTemplateClone: CancelTemplateCloneSchema,
  ContinueTemplateClone: ContinueTemplateCloneSchema,
  PageFromTemplate: PageFromTemplateSchema,
  DocumentCommentMessage: DocumentCommentMessageSchema,
  DocumentCommentThread: DocumentCommentThreadSchema,
  DocumentCommentList: DocumentCommentListSchema,
  DocumentCommentDetail: DocumentCommentDetailSchema,
  DocumentCommentCommand: DocumentCommentCommandSchema,
  DocumentCommentResult: DocumentCommentResultSchema,
  DocumentVersionCard: DocumentVersionCardSchema,
  DocumentVersionList: DocumentVersionListSchema,
  DocumentVersion: DocumentVersionSchema,
  DocumentVersionCommand: DocumentVersionCommandSchema,
  DocumentVersionResult: DocumentVersionResultSchema,
  PageCard: PageCardSchema,
  PageChildrenQuery: PageChildrenQuerySchema,
  PageChildren: PageChildrenSchema,
  PageCreate: PageCreateSchema,
  PageResult: PageResultSchema,
  PageCommand: PageCommandSchema,
  PageReferences: PageReferencesSchema,
  ChatMessage: ChatMessageSchema,
  ChatQuery: ChatQuerySchema,
  ChatPage: ChatPageSchema,
  ChatCommand: ChatCommandSchema,
  ChatResult: ChatResultSchema,
  MyWorkPage: MyWorkPageSchema,
  MyWorkRequest: MyWorkRequestSchema,
  PersonalItem: PersonalItemSchema,
  PersonalState: PersonalStateSchema,
  PersonalStateResult: PersonalStateResultSchema,

  QueryRequest: QueryRequestSchema,
  QuerySpec: QuerySpecSchema,
  TaskQueryPage: TaskQueryPageSchema,
  SavedView: SavedViewSchema,
  SaveView: SaveViewSchema,
  SaveViewResult: SaveViewResultSchema,
  BulkTasks: BulkTasksSchema,
  BulkTasksResult: BulkTasksResultSchema,

  Board: BoardSchema,
  Column: ColumnSchema,
  BoardPage: BoardPageSchema,
  BoardSnapshot: BoardSnapshotSchema,
  BoardCommand: BoardCommandSchema,
  BoardResult: BoardResultSchema,
  MovePlacement: MovePlacementSchema,
  MoveResult: MoveResultSchema,
  TaskLifecycleCommand: TaskLifecycleCommandSchema,
  TaskLifecycleResult: TaskLifecycleResultSchema,
  TaskHistoryPage: TaskHistoryPageSchema,
  TaskLinks: TaskLinksSchema,
  LinkCommand: LinkCommandSchema,
  LinkResult: LinkResultSchema,
  LinkedTarget: LinkedTargetSchema,
  TaskStructure: TaskStructureSchema,
  ChecklistCommand: ChecklistCommandSchema,
  FieldDefinition: FieldDefinitionSchema,
  CreateField: CreateFieldSchema,
  UpdateField: UpdateFieldSchema,
  OrderFields: OrderFieldsSchema,
  Task: TaskSchema,
  TaskCard: TaskCardSchema,
  CreateTask: CreateTaskSchema,
  UpdateTask: UpdateTaskSchema,
  FollowTask: FollowTaskSchema,
  Error: ErrorSchema,
  NotificationCard: NotificationCardSchema,
  NotificationPage: NotificationPageSchema,
  NotificationPreference: NotificationPreferenceSchema,
  UpdateNotificationPreference: UpdateNotificationPreferenceSchema,
  MuteNotification: MuteNotificationSchema,
  NotificationMuteResult: NotificationMuteResultSchema,
  ReadNotification: ReadNotificationSchema,
  NotificationReadResult: NotificationReadResultSchema,
  Project: ProjectSchema,
  ProjectSummary: ProjectSummarySchema,
  ProjectTeam: ProjectTeamSchema,
  Team: TeamSchema,
  TeamContacts: TeamContactsSchema,
  TeamCommand: TeamCommandSchema,
  TeamResult: TeamResultSchema,
  PersonProfile: PersonProfileSchema,
  Profile: ProfileSchema,
  BrowserLanguage: BrowserLanguageSchema,
  Event: EventSchema,
  FileUploadIntent: FileUploadIntentSchema,
  FileCompleteIntent: FileCompleteIntentSchema,
  FileMutationIntent: FileMutationIntentSchema,
  FileRecord: FileRecordSchema,
  FileUploadTicket: FileUploadTicketSchema,
  FilePage: FilePageSchema,
  UploadStart: UploadStartSchema,
  UploadComplete: UploadCompleteSchema,
  UploadTicket: UploadTicketSchema,
  UploadResult: UploadResultSchema,
  UpdateProfile: UpdateProfileSchema,
  AdminUser: AdminUserSchema,
  UpdateUser: UpdateUserSchema,
  AuditPage: AuditPageSchema,
  CreateProject: CreateProjectSchema,
  UpdateProject: UpdateProjectSchema,
  Member: MemberSchema,
  UpdateMember: UpdateMemberSchema,
  RemoveMember: RemoveMemberSchema,
  AssignManager: AssignManagerSchema,
  UnmanagedProject: UnmanagedProjectSchema,
  ShelfOrder: ShelfOrderSchema,
  CreateInvitation: CreateInvitationSchema,
  ProjectInvitation: ProjectInvitationSchema,
  RevokeInvitation: RevokeInvitationSchema,
  MyInvitation: MyInvitationSchema,
  DecideInvitation: DecideInvitationSchema,
  InvitationDecision: InvitationDecisionSchema,
  AccountRequest: AccountRequestSchema,
  Recurrence: RecurrenceSchema,
  RecurrenceCreate: RecurrenceCreateSchema,
  RecurrenceCommand: RecurrenceCommandSchema,
  RecurrenceList: RecurrenceListSchema,
  RecurrenceHistory: RecurrenceHistorySchema,
  RecurrencePreview: RecurrencePreviewSchema,
  RecurrenceDates: RecurrenceDatesSchema,
};
// One registry for all components, so schemas that refer to each other (the recursive nodes of a
// task description) become $refs between components instead of local $defs OpenAPI cannot resolve.
const registry = z.registry<{ id: string }>();
for (const [id, schema] of Object.entries({
  ...schemas,
  RichBlock: RichBlockSchema,
  RichListItem: RichListItemSchema,
}))
  registry.add(schema, { id });
type JsonSchema = z.core.JSONSchema.BaseSchema;
const components: Record<string, JsonSchema> = Object.fromEntries(
  Object.entries(
    z.toJSONSchema(registry, { target: "draft-2020-12", uri: (id) => "#/components/schemas/" + id }).schemas,
  ).map(([k, v]) => {
    const { $schema: _s, $id: _i, ...j } = v as JsonSchema;
    return [k, j];
  }),
);
// A Zod refinement is enforced at runtime; represent its equivalent in OpenAPI.
for (const name of ["UpdateTask", "UpdateUser", "UpdateProject", "UpdateMember", "UpdateField"]) {
  const update = components[name] as unknown as { properties: { payload: Record<string, unknown> } };
  update.properties.payload.minProperties = 1;
}
const response = (name: string, array = false) => ({
  description: "Success",
  content: {
    "application/json": {
      schema: array
        ? { type: "array", items: { $ref: "#/components/schemas/" + name } }
        : { $ref: "#/components/schemas/" + name },
    },
  },
});
const error = {
  description: "Rejected request",
  content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
};
const uuid = (name: string) => ({
  name,
  in: "path",
  required: true,
  schema: { type: "string", format: "uuid" },
});
const parameters = [uuid("id")];
// Removal and manager assignment answer with a small confirmation object.
const confirmation = (properties: Record<string, unknown>) => ({
  description: "Success",
  content: {
    "application/json": {
      schema: { type: "object", properties, required: Object.keys(properties), additionalProperties: false },
    },
  },
});
const idSchema = { type: "string", format: "uuid" };
const body = (name: string) => ({
  required: true,
  content: { "application/json": { schema: { $ref: "#/components/schemas/" + name } } },
});
const doc = {
  openapi: "3.1.0",
  info: { title: "Polka API", version: "0.0.1" },
  security: [{ bearerAuth: [] }],
  components: {
    schemas: components,
    securitySchemes: { bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" } },
  },
  paths: {
    "/api/v1/exports": {
      post: {
        operationId: "createExport",
        requestBody: body("ExportCreate"),
        responses: {
          202: response("ExportRun"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
          429: error,
        },
      },
      get: {
        operationId: "listExports",
        parameters: [
          {
            name: "kind",
            in: "query",
            required: true,
            schema: { type: "string", enum: ["project", "database", "page"] },
          },
          { name: "id", in: "query", required: true, schema: idSchema },
          {
            name: "format",
            in: "query",
            required: true,
            schema: { type: "string", enum: ["csv", "json", "markdown"] },
          },
        ],
        responses: { 200: response("ExportList"), 400: error, 401: error, 403: error, 404: error },
      },
    },
    "/api/v1/exports/{id}": {
      get: {
        operationId: "getExport",
        parameters,
        responses: { 200: response("ExportRun"), 401: error, 403: error, 404: error },
      },
    },
    "/api/v1/exports/{id}/cancel": {
      post: {
        operationId: "cancelExport",
        parameters,
        requestBody: body("ExportCancel"),
        responses: { 200: response("ExportRun"), 400: error, 401: error, 404: error, 409: error },
      },
    },
    "/api/v1/exports/{id}/download": {
      get: {
        operationId: "downloadExport",
        parameters,
        responses: {
          200: {
            description: "Private export artifact",
            content: { "application/octet-stream": { schema: { type: "string", format: "binary" } } },
          },
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },

    "/api/v1/search": {
      get: {
        operationId: "search",
        parameters: [
          {
            name: "q",
            in: "query",
            required: true,
            schema: { type: "string", minLength: 2, maxLength: 160 },
          },
          { name: "kind", in: "query", schema: { type: "string", enum: ["task", "page", "project"] } },
          { name: "projectId", in: "query", schema: { type: "string", format: "uuid" } },
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 50, default: 20 } },
          { name: "offset", in: "query", schema: { type: "integer", minimum: 0, maximum: 1000, default: 0 } },
        ],
        responses: { 200: response("SearchResult"), 400: error, 401: error, 404: error, 503: error },
      },
    },
    "/api/v1/projects/{id}/recurrences": {
      get: {
        operationId: "listRecurrences",
        parameters: [
          ...parameters,
          { name: "cursor", in: "query", required: false, schema: { type: "string", format: "uuid" } },
        ],
        responses: {
          200: response("RecurrenceList"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
      post: {
        operationId: "createRecurrence",
        parameters: parameters,
        requestBody: body("RecurrenceCreate"),
        responses: {
          200: response("Recurrence"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },
    "/api/v1/recurrences/{id}": {
      get: {
        operationId: "readRecurrence",
        parameters,
        responses: { 200: response("Recurrence"), 401: error, 403: error, 404: error },
      },
      patch: {
        operationId: "commandRecurrence",
        parameters: parameters,
        requestBody: body("RecurrenceCommand"),
        responses: {
          200: response("Recurrence"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },
    "/api/v1/recurrences/{id}/history": {
      get: {
        operationId: "recurrenceHistory",
        parameters: parameters,
        responses: {
          200: response("RecurrenceHistory"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },
    "/api/v1/recurrences/preview": {
      post: {
        operationId: "previewRecurrence",
        parameters: [],
        requestBody: body("RecurrencePreview"),
        responses: {
          200: response("RecurrenceDates"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },

    "/api/v1/tasks/{id}/chat": {
      get: {
        operationId: "readChat",
        parameters: [
          ...parameters,
          { in: "query", name: "before", schema: { type: "integer", minimum: 0, maximum: 2147483647 } },
          { in: "query", name: "threadId", schema: { type: "string", format: "uuid" } },
        ],
        responses: { 200: response("ChatPage"), 400: error, 401: error, 404: error },
      },
      post: {
        operationId: "chatCommand",
        parameters,
        requestBody: body("ChatCommand"),
        responses: {
          200: response("ChatResult"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },
    "/api/v1/me/work": {
      post: {
        operationId: "myWork",
        parameters: [{ name: "includeColumns", in: "query", schema: { type: "boolean" } }],
        requestBody: body("MyWorkRequest"),
        responses: { 200: response("MyWorkPage"), 400: error, 401: error, 409: error },
      },
    },
    "/api/v1/me/personal": {
      get: { operationId: "personalItems", responses: { 200: response("PersonalItem", true), 401: error } },
      post: {
        operationId: "setPersonal",
        requestBody: body("PersonalState"),
        responses: { 200: response("PersonalStateResult"), 400: error, 401: error, 404: error, 409: error },
      },
    },

    "/api/v1/projects/{id}/work-templates": {
      get: {
        operationId: "listWorkTemplates",
        parameters: [
          ...parameters,
          { name: "cursor", in: "query", schema: { type: "string", format: "uuid" } },
        ],
        responses: {
          200: response("WorkTemplateList"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
      post: {
        operationId: "saveWorkTemplate",
        parameters,
        requestBody: body("WorkTemplateSave"),
        responses: {
          200: response("WorkTemplateCard"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },
    "/api/v1/work-templates/{id}": {
      get: {
        operationId: "readWorkTemplate",
        parameters: [
          ...parameters,
          { name: "revisionId", in: "query", schema: { type: "string", format: "uuid" } },
        ],
        responses: {
          200: response("WorkTemplate"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
      patch: {
        operationId: "updateWorkTemplate",
        parameters,
        requestBody: body("WorkTemplateUpdate"),
        responses: {
          200: response("WorkTemplateCard"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },
    "/api/v1/work-templates/{id}/apply": {
      post: {
        operationId: "applyWorkTemplate",
        parameters,
        requestBody: body("WorkTemplateApply"),
        responses: {
          200: response("WorkTemplateResult"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },
    "/api/v1/tasks/{id}/milestone-reviews": {
      get: {
        operationId: "milestoneReviews",
        parameters: [
          ...parameters,
          { in: "query", name: "before", schema: { type: "integer", minimum: 1, maximum: 2147483647 } },
        ],
        responses: { 200: response("MilestoneReviewsPage"), 400: error, 401: error, 404: error },
      },
      post: {
        operationId: "submitMilestoneReview",
        parameters,
        requestBody: body("SubmitMilestoneReview"),
        responses: {
          201: response("MilestoneReviewEntry"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },
    "/api/v1/tasks/{id}/estimate": {
      get: {
        operationId: "readEstimate",
        parameters,
        responses: { 200: response("Estimate"), 401: error, 404: error },
      },
      patch: {
        operationId: "setEstimate",
        parameters,
        requestBody: body("SetEstimate"),
        responses: { 200: response("Estimate"), 400: error, 401: error, 403: error, 404: error, 409: error },
      },
    },
    "/api/v1/projects/{id}/time-report": {
      post: {
        operationId: "timeReport",
        parameters,
        requestBody: body("TimeReportQuery"),
        responses: { 200: response("TimeReport"), 400: error, 401: error, 404: error },
      },
    },
    "/api/v1/tasks/{id}/clocks": {
      get: {
        operationId: "taskClocks",
        parameters: parameters,
        responses: { 200: response("TaskClocks"), 401: error, 404: error },
      },
    },
    "/api/v1/tasks/{id}/clocks/commands": {
      post: {
        operationId: "commandTaskClock",
        parameters: parameters,
        requestBody: body("TaskClockCommand"),
        responses: {
          200: response("TaskClocks"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },
    "/api/v1/time/active": {
      get: { operationId: "activeTimer", responses: { 200: response("ActiveTimer"), 401: error } },
    },
    "/api/v1/tasks/{id}/time": {
      get: {
        operationId: "taskTime",
        parameters: [
          ...parameters,
          { name: "cursor", in: "query", schema: { type: "string", maxLength: 1000 } },
        ],
        responses: { 200: response("TimeEntries"), 400: error, 401: error, 404: error },
      },
    },
    "/api/v1/tasks/{id}/time/start": {
      post: {
        operationId: "startTimer",
        parameters,
        requestBody: body("StartTimer"),
        responses: {
          200: response("TimeCommandResult"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },
    "/api/v1/time/timers/{id}/commands": {
      post: {
        operationId: "commandTimer",
        parameters,
        requestBody: body("TimerCommand"),
        responses: {
          200: response("TimeCommandResult"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },
    "/api/v1/tasks/{id}/time/entries": {
      post: {
        operationId: "createTimeEntry",
        parameters,
        requestBody: body("CreateTimeEntry"),
        responses: { 201: response("TimeEntry"), 400: error, 401: error, 403: error, 404: error, 409: error },
      },
    },
    "/api/v1/time/entries/{id}": {
      get: {
        operationId: "readTimeEntry",
        parameters,
        responses: { 200: response("TimeEntry"), 401: error, 404: error },
      },
      patch: {
        operationId: "correctTimeEntry",
        parameters,
        requestBody: body("CorrectTimeEntry"),
        responses: { 200: response("TimeEntry"), 400: error, 401: error, 403: error, 404: error, 409: error },
      },
    },
    "/api/v1/projects/{id}/schedule-overview": {
      post: {
        operationId: "scheduleOverview",
        parameters,
        requestBody: body("ScheduleOverviewQuery"),
        responses: { 200: response("ScheduleOverview"), 400: error, 401: error, 403: error, 404: error },
      },
    },
    "/api/v1/projects/{id}/gantt": {
      post: {
        operationId: "ganttTasks",
        parameters,
        requestBody: body("GanttQuery"),
        responses: { 200: response("GanttPage"), 400: error, 401: error, 403: error, 404: error, 409: error },
      },
    },
    "/api/v1/projects/{id}/calendar": {
      post: {
        operationId: "calendarTasks",
        parameters,
        requestBody: body("CalendarQuery"),
        responses: {
          200: response("TaskQueryPage"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },
    "/api/v1/projects/{id}/task-query": {
      post: {
        operationId: "queryTasks",
        parameters,
        requestBody: body("QueryRequest"),
        responses: { 200: response("TaskQueryPage"), 400: error, 401: error, 404: error, 409: error },
      },
    },
    "/api/v1/projects/{id}/task-bulk": {
      post: {
        operationId: "bulkTasks",
        parameters,
        requestBody: body("BulkTasks"),
        responses: { 200: response("BulkTasksResult"), 400: error, 401: error, 403: error, 404: error },
      },
    },
    "/api/v1/projects/{id}/views": {
      get: {
        operationId: "listViews",
        parameters,
        responses: { 200: response("SavedView", true), 401: error, 404: error },
      },
    },
    "/api/v1/projects/{id}/view-commands": {
      post: {
        operationId: "saveView",
        parameters,
        requestBody: body("SaveView"),
        responses: {
          200: response("SaveViewResult"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },

    "/api/v1/projects/{id}/boards": {
      get: {
        operationId: "listBoards",
        parameters,
        responses: { 200: response("Board", true), 401: error, 404: error },
      },
    },
    "/api/v1/projects/{id}/board-commands": {
      post: {
        operationId: "configureBoard",
        parameters,
        requestBody: body("BoardCommand"),
        responses: {
          200: response("BoardResult"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },
    "/api/v1/boards/{id}/columns": {
      get: {
        operationId: "listBoardColumns",
        parameters,
        responses: { 200: response("Column", true), 401: error, 404: error },
      },
    },
    "/api/v1/boards/{id}": {
      get: {
        operationId: "readBoard",
        parameters: [uuid("id"), { name: "focus", in: "query", schema: idSchema }],
        responses: { 200: response("BoardSnapshot"), 400: error, 401: error, 404: error },
      },
    },
    "/api/v1/boards/{id}/columns/{column}/tasks": {
      get: {
        operationId: "readColumn",
        parameters: [
          uuid("id"),
          uuid("column"),
          { name: "cursor", in: "query", schema: idSchema },
          { name: "before", in: "query", schema: idSchema },
          { name: "version", in: "query", required: true, schema: { type: "integer", minimum: 1 } },
        ],
        responses: { 200: response("BoardPage"), 400: error, 401: error, 404: error, 409: error },
      },
    },
    "/api/v1/tasks/{id}/placement": {
      post: {
        operationId: "movePlacement",
        parameters,
        requestBody: body("MovePlacement"),
        responses: {
          200: response("MoveResult"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },

    "/api/v1/me/notifications": {
      get: {
        operationId: "notifications",
        parameters: [{ name: "cursor", in: "query", schema: idSchema }],
        responses: { 200: response("NotificationPage"), 400: error, 401: error, 404: error },
      },
    },
    "/api/v1/me/notifications/preferences": {
      get: {
        operationId: "notificationPreferences",
        responses: { 200: response("NotificationPreference"), 401: error },
      },
      post: {
        operationId: "updateNotificationPreferences",
        requestBody: body("UpdateNotificationPreference"),
        responses: { 200: response("NotificationPreference"), 400: error, 401: error, 409: error },
      },
    },
    "/api/v1/me/notifications/mutes/{project}": {
      get: {
        operationId: "notificationMutes",
        parameters: [uuid("project")],
        responses: { 200: response("NotificationMuteResult", true), 401: error, 404: error },
      },
    },
    "/api/v1/me/notifications/mutes": {
      post: {
        operationId: "setNotificationMute",
        requestBody: body("MuteNotification"),
        responses: {
          200: response("NotificationMuteResult"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },
    "/api/v1/me/notifications/{id}/read": {
      post: {
        operationId: "readNotification",
        parameters,
        requestBody: body("ReadNotification"),
        responses: {
          200: response("NotificationReadResult"),
          400: error,
          401: error,
          404: error,
          409: error,
        },
      },
    },
    "/api/v1/me/browser-language": {
      post: {
        operationId: "rememberBrowserLanguage",
        requestBody: body("BrowserLanguage"),
        responses: { 200: response("BrowserLanguage"), 400: error, 401: error },
      },
    },
    "/api/v1/me": {
      get: { operationId: "getProfile", responses: { 200: response("Profile"), 401: error } },
      patch: {
        operationId: "updateProfile",
        requestBody: body("UpdateProfile"),
        responses: { 200: response("Profile"), 400: error, 401: error, 409: error },
      },
    },
    "/api/v1/projects": {
      get: { operationId: "listProjects", responses: { 200: response("Project", true), 401: error } },
      post: {
        operationId: "createProject",
        requestBody: body("CreateProject"),
        responses: { 201: response("Project"), 400: error, 401: error, 403: error, 409: error },
      },
    },
    "/api/v1/projects/{id}/invitations": {
      get: {
        operationId: "listProjectInvitations",
        parameters,
        responses: { 200: response("ProjectInvitation", true), 401: error, 403: error, 404: error },
      },
      post: {
        operationId: "createInvitation",
        parameters,
        requestBody: body("CreateInvitation"),
        responses: {
          201: response("ProjectInvitation"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
          429: error,
        },
      },
    },
    "/api/v1/projects/{id}/invitations/{invitationId}/revoke": {
      post: {
        operationId: "revokeInvitation",
        parameters: [uuid("id"), uuid("invitationId")],
        requestBody: body("RevokeInvitation"),
        responses: { 200: response("ProjectInvitation"), 401: error, 403: error, 404: error, 409: error },
      },
    },
    "/api/v1/invitations": {
      get: { operationId: "myInvitations", responses: { 200: response("MyInvitation", true), 401: error } },
    },
    "/api/v1/invitations/{id}/accept": {
      post: {
        operationId: "acceptInvitation",
        parameters,
        requestBody: body("DecideInvitation"),
        responses: { 200: response("InvitationDecision"), 401: error, 404: error, 409: error },
      },
    },
    "/api/v1/invitations/{id}/decline": {
      post: {
        operationId: "declineInvitation",
        parameters,
        requestBody: body("DecideInvitation"),
        responses: { 200: response("InvitationDecision"), 401: error, 404: error, 409: error },
      },
    },
    "/api/v1/admin/account-requests": {
      get: {
        operationId: "listAccountRequests",
        responses: { 200: response("AccountRequest", true), 401: error, 403: error },
      },
    },
    "/api/v1/shelf/summaries": {
      get: {
        operationId: "projectSummaries",
        responses: { 200: response("ProjectSummary", true), 401: error },
      },
    },
    "/api/v1/people/{id}": {
      get: {
        operationId: "personProfile",
        parameters,
        responses: { 200: response("PersonProfile"), 401: error, 404: error },
      },
    },
    "/api/v1/teams": {
      get: { operationId: "myTeams", responses: { 200: response("Team", true), 401: error, 403: error } },
      post: {
        operationId: "changeTeam",
        requestBody: body("TeamCommand"),
        responses: {
          200: response("TeamResult"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },
    "/api/v1/teams/contacts": {
      get: {
        operationId: "teamContacts",
        parameters: [{ name: "q", in: "query", schema: { type: "string", maxLength: 120 } }],
        responses: { 200: response("TeamContacts"), 400: error, 401: error, 403: error },
      },
    },
    "/api/v1/projects/{id}/teams": {
      get: {
        operationId: "projectTeams",
        parameters,
        responses: { 200: response("ProjectTeam", true), 401: error, 403: error, 404: error },
      },
    },
    "/api/v1/shelf/order": {
      post: {
        operationId: "orderShelf",
        requestBody: body("ShelfOrder"),
        responses: { 200: response("Project", true), 400: error, 401: error, 404: error, 409: error },
      },
    },
    "/api/v1/projects/{id}": {
      patch: {
        operationId: "updateProject",
        parameters,
        requestBody: body("UpdateProject"),
        responses: { 200: response("Project"), 400: error, 401: error, 403: error, 404: error, 409: error },
      },
    },
    "/api/v1/projects/{id}/fields": {
      get: {
        operationId: "listFields",
        parameters,
        responses: { 200: response("FieldDefinition", true), 401: error, 404: error },
      },
      post: {
        operationId: "createField",
        parameters,
        requestBody: body("CreateField"),
        responses: {
          201: response("FieldDefinition"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },
    "/api/v1/projects/{id}/fields/{fieldId}": {
      patch: {
        operationId: "updateField",
        parameters: [uuid("id"), uuid("fieldId")],
        requestBody: body("UpdateField"),
        responses: {
          200: response("FieldDefinition"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },
    "/api/v1/projects/{id}/field-order": {
      post: {
        operationId: "orderFields",
        parameters,
        requestBody: body("OrderFields"),
        responses: {
          200: response("FieldDefinition", true),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },
    "/api/v1/projects/{id}/members": {
      get: {
        operationId: "listMembers",
        parameters,
        responses: { 200: response("Member", true), 401: error, 404: error },
      },
    },
    "/api/v1/projects/{id}/members/{userId}": {
      patch: {
        operationId: "updateMember",
        parameters: [uuid("id"), uuid("userId")],
        requestBody: body("UpdateMember"),
        responses: { 200: response("Member"), 400: error, 401: error, 403: error, 404: error, 409: error },
      },
    },
    "/api/v1/projects/{id}/members/{userId}/remove": {
      post: {
        operationId: "removeMember",
        parameters: [uuid("id"), uuid("userId")],
        requestBody: body("RemoveMember"),
        responses: {
          200: confirmation({ projectId: idSchema, userId: idSchema, removed: { const: true } }),
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },
    "/api/v1/admin/users": {
      get: {
        operationId: "listUsers",
        responses: { 200: response("AdminUser", true), 401: error, 403: error },
      },
    },
    "/api/v1/admin/users/{id}": {
      patch: {
        operationId: "updateUser",
        parameters,
        requestBody: body("UpdateUser"),
        responses: { 200: response("AdminUser"), 400: error, 401: error, 403: error, 404: error, 409: error },
      },
    },
    "/api/v1/admin/audit": {
      get: {
        operationId: "listAudit",
        parameters: [
          { name: "cursor", in: "query", required: false, schema: { type: "string", maxLength: 64 } },
          {
            name: "limit",
            in: "query",
            required: false,
            schema: { type: "integer", minimum: 1, maximum: 200 },
          },
        ],
        responses: { 200: response("AuditPage"), 400: error, 401: error, 403: error },
      },
    },
    "/api/v1/admin/projects/unmanaged": {
      get: {
        operationId: "listUnmanagedProjects",
        responses: { 200: response("UnmanagedProject", true), 401: error, 403: error },
      },
    },
    "/api/v1/admin/projects/{id}/manager": {
      post: {
        operationId: "assignManager",
        parameters,
        requestBody: body("AssignManager"),
        responses: {
          200: confirmation({ projectId: idSchema, userId: idSchema, role: { const: "manager" } }),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },
    "/api/v1/tasks": {
      get: {
        operationId: "listTasks",
        parameters: [
          { name: "projectId", in: "query", required: true, schema: { type: "string", format: "uuid" } },
        ],
        responses: { 200: response("Task", true), 404: error },
      },
      post: {
        operationId: "createTask",
        requestBody: body("CreateTask"),
        responses: { 201: response("TaskCard"), 400: error, 401: error, 403: error, 404: error, 409: error },
      },
    },
    "/api/v1/uploads": {
      get: {
        operationId: "listFiles",
        parameters: [
          { name: "projectId", in: "query", required: false, schema: { type: "string", format: "uuid" } },
          { name: "pageId", in: "query", schema: { type: "string", format: "uuid" } },
          { name: "taskId", in: "query", schema: { type: "string", format: "uuid" } },
          { name: "cursor", in: "query", schema: { type: "string", format: "uuid" } },
        ],
        responses: { 200: response("FilePage"), 401: error, 403: error, 404: error },
      },
      post: {
        operationId: "startUpload",
        requestBody: body("FileUploadIntent"),
        responses: {
          201: response("FileUploadTicket"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },
    "/api/v1/uploads/{id}": {
      get: {
        operationId: "getFile",
        parameters,
        responses: { 200: response("FileRecord"), 401: error, 403: error, 404: error },
      },
    },
    "/api/v1/uploads/{id}/complete": {
      post: {
        operationId: "completeUpload",
        parameters,
        requestBody: body("FileCompleteIntent"),
        responses: {
          201: response("FileRecord"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },
    "/api/v1/uploads/{id}/abort": {
      post: {
        operationId: "abortUpload",
        parameters,
        requestBody: body("FileMutationIntent"),
        responses: {
          201: response("FileRecord"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },
    "/api/v1/uploads/{id}/delete": {
      post: {
        operationId: "deleteFile",
        parameters,
        requestBody: body("FileMutationIntent"),
        responses: {
          201: response("FileRecord"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },
    "/api/v1/uploads/{id}/content": {
      get: {
        operationId: "downloadFile",
        parameters,
        responses: {
          200: {
            description: "Private attachment bytes; current source ACL rechecked after S3 I/O",
            content: { "application/octet-stream": { schema: { type: "string", format: "binary" } } },
          },
          401: error,
          403: error,
          404: error,
          409: error,
          503: error,
        },
      },
    },
    "/api/v1/page-templates": {
      get: {
        operationId: "pageTemplates",
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: "projectId", in: "query", schema: { type: "string", format: "uuid" } },
          { name: "cursor", in: "query", schema: { type: "string", format: "uuid" } },
        ],
        responses: {
          200: response("TemplateList"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },
    "/api/v1/page-templates/{id}": {
      get: {
        operationId: "pageTemplate",
        security: [{ bearerAuth: [] }],
        parameters: [uuid("id")],
        responses: { 200: response("Template"), 400: error, 401: error, 403: error, 404: error, 409: error },
      },
    },
    "/api/v1/pages/{pageId}/templates": {
      post: {
        operationId: "savePageTemplate",
        security: [{ bearerAuth: [] }],
        parameters: [uuid("pageId")],
        requestBody: body("SaveTemplate"),
        responses: {
          201: response("TemplateResult"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },
    "/api/v1/pages/from-template": {
      post: {
        operationId: "createPageFromTemplate",
        security: [{ bearerAuth: [] }],
        requestBody: body("PageFromTemplate"),
        responses: {
          201: response("TemplateCreateResult"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },
    "/api/v1/page-template-clones/{id}": {
      get: {
        operationId: "templateClone",
        security: [{ bearerAuth: [] }],
        parameters: [uuid("id")],
        responses: { 200: response("TemplateClone"), 401: error, 403: error, 404: error, 409: error },
      },
    },
    "/api/v1/page-template-clones/{id}/continue": {
      post: {
        operationId: "continueTemplateClone",
        security: [{ bearerAuth: [] }],
        parameters: [uuid("id")],
        requestBody: body("ContinueTemplateClone"),
        responses: { 201: response("TemplateClone"), 401: error, 403: error, 404: error, 409: error },
      },
    },
    "/api/v1/page-template-clones/{id}/cancel": {
      post: {
        operationId: "cancelTemplateClone",
        security: [{ bearerAuth: [] }],
        parameters: [uuid("id")],
        requestBody: body("CancelTemplateClone"),
        responses: {
          201: response("TemplateClone"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },
    "/api/v1/pages/{pageId}/comments": {
      get: {
        operationId: "pageComments",
        security: [{ bearerAuth: [] }],
        parameters: [
          uuid("pageId"),
          { in: "query", name: "cursor", schema: { type: "string", format: "uuid" } },
        ],
        responses: { 200: response("DocumentCommentList"), 400: error, 401: error, 403: error, 404: error },
      },
    },
    "/api/v1/pages/{pageId}/comments/{id}": {
      get: {
        operationId: "pageComment",
        security: [{ bearerAuth: [] }],
        parameters: [
          uuid("pageId"),
          uuid("id"),
          { in: "query", name: "cursor", schema: { type: "string", format: "uuid" } },
        ],
        responses: { 200: response("DocumentCommentDetail"), 400: error, 401: error, 403: error, 404: error },
      },
    },
    "/api/v1/pages/{pageId}/comments/commands": {
      post: {
        operationId: "pageCommentCommand",
        security: [{ bearerAuth: [] }],
        parameters: [uuid("pageId")],
        requestBody: body("DocumentCommentCommand"),
        responses: {
          201: response("DocumentCommentResult"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },
    "/api/v1/pages/{pageId}/versions": {
      get: {
        operationId: "pageVersions",
        security: [{ bearerAuth: [] }],
        parameters: [
          uuid("pageId"),
          { in: "query", name: "cursor", schema: { type: "string", format: "uuid" } },
        ],
        responses: { 200: response("DocumentVersionList"), 401: error, 403: error, 404: error },
      },
    },
    "/api/v1/pages/{pageId}/versions/{id}": {
      get: {
        operationId: "pageVersion",
        security: [{ bearerAuth: [] }],
        parameters: [uuid("pageId"), uuid("id")],
        responses: { 200: response("DocumentVersion"), 401: error, 403: error, 404: error, 409: error },
      },
    },
    "/api/v1/pages/{pageId}/versions/commands": {
      post: {
        operationId: "editPageVersion",
        security: [{ bearerAuth: [] }],
        parameters: [uuid("pageId")],
        requestBody: body("DocumentVersionCommand"),
        responses: { 201: response("DocumentVersionResult"), 401: error, 403: error, 404: error, 409: error },
      },
    },
    "/api/v1/database-views": {
      get: {
        operationId: "listDatabaseViews",
        security: [{ bearerAuth: [] }],
        parameters: [
          { in: "query", name: "hostPageId", required: true, schema: { type: "string", format: "uuid" } },
        ],
        responses: { 200: response("DatabaseViewList"), 403: error, 404: error },
      },
      post: {
        operationId: "createDatabaseView",
        security: [{ bearerAuth: [] }],
        requestBody: body("DatabaseViewCreate"),
        responses: { 201: response("DatabaseViewResult"), 400: error, 403: error, 404: error, 409: error },
      },
    },
    "/api/v1/database-views/{id}": {
      get: {
        operationId: "getDatabaseView",
        security: [{ bearerAuth: [] }],
        parameters: [uuid("id")],
        responses: { 200: response("DatabaseViewDetail"), 403: error, 404: error },
      },
    },
    "/api/v1/database-views/{id}/commands": {
      post: {
        operationId: "changeDatabaseView",
        security: [{ bearerAuth: [] }],
        parameters: [uuid("id")],
        requestBody: body("DatabaseViewCommand"),
        responses: { 201: response("DatabaseViewResult"), 400: error, 403: error, 404: error, 409: error },
      },
    },
    "/api/v1/database-views/{id}/query": {
      post: {
        operationId: "queryDatabaseView",
        security: [{ bearerAuth: [] }],
        parameters: [uuid("id")],
        requestBody: body("DatabaseViewQuery"),
        responses: { 200: response("DatabaseViewData"), 400: error, 403: error, 404: error, 409: error },
      },
    },
    "/api/v1/database-views/{id}/records": {
      post: {
        operationId: "createViewRecord",
        security: [{ bearerAuth: [] }],
        parameters: [uuid("id")],
        requestBody: body("DatabaseRecordCreate"),
        responses: { 201: response("DatabaseRecordResult"), 400: error, 403: error, 404: error, 409: error },
      },
    },
    "/api/v1/database-views/{id}/records/{recordId}/commands": {
      post: {
        operationId: "changeViewRecord",
        security: [{ bearerAuth: [] }],
        parameters: [uuid("id"), uuid("recordId")],
        requestBody: body("DatabaseRecordCommand"),
        responses: { 201: response("DatabaseRecordResult"), 400: error, 403: error, 404: error, 409: error },
      },
    },
    "/api/v1/databases": {
      get: {
        operationId: "listDatabases",
        security: [{ bearerAuth: [] }],
        parameters: [
          { in: "query", name: "sourcePageId", required: true, schema: { type: "string", format: "uuid" } },
        ],
        responses: { 200: response("DatabaseList"), 403: error, 404: error },
      },
      post: {
        operationId: "createDatabase",
        security: [{ bearerAuth: [] }],
        requestBody: body("DatabaseCreate"),
        responses: { 201: response("DatabaseResult"), 400: error, 403: error, 409: error },
      },
    },
    "/api/v1/databases/sources": {
      get: {
        operationId: "searchDatabaseSources",
        security: [{ bearerAuth: [] }],
        parameters: [
          { in: "query", name: "hostPageId", required: true, schema: { type: "string", format: "uuid" } },
          { in: "query", name: "q", schema: { type: "string", maxLength: 200 } },
          { in: "query", name: "offset", schema: { type: "integer", minimum: 0, maximum: 2147483597 } },
        ],
        responses: { 200: response("DatabaseSources"), 400: error, 403: error, 404: error },
      },
    },
    "/api/v1/databases/{id}": {
      get: {
        operationId: "getDatabase",
        security: [{ bearerAuth: [] }],
        parameters: [uuid("id")],
        responses: { 200: response("Database"), 403: error, 404: error },
      },
    },
    "/api/v1/databases/{id}/commands": {
      post: {
        operationId: "changeDatabase",
        security: [{ bearerAuth: [] }],
        parameters: [uuid("id")],
        requestBody: body("DatabaseCommand"),
        responses: { 201: response("DatabaseResult"), 400: error, 403: error, 404: error, 409: error },
      },
    },
    "/api/v1/databases/{id}/records": {
      get: {
        operationId: "listDatabaseRecords",
        security: [{ bearerAuth: [] }],
        parameters: [
          uuid("id"),
          { in: "query", name: "cursor", schema: { type: "string", format: "uuid" } },
          { in: "query", name: "archived", schema: { type: "string", enum: ["true", "false"] } },
        ],
        responses: { 200: response("DatabaseRecordPage"), 403: error, 404: error },
      },
      post: {
        operationId: "createDatabaseRecord",
        security: [{ bearerAuth: [] }],
        parameters: [uuid("id")],
        requestBody: body("DatabaseRecordCreate"),
        responses: { 201: response("DatabaseRecordResult"), 400: error, 403: error, 404: error, 409: error },
      },
    },
    "/api/v1/databases/{id}/records/{recordId}/commands": {
      post: {
        operationId: "changeDatabaseRecord",
        security: [{ bearerAuth: [] }],
        parameters: [uuid("id"), uuid("recordId")],
        requestBody: body("DatabaseRecordCommand"),
        responses: { 201: response("DatabaseRecordResult"), 400: error, 403: error, 404: error, 409: error },
      },
    },
    "/api/v1/pages": {
      get: {
        operationId: "pageChildren",
        security: [{ bearerAuth: [] }],
        parameters: [
          { in: "query", name: "projectId", schema: { type: "string", format: "uuid" } },
          { in: "query", name: "parentId", schema: { type: "string", format: "uuid" } },
          { in: "query", name: "cursor", schema: { type: "string", format: "uuid" } },
        ],
        responses: { 200: response("PageChildren") },
      },
      post: {
        operationId: "createPage",
        security: [{ bearerAuth: [] }],
        requestBody: body("PageCreate"),
        responses: { 201: response("PageResult") },
      },
    },
    "/api/v1/pages/{id}": {
      get: {
        operationId: "getPage",
        security: [{ bearerAuth: [] }],
        parameters: [uuid("id")],
        responses: { 200: response("PageCard") },
      },
    },
    "/api/v1/pages/{id}/links": {
      get: {
        operationId: "pageLinks",
        security: [{ bearerAuth: [] }],
        parameters: [uuid("id"), { name: "includeTaskStatus", in: "query", schema: { type: "boolean" } }],
        responses: { 200: response("PageReferences") },
      },
    },
    "/api/v1/pages/{id}/commands": {
      post: {
        operationId: "editPage",
        security: [{ bearerAuth: [] }],
        parameters: [uuid("id")],
        requestBody: body("PageCommand"),
        responses: { 201: response("PageResult") },
      },
    },
    "/api/v1/projects/{id}/pages": {
      get: {
        operationId: "listPageReferences",
        parameters: [
          ...parameters,
          { name: "cursor", in: "query", required: false, schema: { type: "string", format: "uuid" } },
          {
            name: "q",
            in: "query",
            required: false,
            schema: { type: "string", minLength: 1, maxLength: 160 },
          },
        ],
        responses: { 200: response("LinkedTarget", true), 401: error, 403: error, 404: error },
      },
    },
    "/api/v1/tasks/{id}/links": {
      get: {
        operationId: "getTaskLinks",
        parameters: [
          ...parameters,
          { name: "includeStatus", in: "query", required: false, schema: { type: "boolean" } },
        ],
        responses: { 200: response("TaskLinks"), 401: error, 404: error },
      },
      post: {
        operationId: "editTaskLinks",
        parameters,
        requestBody: body("LinkCommand"),
        responses: {
          200: response("LinkResult"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },
    "/api/v1/tasks/{id}/history": {
      get: {
        operationId: "taskHistory",
        parameters: [
          ...parameters,
          { name: "cursor", in: "query", schema: idSchema },
          {
            name: "language",
            in: "query",
            description:
              "Localize history labels, dates and checklist metadata. Omitting it keeps the original Russian labels and ISO dates.",
            schema: { type: "string", enum: LanguageSchema.options },
          },
        ],
        responses: { 200: response("TaskHistoryPage"), 400: error, 401: error, 404: error },
      },
    },
    "/api/v1/tasks/{id}/lifecycle": {
      post: {
        operationId: "taskLifecycle",
        parameters,
        requestBody: body("TaskLifecycleCommand"),
        responses: {
          200: response("TaskLifecycleResult"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },
    "/api/v1/projects/{id}/task-recovery": {
      get: {
        operationId: "taskRecovery",
        parameters: [
          ...parameters,
          {
            name: "state",
            in: "query",
            required: true,
            schema: { type: "string", enum: ["archived", "deleted"] },
          },
          { name: "cursor", in: "query", required: false, schema: { type: "string", format: "uuid" } },
        ],
        responses: { 200: response("Task", true), 401: error, 404: error },
      },
    },
    "/api/v1/tasks/{id}/structure": {
      get: {
        operationId: "getTaskStructure",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { 200: response("TaskStructure"), 401: error, 404: error },
      },
    },
    "/api/v1/tasks/{id}/checklist": {
      post: {
        operationId: "editChecklist",
        parameters,
        requestBody: body("ChecklistCommand"),
        responses: {
          200: response("TaskStructure"),
          400: error,
          401: error,
          403: error,
          404: error,
          409: error,
        },
      },
    },
    "/api/v1/tasks/{id}": {
      get: {
        operationId: "getTask",
        // The UUID or the key of the task (PLK-142).
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: {
              type: "string",
              pattern:
                "^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}|[A-Z][A-Z0-9]{1,9}-[1-9][0-9]{0,15})$",
            },
          },
        ],
        responses: { 200: response("TaskCard"), 400: error, 401: error, 404: error },
      },
      patch: {
        operationId: "updateTask",
        parameters,
        requestBody: body("UpdateTask"),
        responses: { 200: response("TaskCard"), 400: error, 401: error, 403: error, 404: error, 409: error },
      },
    },
    "/api/v1/tasks/{id}/followers": {
      post: {
        operationId: "followTask",
        parameters,
        requestBody: body("FollowTask"),
        responses: { 200: response("TaskCard"), 400: error, 401: error, 403: error, 404: error, 409: error },
      },
    },
  },
};
await mkdir("packages/api-client/src", { recursive: true });
await writeFile("packages/contracts/openapi.json", JSON.stringify(doc, null, 2) + "\n");
const ast = await openapiTS(doc as Parameters<typeof openapiTS>[0]);
await writeFile(
  "packages/api-client/src/openapi.gen.ts",
  "// Generated from packages/contracts/openapi.json. Do not edit.\n" + astToString(ast),
);
console.log("Generated OpenAPI and typed operation definitions");
