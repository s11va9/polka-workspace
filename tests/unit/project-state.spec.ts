import { describe, it, expect } from "vitest";
import { projectState, completion } from "../../apps/web/src/features/workspace/project-state.js";
const today = "2026-12-13";
const item = {
  projectId: "abc",
  total: 3,
  completed: 0,
  inProgress: 0,
  firstOpenDue: today,
  firstStart: null,
  lastDue: today,
  undated: 0,
};
describe("project summaries", () => {
  it("treats a due date of today as on time, and prioritises missed dates over started work", () => {
    expect(projectState(undefined, today)).toBe("empty");
    expect(projectState(item, today)).toBe("planned");
    expect(projectState({ ...item, inProgress: 1 }, today)).toBe("active");
    expect(projectState({ ...item, completed: 1 }, today)).toBe("active");
    expect(projectState({ ...item, completed: 1, firstOpenDue: "2026-12-12" }, today)).toBe("late");
    expect(projectState({ ...item, completed: 3, firstOpenDue: null }, today)).toBe("done");
  });
  it("does not round up unfinished projects to 100%", () => {
    expect(completion({ ...item, total: 500, completed: 499 })).toBe(99);
    expect(completion({ ...item, completed: 3 })).toBe(100);
  });
});
