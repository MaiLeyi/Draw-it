import { describe, expect, it } from "vitest";
import { insertWaypoint, routeEdge } from "./routing";

const horizontal = routeEdge({
  source: { x: 0, y: 0, w: 100, h: 60 },
  target: { x: 400, y: 0, w: 100, h: 60 },
  fromSide: "right",
  toSide: "left",
  waypoints: []
});

describe("insertWaypoint", () => {
  it("无折点时在该位置插入第一个折点", () => {
    const result = insertWaypoint(horizontal, [], { x: 250, y: 80 });
    expect(result.waypoints).toHaveLength(1);
    expect(result.index).toBe(0);
    expect(result.waypoints[0].y).toBe(30);
  });

  it("已有折点时按沿线距离插入到中间", () => {
    const existing = [
      { x: 200, y: 30 },
      { x: 320, y: 30 }
    ];
    const result = insertWaypoint(horizontal, existing, { x: 260, y: 80 });
    expect(result.index).toBe(1);
    expect(result.waypoints.map((point) => point.x)).toEqual([200, 260, 320]);
  });

  it("超过最后一个折点时追加到末尾", () => {
    const existing = [{ x: 200, y: 30 }];
    const result = insertWaypoint(horizontal, existing, { x: 380, y: 80 });
    expect(result.index).toBe(1);
    expect(result.waypoints).toHaveLength(2);
    expect(result.waypoints[1].x).toBeGreaterThan(200);
  });
});
