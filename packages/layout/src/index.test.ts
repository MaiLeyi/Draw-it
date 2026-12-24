import { describe, expect, it } from "vitest";
import { layeredFallback } from "./fallback";

const baseRequest = {
  nodes: [
    { id: "a", w: 140, h: 52 },
    { id: "b", w: 140, h: 52 },
    { id: "c", w: 140, h: 52 }
  ],
  edges: [
    { from: "a", to: "b" },
    { from: "b", to: "c" }
  ],
  pinned: [] as string[],
  positions: {
    a: { x: 0, y: 0 },
    b: { x: 0, y: 0 },
    c: { x: 0, y: 0 }
  }
};

describe("布局兜底实现", () => {
  it("链式连线形成逐层递增的 x", () => {
    const result = layeredFallback(baseRequest);
    expect(result.positions.a.x).toBeLessThan(result.positions.b.x);
    expect(result.positions.b.x).toBeLessThan(result.positions.c.x);
    expect(result.fallback).toBe(true);
  });

  it("pinned 节点保留原坐标", () => {
    const result = layeredFallback({
      ...baseRequest,
      pinned: ["b"],
      positions: { ...baseRequest.positions, b: { x: 999, y: 888 } }
    });
    expect(result.positions.b).toEqual({ x: 999, y: 888 });
  });

  it("遇到环不会死循环", () => {
    const result = layeredFallback({
      ...baseRequest,
      edges: [
        { from: "a", to: "b" },
        { from: "b", to: "a" }
      ]
    });
    expect(Object.keys(result.positions)).toHaveLength(3);
  });
});
