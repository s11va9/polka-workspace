import { describe, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { CreateTaskSchema, UpdateTaskSchema, EventSchema } from "@polka/contracts";
import { assertVersion } from "../../apps/api/src/modules/tasks/domain/task.js";
describe("public command contracts", () => {
  it("trims a title and rejects unknown fields", () => {
    const input = { commandId: randomUUID(), payload: { projectId: randomUUID(), title: "  План  " } };
    expect(CreateTaskSchema.parse(input).payload.title).toBe("План");
    expect(CreateTaskSchema.safeParse({ ...input, admin: true }).success).toBe(false);
  });
  it("rejects blank titles, empty patches and invalid versions", () => {
    const input = { commandId: randomUUID(), expectedVersion: 1, payload: {} };
    expect(UpdateTaskSchema.safeParse(input).success).toBe(false);
    expect(UpdateTaskSchema.safeParse({ ...input, payload: { title: "  " } }).success).toBe(false);
    expect(
      UpdateTaskSchema.safeParse({ ...input, expectedVersion: 0, payload: { status: "done" } }).success,
    ).toBe(false);
  });
  it("never silently overwrites a concurrent edit", () => {
    expect(() => assertVersion(2, 1)).toThrow();
    expect(() => assertVersion(2, 2)).not.toThrow();
  });
  it("rejects an unversioned event envelope", () => {
    expect(EventSchema.safeParse({ eventType: "task.updated" }).success).toBe(false);
  });
});
