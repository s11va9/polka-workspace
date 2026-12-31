# Polka · A guide for teams and administrators

**English** · [Русский](index.ru.md) · [简体中文](index.zh-CN.md) · [Back to Polka](../../README.md)

**System guide** · [Server setup](server.md) · [Active Directory](directory.md) · [Day-to-day operations](operations.md) · [Backup and recovery](recovery.md) · [Screenshots](pulse.md)

Polka is a self-hosted workspace for projects, tasks and shared documents. One installation serves one organization. This beta is intended for a private pilot. Start with a small project and agree who will administer accounts, deliver mail and recover data.

| I want to… | Start here | What to check |
| --- | --- | --- |
| Try a workflow | [Local demo](../../README.md#demo) | Alice assigns a task and Bob finds it in **My work** |
| Set up a team | [Install a server](server.md) | Two separate accounts can sign in over trusted HTTPS |
| Use company accounts | [Connect Active Directory](directory.md) | A pilot user can sign in and a disabled user loses access |
| Run the service | [Operations](operations.md) | Confirm mail, file scanning, alerts and a controlled upgrade |
| Recover from a failure | [Recovery drill](recovery.md) | Open a task, a document and an attachment on a separate host |

## Follow one task through a project

1. Open **Projects and tasks** and choose a project. In **Board**, add a task to a column. Give it a clear outcome, an assignee and a deadline. Record the task number.
2. As the assignee, open **My work**. Open the details and change the deadline. **Show on board** takes you to the original card and highlights it. In **List**, search for its number.
3. **Calendar** starts in **Deadlines only** mode. A month-long task appears once on its due date. Use the duration view when planning capacity. Check the sequence and dependencies in **Gantt**. Check estimates against logged time in **Time**.
4. Write the decision in **Documents**. Ask another member to edit the same page. Confirm both changes survive a reload. Check the save indicator before closing a tab after a network interruption.

These views share the same task. If a card seems missing, check the project, board, active filters, archive status and permissions. A task without a deadline will be absent from a deadline calendar.

## Who can see what

- **Accounts** authenticate with Keycloak. The server starts with self-registration disabled. The first verified administrator sets up the organization. Signing in alone gives no membership in existing projects.
- **Teams** describe groups of people across the organization. A project shows the people who belong to it. Adding someone to a team does not grant access to all its members’ projects.
- A project **manager** controls membership and settings. A **member** can normally work with tasks, comments and attachments. Individual restrictions take precedence. A **guest** has no default project-wide access. Check what is explicitly shared before inviting someone.
- Archiving keeps a project readable to authorized members. Use the separate **Archived projects** view to find or restore it with the appropriate permission.

## Languages and files

The first supported browser preference wins, with English as the fallback. Under **My profile → Interface language**, choose English, Russian or Simplified Chinese. A manual choice follows the account across devices. **Browser default** restores automatic selection. Sample names follow `POLKA_DEMO_LANGUAGE` at first setup. Your own text, project names and saved columns keep their original spelling.

Project tasks and database records support CSV and JSON. Pages export to Markdown. Pick the language in the export dialog and read any warnings before sharing. The download is private to the requester and expires after 24 hours. Once downloaded, the file is outside Polka’s access controls. See [language selection for mail and files](operations.md).

## Where data lives

| Component | Purpose |
| --- | --- |
| Caddy and the web app | Serve the user interface over HTTPS and route API, login and collaborative connections |
| Keycloak | Authenticates users, manages second factors and can connect to a company directory |
| API and PostgreSQL | Check access and store project data, document changes, version history and job metadata. The server uses a separate database for Keycloak |
| Collaboration service | Synchronizes edits to a document between connected browsers |
| Worker, MinIO and ClamAV | Process queued work, deliver email, store private files and scan attachments |

A working homepage is only the first check. Before using real data, complete the [operating checklist](operations.md) and [restore drill](recovery.md). Review the [license](../../LICENSE) and [third-party notices](../../THIRD_PARTY_NOTICES.md) before distribution. Report sensitive issues through the [private reporting process](../../SECURITY.md).

---

Next → [Server setup](server.md)
