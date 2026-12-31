import { Id, TaskRef, TimeReportQuerySchema } from "@polka/contracts";

export const sections = [
  "projects",
  "overview",
  "teams",
  "profile",
  "project-archive",
  "mywork",
  "favorites",
  "docs",
  "admin",
  "invitations",
] as const;
export const views = ["board", "list", "calendar", "gantt", "time", "members", "documents"] as const;
export type Section = (typeof sections)[number];
export type View = (typeof views)[number];
export type PageDataLocation = { data?: "tables" | "views" | undefined; item?: string | undefined };
export type OpenDocument = (
  id: string,
  location?: PageDataLocation,
  replace?: boolean,
  sourceProject?: string | null,
) => void;
export type WorkspaceSearch = PageDataLocation & {
  from?: string;
  to?: string;
  zone?: string;
  author?: string;
  rows?: "actual" | "all" | "missing";
  task?: string;
  page?: string;
  project?: string;
  board?: string;
  focus?: string;
  person?: string;
  section?: Section;
  view?: View;
};

export function workspaceSearch(input: Record<string, unknown>): WorkspaceSearch {
  const result: WorkspaceSearch = {};
  const task = TaskRef.safeParse(input.task);
  if (task.success) result.task = task.data;
  else if (typeof input.task === "string" && input.task.length > 0 && input.task.length <= 120)
    result.task = input.task;
  for (const field of ["page", "project", "board"] as const) {
    const value = Id.safeParse(input[field]);
    if (value.success) result[field] = value.data;
    // An explicit, malformed destination must never select the last writable board.
    else if (field !== "page" && input[field] !== undefined) result[field] = "invalid";
  }
  if (result.page && (input.data === "tables" || input.data === "views")) {
    result.data = input.data;
    const item = Id.safeParse(input.item);
    if (item.success) result.item = item.data;
  }
  const section = sections.find((value) => value === input.section);
  const view = views.find((value) => value === input.view);
  const person = Id.safeParse(input.person);
  if (section === "profile" && person.success) result.person = person.data;
  const focus = Id.safeParse(input.focus);
  if (view === "board" && result.board && result.project && focus.success) result.focus = focus.data;
  if (view === "time") {
    const report = TimeReportQuerySchema.safeParse({
      fromDate: input.from,
      toDate: input.to,
      timezone: input.zone,
      authorId: input.author,
      rows: input.rows,
    });
    if (report.success) {
      result.from = report.data.fromDate;
      result.to = report.data.toDate;
      result.zone = report.data.timezone;
      if (report.data.authorId) result.author = report.data.authorId;
      if (report.data.rows) result.rows = report.data.rows;
    }
  }
  if (section) result.section = section;
  if (view) result.view = view;
  return result;
}

export function workspaceSection(pathname: string, search: WorkspaceSearch): Section {
  return pathname === "/invitations"
    ? "invitations"
    : (search.section ?? (search.page && !search.view ? "docs" : "projects"));
}

export function signInDestination(value: unknown) {
  const fallback = { to: "/" as const, search: {} };
  if (typeof value !== "string" || !value.startsWith("/")) return fallback;
  const url = new URL(value, location.origin);
  if (url.origin !== location.origin || (url.pathname !== "/" && url.pathname !== "/invitations"))
    return fallback;
  return {
    to: url.pathname as "/" | "/invitations",
    search: workspaceSearch(Object.fromEntries(url.searchParams)),
  };
}
