import { describe, expect, it } from "vitest";
import { snapPosition } from "./snapping";

const rects = [
  { x: 0, y: 0, w: 100, h: 50 },
  { x: 400, y: 0, w: 100, h: 50 }
];

describe("snapPosition", () => {
  it("接近等距时吸附并给出两条标尺", () => {
    const result = snapPosition({ x: 206, y: 0 }, { w: 100, h: 50 }, rects);
    expect(result.position.x).toBe(200);
    expect(result.guides.spacing).toHaveLength(2);
    expect(result.guides.spacing.every((guide) => guide.gap === 100)).toBe(true);
  });

  it("偏差超过阈值时不改动位置", () => {
    const result = snapPosition({ x: 240, y: 0 }, { w: 100, h: 50 }, rects);
    expect(result.position.x).toBe(240);
    expect(result.guides.spacing).toHaveLength(0);
  });

  it("与另一节点中心线对齐时给出辅助线", () => {
    const result = snapPosition({ x: 210, y: 2 }, { w: 100, h: 50 }, rects);
    expect(result.position.y).toBe(0);
    expect(result.guides.y).toHaveLength(1);
  });
});
