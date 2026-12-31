// Generated from packages/contracts/openapi.json. Do not edit.
export interface paths {
    "/api/v1/exports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listExports"];
        put?: never;
        post: operations["createExport"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/exports/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getExport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/exports/{id}/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["cancelExport"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/exports/{id}/download": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["downloadExport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/search": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["search"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{id}/recurrences": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listRecurrences"];
        put?: never;
        post: operations["createRecurrence"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/recurrences/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["readRecurrence"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["commandRecurrence"];
        trace?: never;
    };
    "/api/v1/recurrences/{id}/history": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["recurrenceHistory"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/recurrences/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["previewRecurrence"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/tasks/{id}/chat": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["readChat"];
        put?: never;
        post: operations["chatCommand"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/work": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["myWork"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/personal": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["personalItems"];
        put?: never;
        post: operations["setPersonal"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{id}/work-templates": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listWorkTemplates"];
        put?: never;
        post: operations["saveWorkTemplate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/work-templates/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["readWorkTemplate"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["updateWorkTemplate"];
        trace?: never;
    };
    "/api/v1/work-templates/{id}/apply": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["applyWorkTemplate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/tasks/{id}/milestone-reviews": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["milestoneReviews"];
        put?: never;
        post: operations["submitMilestoneReview"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/tasks/{id}/estimate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["readEstimate"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["setEstimate"];
        trace?: never;
    };
    "/api/v1/projects/{id}/time-report": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["timeReport"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/tasks/{id}/clocks": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["taskClocks"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/tasks/{id}/clocks/commands": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["commandTaskClock"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/time/active": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["activeTimer"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/tasks/{id}/time": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["taskTime"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/tasks/{id}/time/start": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["startTimer"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/time/timers/{id}/commands": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["commandTimer"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/tasks/{id}/time/entries": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["createTimeEntry"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/time/entries/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["readTimeEntry"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["correctTimeEntry"];
        trace?: never;
    };
    "/api/v1/projects/{id}/schedule-overview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["scheduleOverview"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{id}/gantt": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ganttTasks"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{id}/calendar": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["calendarTasks"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{id}/task-query": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["queryTasks"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{id}/task-bulk": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["bulkTasks"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{id}/views": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listViews"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{id}/view-commands": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["saveView"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{id}/boards": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listBoards"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{id}/board-commands": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["configureBoard"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/boards/{id}/columns": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listBoardColumns"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/boards/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["readBoard"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/boards/{id}/columns/{column}/tasks": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["readColumn"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/tasks/{id}/placement": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["movePlacement"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/notifications": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["notifications"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/notifications/preferences": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["notificationPreferences"];
        put?: never;
        post: operations["updateNotificationPreferences"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/notifications/mutes/{project}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["notificationMutes"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/notifications/mutes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["setNotificationMute"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/notifications/{id}/read": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["readNotification"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me/browser-language": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["rememberBrowserLanguage"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/me": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getProfile"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["updateProfile"];
        trace?: never;
    };
    "/api/v1/projects": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listProjects"];
        put?: never;
        post: operations["createProject"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{id}/invitations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listProjectInvitations"];
        put?: never;
        post: operations["createInvitation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{id}/invitations/{invitationId}/revoke": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["revokeInvitation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/invitations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["myInvitations"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/invitations/{id}/accept": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["acceptInvitation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/invitations/{id}/decline": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["declineInvitation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/account-requests": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listAccountRequests"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/shelf/summaries": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["projectSummaries"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/people/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["personProfile"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/teams": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["myTeams"];
        put?: never;
        post: operations["changeTeam"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/teams/contacts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["teamContacts"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{id}/teams": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["projectTeams"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/shelf/order": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["orderShelf"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["updateProject"];
        trace?: never;
    };
    "/api/v1/projects/{id}/fields": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listFields"];
        put?: never;
        post: operations["createField"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{id}/fields/{fieldId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["updateField"];
        trace?: never;
    };
    "/api/v1/projects/{id}/field-order": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["orderFields"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{id}/members": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listMembers"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{id}/members/{userId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["updateMember"];
        trace?: never;
    };
    "/api/v1/projects/{id}/members/{userId}/remove": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["removeMember"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/users": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listUsers"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/users/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["updateUser"];
        trace?: never;
    };
    "/api/v1/admin/audit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listAudit"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/projects/unmanaged": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listUnmanagedProjects"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/projects/{id}/manager": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["assignManager"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/tasks": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listTasks"];
        put?: never;
        post: operations["createTask"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/uploads": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listFiles"];
        put?: never;
        post: operations["startUpload"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/uploads/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getFile"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/uploads/{id}/complete": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["completeUpload"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/uploads/{id}/abort": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["abortUpload"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/uploads/{id}/delete": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["deleteFile"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/uploads/{id}/content": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["downloadFile"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/page-templates": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["pageTemplates"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/page-templates/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["pageTemplate"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/pages/{pageId}/templates": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["savePageTemplate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/pages/from-template": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["createPageFromTemplate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/page-template-clones/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["templateClone"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/page-template-clones/{id}/continue": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["continueTemplateClone"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/page-template-clones/{id}/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["cancelTemplateClone"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/pages/{pageId}/comments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["pageComments"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/pages/{pageId}/comments/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["pageComment"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/pages/{pageId}/comments/commands": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["pageCommentCommand"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/pages/{pageId}/versions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["pageVersions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/pages/{pageId}/versions/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["pageVersion"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/pages/{pageId}/versions/commands": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["editPageVersion"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/database-views": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listDatabaseViews"];
        put?: never;
        post: operations["createDatabaseView"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/database-views/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getDatabaseView"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/database-views/{id}/commands": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["changeDatabaseView"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/database-views/{id}/query": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["queryDatabaseView"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/database-views/{id}/records": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["createViewRecord"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/database-views/{id}/records/{recordId}/commands": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["changeViewRecord"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/databases": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listDatabases"];
        put?: never;
        post: operations["createDatabase"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/databases/sources": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["searchDatabaseSources"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/databases/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getDatabase"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/databases/{id}/commands": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["changeDatabase"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/databases/{id}/records": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listDatabaseRecords"];
        put?: never;
        post: operations["createDatabaseRecord"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/databases/{id}/records/{recordId}/commands": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["changeDatabaseRecord"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/pages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["pageChildren"];
        put?: never;
        post: operations["createPage"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/pages/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getPage"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/pages/{id}/links": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["pageLinks"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/pages/{id}/commands": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["editPage"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{id}/pages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listPageReferences"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/tasks/{id}/links": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getTaskLinks"];
        put?: never;
        post: operations["editTaskLinks"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/tasks/{id}/history": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["taskHistory"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/tasks/{id}/lifecycle": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["taskLifecycle"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{id}/task-recovery": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["taskRecovery"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/tasks/{id}/structure": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getTaskStructure"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/tasks/{id}/checklist": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["editChecklist"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/tasks/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getTask"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["updateTask"];
        trace?: never;
    };
    "/api/v1/tasks/{id}/followers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["followTask"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        NumberTotal: {
            /** Format: uuid */
            columnId: string;
            /** Format: uuid */
            fieldId: string;
            name: string;
            sum: string;
            values: number;
        };
        TaskClock: {
            /** @enum {string} */
            kind: "stopwatch" | "countdown";
            version: number;
            /** @enum {string} */
            state: "running" | "paused" | "disabled" | "expired";
            elapsedMs: number;
            remainingMs: number | null;
            durationSeconds: number | null;
            /** Format: date-time */
            serverNow: string;
        };
        TaskClocks: {
            clocks: components["schemas"]["TaskClock"][];
        };
        TaskClockCommand: {
            /** Format: uuid */
            commandId: string;
            expectedVersion: number;
            payload: {
                /** @enum {string} */
                kind: "stopwatch" | "countdown";
                /** @enum {string} */
                action: "start" | "pause" | "reset" | "remove";
                durationSeconds?: number;
            };
        };
        ExportRun: {
            /** Format: uuid */
            id: string;
            version: number;
            target: {
                /** @constant */
                kind: "project";
                /** Format: uuid */
                id: string;
                /** @enum {string} */
                format: "csv" | "json";
            } | {
                /** @constant */
                kind: "database";
                /** Format: uuid */
                id: string;
                /** @enum {string} */
                format: "csv" | "json";
            } | {
                /** @constant */
                kind: "page";
                /** Format: uuid */
                id: string;
                /** @constant */
                format: "markdown";
            };
            /**
             * @default ru
             * @enum {string}
             */
            language: "en" | "ru" | "zh-CN";
            /** @enum {string} */
            state: "queued" | "running" | "ready" | "failed" | "cancelled" | "expired";
            processed: number;
            bytes: number;
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            expiresAt: string;
            error: ("access_changed" | "limit_exceeded" | "processing_failed") | null;
            warnings: string[];
        };
        ExportList: components["schemas"]["ExportRun"][];
        ExportCreate: {
            /** Format: uuid */
            commandId: string;
            payload: {
                /** @constant */
                kind: "project";
                /** Format: uuid */
                id: string;
                /** @enum {string} */
                format: "csv" | "json";
            } | {
                /** @constant */
                kind: "database";
                /** Format: uuid */
                id: string;
                /** @enum {string} */
                format: "csv" | "json";
            } | {
                /** @constant */
                kind: "page";
                /** Format: uuid */
                id: string;
                /** @constant */
                format: "markdown";
            };
            /** @enum {string} */
            language?: "en" | "ru" | "zh-CN";
        };
        ExportCancel: {
            /** Format: uuid */
            commandId: string;
            expectedVersion: number;
        };
        SearchQuery: {
            q: string;
            /** @enum {string} */
            kind?: "task" | "page" | "project";
            /** Format: uuid */
            projectId?: string;
            /** @default 20 */
            limit: number;
            /** @default 0 */
            offset: number;
        };
        SearchItem: {
            /** @enum {string} */
            kind: "task" | "page" | "project";
            /** Format: uuid */
            id: string;
            title: string;
            snippet: string;
            key: string | null;
            projectId: string | null;
            projectName: string | null;
        };
        SearchResult: {
            items: components["schemas"]["SearchItem"][];
            total: number;
            nextOffset: number | null;
        };
        WorkTemplateCard: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            revisionId: string;
            /** Format: uuid */
            projectId: string;
            sourceTaskId: string | null;
            canManage: boolean;
            canUse: boolean;
            /** @enum {string} */
            kind: "task" | "project";
            name: string;
            version: number;
            archived: boolean;
            /** Format: date-time */
            createdAt: string;
            taskCount: number;
        };
        WorkTemplate: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            revisionId: string;
            /** Format: uuid */
            projectId: string;
            sourceTaskId: string | null;
            canManage: boolean;
            canUse: boolean;
            /** @enum {string} */
            kind: "task" | "project";
            name: string;
            version: number;
            archived: boolean;
            /** Format: date-time */
            createdAt: string;
            taskCount: number;
            snapshot: {
                /** @constant */
                schemaVersion: 1;
                /** @enum {string} */
                kind: "task" | "project";
                tasks: {
                    /** Format: uuid */
                    id: string;
                    parentId: string | null;
                    /** Format: uuid */
                    boardId: string;
                    /** Format: uuid */
                    columnId: string;
                    title: string;
                    description: {
                        /** @constant */
                        type: "doc";
                        content: components["schemas"]["RichBlock"][];
                    } | null;
                    /** @enum {string} */
                    type: "task" | "bug" | "feature";
                    /** @enum {string} */
                    priority: "none" | "low" | "medium" | "high";
                    cover: ("purple" | "blue" | "orange" | "sage" | "rose" | "sand") | null;
                    /** @enum {string} */
                    completionPolicy: "block" | "allow_open";
                    startDate: string | null;
                    dueDate: string | null;
                    milestone: boolean;
                    values: {
                        /** Format: uuid */
                        fieldId: string;
                        value: string | number | boolean | string[];
                    }[];
                    checklist: {
                        text: string;
                        dueDate: string | null;
                    }[];
                }[];
                fields: components["schemas"]["FieldDefinition"][];
                boards: {
                    /** Format: uuid */
                    id: string;
                    name: string;
                    columns: {
                        /** Format: uuid */
                        id: string;
                        name: string;
                        /** @enum {string} */
                        state: "todo" | "doing" | "done";
                        /** @enum {string} */
                        tone: "purple" | "blue" | "orange" | "sage" | "rose" | "sand";
                    }[];
                }[];
                links: {
                    /** Format: uuid */
                    sourceId: string;
                    /** Format: uuid */
                    targetId: string;
                    /** @enum {string} */
                    kind: "related" | "blocks";
                }[];
                omitted: string[];
            };
        };
        WorkTemplateList: {
            templates: components["schemas"]["WorkTemplateCard"][];
            nextCursor: string | null;
        };
        WorkTemplateSave: {
            /** Format: uuid */
            commandId: string;
            expectedSourceVersion: number;
            payload: {
                name: string;
                /** Format: uuid */
                sourceTaskId?: string;
            };
        };
        WorkTemplateUpdate: {
            /** Format: uuid */
            commandId: string;
            expectedVersion: number;
            payload: {
                name?: string;
                archived?: boolean;
                /** @constant */
                refresh?: true;
            };
        };
        WorkTemplateApply: {
            /** Format: uuid */
            commandId: string;
            payload: {
                /** Format: uuid */
                revisionId: string;
                /** Format: uuid */
                projectId?: string;
                /** Format: uuid */
                boardId?: string;
                name?: string;
                /** @default 0 */
                dateOffsetDays: number;
            };
        };
        WorkTemplateResult: {
            /** Format: uuid */
            projectId: string;
            taskIds: string[];
            rootTaskIds: string[];
        };
        BuiltinTemplate: {
            /** @enum {string} */
            key: "meeting" | "decision" | "brief";
            name: string;
            content: {
                /** @constant */
                type: "doc";
                content: unknown[];
            };
        };
        TemplateCard: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            pageId: string;
            name: string;
            /** Format: uuid */
            createdBy: string;
            /** Format: date-time */
            createdAt: string;
            /** @enum {string} */
            schemaVersion: "1" | "2";
            contentSeq: string;
            canUse: boolean;
            /** @default 0 */
            assetCount: number;
        };
        TemplateList: {
            builtins: components["schemas"]["BuiltinTemplate"][];
            templates: components["schemas"]["TemplateCard"][];
            nextCursor: string | null;
        };
        DatabaseView: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            databaseId: string;
            /** Format: uuid */
            hostPageId: string;
            title: string;
            /** @enum {string} */
            layout: "table" | "list" | "gallery";
            query: {
                /** @default  */
                title: string;
                /** @default [] */
                conditions: {
                    /** Format: uuid */
                    propertyId: string;
                    /** @enum {string} */
                    operator: "eq" | "contains" | "gt" | "gte" | "lt" | "lte" | "empty" | "not_empty";
                    value: (string | number | boolean | string[]) | null;
                }[];
                /** @default [] */
                sort: {
                    propertyId: string | null;
                    /** @enum {string} */
                    direction: "asc" | "desc";
                }[];
            };
            version: number;
            archived: boolean;
            canManage: boolean;
        };
        DatabaseViewList: components["schemas"]["DatabaseView"][];
        DatabaseViewDetail: {
            view: components["schemas"]["DatabaseView"];
            source: components["schemas"]["Database"];
        };
        DatabaseViewCreate: {
            /** Format: uuid */
            commandId: string;
            payload: {
                /** Format: uuid */
                databaseId: string;
                /** Format: uuid */
                hostPageId: string;
                title: string;
                /** @enum {string} */
                layout: "table" | "list" | "gallery";
                query: {
                    /** @default  */
                    title: string;
                    /** @default [] */
                    conditions: {
                        /** Format: uuid */
                        propertyId: string;
                        /** @enum {string} */
                        operator: "eq" | "contains" | "gt" | "gte" | "lt" | "lte" | "empty" | "not_empty";
                        value: (string | number | boolean | string[]) | null;
                    }[];
                    /** @default [] */
                    sort: {
                        propertyId: string | null;
                        /** @enum {string} */
                        direction: "asc" | "desc";
                    }[];
                };
            };
        };
        DatabaseViewCommand: {
            /** Format: uuid */
            commandId: string;
            expectedVersion: number;
            payload: {
                title: string;
                /** @enum {string} */
                layout: "table" | "list" | "gallery";
                query: {
                    /** @default  */
                    title: string;
                    /** @default [] */
                    conditions: {
                        /** Format: uuid */
                        propertyId: string;
                        /** @enum {string} */
                        operator: "eq" | "contains" | "gt" | "gte" | "lt" | "lte" | "empty" | "not_empty";
                        value: (string | number | boolean | string[]) | null;
                    }[];
                    /** @default [] */
                    sort: {
                        propertyId: string | null;
                        /** @enum {string} */
                        direction: "asc" | "desc";
                    }[];
                };
                archived: boolean;
            };
        };
        DatabaseViewResult: {
            /** Format: uuid */
            id: string;
            version: number;
        };
        DatabaseViewQuery: {
            expectedViewVersion: number;
            archived: boolean;
            query?: {
                /** @default  */
                title: string;
                /** @default [] */
                conditions: {
                    /** Format: uuid */
                    propertyId: string;
                    /** @enum {string} */
                    operator: "eq" | "contains" | "gt" | "gte" | "lt" | "lte" | "empty" | "not_empty";
                    value: (string | number | boolean | string[]) | null;
                }[];
                /** @default [] */
                sort: {
                    propertyId: string | null;
                    /** @enum {string} */
                    direction: "asc" | "desc";
                }[];
            };
            cursor: {
                /** Format: uuid */
                recordId: string;
                queryHash: string;
            } | null;
        };
        MilestoneReviewsPage: {
            entries: components["schemas"]["MilestoneReviewEntry"][];
            nextBefore: number | null;
        };
        MilestoneReviewEntry: {
            /** @enum {string} */
            decision: "pending" | "accepted" | "changes_requested";
            criterion: string;
            actual: string | null;
            evidenceUrl: string | null;
            version: number;
            /** Format: uuid */
            authorId: string;
            authorName: string;
            /** Format: date-time */
            decidedAt: string;
        };
        SubmitMilestoneReview: {
            /** Format: uuid */
            commandId: string;
            expectedVersion: number;
            payload: {
                /** @enum {string} */
                decision: "pending" | "accepted" | "changes_requested";
                criterion: string;
                actual: string | null;
                evidenceUrl: string | null;
            };
        };
        Estimate: {
            /** Format: uuid */
            taskId: string;
            estimateSeconds: number | null;
            version: number;
        };
        SetEstimate: {
            /** Format: uuid */
            commandId: string;
            expectedVersion: number;
            payload: {
                estimateSeconds: number | null;
            };
        };
        TimeReport: {
            query: components["schemas"]["TimeReportQuery"];
            /** Format: date-time */
            fromInstant: string;
            /** Format: date-time */
            toInstant: string;
            emptyCivilInterval: boolean;
            actualSeconds: string;
            entryCount: number;
            projectEstimateSeconds: string;
            projectTaskCount: number;
            missingEstimateCount: number;
            tasks: {
                task: {
                    /** Format: uuid */
                    id: string;
                    key: string;
                    title: string;
                };
                actualSeconds: string;
                estimateSeconds: string | null;
            }[];
            taskCount: number;
            authors: {
                /** Format: uuid */
                id: string;
                name: string;
                actualSeconds: string;
            }[];
            authorChoices: {
                /** Format: uuid */
                id: string;
                name: string;
            }[];
            authorCount: number;
            entries: {
                /** Format: uuid */
                id: string;
                version: number;
                task: {
                    /** Format: uuid */
                    id: string;
                    key: string;
                    title: string;
                };
                /** Format: uuid */
                authorId: string;
                authorName: string;
                /** Format: date-time */
                startedAt: string;
                /** Format: date-time */
                endedAt: string;
                actualSeconds: string;
            }[];
            truncated: boolean;
        };
        TimeReportQuery: {
            /** Format: date */
            fromDate: string;
            /** Format: date */
            toDate: string;
            timezone: string;
            /** Format: uuid */
            authorId?: string;
            /** @enum {string} */
            rows?: "actual" | "all" | "missing";
            pages?: {
                tasks?: number;
                authors?: number;
                entries?: number;
            };
        };
        /** Format: date-time */
        TimeInstant: string;
        RunningTimer: {
            /** Format: uuid */
            id: string;
            version: number;
            startedAt: components["schemas"]["TimeInstant"];
            task: components["schemas"]["LinkedTarget"] | null;
        };
        ActiveTimer: {
            serverNow: components["schemas"]["TimeInstant"];
            timer: components["schemas"]["RunningTimer"] | null;
        };
        TimeEntry: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            taskId: string;
            /** Format: uuid */
            projectId: string;
            /** Format: uuid */
            authorId: string;
            timerId: string | null;
            startedAt: components["schemas"]["TimeInstant"];
            endedAt: components["schemas"]["TimeInstant"];
            durationSeconds: number;
            note: string;
            voided: boolean;
            version: number;
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
        };
        TimeCommandResult: {
            timer: components["schemas"]["RunningTimer"] | null;
            entry: components["schemas"]["TimeEntry"] | null;
        };
        TimeEntries: {
            entries: components["schemas"]["TimeEntry"][];
            totalSeconds: string;
            totalEntries: number;
            nextCursor: string | null;
        };
        StartTimer: {
            /** Format: uuid */
            commandId: string;
        };
        TimerCommand: {
            /** Format: uuid */
            commandId: string;
            expectedVersion: number;
            payload: {
                /** @enum {string} */
                action: "stop" | "cancel";
            };
        };
        CreateTimeEntry: {
            /** Format: uuid */
            commandId: string;
            payload: {
                startedAt: components["schemas"]["TimeInstant"];
                durationSeconds: number;
                note?: string;
            };
        };
        CorrectTimeEntry: {
            /** Format: uuid */
            commandId: string;
            expectedVersion: number;
            payload: {
                reason: string;
                startedAt?: components["schemas"]["TimeInstant"];
                durationSeconds?: number;
                note?: string;
                voided?: boolean;
            };
        };
        CalendarQuery: {
            /** Format: date */
            from: string;
            /** Format: date */
            to: string;
            /** @enum {string} */
            display?: "deadlines" | "bounds" | "span";
            spec: components["schemas"]["QuerySpec"];
            /** Format: uuid */
            boardId?: string;
            cursor?: string;
            limit?: number;
        };
        GanttQuery: {
            /** Format: uuid */
            boardId?: string;
            /** Format: uuid */
            columnId?: string;
            includeEstimates?: boolean;
            groupByColumn?: boolean;
            spec: components["schemas"]["QuerySpec"];
            cursor?: string;
            limit?: number;
            window?: {
                /** Format: date */
                from: string;
                /** Format: date */
                to: string;
            };
        };
        GanttPage: {
            columnStats?: {
                /** Format: uuid */
                columnId: string;
                total: number;
                checklistDone: number;
                checklistTotal: number;
                nextCursor: string | null;
            }[];
            tasks: {
                /** Format: uuid */
                id: string;
                key: string;
                /** Format: uuid */
                boardId?: string;
                /** Format: uuid */
                columnId?: string;
                boardArchived?: boolean;
                cover?: ("purple" | "blue" | "orange" | "sage" | "rose" | "sand") | null;
                archived?: boolean;
                deleted?: boolean;
                parentId?: string | null;
                /** @enum {string} */
                completionPolicy?: "block" | "allow_open";
                checklistProgress?: {
                    done: number;
                    total: number;
                };
                subtaskProgress?: {
                    done: number;
                    total: number;
                };
                stickers?: {
                    /** Format: uuid */
                    fieldId: string;
                    value: string | number | boolean | string[];
                    person?: {
                        /** Format: uuid */
                        id: string;
                        name: string;
                        active: boolean;
                    };
                }[];
                clocks?: components["schemas"]["TaskClock"][];
                /** Format: uuid */
                projectId: string;
                title: string;
                /** @enum {string} */
                status: "todo" | "doing" | "done";
                /** @enum {string} */
                type: "task" | "bug" | "feature";
                /** @enum {string} */
                priority: "none" | "low" | "medium" | "high";
                dueDate: string | null;
                startDate?: string | null;
                milestone?: boolean;
                assignees: {
                    /** Format: uuid */
                    id: string;
                    name: string;
                    active: boolean;
                }[];
                version: number;
                /** Format: date-time */
                createdAt: string;
                /** Format: date-time */
                updatedAt: string;
                fields: {
                    /** Format: uuid */
                    fieldId: string;
                    value: string | number | boolean | string[];
                    person?: {
                        /** Format: uuid */
                        id: string;
                        name: string;
                        active: boolean;
                    };
                }[];
                estimateSeconds?: number | null;
            }[];
            total: number;
            checklistDone: number;
            checklistTotal: number;
            nextCursor: string | null;
            numberTotals?: components["schemas"]["NumberTotal"][];
            revision: string;
            dependencies: components["schemas"]["GanttDependency"][];
            dependenciesTruncated: boolean;
        };
        ScheduleOverview: {
            first: string | null;
            last: string | null;
            items: {
                /** Format: uuid */
                id: string;
                key: string;
                title: string;
                /** Format: uuid */
                boardId: string;
                /** Format: date */
                start: string;
                /** Format: date */
                end: string;
                milestone: boolean;
                assignees: {
                    /** Format: uuid */
                    id: string;
                    name: string;
                }[];
            }[];
            next: string | null;
        };
        ScheduleOverviewQuery: {
            spec: components["schemas"]["QuerySpec"];
            /** Format: date */
            week?: string;
            /** Format: uuid */
            after?: string;
        };
        ScheduleEndpoint: {
            /** Format: uuid */
            id: string;
            key: string;
            title: string;
            version: number;
            startDate: string | null;
            dueDate: string | null;
            milestone: boolean;
        };
        ScheduleEdge: {
            /** Format: uuid */
            id: string;
            from: components["schemas"]["ScheduleEndpoint"] | null;
            to: components["schemas"]["ScheduleEndpoint"] | null;
        };
        GanttDependency: {
            /** Format: uuid */
            id: string;
            from: components["schemas"]["ScheduleEndpoint"] | null;
            to: components["schemas"]["ScheduleEndpoint"] | null;
            /** @enum {string} */
            state: "satisfied" | "violated" | "undated" | "restricted";
        };
        DatabaseViewData: {
            view: components["schemas"]["DatabaseView"];
            source: components["schemas"]["Database"];
            page: {
                records: components["schemas"]["DatabaseRecord"][];
                total: number;
                schemaVersion: number;
            };
            nextCursor: {
                /** Format: uuid */
                recordId: string;
                queryHash: string;
            } | null;
        };
        Database: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            sourcePageId: string;
            title: string;
            version: number;
            archived: boolean;
            properties: {
                /** Format: uuid */
                id: string;
                name: string;
                /** @enum {string} */
                type: "text" | "number" | "date" | "select" | "multiselect" | "person" | "checkbox" | "url";
                position: number;
                archived: boolean;
                options: {
                    /** Format: uuid */
                    id: string;
                    name: string;
                    archived: boolean;
                }[];
                affectedRecords: number;
            }[];
            canEdit: boolean;
            canCreate: boolean;
            canManage: boolean;
        };
        DatabaseList: components["schemas"]["Database"][];
        DatabaseSources: {
            items: {
                /** Format: uuid */
                id: string;
                title: string;
                pageTitle: string;
                scopeName: string;
            }[];
            nextOffset: number | null;
        };
        DatabaseCreate: {
            /** Format: uuid */
            commandId: string;
            payload: {
                /** Format: uuid */
                sourcePageId: string;
                title: string;
            };
        };
        DatabaseResult: {
            /** Format: uuid */
            id: string;
            version: number;
        };
        DatabaseCommand: {
            /** Format: uuid */
            commandId: string;
            expectedVersion: number;
            payload: {
                /** @constant */
                action: "metadata";
                title: string;
                archived: boolean;
            } | {
                /** @constant */
                action: "add";
                name: string;
                /** @enum {string} */
                type: "text" | "number" | "date" | "select" | "multiselect" | "person" | "checkbox" | "url";
                options: string[];
            } | {
                /** @constant */
                action: "update";
                /** Format: uuid */
                propertyId: string;
                name: string;
                archived: boolean;
                options: {
                    /** Format: uuid */
                    id?: string;
                    name: string;
                    archived: boolean;
                }[];
                confirmAffected: number;
            } | {
                /** @constant */
                action: "order";
                propertyIds: string[];
            };
        };
        DatabaseRecord: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            databaseId: string;
            /** Format: uuid */
            pageId: string;
            title: string;
            version: number;
            pageVersion: number;
            archived: boolean;
            values: {
                [key: string]: (string | number | boolean | string[]) | null;
            };
            people: {
                /** Format: uuid */
                id: string;
                name: string;
                active: boolean;
            }[];
        };
        DatabaseRecordPage: {
            records: components["schemas"]["DatabaseRecord"][];
            nextCursor: string | null;
            total: number;
            schemaVersion: number;
        };
        DatabaseRecordCreate: {
            /** Format: uuid */
            commandId: string;
            expectedSchemaVersion: number;
            payload: {
                title: string;
                values: {
                    [key: string]: (string | number | boolean | string[]) | null;
                };
            };
        };
        DatabaseRecordResult: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            pageId: string;
            version: number;
        };
        DatabaseRecordCommand: {
            /** Format: uuid */
            commandId: string;
            expectedVersion: number;
            expectedSchemaVersion: number;
            payload: {
                /** @constant */
                action: "values";
                values: {
                    [key: string]: (string | number | boolean | string[]) | null;
                };
            } | {
                /** @constant */
                action: "metadata";
                title: string;
                expectedPageVersion: number;
            } | {
                /** @constant */
                action: "archive";
                archived: boolean;
                expectedPageVersion: number;
            };
        };
        Template: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            pageId: string;
            name: string;
            /** Format: uuid */
            createdBy: string;
            /** Format: date-time */
            createdAt: string;
            /** @enum {string} */
            schemaVersion: "1" | "2";
            contentSeq: string;
            canUse: boolean;
            /** @default 0 */
            assetCount: number;
            content: {
                /** @constant */
                type: "doc";
                content: unknown[];
            };
        };
        SaveTemplate: {
            /** Format: uuid */
            commandId: string;
            expectedContentSeq: string;
            payload: {
                name: string;
            };
        };
        TemplateResult: {
            /** Format: uuid */
            id: string;
        };
        TemplateClone: {
            /** Format: uuid */
            cloneId: string;
            /** @enum {string} */
            state: "copying" | "paused" | "ready" | "published" | "failed" | "cancelled";
            totalAssets: number;
            completedAssets: number;
            page: components["schemas"]["PageResult"] | null;
            error: ("access" | "source_changed" | "malware" | "checksum" | "content_type" | "size" | "expired") | null;
        };
        TemplateCreateResult: components["schemas"]["PageResult"] | components["schemas"]["TemplateClone"];
        CancelTemplateClone: {
            /** Format: uuid */
            commandId: string;
        };
        ContinueTemplateClone: Record<string, never>;
        PageFromTemplate: {
            /** Format: uuid */
            commandId: string;
            payload: {
                projectId: string | null;
                parentId: string | null;
                title: string;
                /** @enum {string} */
                icon: "page" | "book" | "idea" | "briefcase" | "code" | "note";
                /** @enum {string} */
                cover: "none" | "sand" | "forest" | "ocean" | "lavender";
            };
            template: {
                /** @constant */
                kind: "builtin";
                /** @enum {string} */
                key: "meeting" | "decision" | "brief";
                /** @enum {string} */
                initialLanguage?: "en" | "ru" | "zh-CN";
            } | {
                /** @constant */
                kind: "saved";
                /** Format: uuid */
                id: string;
            };
        };
        DocumentCommentMessage: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            threadId: string;
            /** Format: uuid */
            authorId: string;
            authorName: string;
            body: string | null;
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
            deletedAt: string | null;
        };
        DocumentCommentThread: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            pageId: string;
            /** Format: uuid */
            createdBy: string;
            version: number;
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
            resolvedAt: string | null;
            resolvedBy: string | null;
            anchorSeq: string;
            anchor: {
                /** @constant */
                state: "anchored";
                /** @constant */
                schemaVersion: "2";
                start: string;
                end: string;
            } | {
                /** @constant */
                state: "orphaned";
            };
            firstMessage: components["schemas"]["DocumentCommentMessage"];
            canResolve: boolean;
            canDelete: boolean;
        };
        DocumentCommentList: {
            threads: components["schemas"]["DocumentCommentThread"][];
            nextCursor: string | null;
            contentSeq: string;
            canComment: boolean;
        };
        DocumentCommentDetail: {
            thread: components["schemas"]["DocumentCommentThread"];
            messages: components["schemas"]["DocumentCommentMessage"][];
            nextCursor: string | null;
            canComment: boolean;
        };
        DocumentCommentCommand: {
            /** Format: uuid */
            commandId: string;
            payload: {
                /** @constant */
                action: "create";
                body: string;
                expectedContentSeq: string;
                start: string;
                end: string;
            } | {
                /** @constant */
                action: "reply";
                /** Format: uuid */
                threadId: string;
                expectedVersion: number;
                body: string;
            } | {
                /** @constant */
                action: "edit";
                /** Format: uuid */
                threadId: string;
                /** Format: uuid */
                messageId: string;
                expectedVersion: number;
                body: string;
            } | {
                /** @constant */
                action: "delete_message";
                /** Format: uuid */
                threadId: string;
                /** Format: uuid */
                messageId: string;
                expectedVersion: number;
            } | {
                /** @constant */
                action: "resolve";
                /** Format: uuid */
                threadId: string;
                expectedVersion: number;
                resolved: boolean;
            } | {
                /** @constant */
                action: "delete_thread";
                /** Format: uuid */
                threadId: string;
                expectedVersion: number;
            };
        };
        DocumentCommentResult: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            pageId: string;
            version: number;
            messageId: string | null;
        };
        DocumentVersionCard: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            pageId: string;
            name: string;
            contentSeq: string;
            /** @enum {string} */
            schemaVersion: "1" | "2";
            /** Format: uuid */
            createdBy: string;
            /** Format: date-time */
            createdAt: string;
            /** @enum {string} */
            reason: "manual" | "before_restore" | "restored";
        };
        DocumentVersionList: {
            contentSeq: string;
            versions: components["schemas"]["DocumentVersionCard"][];
            nextCursor: string | null;
        };
        DocumentVersion: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            pageId: string;
            name: string;
            contentSeq: string;
            /** @enum {string} */
            schemaVersion: "1" | "2";
            /** Format: uuid */
            createdBy: string;
            /** Format: date-time */
            createdAt: string;
            /** @enum {string} */
            reason: "manual" | "before_restore" | "restored";
            content: {
                /** @constant */
                type: "doc";
                content: unknown[];
            };
        };
        DocumentVersionCommand: {
            /** Format: uuid */
            commandId: string;
            expectedContentSeq: string;
            payload: {
                /** @constant */
                action: "snapshot";
                name: string;
            } | {
                /** @constant */
                action: "restore";
                /** Format: uuid */
                snapshotId: string;
            };
        };
        DocumentVersionResult: {
            /** Format: uuid */
            id: string;
            contentSeq: string;
            /** Format: uuid */
            snapshotId: string;
        };
        PageCard: {
            /** Format: uuid */
            id: string;
            projectId: string | null;
            ownerId: string | null;
            parentId: string | null;
            title: string;
            /** @enum {string} */
            icon: "page" | "book" | "idea" | "briefcase" | "code" | "note";
            /** @enum {string} */
            cover: "none" | "sand" | "forest" | "ocean" | "lavender";
            version: number;
            archived: boolean;
            hasChildren: boolean;
            canEdit: boolean;
            canAttach: boolean;
            canMove: boolean;
            canCreate: boolean;
            /** @default false */
            canExport: boolean;
            /** Format: date-time */
            updatedAt: string;
        };
        PageChildrenQuery: {
            /** Format: uuid */
            projectId?: string;
            /** Format: uuid */
            parentId?: string;
            /** Format: uuid */
            cursor?: string;
        };
        PageChildren: {
            pages: components["schemas"]["PageCard"][];
            nextCursor: string | null;
        };
        PageCreate: {
            /** Format: uuid */
            commandId: string;
            payload: {
                projectId: string | null;
                parentId: string | null;
                title: string;
                /** @enum {string} */
                icon: "page" | "book" | "idea" | "briefcase" | "code" | "note";
                /** @enum {string} */
                cover: "none" | "sand" | "forest" | "ocean" | "lavender";
            };
        };
        PageResult: {
            /** Format: uuid */
            id: string;
            version: number;
        };
        PageCommand: {
            /** Format: uuid */
            commandId: string;
            expectedVersion: number;
            payload: {
                /** @constant */
                action: "metadata";
                title: string;
                /** @enum {string} */
                icon: "page" | "book" | "idea" | "briefcase" | "code" | "note";
                /** @enum {string} */
                cover: "none" | "sand" | "forest" | "ocean" | "lavender";
            } | {
                /** @constant */
                action: "move";
                projectId: string | null;
                parentId: string | null;
                beforeId: string | null;
            } | {
                /** @constant */
                action: "archive";
                archived: boolean;
            } | {
                /** @constant */
                action: "link";
                /** Format: uuid */
                targetId: string;
                remove: boolean;
            };
        };
        PageReferences: {
            links: {
                /** Format: uuid */
                id: string;
                title: string;
                /** @enum {string} */
                type: "page" | "task";
                key?: string;
                /** @enum {string} */
                status?: "todo" | "doing" | "done";
            }[];
            backlinks: {
                /** Format: uuid */
                id: string;
                title: string;
                /** @enum {string} */
                type: "page" | "task";
                key?: string;
                /** @enum {string} */
                status?: "todo" | "doing" | "done";
            }[];
        };
        ChatMessage: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            taskId: string;
            /** Format: uuid */
            clientMessageId: string;
            sequence: number;
            version: number;
            author: {
                /** Format: uuid */
                id: string;
                name: string;
                active: boolean;
            };
            text: string;
            deleted: boolean;
            edited: boolean;
            /** Format: date-time */
            createdAt: string;
            replyTo: string | null;
            rootId: string | null;
            mentions: {
                /** Format: uuid */
                id: string;
                name: string;
                active: boolean;
            }[];
            replyCount: number;
            reactions: {
                /** @enum {string} */
                emoji: "👍" | "❤️" | "🎉" | "🚀" | "👀" | "✅";
                count: number;
                mine: boolean;
            }[];
        };
        ChatQuery: {
            before?: number;
            /** Format: uuid */
            threadId?: string;
        };
        ChatPage: {
            messages: components["schemas"]["ChatMessage"][];
            root: components["schemas"]["ChatMessage"] | null;
            lastSequence: number;
            version: number;
            readSequence: number;
            unreadCount: number;
            nextBefore: number | null;
        };
        ChatCommand: {
            /** Format: uuid */
            commandId: string;
            expectedVersion?: number;
            payload: {
                /** @constant */
                action: "send";
                /** Format: uuid */
                clientMessageId: string;
                text: string;
                mentions: string[];
                replyTo: string | null;
            } | {
                /** @constant */
                action: "edit";
                /** Format: uuid */
                messageId: string;
                text: string;
                mentions: string[];
            } | {
                /** @constant */
                action: "delete";
                /** Format: uuid */
                messageId: string;
            } | {
                /** @constant */
                action: "react";
                /** Format: uuid */
                messageId: string;
                /** @enum {string} */
                emoji: "👍" | "❤️" | "🎉" | "🚀" | "👀" | "✅";
                active: boolean;
            } | {
                /** @constant */
                action: "read";
                sequence: number;
            };
        };
        ChatResult: {
            /** Format: uuid */
            id: string;
            version: number;
            sequence: number;
        };
        MyWorkPage: {
            columnStats?: {
                /** Format: uuid */
                columnId: string;
                total: number;
                checklistDone: number;
                checklistTotal: number;
                nextCursor: string | null;
            }[];
            tasks: {
                /** Format: uuid */
                id: string;
                key: string;
                /** Format: uuid */
                boardId?: string;
                /** Format: uuid */
                columnId?: string;
                boardArchived?: boolean;
                cover?: ("purple" | "blue" | "orange" | "sage" | "rose" | "sand") | null;
                archived?: boolean;
                deleted?: boolean;
                parentId?: string | null;
                /** @enum {string} */
                completionPolicy?: "block" | "allow_open";
                checklistProgress?: {
                    done: number;
                    total: number;
                };
                subtaskProgress?: {
                    done: number;
                    total: number;
                };
                stickers?: {
                    /** Format: uuid */
                    fieldId: string;
                    value: string | number | boolean | string[];
                    person?: {
                        /** Format: uuid */
                        id: string;
                        name: string;
                        active: boolean;
                    };
                }[];
                clocks?: components["schemas"]["TaskClock"][];
                /** Format: uuid */
                projectId: string;
                title: string;
                /** @enum {string} */
                status: "todo" | "doing" | "done";
                /** @enum {string} */
                type: "task" | "bug" | "feature";
                /** @enum {string} */
                priority: "none" | "low" | "medium" | "high";
                dueDate: string | null;
                startDate?: string | null;
                milestone?: boolean;
                assignees: {
                    /** Format: uuid */
                    id: string;
                    name: string;
                    active: boolean;
                }[];
                version: number;
                /** Format: date-time */
                createdAt: string;
                /** Format: date-time */
                updatedAt: string;
                fields: {
                    /** Format: uuid */
                    fieldId: string;
                    value: string | number | boolean | string[];
                    person?: {
                        /** Format: uuid */
                        id: string;
                        name: string;
                        active: boolean;
                    };
                }[];
                estimateSeconds?: number | null;
            }[];
            total: number;
            checklistDone: number;
            checklistTotal: number;
            nextCursor: string | null;
            numberTotals?: components["schemas"]["NumberTotal"][];
            revision: string;
            columnNames?: {
                [key: string]: string;
            };
        };
        MyWorkRequest: {
            /** @enum {string} */
            mode: "assigned" | "created" | "following" | "today" | "overdue" | "all";
            /** Format: date */
            today: string;
            includeDone?: boolean;
            cursor?: string;
        };
        PersonalItem: {
            /** Format: uuid */
            id: string;
            projectId: string | null;
            /** @enum {string} */
            kind: "project" | "task" | "page";
            title: string;
            key?: string;
            favorite: boolean;
            recentAt: string | null;
        };
        PersonalState: {
            /** Format: uuid */
            commandId: string;
            payload: {
                /** @enum {string} */
                kind: "project" | "task" | "page";
                /** Format: uuid */
                id: string;
                /** @enum {string} */
                action: "favorite" | "unfavorite" | "recent";
            };
        };
        PersonalStateResult: {
            /** Format: uuid */
            id: string;
            /** @constant */
            ok: true;
        };
        QueryRequest: {
            /** Format: uuid */
            boardId?: string;
            /** Format: uuid */
            columnId?: string;
            includeEstimates?: boolean;
            groupByColumn?: boolean;
            spec: components["schemas"]["QuerySpec"];
            cursor?: string;
            limit?: number;
        };
        QuerySpec: {
            all: ({
                /** @constant */
                kind: "sprint";
                /** Format: uuid */
                fieldId: string;
                timeZone: string;
            } | {
                /** @constant */
                kind: "text";
                /** @enum {string} */
                field: "title" | "key" | "titleOrKey";
                /** @enum {string} */
                op: "contains" | "eq";
                value: string;
            } | {
                /** @constant */
                kind: "choice";
                /** @enum {string} */
                field: "status" | "priority" | "type" | "columnId" | "parentId" | "createdBy" | "assigneeId" | "followerId";
                /** @enum {string} */
                op: "in" | "notIn" | "empty";
                values: string[];
            } | {
                /** @constant */
                kind: "date";
                /** @enum {string} */
                field: "dueDate" | "calendarStart" | "createdAt" | "updatedAt";
                /** @enum {string} */
                op: "on" | "before" | "onOrBefore" | "after" | "empty";
                value: string | null;
            } | {
                /** @constant */
                kind: "custom";
                /** Format: uuid */
                fieldId: string;
                /** @enum {string} */
                op: "eq" | "contains" | "empty";
                value: string | number | boolean | null;
            })[];
            any: ({
                /** @constant */
                kind: "sprint";
                /** Format: uuid */
                fieldId: string;
                timeZone: string;
            } | {
                /** @constant */
                kind: "text";
                /** @enum {string} */
                field: "title" | "key" | "titleOrKey";
                /** @enum {string} */
                op: "contains" | "eq";
                value: string;
            } | {
                /** @constant */
                kind: "choice";
                /** @enum {string} */
                field: "status" | "priority" | "type" | "columnId" | "parentId" | "createdBy" | "assigneeId" | "followerId";
                /** @enum {string} */
                op: "in" | "notIn" | "empty";
                values: string[];
            } | {
                /** @constant */
                kind: "date";
                /** @enum {string} */
                field: "dueDate" | "calendarStart" | "createdAt" | "updatedAt";
                /** @enum {string} */
                op: "on" | "before" | "onOrBefore" | "after" | "empty";
                value: string | null;
            } | {
                /** @constant */
                kind: "custom";
                /** Format: uuid */
                fieldId: string;
                /** @enum {string} */
                op: "eq" | "contains" | "empty";
                value: string | number | boolean | null;
            })[];
            sort: {
                /** @enum {string} */
                field: "title" | "dueDate" | "priority" | "status" | "createdAt" | "updatedAt" | "rank";
                /** @enum {string} */
                direction: "asc" | "desc";
            } | {
                /** @constant */
                field: "customNumber";
                /** Format: uuid */
                fieldId: string;
                /** @enum {string} */
                direction: "asc" | "desc";
            };
        };
        TaskQueryPage: {
            columnStats?: {
                /** Format: uuid */
                columnId: string;
                total: number;
                checklistDone: number;
                checklistTotal: number;
                nextCursor: string | null;
            }[];
            tasks: {
                /** Format: uuid */
                id: string;
                key: string;
                /** Format: uuid */
                boardId?: string;
                /** Format: uuid */
                columnId?: string;
                boardArchived?: boolean;
                cover?: ("purple" | "blue" | "orange" | "sage" | "rose" | "sand") | null;
                archived?: boolean;
                deleted?: boolean;
                parentId?: string | null;
                /** @enum {string} */
                completionPolicy?: "block" | "allow_open";
                checklistProgress?: {
                    done: number;
                    total: number;
                };
                subtaskProgress?: {
                    done: number;
                    total: number;
                };
                stickers?: {
                    /** Format: uuid */
                    fieldId: string;
                    value: string | number | boolean | string[];
                    person?: {
                        /** Format: uuid */
                        id: string;
                        name: string;
                        active: boolean;
                    };
                }[];
                clocks?: components["schemas"]["TaskClock"][];
                /** Format: uuid */
                projectId: string;
                title: string;
                /** @enum {string} */
                status: "todo" | "doing" | "done";
                /** @enum {string} */
                type: "task" | "bug" | "feature";
                /** @enum {string} */
                priority: "none" | "low" | "medium" | "high";
                dueDate: string | null;
                startDate?: string | null;
                milestone?: boolean;
                assignees: {
                    /** Format: uuid */
                    id: string;
                    name: string;
                    active: boolean;
                }[];
                version: number;
                /** Format: date-time */
                createdAt: string;
                /** Format: date-time */
                updatedAt: string;
                fields: {
                    /** Format: uuid */
                    fieldId: string;
                    value: string | number | boolean | string[];
                    person?: {
                        /** Format: uuid */
                        id: string;
                        name: string;
                        active: boolean;
                    };
                }[];
                estimateSeconds?: number | null;
            }[];
            total: number;
            checklistDone: number;
            checklistTotal: number;
            nextCursor: string | null;
            numberTotals?: components["schemas"]["NumberTotal"][];
            revision: string;
        };
        SavedView: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            projectId: string;
            /** Format: uuid */
            ownerId: string;
            name: string;
            /** @enum {string} */
            visibility: "personal" | "shared";
            boardId: string | null;
            spec: components["schemas"]["QuerySpec"];
            layout: {
                /** @enum {string} */
                mode: "table" | "list" | "board";
                columns: {
                    key: string;
                    width: number;
                    hidden: boolean;
                }[];
            };
            version: number;
        };
        SaveView: {
            /** Format: uuid */
            commandId: string;
            /** Format: uuid */
            id?: string;
            expectedVersion?: number;
            payload: {
                /** @constant */
                action: "save";
                name: string;
                /** @enum {string} */
                visibility: "personal" | "shared";
                boardId: string | null;
                spec: components["schemas"]["QuerySpec"];
                layout: {
                    /** @enum {string} */
                    mode: "table" | "list" | "board";
                    columns: {
                        key: string;
                        width: number;
                        hidden: boolean;
                    }[];
                };
            } | {
                /** @constant */
                action: "delete";
            };
        };
        SaveViewResult: {
            /** Format: uuid */
            id: string;
            version: number;
            view: components["schemas"]["SavedView"] | null;
        };
        BulkTasks: {
            rows: {
                /** Format: uuid */
                taskId: string;
                /** Format: uuid */
                commandId: string;
                expectedVersion: number;
            }[];
            payload: {
                title?: string;
                cover?: ("purple" | "blue" | "orange" | "sage" | "rose" | "sand") | null;
                parentId?: string | null;
                /** @enum {string} */
                completionPolicy?: "block" | "allow_open";
                description?: {
                    /** @constant */
                    type: "doc";
                    content: components["schemas"]["RichBlock"][];
                } | null;
                /** @enum {string} */
                type?: "task" | "bug" | "feature";
                /** @enum {string} */
                priority?: "none" | "low" | "medium" | "high";
                dueDate?: string | null;
                startDate?: string | null;
                milestone?: boolean;
                /** @enum {string} */
                status?: "todo" | "doing" | "done";
                assigneeIds?: string[];
                fields?: {
                    [key: string]: (string | number | boolean | string[]) | null;
                };
            };
        };
        BulkTasksResult: {
            results: {
                /** Format: uuid */
                taskId: string;
                ok: boolean;
                version?: number;
                code?: string;
                message?: string;
            }[];
        };
        Board: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            projectId: string;
            name: string;
            position: number;
            version: number;
            archived: boolean;
            taskCount: number;
        };
        Column: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            boardId: string;
            name: string;
            position: number;
            /** @enum {string} */
            state: "todo" | "doing" | "done";
            /** @enum {string} */
            tone: "purple" | "blue" | "orange" | "sage" | "rose" | "sand";
            version: number;
            archived: boolean;
        };
        BoardPage: {
            tasks: components["schemas"]["Task"][];
            nextCursor: string | null;
            /** Format: uuid */
            previousCursor?: string;
        };
        BoardSnapshot: {
            board: components["schemas"]["Board"];
            columns: {
                /** Format: uuid */
                id: string;
                /** Format: uuid */
                boardId: string;
                name: string;
                position: number;
                /** @enum {string} */
                state: "todo" | "doing" | "done";
                /** @enum {string} */
                tone: "purple" | "blue" | "orange" | "sage" | "rose" | "sand";
                version: number;
                archived: boolean;
                stats: {
                    total: number;
                    checklistDone: number;
                    checklistTotal: number;
                };
                numberTotals?: components["schemas"]["NumberTotal"][];
                tasks: components["schemas"]["Task"][];
                nextCursor: string | null;
                /** Format: uuid */
                previousCursor?: string;
            }[];
        };
        BoardCommand: {
            /** Format: uuid */
            commandId: string;
            expectedVersion?: number;
            payload: {
                /** @constant */
                action: "createBoard";
                name: string;
                /** @enum {string} */
                initialLanguage?: "en" | "ru" | "zh-CN";
            } | {
                /** @constant */
                action: "renameBoard";
                /** Format: uuid */
                boardId: string;
                name: string;
            } | {
                /** @constant */
                action: "archiveBoard";
                /** Format: uuid */
                boardId: string;
            } | {
                /** @constant */
                action: "restoreBoard";
                /** Format: uuid */
                boardId: string;
            } | {
                /** @constant */
                action: "reorderBoards";
                /** Format: uuid */
                boardId: string;
                ids: string[];
            } | {
                /** @constant */
                action: "createColumn";
                /** Format: uuid */
                boardId: string;
                name: string;
                /** @enum {string} */
                state: "todo" | "doing" | "done";
                /** @enum {string} */
                tone: "purple" | "blue" | "orange" | "sage" | "rose" | "sand";
            } | {
                /** @constant */
                action: "renameColumn";
                /** Format: uuid */
                boardId: string;
                /** Format: uuid */
                columnId: string;
                name: string;
                /** @enum {string} */
                tone: "purple" | "blue" | "orange" | "sage" | "rose" | "sand";
            } | {
                /** @constant */
                action: "archiveColumn";
                /** Format: uuid */
                boardId: string;
                /** Format: uuid */
                columnId: string;
            } | {
                /** @constant */
                action: "restoreColumn";
                /** Format: uuid */
                boardId: string;
                /** Format: uuid */
                columnId: string;
            } | {
                /** @constant */
                action: "reorderColumns";
                /** Format: uuid */
                boardId: string;
                ids: string[];
            };
        };
        BoardResult: {
            /** Format: uuid */
            boardId: string;
            version: number;
        };
        MovePlacement: {
            /** Format: uuid */
            commandId: string;
            expectedVersion: number;
            sourceBoardVersion: number;
            destinationBoardVersion: number;
            payload: {
                /** Format: uuid */
                sourceColumnId: string;
                /** Format: uuid */
                columnId: string;
                beforeId: string | null;
            };
        };
        MoveResult: {
            /** Format: uuid */
            taskId: string;
            version: number;
            /** Format: uuid */
            boardId: string;
            /** Format: uuid */
            columnId: string;
            sourceBoardVersion: number;
            destinationBoardVersion: number;
        };
        TaskLifecycleCommand: {
            /** Format: uuid */
            commandId: string;
            expectedVersion: number;
            payload: {
                /** @enum {string} */
                action: "archive" | "trash" | "restore";
            };
        };
        TaskLifecycleResult: {
            /** Format: uuid */
            taskId: string;
            version: number;
            /** @enum {string} */
            state: "active" | "archived" | "deleted";
            affected: number;
        };
        TaskHistoryPage: {
            entries: {
                /** Format: uuid */
                id: string;
                action: string;
                actor: string;
                /** Format: date-time */
                at: string;
                changes: {
                    field: string;
                    before: string | null;
                    after: string | null;
                }[];
            }[];
            nextCursor: string | null;
        };
        TaskLinks: {
            /** Format: uuid */
            taskId: string;
            version: number;
            links: {
                /** Format: uuid */
                id: string;
                /** @enum {string} */
                kind: "related" | "blocks" | "page";
                /** @enum {string} */
                direction: "outgoing" | "incoming";
                target: {
                    /** Format: uuid */
                    id: string;
                    projectId: string | null;
                    title: string;
                    key?: string;
                    /** @enum {string} */
                    type: "task" | "page";
                    /** @enum {string} */
                    status?: "todo" | "doing" | "done";
                } | null;
            }[];
        };
        LinkCommand: {
            /** Format: uuid */
            commandId: string;
            expectedVersion: number;
            payload: {
                /** @constant */
                action: "add";
                /** @enum {string} */
                kind: "related" | "blocks" | "page";
                /** Format: uuid */
                targetId: string;
            } | {
                /** @constant */
                action: "remove";
                /** Format: uuid */
                linkId: string;
            };
        };
        LinkResult: {
            /** Format: uuid */
            taskId: string;
            version: number;
        };
        LinkedTarget: {
            /** Format: uuid */
            id: string;
            projectId: string | null;
            title: string;
            key?: string;
            /** @enum {string} */
            type: "task" | "page";
        };
        TaskStructure: {
            /** Format: uuid */
            taskId: string;
            version: number;
            /** @enum {string} */
            completionPolicy: "block" | "allow_open";
            parent: {
                /** Format: uuid */
                id: string;
                key: string;
                title: string;
                /** @enum {string} */
                status: "todo" | "doing" | "done";
                version: number;
            } | null;
            children: {
                /** Format: uuid */
                id: string;
                key: string;
                title: string;
                /** @enum {string} */
                status: "todo" | "doing" | "done";
                version: number;
            }[];
            checklist: {
                /** Format: uuid */
                id: string;
                text: string;
                done: boolean;
                position: number;
                assignee: {
                    /** Format: uuid */
                    id: string;
                    name: string;
                    active: boolean;
                } | null;
                dueDate: string | null;
            }[];
        };
        ChecklistCommand: {
            /** Format: uuid */
            commandId: string;
            expectedVersion: number;
            payload: {
                /** @constant */
                action: "add";
                text: string;
                assigneeId?: string | null;
                dueDate?: string | null;
            } | {
                /** @constant */
                action: "update";
                /** Format: uuid */
                itemId: string;
                text?: string;
                done?: boolean;
                assigneeId?: string | null;
                dueDate?: string | null;
            } | {
                /** @constant */
                action: "remove";
                /** Format: uuid */
                itemId: string;
            } | {
                /** @constant */
                action: "reorder";
                itemIds: string[];
            };
        };
        FieldDefinition: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            projectId: string;
            name: string;
            /** @enum {string} */
            type: "text" | "number" | "date" | "select" | "multiselect" | "person" | "checkbox" | "url" | "sprint";
            showOnCard: boolean;
            position: number;
            archived: boolean;
            version: number;
            options: {
                /** Format: uuid */
                id: string;
                label: string;
                /** @enum {string} */
                color: "gray" | "blue" | "green" | "yellow" | "orange" | "red" | "purple";
                archived: boolean;
                startDate?: string;
                endDate?: string;
            }[];
        };
        CreateField: {
            /** Format: uuid */
            commandId: string;
            payload: {
                name: string;
                /** @enum {string} */
                type: "text" | "number" | "date" | "select" | "multiselect" | "person" | "checkbox" | "url" | "sprint";
                showOnCard?: boolean;
                options?: {
                    label: string;
                    /** @enum {string} */
                    color: "gray" | "blue" | "green" | "yellow" | "orange" | "red" | "purple";
                    startDate?: string;
                    endDate?: string;
                }[];
            };
        };
        UpdateField: {
            /** Format: uuid */
            commandId: string;
            expectedVersion: number;
            payload: {
                name?: string;
                showOnCard?: boolean;
                archived?: boolean;
                options?: {
                    /** Format: uuid */
                    id?: string;
                    label: string;
                    /** @enum {string} */
                    color: "gray" | "blue" | "green" | "yellow" | "orange" | "red" | "purple";
                    archived?: boolean;
                    startDate?: string;
                    endDate?: string;
                }[];
            };
        };
        OrderFields: {
            /** Format: uuid */
            commandId: string;
            payload: {
                fieldIds: string[];
            };
        };
        Task: {
            /** Format: uuid */
            id: string;
            key: string;
            /** Format: uuid */
            boardId?: string;
            /** Format: uuid */
            columnId?: string;
            boardArchived?: boolean;
            cover?: ("purple" | "blue" | "orange" | "sage" | "rose" | "sand") | null;
            archived?: boolean;
            deleted?: boolean;
            parentId?: string | null;
            /** @enum {string} */
            completionPolicy?: "block" | "allow_open";
            checklistProgress?: {
                done: number;
                total: number;
            };
            subtaskProgress?: {
                done: number;
                total: number;
            };
            stickers?: {
                /** Format: uuid */
                fieldId: string;
                value: string | number | boolean | string[];
                person?: {
                    /** Format: uuid */
                    id: string;
                    name: string;
                    active: boolean;
                };
            }[];
            clocks?: components["schemas"]["TaskClock"][];
            /** Format: uuid */
            projectId: string;
            title: string;
            /** @enum {string} */
            status: "todo" | "doing" | "done";
            /** @enum {string} */
            type: "task" | "bug" | "feature";
            /** @enum {string} */
            priority: "none" | "low" | "medium" | "high";
            dueDate: string | null;
            startDate?: string | null;
            milestone?: boolean;
            assignees: {
                /** Format: uuid */
                id: string;
                name: string;
                active: boolean;
            }[];
            version: number;
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
        };
        TaskCard: {
            /** Format: uuid */
            id: string;
            key: string;
            /** Format: uuid */
            boardId?: string;
            /** Format: uuid */
            columnId?: string;
            boardArchived?: boolean;
            cover?: ("purple" | "blue" | "orange" | "sage" | "rose" | "sand") | null;
            archived?: boolean;
            deleted?: boolean;
            parentId?: string | null;
            /** @enum {string} */
            completionPolicy?: "block" | "allow_open";
            checklistProgress?: {
                done: number;
                total: number;
            };
            subtaskProgress?: {
                done: number;
                total: number;
            };
            stickers?: {
                /** Format: uuid */
                fieldId: string;
                value: string | number | boolean | string[];
                person?: {
                    /** Format: uuid */
                    id: string;
                    name: string;
                    active: boolean;
                };
            }[];
            clocks?: components["schemas"]["TaskClock"][];
            /** Format: uuid */
            projectId: string;
            title: string;
            /** @enum {string} */
            status: "todo" | "doing" | "done";
            /** @enum {string} */
            type: "task" | "bug" | "feature";
            /** @enum {string} */
            priority: "none" | "low" | "medium" | "high";
            dueDate: string | null;
            startDate?: string | null;
            milestone?: boolean;
            assignees: {
                /** Format: uuid */
                id: string;
                name: string;
                active: boolean;
            }[];
            version: number;
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
            description: {
                /** @constant */
                type: "doc";
                content: components["schemas"]["RichBlock"][];
            } | null;
            followers: {
                /** Format: uuid */
                id: string;
                name: string;
                active: boolean;
            }[];
            createdBy: string | null;
            fields?: {
                /** Format: uuid */
                fieldId: string;
                value: string | number | boolean | string[];
                person?: {
                    /** Format: uuid */
                    id: string;
                    name: string;
                    active: boolean;
                };
            }[];
        };
        CreateTask: {
            /** Format: uuid */
            commandId: string;
            payload: {
                /** Format: uuid */
                projectId: string;
                /** Format: uuid */
                sourcePageId?: string;
                /** Format: uuid */
                parentId?: string;
                /** Format: uuid */
                boardId?: string;
                /** Format: uuid */
                columnId?: string;
                title: string;
                description?: {
                    /** @constant */
                    type: "doc";
                    content: components["schemas"]["RichBlock"][];
                };
                /** @enum {string} */
                type?: "task" | "bug" | "feature";
                /** @enum {string} */
                priority?: "none" | "low" | "medium" | "high";
                /** Format: date */
                dueDate?: string;
                /** Format: date */
                startDate?: string;
                milestone?: boolean;
                assigneeIds?: string[];
            };
        };
        UpdateTask: {
            /** Format: uuid */
            commandId: string;
            expectedVersion: number;
            payload: {
                title?: string;
                cover?: ("purple" | "blue" | "orange" | "sage" | "rose" | "sand") | null;
                parentId?: string | null;
                /** @enum {string} */
                completionPolicy?: "block" | "allow_open";
                description?: {
                    /** @constant */
                    type: "doc";
                    content: components["schemas"]["RichBlock"][];
                } | null;
                /** @enum {string} */
                type?: "task" | "bug" | "feature";
                /** @enum {string} */
                priority?: "none" | "low" | "medium" | "high";
                dueDate?: string | null;
                startDate?: string | null;
                milestone?: boolean;
                /** @enum {string} */
                status?: "todo" | "doing" | "done";
                assigneeIds?: string[];
                fields?: {
                    [key: string]: (string | number | boolean | string[]) | null;
                };
            };
        };
        FollowTask: {
            /** Format: uuid */
            commandId: string;
            payload: {
                /** Format: uuid */
                userId: string;
                following: boolean;
            };
        };
        Error: {
            code: string;
            message: string;
            requestId: string;
        };
        NotificationCard: {
            /** Format: uuid */
            id: string;
            /** @enum {string} */
            kind: "mention" | "task_change" | "reminder";
            /** Format: uuid */
            projectId: string;
            task: {
                /** Format: uuid */
                id: string;
                key: string;
                title: string;
            };
            messageId: string | null;
            readAt: string | null;
            version: number;
            /** Format: date-time */
            createdAt: string;
        };
        NotificationPage: {
            notifications: components["schemas"]["NotificationCard"][];
            unread: number;
            nextCursor: string | null;
        };
        NotificationPreference: {
            timezone: string;
            channels: {
                mention: {
                    inApp: boolean;
                    email: boolean;
                };
                task_change: {
                    inApp: boolean;
                    email: boolean;
                };
                reminder: {
                    inApp: boolean;
                    email: boolean;
                };
            };
            version: number;
        };
        UpdateNotificationPreference: {
            /** Format: uuid */
            commandId: string;
            expectedVersion: number;
            payload: {
                timezone: string;
                channels: {
                    mention: {
                        inApp: boolean;
                        email: boolean;
                    };
                    task_change: {
                        inApp: boolean;
                        email: boolean;
                    };
                    reminder: {
                        inApp: boolean;
                        email: boolean;
                    };
                };
            };
        };
        MuteNotification: {
            /** Format: uuid */
            commandId: string;
            expectedVersion: number;
            payload: {
                /** Format: uuid */
                projectId: string;
                taskId: string | null;
                muted: boolean;
            };
        };
        NotificationMuteResult: {
            /** Format: uuid */
            projectId: string;
            taskId: string | null;
            muted: boolean;
            version: number;
        };
        ReadNotification: {
            /** Format: uuid */
            commandId: string;
            expectedVersion: number;
        };
        NotificationReadResult: {
            /** Format: uuid */
            id: string;
            /** Format: date-time */
            readAt: string;
            version: number;
        };
        Project: {
            /** Format: uuid */
            id: string;
            name: string;
            taskCount: number;
            /** @enum {string} */
            role: "manager" | "member" | "guest";
            capabilities: ("read" | "create" | "edit_fields" | "change_status" | "manage_structure" | "comment" | "attach" | "invite" | "manage_members" | "share" | "export" | "administer")[];
            archived: boolean;
            version: number;
        };
        ProjectSummary: {
            /** Format: uuid */
            projectId: string;
            total: number;
            completed: number;
            inProgress: number;
            undated: number;
            firstStart: string | null;
            lastDue: string | null;
            firstOpenDue: string | null;
        };
        ProjectTeam: {
            /** Format: uuid */
            id: string;
            name: string;
            memberIds: string[];
        };
        Team: {
            /** Format: uuid */
            id: string;
            name: string;
            /** Format: uuid */
            ownerId: string;
            version: number;
            members: {
                /** Format: uuid */
                id: string;
                name: string;
                position: string | null;
            }[];
        };
        TeamContacts: {
            contacts: {
                /** Format: uuid */
                id: string;
                name: string;
                position: string | null;
            }[];
            more: boolean;
        };
        TeamCommand: {
            /** Format: uuid */
            commandId: string;
            payload: {
                /** @constant */
                action: "create";
                name: string;
                memberIds: string[];
            } | {
                /** @constant */
                action: "update";
                /** Format: uuid */
                teamId: string;
                expectedVersion: number;
                name: string;
                memberIds: string[];
            } | {
                /** @constant */
                action: "leave";
                /** Format: uuid */
                teamId: string;
                expectedVersion: number;
            } | {
                /** @constant */
                action: "archive";
                /** Format: uuid */
                teamId: string;
                expectedVersion: number;
            };
        };
        TeamResult: {
            /** Format: uuid */
            teamId: string;
            version: number;
        };
        PersonProfile: {
            /** Format: uuid */
            id: string;
            name: string;
            position: string | null;
            projectIds: string[];
            teams: {
                /** Format: uuid */
                id: string;
                name: string;
            }[];
        };
        Profile: {
            /** Format: uuid */
            id: string;
            name: string;
            /** Format: uuid */
            organizationId: string;
            /** @enum {string} */
            globalRole: "superuser" | "admin" | "user";
            /** @enum {string} */
            accountType: "internal" | "external";
            email: string | null;
            position: string | null;
            /**
             * @default auto
             * @enum {string}
             */
            language: "auto" | "en" | "ru" | "zh-CN";
            version: number;
        };
        BrowserLanguage: {
            /** @enum {string} */
            language: "en" | "ru" | "zh-CN";
        };
        Event: {
            /** Format: uuid */
            eventId: string;
            /** @enum {string} */
            eventType: "export.requested" | "export.cancelled" | "export.ready" | "page.changed" | "page.personal_changed" | "document.updated" | "document.personal_updated" | "file.updated" | "message.created" | "message.edited" | "message.deleted" | "message.reacted" | "task.created" | "task.updated" | "project.created" | "project.updated" | "project.members_changed" | "project.fields_changed" | "project.boards_changed" | "project.views_changed" | "personal.changed" | "team.changed" | "time.entry.created" | "time.entry.corrected" | "time.estimate.changed" | "task.milestone.reviewed" | "project.work_templates_changed" | "project.recurrences_changed" | "notification.changed" | "invitation.created";
            /** @constant */
            schemaVersion: 1;
            /** Format: uuid */
            aggregateId: string;
            aggregateVersion: number;
            /** Format: uuid */
            organizationId: string;
            /** Format: uuid */
            scopeId: string;
            /** Format: uuid */
            actorId: string;
            /** Format: date-time */
            occurredAt: string;
            /** Format: uuid */
            correlationId: string;
            /** Format: uuid */
            causationId: string;
            payload: {
                /** Format: uuid */
                exportId: string;
            } | {
                /** Format: uuid */
                pageId: string;
            } | {
                /** Format: uuid */
                uploadId: string;
                taskId: string | null;
            } | {
                /** Format: uuid */
                taskId: string;
            } | {
                /** Format: uuid */
                taskId: string;
                /** Format: uuid */
                messageId: string;
                sequence: number;
                addedMentions?: string[];
            } | {
                /** Format: uuid */
                projectId: string;
            } | {
                /** Format: uuid */
                invitationId: string;
            } | {
                /** Format: uuid */
                userId: string;
            };
        };
        FileUploadIntent: {
            /** Format: uuid */
            commandId: string;
            payload: {
                projectId: string | null;
                /** Format: uuid */
                pageId?: string;
                taskId: string | null;
                filename: string;
                /** @enum {string} */
                contentType: "text/plain" | "image/png" | "image/jpeg" | "application/pdf" | "application/octet-stream";
                size: number;
                sha256: string;
            };
        };
        FileCompleteIntent: {
            /** Format: uuid */
            commandId: string;
            expectedVersion: number;
            payload: {
                parts: {
                    partNumber: number;
                    etag: string;
                }[];
            };
        };
        FileMutationIntent: {
            /** Format: uuid */
            commandId: string;
            expectedVersion: number;
        };
        FileRecord: {
            /** Format: uuid */
            id: string;
            projectId: string | null;
            /** @default null */
            pageId: string | null;
            taskId: string | null;
            /** Format: uuid */
            uploadedBy: string;
            filename: string;
            /** @enum {string} */
            contentType: "text/plain" | "image/png" | "image/jpeg" | "application/pdf" | "application/octet-stream";
            size: number;
            /** @enum {string} */
            state: "preparing" | "pending" | "completing" | "pending_scan" | "scanning" | "available" | "quarantined" | "aborting" | "aborted" | "deleting" | "deleted";
            version: number;
            /** Format: date-time */
            createdAt: string;
            rejection: ("size" | "checksum" | "content_type" | "malware" | "legacy_unverifiable") | null;
        };
        FileUploadTicket: {
            file: components["schemas"]["FileRecord"];
            partSize: number;
            /** Format: date-time */
            expiresAt: string;
            parts: {
                partNumber: number;
                /** Format: uri */
                url: string;
            }[];
        };
        FilePage: {
            files: components["schemas"]["FileRecord"][];
            nextCursor: string | null;
        };
        UploadStart: {
            /** Format: uuid */
            projectId: string;
            filename: string;
            /** @enum {string} */
            contentType: "text/plain" | "image/png" | "image/jpeg" | "application/pdf";
            size: number;
        };
        UploadComplete: {
            parts: {
                partNumber: number;
                etag: string;
            }[];
        };
        UploadTicket: {
            /** Format: uuid */
            id: string;
            partSize: number;
            parts: {
                partNumber: number;
                /** Format: uri */
                url: string;
            }[];
        };
        UploadResult: {
            /** Format: uuid */
            id: string;
            /** @constant */
            state: "pending_scan";
        };
        UpdateProfile: {
            /** Format: uuid */
            commandId: string;
            expectedVersion: number;
            payload: {
                position?: string | null;
                /** @enum {string} */
                language?: "auto" | "en" | "ru" | "zh-CN";
            };
        };
        AdminUser: {
            /** Format: uuid */
            id: string;
            name: string;
            email: string | null;
            /** @enum {string} */
            globalRole: "superuser" | "admin" | "user";
            /** @enum {string} */
            accountType: "internal" | "external";
            enabled: boolean;
            version: number;
            /** Format: date-time */
            createdAt: string;
        };
        UpdateUser: {
            /** Format: uuid */
            commandId: string;
            expectedVersion: number;
            payload: {
                enabled?: boolean;
                /** @enum {string} */
                globalRole?: "superuser" | "admin" | "user";
                /** @enum {string} */
                accountType?: "internal" | "external";
            };
        };
        AuditPage: {
            entries: {
                /** Format: uuid */
                id: string;
                /** Format: date-time */
                occurredAt: string;
                /** @enum {string} */
                actorType: "user" | "system";
                actorId: string | null;
                action: string;
                objectType: string;
                /** Format: uuid */
                objectId: string;
                targetUserId: string | null;
                correlationId: string | null;
                reason: string | null;
            }[];
            next: string | null;
        };
        CreateProject: {
            /** Format: uuid */
            commandId: string;
            payload: {
                name: string;
                /** @enum {string} */
                initialLanguage?: "en" | "ru" | "zh-CN";
            };
        };
        UpdateProject: {
            /** Format: uuid */
            commandId: string;
            expectedVersion: number;
            payload: {
                name?: string;
                archived?: boolean;
            };
        };
        Member: {
            /** Format: uuid */
            userId: string;
            name: string;
            /** @enum {string} */
            role: "manager" | "member" | "guest";
            position: string | null;
            projectPosition: string | null;
            granted: ("invite" | "share" | "export")[];
            denied: ("create" | "edit_fields" | "change_status" | "manage_structure" | "comment" | "attach")[];
            active: boolean;
            version: number;
        };
        UpdateMember: {
            /** Format: uuid */
            commandId: string;
            expectedVersion: number;
            payload: {
                /** @enum {string} */
                role?: "manager" | "member" | "guest";
                granted?: ("invite" | "share" | "export")[];
                denied?: ("create" | "edit_fields" | "change_status" | "manage_structure" | "comment" | "attach")[];
                position?: string | null;
            };
        };
        RemoveMember: {
            /** Format: uuid */
            commandId: string;
            expectedVersion: number;
        };
        AssignManager: {
            /** Format: uuid */
            commandId: string;
            payload: {
                /** Format: uuid */
                userId: string;
                reason: string;
            };
        };
        UnmanagedProject: {
            /** Format: uuid */
            projectId: string;
        };
        ShelfOrder: {
            /** Format: uuid */
            commandId: string;
            payload: {
                projectIds: string[];
            };
        };
        CreateInvitation: {
            /** Format: uuid */
            commandId: string;
            payload: {
                /** Format: email */
                email: string;
                /** @enum {string} */
                role: "member" | "guest";
            };
        };
        ProjectInvitation: {
            /** Format: uuid */
            id: string;
            email: string;
            /** @enum {string} */
            role: "member" | "guest";
            /** @enum {string} */
            state: "pending_account" | "pending" | "accepted" | "declined" | "revoked" | "expired";
            /** Format: uuid */
            inviterId: string;
            delivery: ("queued" | "sending" | "sent" | "failed" | "skipped") | null;
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            expiresAt: string;
            version: number;
        };
        RevokeInvitation: {
            /** Format: uuid */
            commandId: string;
            expectedVersion: number;
        };
        MyInvitation: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            projectId: string;
            projectName: string;
            inviterName: string;
            /** @enum {string} */
            role: "member" | "guest";
            /** Format: date-time */
            expiresAt: string;
        };
        DecideInvitation: {
            /** Format: uuid */
            commandId: string;
        };
        InvitationDecision: {
            /** Format: uuid */
            invitationId: string;
            /** Format: uuid */
            projectId: string;
            /** @enum {string} */
            state: "accepted" | "declined";
        };
        AccountRequest: {
            email: string;
            /** Format: uuid */
            requestedBy: string;
            /** Format: date-time */
            requestedAt: string;
        };
        Recurrence: {
            name: string;
            /** Format: uuid */
            templateId: string;
            payload: {
                /** Format: uuid */
                revisionId: string;
                /** Format: uuid */
                projectId?: string;
                /** Format: uuid */
                boardId?: string;
                name?: string;
                /** @default 0 */
                dateOffsetDays: number;
            };
            pattern: {
                startDate: string;
                time: string;
                timeZone: string;
                /** @enum {string} */
                frequency: "DAILY" | "WEEKLY" | "MONTHLY";
                /** @default 1 */
                interval: number;
                endDate: string;
                /** @default null */
                count: number | null;
                /** @default [] */
                weekdays: ("MO" | "TU" | "WE" | "TH" | "FR" | "SA" | "SU")[];
                /** @default [] */
                monthDays: number[];
                /** @default [] */
                excludeDates: string[];
            };
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            projectId: string;
            /** Format: uuid */
            ownerId: string;
            version: number;
            /** @enum {string} */
            state: "active" | "paused" | "suspended" | "completed" | "archived";
            nextAt: string | null;
            reason: ("access_changed" | "invalid_intent" | "worker_failed") | null;
            canEdit: boolean;
            canPause: boolean;
        };
        RecurrenceCreate: {
            /** Format: uuid */
            commandId: string;
            payload: {
                name: string;
                /** Format: uuid */
                templateId: string;
                payload: {
                    /** Format: uuid */
                    revisionId: string;
                    /** Format: uuid */
                    projectId?: string;
                    /** Format: uuid */
                    boardId?: string;
                    name?: string;
                    /** @default 0 */
                    dateOffsetDays: number;
                };
                pattern: {
                    startDate: string;
                    time: string;
                    timeZone: string;
                    /** @enum {string} */
                    frequency: "DAILY" | "WEEKLY" | "MONTHLY";
                    /** @default 1 */
                    interval: number;
                    endDate: string;
                    /** @default null */
                    count: number | null;
                    /** @default [] */
                    weekdays: ("MO" | "TU" | "WE" | "TH" | "FR" | "SA" | "SU")[];
                    /** @default [] */
                    monthDays: number[];
                    /** @default [] */
                    excludeDates: string[];
                };
            };
        };
        RecurrenceCommand: {
            /** Format: uuid */
            commandId: string;
            expectedVersion: number;
            payload: {
                /** @constant */
                action: "configure";
                config: {
                    name: string;
                    /** Format: uuid */
                    templateId: string;
                    payload: {
                        /** Format: uuid */
                        revisionId: string;
                        /** Format: uuid */
                        projectId?: string;
                        /** Format: uuid */
                        boardId?: string;
                        name?: string;
                        /** @default 0 */
                        dateOffsetDays: number;
                    };
                    pattern: {
                        startDate: string;
                        time: string;
                        timeZone: string;
                        /** @enum {string} */
                        frequency: "DAILY" | "WEEKLY" | "MONTHLY";
                        /** @default 1 */
                        interval: number;
                        endDate: string;
                        /** @default null */
                        count: number | null;
                        /** @default [] */
                        weekdays: ("MO" | "TU" | "WE" | "TH" | "FR" | "SA" | "SU")[];
                        /** @default [] */
                        monthDays: number[];
                        /** @default [] */
                        excludeDates: string[];
                    };
                };
            } | {
                /** @enum {string} */
                action: "pause" | "resume" | "archive";
            };
        };
        RecurrenceList: {
            schedules: components["schemas"]["Recurrence"][];
            nextCursor: string | null;
        };
        RecurrenceHistory: {
            runs: {
                /** Format: uuid */
                id: string;
                /** Format: date-time */
                instant: string;
                date: string;
                /** @enum {string} */
                state: "pending" | "completed" | "cancelled";
                result: components["schemas"]["WorkTemplateResult"] | null;
            }[];
        };
        RecurrencePreview: {
            pattern: {
                startDate: string;
                time: string;
                timeZone: string;
                /** @enum {string} */
                frequency: "DAILY" | "WEEKLY" | "MONTHLY";
                /** @default 1 */
                interval: number;
                endDate: string;
                /** @default null */
                count: number | null;
                /** @default [] */
                weekdays: ("MO" | "TU" | "WE" | "TH" | "FR" | "SA" | "SU")[];
                /** @default [] */
                monthDays: number[];
                /** @default [] */
                excludeDates: string[];
            };
            /** Format: date-time */
            from: string;
        };
        RecurrenceDates: {
            dates: {
                /** Format: date-time */
                instant: string;
                local: string;
                date: string;
            }[];
        };
        RichBlock: {
            /** @constant */
            type: "paragraph";
            content?: ({
                /** @constant */
                type: "text";
                text: string;
                marks?: ({
                    /** @enum {string} */
                    type: "bold" | "italic" | "strike" | "code" | "underline";
                } | {
                    /** @constant */
                    type: "link";
                    attrs: {
                        href: string;
                    };
                })[];
            } | {
                /** @constant */
                type: "hardBreak";
            })[];
        } | {
            /** @constant */
            type: "heading";
            attrs: {
                level: 1 | 2 | 3;
            };
            content?: ({
                /** @constant */
                type: "text";
                text: string;
                marks?: ({
                    /** @enum {string} */
                    type: "bold" | "italic" | "strike" | "code" | "underline";
                } | {
                    /** @constant */
                    type: "link";
                    attrs: {
                        href: string;
                    };
                })[];
            } | {
                /** @constant */
                type: "hardBreak";
            })[];
        } | {
            /** @constant */
            type: "codeBlock";
            attrs?: {
                language: string | null;
            };
            content?: {
                /** @constant */
                type: "text";
                text: string;
            }[];
        } | {
            /** @constant */
            type: "blockquote";
            content: components["schemas"]["RichBlock"][];
        } | {
            /** @constant */
            type: "bulletList";
            content: components["schemas"]["RichListItem"][];
        } | {
            /** @constant */
            type: "orderedList";
            attrs?: {
                start: number;
            };
            content: components["schemas"]["RichListItem"][];
        } | {
            /** @constant */
            type: "horizontalRule";
        };
        RichListItem: {
            /** @constant */
            type: "listItem";
            content: components["schemas"]["RichBlock"][];
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    listExports: {
        parameters: {
            query: {
                kind: "project" | "database" | "page";
                id: string;
                format: "csv" | "json" | "markdown";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExportList"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    createExport: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ExportCreate"];
            };
        };
        responses: {
            /** @description Success */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExportRun"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    getExport: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExportRun"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    cancelExport: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ExportCancel"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExportRun"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    downloadExport: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Private export artifact */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/octet-stream": string;
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    search: {
        parameters: {
            query: {
                q: string;
                kind?: "task" | "page" | "project";
                projectId?: string;
                limit?: number;
                offset?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SearchResult"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    listRecurrences: {
        parameters: {
            query?: {
                cursor?: string;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecurrenceList"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    createRecurrence: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RecurrenceCreate"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Recurrence"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    readRecurrence: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Recurrence"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    commandRecurrence: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RecurrenceCommand"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Recurrence"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    recurrenceHistory: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecurrenceHistory"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    previewRecurrence: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RecurrencePreview"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RecurrenceDates"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    readChat: {
        parameters: {
            query?: {
                before?: number;
                threadId?: string;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ChatPage"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    chatCommand: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ChatCommand"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ChatResult"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    myWork: {
        parameters: {
            query?: {
                includeColumns?: boolean;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MyWorkRequest"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MyWorkPage"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    personalItems: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PersonalItem"][];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    setPersonal: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PersonalState"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PersonalStateResult"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    listWorkTemplates: {
        parameters: {
            query?: {
                cursor?: string;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WorkTemplateList"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    saveWorkTemplate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["WorkTemplateSave"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WorkTemplateCard"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    readWorkTemplate: {
        parameters: {
            query?: {
                revisionId?: string;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WorkTemplate"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    updateWorkTemplate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["WorkTemplateUpdate"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WorkTemplateCard"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    applyWorkTemplate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["WorkTemplateApply"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WorkTemplateResult"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    milestoneReviews: {
        parameters: {
            query?: {
                before?: number;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MilestoneReviewsPage"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    submitMilestoneReview: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SubmitMilestoneReview"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MilestoneReviewEntry"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    readEstimate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Estimate"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    setEstimate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SetEstimate"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Estimate"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    timeReport: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TimeReportQuery"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TimeReport"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    taskClocks: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TaskClocks"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    commandTaskClock: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TaskClockCommand"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TaskClocks"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    activeTimer: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ActiveTimer"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    taskTime: {
        parameters: {
            query?: {
                cursor?: string;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TimeEntries"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    startTimer: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["StartTimer"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TimeCommandResult"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    commandTimer: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TimerCommand"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TimeCommandResult"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    createTimeEntry: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateTimeEntry"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TimeEntry"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    readTimeEntry: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TimeEntry"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    correctTimeEntry: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CorrectTimeEntry"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TimeEntry"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    scheduleOverview: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ScheduleOverviewQuery"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ScheduleOverview"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    ganttTasks: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["GanttQuery"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GanttPage"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    calendarTasks: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CalendarQuery"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TaskQueryPage"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    queryTasks: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["QueryRequest"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TaskQueryPage"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    bulkTasks: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["BulkTasks"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BulkTasksResult"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    listViews: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SavedView"][];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    saveView: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SaveView"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SaveViewResult"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    listBoards: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Board"][];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    configureBoard: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["BoardCommand"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BoardResult"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    listBoardColumns: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Column"][];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    readBoard: {
        parameters: {
            query?: {
                focus?: string;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BoardSnapshot"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    readColumn: {
        parameters: {
            query: {
                cursor?: string;
                before?: string;
                version: number;
            };
            header?: never;
            path: {
                id: string;
                column: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BoardPage"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    movePlacement: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MovePlacement"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MoveResult"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    notifications: {
        parameters: {
            query?: {
                cursor?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NotificationPage"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    notificationPreferences: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NotificationPreference"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    updateNotificationPreferences: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateNotificationPreference"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NotificationPreference"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    notificationMutes: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NotificationMuteResult"][];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    setNotificationMute: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MuteNotification"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NotificationMuteResult"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    readNotification: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReadNotification"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NotificationReadResult"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    rememberBrowserLanguage: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["BrowserLanguage"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BrowserLanguage"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    getProfile: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Profile"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    updateProfile: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateProfile"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Profile"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    listProjects: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Project"][];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    createProject: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateProject"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Project"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    listProjectInvitations: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProjectInvitation"][];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    createInvitation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateInvitation"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProjectInvitation"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    revokeInvitation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                invitationId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RevokeInvitation"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProjectInvitation"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    myInvitations: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MyInvitation"][];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    acceptInvitation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DecideInvitation"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InvitationDecision"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    declineInvitation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DecideInvitation"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InvitationDecision"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    listAccountRequests: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AccountRequest"][];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    projectSummaries: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProjectSummary"][];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    personProfile: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PersonProfile"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    myTeams: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Team"][];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    changeTeam: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TeamCommand"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TeamResult"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    teamContacts: {
        parameters: {
            query?: {
                q?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TeamContacts"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    projectTeams: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProjectTeam"][];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    orderShelf: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ShelfOrder"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Project"][];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    updateProject: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateProject"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Project"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    listFields: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FieldDefinition"][];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    createField: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateField"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FieldDefinition"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    updateField: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                fieldId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateField"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FieldDefinition"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    orderFields: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["OrderFields"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FieldDefinition"][];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    listMembers: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Member"][];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    updateMember: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                userId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateMember"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Member"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    removeMember: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                userId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RemoveMember"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        projectId: string;
                        /** Format: uuid */
                        userId: string;
                        /** @constant */
                        removed: true;
                    };
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    listUsers: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminUser"][];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    updateUser: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateUser"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminUser"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    listAudit: {
        parameters: {
            query?: {
                cursor?: string;
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AuditPage"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    listUnmanagedProjects: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UnmanagedProject"][];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    assignManager: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AssignManager"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        projectId: string;
                        /** Format: uuid */
                        userId: string;
                        /** @constant */
                        role: "manager";
                    };
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    listTasks: {
        parameters: {
            query: {
                projectId: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Task"][];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    createTask: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateTask"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TaskCard"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    listFiles: {
        parameters: {
            query?: {
                projectId?: string;
                pageId?: string;
                taskId?: string;
                cursor?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FilePage"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    startUpload: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FileUploadIntent"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FileUploadTicket"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    getFile: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FileRecord"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    completeUpload: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FileCompleteIntent"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FileRecord"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    abortUpload: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FileMutationIntent"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FileRecord"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    deleteFile: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FileMutationIntent"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FileRecord"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    downloadFile: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Private attachment bytes; current source ACL rechecked after S3 I/O */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/octet-stream": string;
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    pageTemplates: {
        parameters: {
            query?: {
                projectId?: string;
                cursor?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TemplateList"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    pageTemplate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Template"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    savePageTemplate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                pageId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SaveTemplate"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TemplateResult"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    createPageFromTemplate: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PageFromTemplate"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TemplateCreateResult"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    templateClone: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TemplateClone"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    continueTemplateClone: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ContinueTemplateClone"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TemplateClone"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    cancelTemplateClone: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CancelTemplateClone"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TemplateClone"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    pageComments: {
        parameters: {
            query?: {
                cursor?: string;
            };
            header?: never;
            path: {
                pageId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DocumentCommentList"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    pageComment: {
        parameters: {
            query?: {
                cursor?: string;
            };
            header?: never;
            path: {
                pageId: string;
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DocumentCommentDetail"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    pageCommentCommand: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                pageId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DocumentCommentCommand"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DocumentCommentResult"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    pageVersions: {
        parameters: {
            query?: {
                cursor?: string;
            };
            header?: never;
            path: {
                pageId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DocumentVersionList"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    pageVersion: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                pageId: string;
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DocumentVersion"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    editPageVersion: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                pageId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DocumentVersionCommand"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DocumentVersionResult"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    listDatabaseViews: {
        parameters: {
            query: {
                hostPageId: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DatabaseViewList"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    createDatabaseView: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DatabaseViewCreate"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DatabaseViewResult"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    getDatabaseView: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DatabaseViewDetail"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    changeDatabaseView: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DatabaseViewCommand"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DatabaseViewResult"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    queryDatabaseView: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DatabaseViewQuery"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DatabaseViewData"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    createViewRecord: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DatabaseRecordCreate"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DatabaseRecordResult"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    changeViewRecord: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                recordId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DatabaseRecordCommand"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DatabaseRecordResult"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    listDatabases: {
        parameters: {
            query: {
                sourcePageId: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DatabaseList"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    createDatabase: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DatabaseCreate"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DatabaseResult"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    searchDatabaseSources: {
        parameters: {
            query: {
                hostPageId: string;
                q?: string;
                offset?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DatabaseSources"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    getDatabase: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Database"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    changeDatabase: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DatabaseCommand"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DatabaseResult"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    listDatabaseRecords: {
        parameters: {
            query?: {
                cursor?: string;
                archived?: "true" | "false";
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DatabaseRecordPage"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    createDatabaseRecord: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DatabaseRecordCreate"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DatabaseRecordResult"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    changeDatabaseRecord: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                recordId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DatabaseRecordCommand"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DatabaseRecordResult"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    pageChildren: {
        parameters: {
            query?: {
                projectId?: string;
                parentId?: string;
                cursor?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PageChildren"];
                };
            };
        };
    };
    createPage: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PageCreate"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PageResult"];
                };
            };
        };
    };
    getPage: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PageCard"];
                };
            };
        };
    };
    pageLinks: {
        parameters: {
            query?: {
                includeTaskStatus?: boolean;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PageReferences"];
                };
            };
        };
    };
    editPage: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PageCommand"];
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PageResult"];
                };
            };
        };
    };
    listPageReferences: {
        parameters: {
            query?: {
                cursor?: string;
                q?: string;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LinkedTarget"][];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    getTaskLinks: {
        parameters: {
            query?: {
                includeStatus?: boolean;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TaskLinks"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    editTaskLinks: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LinkCommand"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LinkResult"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    taskHistory: {
        parameters: {
            query?: {
                cursor?: string;
                /** @description Localize history labels, dates and checklist metadata. Omitting it keeps the original Russian labels and ISO dates. */
                language?: "en" | "ru" | "zh-CN";
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TaskHistoryPage"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    taskLifecycle: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TaskLifecycleCommand"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TaskLifecycleResult"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    taskRecovery: {
        parameters: {
            query: {
                state: "archived" | "deleted";
                cursor?: string;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Task"][];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    getTaskStructure: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TaskStructure"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    editChecklist: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ChecklistCommand"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TaskStructure"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    getTask: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TaskCard"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    updateTask: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateTask"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TaskCard"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
    followTask: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FollowTask"];
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TaskCard"];
                };
            };
            /** @description Rejected request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
            /** @description Rejected request */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Error"];
                };
            };
        };
    };
}
