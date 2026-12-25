import { describe, expect, it } from "vitest";
import { autoRouteWaypoints, insertWaypoint, routeEdge } from "./routing";
import type { Point } from "@drawit/core";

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

const source = { x: 0, y: 0, w: 100, h: 60 };
const target = { x: 400, y: 0, w: 100, h: 60 };

function crosses(points: Point[], rect: { x: number; y: number; w: number; h: number }): boolean {
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1];
    const b = points[index];
    const minX = Math.min(a.x, b.x);
    const maxX = Math.max(a.x, b.x);
    const minY = Math.min(a.y, b.y);
    const maxY = Math.max(a.y, b.y);
    if (
      maxX > rect.x + 0.5 &&
      minX < rect.x + rect.w - 0.5 &&
      maxY > rect.y + 0.5 &&
      minY < rect.y + rect.h - 0.5
    ) {
      return true;
    }
  }
  return false;
}

describe("autoRouteWaypoints", () => {
  it("没有障碍时给出直连路由", () => {
    const waypoints = autoRouteWaypoints({
      source,
      target,
      fromSide: "right",
      toSide: "left",
      obstacles: []
    });
    const route = routeEdge({ source, target, fromSide: "right", toSide: "left", waypoints });
    expect(waypoints.length).toBeLessThanOrEqual(3);
    expect(route.points.every((point) => Math.abs(point.y - 30) < 0.01)).toBe(true);
  });

  it("绕开挡在中间的节点", () => {
    const obstacle = { x: 200, y: -40, w: 80, h: 140 };
    const waypoints = autoRouteWaypoints({
      source,
      target,
      fromSide: "right",
      toSide: "left",
      obstacles: [obstacle]
    });
    expect(waypoints.length).toBeGreaterThan(0);
    const route = routeEdge({ source, target, fromSide: "right", toSide: "left", waypoints });
    expect(crosses(route.points, obstacle)).toBe(false);
  });
});
