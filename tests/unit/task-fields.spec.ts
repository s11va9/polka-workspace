import { describe, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { CreateFieldSchema, UpdateFieldSchema, UpdateTaskSchema, type FieldOption } from "@polka/contracts";
import {
  fieldValue,
  newPeople,
  firstOptions,
  nextOptions,
  assertFieldLimits,
} from "../../apps/api/src/modules/tasks/domain/fields.js";
import { neededCapabilities } from "../../apps/api/src/modules/tasks/domain/task.js";
// F-011: what a custom field accepts, checked without a database.
const red: FieldOption = { id: randomUUID(), label: "Срочно", color: "red", archived: false };
const old: FieldOption = { id: randomUUID(), label: "Старое", color: "gray", archived: true };
const select = { type: "select" as const, options: [red, old] };
const multi = { type: "multiselect" as const, options: [red, old] };
const field = (type: Parameters<typeof fieldValue>[0]["type"]) => ({ type, options: [] });
// The HTTP status a rule answers with: 400 for a malformed value, 409 for a conflict with the schema.
const status = (run: () => unknown) => {
  try {
    run();
    return 200;
  } catch (error) {
    return (error as { status?: number }).status;
  }
};
describe("field values", () => {
  it("stores each type only in its own shape", () => {
    expect(fieldValue(field("text"), "  Отчёт  ")).toBe("Отчёт");
    expect(fieldValue(field("number"), -12.5)).toBe(-12.5);
    expect(fieldValue(field("date"), "2026-11-02")).toBe("2026-11-02");
    expect(fieldValue(field("checkbox"), false)).toBe(false);
    expect(fieldValue(field("url"), "https://polka.test/a?b=1")).toBe("https://polka.test/a?b=1");
    const person = randomUUID();
    expect(fieldValue(field("person"), person)).toBe(person);
    expect(fieldValue(select, red.id)).toBe(red.id);
    expect(fieldValue(multi, [red.id])).toEqual([red.id]);
  });
  it.each([
    ["text", 12],
    ["text", "   "],
    ["text", "две\nстроки"],
    ["text", "x".repeat(1001)],
    ["number", "12"],
    ["number", 1e16],
    ["date", "2026-02-30"],
    ["date", "1999-12-31"],
    ["date", "02.11.2026"],
    ["checkbox", "true"],
    ["url", "javascript:alert(1)"],
    ["url", "https://polka.test/с пробелом"],
    ["url", "ftp://polka.test"],
    ["person", "alice"],
  ] as const)("refuses %s = %j with 400", (type, value) => {
    expect(status(() => fieldValue(field(type), value))).toBe(400);
  });
  it("accepts only options of the field; a new choice of an archived option is a conflict", () => {
    expect(status(() => fieldValue(select, randomUUID()))).toBe(400);
    expect(status(() => fieldValue(select, old.id))).toBe(409);
    expect(status(() => fieldValue(multi, [red.id, old.id]))).toBe(409);
    expect(status(() => fieldValue(multi, [red.id, red.id]))).toBe(400);
    expect(status(() => fieldValue(select, [red.id]))).toBe(400);
  });
  it("keeps an archived option that was already chosen", () => {
    expect(fieldValue(select, old.id, old.id)).toBe(old.id);
    expect(fieldValue(multi, [old.id, red.id], [old.id])).toEqual([old.id, red.id]);
  });
  it("names only newly chosen people for the membership check", () => {
    const a = randomUUID(),
      b = randomUUID();
    expect(newPeople(field("person"), a, b)).toEqual([a]);
    expect(newPeople(field("person"), a, a)).toEqual([]);
    expect(newPeople(field("person"), null, a)).toEqual([]);
    expect(newPeople(field("text"), a)).toEqual([]);
  });
});
describe("field schema changes never drop values", () => {
  it("gives options of a new list field their own IDs and refuses options elsewhere", () => {
    const options = firstOptions("select", [{ label: "А", color: "blue" }], randomUUID);
    expect(options).toEqual([{ id: expect.any(String), label: "А", color: "blue", archived: false }]);
    expect(status(() => firstOptions("text", [{ label: "А", color: "blue" }], randomUUID))).toBe(400);
  });
  it("keeps every existing option: rename, recolour, reorder, archive; never remove", () => {
    const next = nextOptions(
      "select",
      [red, old],
      [
        { id: old.id, label: "Старое", color: "gray" },
        { id: red.id, label: "Горит", color: "orange", archived: true },
        { label: "Новое", color: "green" },
      ],
      () => "00000000-0000-4000-8000-000000000001",
    );
    expect(next.map((o) => [o.label, o.archived])).toEqual([
      ["Старое", true],
      ["Горит", true],
      ["Новое", false],
    ]);
    expect(next[1]?.id).toBe(red.id);
    expect(
      status(() => nextOptions("select", [red, old], [{ id: red.id, label: "А", color: "red" }], randomUUID)),
    ).toBe(409);
    expect(
      status(() =>
        nextOptions(
          "select",
          [red],
          [
            { id: red.id, label: "А", color: "red" },
            { id: randomUUID(), label: "Б", color: "red" },
          ],
          randomUUID,
        ),
      ),
    ).toBe(409);
    expect(status(() => nextOptions("number", [], [], randomUUID))).toBe(400);
  });
  it("limits active fields to 50 and all fields to 100", () => {
    expect(status(() => assertFieldLimits(50, 100))).toBe(200);
    expect(status(() => assertFieldLimits(51, 51))).toBe(409);
    expect(status(() => assertFieldLimits(10, 101))).toBe(409);
  });
});
describe("field commands", () => {
  it("validate names, options and the shape of a value change", () => {
    const commandId = randomUUID();
    expect(
      CreateFieldSchema.safeParse({
        commandId,
        payload: {
          name: "Этап",
          type: "select",
          options: [
            { label: "А", color: "blue" },
            { label: "а", color: "red" },
          ],
        },
      }).success,
    ).toBe(false);
    expect(
      CreateFieldSchema.safeParse({
        commandId,
        payload: { name: "Сумма", type: "number", options: [{ label: "А", color: "blue" }] },
      }).success,
    ).toBe(false);
    expect(CreateFieldSchema.safeParse({ commandId, payload: { name: "", type: "text" } }).success).toBe(
      false,
    );
    expect(UpdateFieldSchema.safeParse({ commandId, expectedVersion: 1, payload: {} }).success).toBe(false);
    expect(
      UpdateFieldSchema.safeParse({ commandId, expectedVersion: 1, payload: { type: "text" } }).success,
    ).toBe(false);
    expect(
      UpdateTaskSchema.safeParse({ commandId, expectedVersion: 1, payload: { fields: {} } }).success,
    ).toBe(false);
    expect(
      UpdateTaskSchema.safeParse({ commandId, expectedVersion: 1, payload: { fields: { "not-a-uuid": 1 } } })
        .success,
    ).toBe(false);
    expect(
      UpdateTaskSchema.safeParse({
        commandId,
        expectedVersion: 1,
        payload: { fields: { [randomUUID()]: null } },
      }).success,
    ).toBe(true);
  });
  it("needs edit_fields to change values", () => {
    expect(neededCapabilities({ fields: { [randomUUID()]: "x" } })).toEqual(["edit_fields"]);
  });
});

it.each(["2026-99-01", "2026-00-01", "2026-02-30", "2026-10-00"])(
  "invalid calendar date %s is a validation error, not RangeError",
  (value) => {
    expect(status(() => fieldValue(field("date"), value))).toBe(400);
  },
);
