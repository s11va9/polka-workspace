import { test, expect } from "vitest";
import { compileQuery } from "../../apps/api/src/modules/tasks/domain/query.js";
import { formatNumberTotal } from "../../apps/web/src/features/tasks/systemstickers/numbers.js";
import { QuerySpecSchema } from "@polka/contracts";
test("decimal display preserves totals beyond safe integer, negative fractions and trailing zeros", () => {
  expect(formatNumberTotal("10000000000000004.30").replace(/\s/gu, "")).toBe("10000000000000004,3");
  expect(formatNumberTotal("-0.25")).toBe("−0,25");
  expect(formatNumberTotal("12.000")).toBe("12");
});
test("current-sprint compiler only uses pre-authorized resolved IDs and SQL parameters; unresolved macro cannot run", () => {
  const f = "11111111-1111-4111-8111-111111111111",
    o = "22222222-2222-4222-8222-222222222222";
  const spec = QuerySpecSchema.parse({
    all: [{ kind: "sprint", fieldId: f, timeZone: "UTC" }],
    any: [],
    sort: { field: "rank", direction: "asc" },
  });
  expect(() => compileQuery(spec, [])).toThrow();
  const values: unknown[] = [];
  const sql = compileQuery(spec, values, new Map([[f + ":UTC", [o]]]));
  expect(sql).not.toContain(o);
  expect(values).toEqual([f, [o]]);
});
