import { expect, test } from "vitest";
import { updateSelection } from "../../apps/web/src/features/views/table/selection.js";

function selected(count: number) {
  return new Map<string, { id: string; version: number }>(
    Array.from({ length: count }, (_, index) => {
      const id = String(index);
      return [id, { id, version: 1 }] as const;
    }),
  );
}

test("a partially selected page fills the last slot without losing earlier selections", () => {
  const current = selected(99);
  const page = [
    { id: "96", version: 2 },
    { id: "99", version: 1 },
    { id: "97", version: 2 },
    { id: "100", version: 1 },
  ];
  const next = updateSelection(current, page, true);
  expect(current.size).toBe(99);
  expect(next).toEqual(selected(100));
});

test("checking another page at the limit retains the selected versions", () => {
  const current = selected(100);
  const page = [
    { id: "99", version: 2 },
    { id: "100", version: 1 },
  ];
  expect(updateSelection(current, page, true)).toEqual(current);
});

test("unchecking a page at the limit removes only its selected rows", () => {
  const current = selected(100);
  const page = [
    { id: "98", version: 1 },
    { id: "99", version: 1 },
    { id: "100", version: 1 },
  ];
  expect(updateSelection(current, page, false)).toEqual(selected(98));
  expect(current.size).toBe(100);
});
