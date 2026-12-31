# Polka · Inside an API monitoring project

**English** · [Русский](pulse.ru.md) · [简体中文](pulse.zh-CN.md) · [System guide](index.md) · [Back to Polka](../../README.md)

Follow six people preparing to launch Pulse on September 28, 2027. They need to monitor 50 HTTP endpoints from three regions and avoid sending duplicate alerts. Look for task **PLS-110** as you move between views.

These screenshots show Polka in English with fictional project data. The local demo uses different sample tasks. Select any image to open the full-size screenshot.

## Board · September sprint

The board groups 22 tasks by stage. Find “Alert on high p95 latency” at the top of the **In progress** column. Its card shows the owners, deadline and checklist progress.

[![Pulse Kanban board with Planned, In progress, In review and Done columns](../screenshots/pulse-board.jpg)](../screenshots/pulse-board.jpg)

## Task · When should Pulse send an alert?

Open PLS-110 to see who owns the alert rule, when it’s due and which checks have passed. Leo and Tao still need to replay a latency spike and verify recovery.

[![PLS-110 task details and two completed checklist items out of three](../screenshots/pulse-card.jpg)](../screenshots/pulse-card.jpg)

## List · Review the workload

Compare priorities, estimates and due dates in one table. Use the board icon next to a task title to find its card in the sprint.

[![Pulse task list with owners, estimates, dates and checklist progress](../screenshots/pulse-list.jpg)](../screenshots/pulse-list.jpg)

## Gantt · What could delay the pilot?

Follow the green chain from regional probes to launch. The team needs the 24-hour soak test results before it can approve the release candidate on September 27.

[![Four color-coded dependency chains, including the September 28 launch](../screenshots/pulse-gantt.jpg)](../screenshots/pulse-gantt.jpg)

## Calendar · September deadlines

Select **Deadlines only** to show the alert task just once, on September 20. The pilot starts on September 28 and the feedback review is due two days later.

[![September 2027 calendar showing deadlines in dark mode](../screenshots/pulse-calendar.jpg)](../screenshots/pulse-calendar.jpg)

## Documents · A release brief the team can check

The team agrees on coverage, alerting and recovery before rollout. On launch day, they start with 10 endpoints and expand to 50 if all three regions report on time.

[![Pulse release criteria and a four-step rollout plan in the document editor](../screenshots/pulse-documents.jpg)](../screenshots/pulse-documents.jpg)

## Members · Who’s on the project?

Find the engineers behind PLS-110 and see who’s online. Job titles describe each person’s work. Project roles control what they can do in Polka.

[![Six fictional team members with job titles, project roles and online status](../screenshots/pulse-members.jpg)](../screenshots/pulse-members.jpg)

## Mobile · One question in the task thread

What if a five-minute window has only 42 samples? In PLS-110, QA and engineering agree to skip it and add a test for the gap.

[![Dark mobile discussion on task PLS-110 about insufficient samples](../screenshots/pulse-discussion-mobile.jpg)](../screenshots/pulse-discussion-mobile.jpg)
