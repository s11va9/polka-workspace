import { describe, expect, it } from "vitest";
import { BatchConflict, documentBatch } from "../../apps/collab/src/batch.js";

type Input = { document: object; value: number };

describe("collaboration batches", () => {
  it("shares only simultaneous checks on the same live document", async () => {
    let queries = 0;
    const submit = documentBatch<Input, number>(async () => ++queries);
    const item = { document: {}, value: 1 };
    const results = await Promise.all([submit(item), submit(item), submit({ ...item, document: {} })]);
    expect(results).toEqual([1, 1, 2]);
    expect(await submit(item)).toBe(3);
  });

  it("bounds both the number and total byte size of simultaneous updates", async () => {
    const submit = documentBatch<Input, number>(
      async (items) => items.length,
      (item) => item.value,
    );
    const document = {};
    const sizes = [...Array<number>(65).fill(1), 262144, 262143, 1];
    const results = await Promise.all(sizes.map((value) => submit({ document, value })));
    expect(results).toEqual([...Array<number>(64).fill(64), 1, 1, 2, 2]);
  });

  it("rechecks every sender when isolating a rejected change after rollback", async () => {
    const checks: number[][] = [];
    const submit = documentBatch<Input, string>(async (items) => {
      const values = items.map((item) => item.value);
      checks.push(values);
      if (values.includes(2)) throw new BatchConflict(new Error("revoked"));
      return "committed";
    });
    const document = {};
    const outcomes = await Promise.allSettled([1, 2, 3].map((value) => submit({ document, value })));
    expect(outcomes.map((item) => item.status)).toEqual(["fulfilled", "rejected", "fulfilled"]);
    expect(checks).toEqual([[1, 2, 3], [1], [2, 3], [2], [3]]);
  });

  it("does not retry or acknowledge an ambiguous commit", async () => {
    let attempts = 0;
    const submit = documentBatch<Input, void>(async () => {
      attempts++;
      throw new Error("storage unavailable");
    });
    const item = { document: {}, value: 1 };
    const outcomes = await Promise.allSettled([submit(item), submit(item)]);
    expect(attempts).toBe(1);
    expect(outcomes.map((entry) => entry.status)).toEqual(["rejected", "rejected"]);
  });
});
