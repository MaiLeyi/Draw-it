import { describe, expect, it } from "vitest";
import {
  autoRouteWaypoints,
  ensureWaypoint,
  insertWaypoint,
  pruneWaypoints,
  routeEdge
} from "./routing";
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

describe("重复拖动线段", () => {
  const source = { x: 0, y: 0, w: 100, h: 60 };
  const target = { x: 400, y: 120, w: 100, h: 60 };

  /** 模拟画布里的「冻结整条折线 + 平移一段 + 提交时清理」流程 */
  function dragSegment(
    waypoints: Point[],
    segment: number,
    delta: Point
  ): Point[] {
    const route = routeEdge({ source, target, fromSide: "right", toSide: "left", waypoints });
    const frozen = route.points.slice(1, -1).map((point) => ({ ...point }));
    const moved = frozen.map((point, index) =>
      index === segment - 1 || index === segment
        ? { x: point.x + delta.x, y: point.y + delta.y }
        : point
    );
    return pruneWaypoints(moved);
  }

  function verticalSegment(waypoints: Point[]): number {
    const route = routeEdge({ source, target, fromSide: "right", toSide: "left", waypoints });
    for (let index = 1; index < route.points.length - 2; index += 1) {
      const a = route.points[index];
      const b = route.points[index + 1];
      if (Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) > 1) return index;
    }
    return -1;
  }

  it("连续多次平移同一竖线段，折点不堆积且始终正交", () => {
    let waypoints: Point[] = [];
    const base = routeEdge({ source, target, fromSide: "right", toSide: "left", waypoints });
    for (let round = 0; round < 6; round += 1) {
      const segment = verticalSegment(waypoints);
      expect(segment).toBeGreaterThan(0);
      waypoints = dragSegment(waypoints, segment, { x: -12, y: 0 });
      const route = routeEdge({ source, target, fromSide: "right", toSide: "left", waypoints });
      for (let index = 1; index < route.points.length; index += 1) {
        const a = route.points[index - 1];
        const b = route.points[index];
        const orthogonal =
          Math.abs(a.x - b.x) < 0.01 || Math.abs(a.y - b.y) < 0.01;
        expect(orthogonal).toBe(true);
      }
    }
    expect(waypoints.length).toBeLessThanOrEqual(base.points.length + 2);
  });

  it("反复平移不同线段也不会越拖越乱", () => {
    let waypoints: Point[] = [];
    for (let round = 0; round < 5; round += 1) {
      const segment = verticalSegment(waypoints);
      waypoints = dragSegment(waypoints, segment, { x: round % 2 === 0 ? -10 : 10, y: 0 });
    }
    const route = routeEdge({ source, target, fromSide: "right", toSide: "left", waypoints });
    let overSegments = 0;
    for (let index = 1; index < route.points.length; index += 1) {
      if (Math.abs(route.points[index].x - route.points[index - 1].x) < 0.01) {
        overSegments += 1;
      }
    }
    expect(overSegments).toBeLessThanOrEqual(3);
  });
});

describe("ensureWaypoint", () => {
  const route = routeEdge({
    source: { x: 0, y: 0, w: 100, h: 60 },
    target: { x: 400, y: 0, w: 100, h: 60 },
    fromSide: "right",
    toSide: "left",
    waypoints: [
      { x: 200, y: 30 },
      { x: 200, y: 170 }
    ]
  });

  it("已存在重合折点时复用下标，不重复插入", () => {
    const first = ensureWaypoint(route, [], { x: 200, y: 30 });
    const second = ensureWaypoint(route, first.waypoints, { x: 200, y: 170 });
    const againA = ensureWaypoint(route, second.waypoints, { x: 200, y: 30 });
    const againB = ensureWaypoint(route, againA.waypoints, { x: 200, y: 170 });
    expect(againB.waypoints).toHaveLength(2);
    expect(againB.index).toBe(1);
  });
});

describe("pruneWaypoints", () => {
  it("去掉共线的中间折点", () => {
    const result = pruneWaypoints([
      { x: 100, y: 30 },
      { x: 150, y: 30 },
      { x: 200, y: 30 }
    ]);
    expect(result).toHaveLength(2);
  });

  it("去掉重合的折点", () => {
    const result = pruneWaypoints([
      { x: 100, y: 30 },
      { x: 100, y: 30 },
      { x: 200, y: 80 }
    ]);
    expect(result).toHaveLength(2);
  });
});

describe("线段平移", () => {
  it("平移竖线段后仍是一条竖线，且不额外增加折点", () => {
    const waypoints = [
      { x: 200, y: 30 },
      { x: 200, y: 170 }
    ];
    const base = routeEdge({
      source: { x: 0, y: 0, w: 100, h: 60 },
      target: { x: 400, y: 0, w: 100, h: 60 },
      fromSide: "right",
      toSide: "left",
      waypoints
    });
    const shifted = routeEdge({
      source: { x: 0, y: 0, w: 100, h: 60 },
      target: { x: 400, y: 0, w: 100, h: 60 },
      fromSide: "right",
      toSide: "left",
      waypoints: waypoints.map((point) => ({ ...point, x: 140 }))
    });
    const vertical = shifted.points.filter((point) => Math.abs(point.x - 140) < 0.01);
    expect(vertical.length).toBeGreaterThanOrEqual(2);
    expect(shifted.points.length).toBeLessThanOrEqual(base.points.length + 2);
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
