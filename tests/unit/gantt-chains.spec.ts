import { describe, it, expect } from "vitest";
import {
  adjacentTasks,
  connectionPath,
  dependencyChains,
} from "../../apps/web/src/features/planning/gantt/chains.js";
const edge = (a: string, b: string) => ({ from: { id: a }, to: { id: b } });
describe("Gantt dependency colours", () => {
  it("colours a branch and join together, independent of edge order", () => {
    const edges = [edge("d", "e"), edge("a", "c"), edge("b", "c"), edge("a", "f")];
    const chains = dependencyChains(edges);
    expect(chains).toEqual(dependencyChains([...edges].reverse()));
    for (const id of ["b", "c", "f"]) expect(chains.get(id)).toEqual(chains.get("a"));
    expect(chains.get("d")?.tone).not.toEqual(chains.get("a")?.tone);
    expect(chains.has("z")).toBe(false);
  });
  it("terminates on cycles and skips unavailable endpoints", () => {
    const chains = dependencyChains([
      edge("a", "b"),
      edge("b", "a"),
      { from: null, to: { id: "c" } },
      { from: { id: "d" }, to: null },
    ]);
    expect([...chains.keys()]).toEqual(["a", "b"]);
  });
  it("only highlights direct, visible neighbours of the selected task", () => {
    const edges = [edge("a", "b"), edge("b", "c"), edge("c", "d"), { from: { id: "b" }, to: null }];
    expect([...adjacentTasks(edges, "b")]).toEqual(["a", "c"]);
    expect(adjacentTasks(edges, undefined).size).toBe(0);
  });
  it("routes adjacent dates and conflicts around the bars, even at the edges of the scale", () => {
    const a = { left: 0, size: 28, index: 0 },
      b = { left: 28, size: 28, index: 1 };
    expect(connectionPath(a, b, 58, 56)).toBe("M28 29 h10 V58 H18 V87 H28");
    expect(connectionPath(b, a, 58, 56)).toBe("M48 73 V58 H8 V43");
    expect(connectionPath(a, { ...b, left: 84 }, 58, 112)).toBe("M28 29 H72 V87 H84");
  });
});
