import type { Point, PortSide } from "@drawit/core";
import { anchorOf, isHorizontalSide, OUTWARD, type Rect } from "./geometry";

const STUB = 14;
const CORNER_RADIUS = 8;

export interface RouteInput {
  source: Rect;
  target: Rect;
  fromSide: PortSide;
  toSide: PortSide;
  waypoints: Point[];
}

export interface RoutedEdge {
  /** 正交折线的完整节点序列，含首尾锚点 */
  points: Point[];
  path: string;
  labelPoint: Point;
  /** 可供拖拽的内部折点 */
  interior: Point[];
}

function add(a: Point, b: Point): Point {
  return { x: a.x + b.x, y: a.y + b.y };
}

export function dedupePoints(points: Point[]): Point[] {
  const result: Point[] = [];
  for (const point of points) {
    const last = result[result.length - 1];
    if (!last || Math.abs(last.x - point.x) > 0.01 || Math.abs(last.y - point.y) > 0.01) {
      result.push({ x: point.x, y: point.y });
    }
  }
  return result;
}

/** 在两点之间插入直角折点，尽量延续上一段的方向 */
function orthogonalize(points: Point[]): Point[] {
  const result: Point[] = [];
  for (let index = 0; index < points.length; index += 1) {
    const point = points[index];
    if (index === 0) {
      result.push(point);
      continue;
    }
    const previous = result[result.length - 1];
    if (Math.abs(previous.x - point.x) < 0.01 || Math.abs(previous.y - point.y) < 0.01) {
      result.push(point);
      continue;
    }
    const previousPrevious = result[result.length - 2];
    const incomingHorizontal = previousPrevious
      ? Math.abs(previousPrevious.y - previous.y) < 0.01
      : true;
    const corner = incomingHorizontal
      ? { x: point.x, y: previous.y }
      : { x: previous.x, y: point.y };
    result.push(corner, point);
  }
  return dedupePoints(result);
}

function distance(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function pointToward(from: Point, to: Point, length: number): Point {
  const total = distance(from, to);
  if (total === 0) return { ...from };
  const ratio = Math.min(1, length / total);
  return { x: from.x + (to.x - from.x) * ratio, y: from.y + (to.y - from.y) * ratio };
}

/** 把折线转成带圆角的 SVG path */
export function roundedPath(points: Point[], radius = CORNER_RADIUS): string {
  const list = dedupePoints(points);
  if (list.length === 0) return "";
  if (list.length === 1) return `M ${list[0].x} ${list[0].y}`;

  let path = `M ${list[0].x} ${list[0].y}`;
  for (let index = 1; index < list.length - 1; index += 1) {
    const previous = list[index - 1];
    const current = list[index];
    const next = list[index + 1];
    const inLength = distance(previous, current);
    const outLength = distance(current, next);
    const r = Math.min(radius, inLength / 2, outLength / 2);
    const before = pointToward(current, previous, r);
    const after = pointToward(current, next, r);
    path += ` L ${before.x.toFixed(2)} ${before.y.toFixed(2)}`;
    path += ` Q ${current.x} ${current.y} ${after.x.toFixed(2)} ${after.y.toFixed(2)}`;
  }
  const last = list[list.length - 1];
  path += ` L ${last.x} ${last.y}`;
  return path;
}

export interface PolylineProjection {
  /** 折线上离目标点最近的位置 */
  point: Point;
  /** 该位置距离折线起点的累计长度 */
  along: number;
  /** 所在线段下标 */
  segment: number;
}

/** 把任意点投影到折线上，返回最近位置与沿线距离 */
export function projectOnPolyline(points: Point[], target: Point): PolylineProjection {
  const list = dedupePoints(points);
  if (list.length === 0) return { point: { ...target }, along: 0, segment: 0 };
  if (list.length === 1) return { point: { ...list[0] }, along: 0, segment: 0 };
  let best: PolylineProjection = { point: { ...list[0] }, along: 0, segment: 0 };
  let bestDistance = Number.POSITIVE_INFINITY;
  let along = 0;
  for (let index = 1; index < list.length; index += 1) {
    const start = list[index - 1];
    const end = list[index];
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const lengthSq = dx * dx + dy * dy;
    const ratio =
      lengthSq === 0
        ? 0
        : Math.max(0, Math.min(1, ((target.x - start.x) * dx + (target.y - start.y) * dy) / lengthSq));
    const point = { x: start.x + dx * ratio, y: start.y + dy * ratio };
    const segmentLength = Math.sqrt(lengthSq);
    const offset = Math.hypot(point.x - target.x, point.y - target.y);
    if (offset < bestDistance) {
      bestDistance = offset;
      best = { point, along: along + segmentLength * ratio, segment: index - 1 };
    }
    along += segmentLength;
  }
  return best;
}

export function polylineMidpoint(points: Point[]): Point {
  const list = dedupePoints(points);
  if (list.length === 0) return { x: 0, y: 0 };
  if (list.length === 1) return list[0];
  let total = 0;
  for (let i = 1; i < list.length; i += 1) total += distance(list[i - 1], list[i]);
  let target = total / 2;
  for (let i = 1; i < list.length; i += 1) {
    const segment = distance(list[i - 1], list[i]);
    if (target <= segment) {
      const ratio = segment === 0 ? 0 : target / segment;
      return {
        x: list[i - 1].x + (list[i].x - list[i - 1].x) * ratio,
        y: list[i - 1].y + (list[i].y - list[i - 1].y) * ratio
      };
    }
    target -= segment;
  }
  return list[list.length - 1];
}

export function polylineLength(points: Point[]): number {
  const list = dedupePoints(points);
  let total = 0;
  for (let i = 1; i < list.length; i += 1) total += distance(list[i - 1], list[i]);
  return total;
}

/** 沿折线从起点前进指定距离的点，用于起点/终点侧标签 */
export function pointAlong(points: Point[], length: number): Point {
  const list = dedupePoints(points);
  if (list.length === 0) return { x: 0, y: 0 };
  if (list.length === 1) return list[0];
  let remaining = Math.max(0, length);
  for (let i = 1; i < list.length; i += 1) {
    const segment = distance(list[i - 1], list[i]);
    if (remaining <= segment) {
      const ratio = segment === 0 ? 0 : remaining / segment;
      return {
        x: list[i - 1].x + (list[i].x - list[i - 1].x) * ratio,
        y: list[i - 1].y + (list[i].y - list[i - 1].y) * ratio
      };
    }
    remaining -= segment;
  }
  return list[list.length - 1];
}

export interface WaypointInsertion {
  /** 插入后的折点序列 */
  waypoints: Point[];
  /** 新折点在序列中的下标 */
  index: number;
}

/** 在折线上任意位置插入折点，按沿线距离保持已有折点顺序 */
export function insertWaypoint(
  route: RoutedEdge,
  waypoints: Point[],
  at: Point
): WaypointInsertion {
  const projection = projectOnPolyline(route.points, at);
  const existing = waypoints.map((point) => ({
    point,
    along: projectOnPolyline(route.points, point).along
  }));
  let index = existing.findIndex((item) => item.along > projection.along);
  if (index < 0) index = waypoints.length;
  const inserted = { x: projection.point.x, y: projection.point.y };
  return {
    waypoints: [
      ...waypoints.slice(0, index),
      inserted,
      ...waypoints.slice(index)
    ],
    index
  };
}

/** 找到与目标点重合（误差范围内）的折点下标，找不到返回 -1 */
export function findWaypointIndex(
  waypoints: Point[],
  at: Point,
  tolerance = 0.6
): number {
  for (let index = 0; index < waypoints.length; index += 1) {
    const point = waypoints[index];
    if (
      Math.abs(point.x - at.x) <= tolerance &&
      Math.abs(point.y - at.y) <= tolerance
    ) {
      return index;
    }
  }
  return -1;
}

/** 若已存在重合折点则复用其下标，否则按沿线顺序插入新折点 */
export function ensureWaypoint(
  route: RoutedEdge,
  waypoints: Point[],
  at: Point
): WaypointInsertion {
  const existing = findWaypointIndex(waypoints, at);
  if (existing >= 0) {
    return { waypoints: waypoints.map((point) => ({ ...point })), index: existing };
  }
  return insertWaypoint(route, waypoints, at);
}

/** 去掉重合与共线的冗余折点，避免反复拖动后堆积出一堆无意义折点 */
export function pruneWaypoints(waypoints: Point[]): Point[] {
  const deduped: Point[] = [];
  for (const point of waypoints) {
    const last = deduped[deduped.length - 1];
    if (!last || Math.abs(last.x - point.x) > 0.01 || Math.abs(last.y - point.y) > 0.01) {
      deduped.push({ x: point.x, y: point.y });
    }
  }
  if (deduped.length < 3) return deduped;
  const result: Point[] = [deduped[0]];
  for (let index = 1; index < deduped.length - 1; index += 1) {
    const previous = result[result.length - 1];
    const current = deduped[index];
    const next = deduped[index + 1];
    const collinear =
      (Math.abs(previous.x - current.x) < 0.01 &&
        Math.abs(current.x - next.x) < 0.01) ||
      (Math.abs(previous.y - current.y) < 0.01 &&
        Math.abs(current.y - next.y) < 0.01);
    if (!collinear) result.push(current);
  }
  result.push(deduped[deduped.length - 1]);
  return result;
}

export function routeEdge(input: RouteInput): RoutedEdge {
  const { source, target, fromSide, toSide, waypoints } = input;
  const start = anchorOf(source, fromSide);
  const end = anchorOf(target, toSide);
  const startStub = add(start, {
    x: OUTWARD[fromSide].x * STUB,
    y: OUTWARD[fromSide].y * STUB
  });
  const endStub = add(end, {
    x: OUTWARD[toSide].x * STUB,
    y: OUTWARD[toSide].y * STUB
  });

  let middle: Point[] = [];
  if (waypoints.length > 0) {
    middle = waypoints.map((point) => ({ x: point.x, y: point.y }));
  } else if (isHorizontalSide(fromSide) && isHorizontalSide(toSide)) {
    const midX = (startStub.x + endStub.x) / 2;
    middle = [
      { x: midX, y: startStub.y },
      { x: midX, y: endStub.y }
    ];
  } else if (!isHorizontalSide(fromSide) && !isHorizontalSide(toSide)) {
    const midY = (startStub.y + endStub.y) / 2;
    middle = [
      { x: startStub.x, y: midY },
      { x: endStub.x, y: midY }
    ];
  } else if (isHorizontalSide(fromSide)) {
    middle = [{ x: endStub.x, y: startStub.y }];
  } else {
    middle = [{ x: startStub.x, y: endStub.y }];
  }

  const raw = [start, startStub, ...middle, endStub, end];
  const points = orthogonalize(raw);
  const interior = points.slice(2, -2);
  return {
    points,
    path: roundedPath(points),
    labelPoint: polylineMidpoint(points),
    interior
  };
}

/* ------------------------------ 自动避障布线 ------------------------------ */

/** 绕开节点时与节点保持的间距 */
const AUTO_MARGIN = 12;
/** 每多一个拐点追加的代价，用更少的拐点换来更直的路由 */
const BEND_PENALTY = 26;
/** 只考虑起止点附近这个范围内的障碍，控制网格规模 */
const AUTO_SEARCH_PADDING = 260;

export interface ObstacleRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface AutoRouteInput {
  source: ObstacleRect;
  target: ObstacleRect;
  fromSide: PortSide;
  toSide: PortSide;
  /** 需要绕开的节点矩形（不含起止节点） */
  obstacles: ObstacleRect[];
}

function inflateRect(rect: ObstacleRect, margin: number): ObstacleRect {
  return {
    x: rect.x - margin,
    y: rect.y - margin,
    w: rect.w + margin * 2,
    h: rect.h + margin * 2
  };
}

function uniqueSorted(values: number[]): number[] {
  return Array.from(new Set(values)).sort((a, b) => a - b);
}

/** 轴对齐线段是否穿过矩形内部（贴边不算） */
function segmentHitsRect(a: Point, b: Point, rect: ObstacleRect): boolean {
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);
  return (
    maxX > rect.x + 0.5 &&
    minX < rect.x + rect.w - 0.5 &&
    maxY > rect.y + 0.5 &&
    minY < rect.y + rect.h - 0.5
  );
}

function pointInRect(point: Point, rect: ObstacleRect): boolean {
  return (
    point.x > rect.x && point.x < rect.x + rect.w && point.y > rect.y && point.y < rect.y + rect.h
  );
}

function simplifyPath(points: Point[]): Point[] {
  const result: Point[] = [];
  for (const point of points) {
    if (result.length >= 2) {
      const previous = result[result.length - 1];
      const beforePrevious = result[result.length - 2];
      const collinear =
        (Math.abs(beforePrevious.x - previous.x) < 0.01 &&
          Math.abs(previous.x - point.x) < 0.01) ||
        (Math.abs(beforePrevious.y - previous.y) < 0.01 &&
          Math.abs(previous.y - point.y) < 0.01);
      if (collinear) {
        result[result.length - 1] = point;
        continue;
      }
    }
    result.push(point);
  }
  return result;
}

/**
 * 计算一条绕开其它节点的正交路径，返回可写入 edge.waypoints 的中间点序列。
 * 无路可走时返回空数组，调用方沿用原有自动路由。
 */
export function autoRouteWaypoints(input: AutoRouteInput): Point[] {
  const start = add(anchorOf(input.source, input.fromSide), {
    x: OUTWARD[input.fromSide].x * STUB,
    y: OUTWARD[input.fromSide].y * STUB
  });
  const end = add(anchorOf(input.target, input.toSide), {
    x: OUTWARD[input.toSide].x * STUB,
    y: OUTWARD[input.toSide].y * STUB
  });
  if (Math.abs(start.x - end.x) < 0.5 && Math.abs(start.y - end.y) < 0.5) return [];

  const searchMinX = Math.min(start.x, end.x) - AUTO_SEARCH_PADDING;
  const searchMaxX = Math.max(start.x, end.x) + AUTO_SEARCH_PADDING;
  const searchMinY = Math.min(start.y, end.y) - AUTO_SEARCH_PADDING;
  const searchMaxY = Math.max(start.y, end.y) + AUTO_SEARCH_PADDING;
  const blocked = input.obstacles
    .filter(
      (rect) =>
        // 起止点落在矩形内（自身节点）时不能当作障碍，否则一出发就被堵死
        !pointInRect(start, inflateRect(rect, 1)) &&
        !pointInRect(end, inflateRect(rect, 1))
    )
    .filter(
      (rect) =>
        rect.x < searchMaxX &&
        rect.x + rect.w > searchMinX &&
        rect.y < searchMaxY &&
        rect.y + rect.h > searchMinY
    )
    .map((rect) => inflateRect(rect, AUTO_MARGIN));

  const xs = uniqueSorted([
    searchMinX,
    searchMaxX,
    start.x,
    end.x,
    input.source.x - AUTO_MARGIN,
    input.source.x + input.source.w + AUTO_MARGIN,
    input.target.x - AUTO_MARGIN,
    input.target.x + input.target.w + AUTO_MARGIN,
    ...blocked.flatMap((rect) => [rect.x, rect.x + rect.w])
  ]);
  const ys = uniqueSorted([
    searchMinY,
    searchMaxY,
    start.y,
    end.y,
    input.source.y - AUTO_MARGIN,
    input.source.y + input.source.h + AUTO_MARGIN,
    input.target.y - AUTO_MARGIN,
    input.target.y + input.target.h + AUTO_MARGIN,
    ...blocked.flatMap((rect) => [rect.y, rect.y + rect.h])
  ]);

  const rows = ys.length;
  const indexOfValue = (list: number[], value: number): number => {
    let best = 0;
    let bestOffset = Number.POSITIVE_INFINITY;
    for (let index = 0; index < list.length; index += 1) {
      const offset = Math.abs(list[index] - value);
      if (offset < bestOffset) {
        bestOffset = offset;
        best = index;
      }
    }
    return best;
  };
  const startI = indexOfValue(xs, start.x);
  const startJ = indexOfValue(ys, start.y);
  const endI = indexOfValue(xs, end.x);
  const endJ = indexOfValue(ys, end.y);
  const startKey = startI * rows + startJ;
  const goalKey = endI * rows + endJ;

  const gScore = new Map<number, number>([[startKey, 0]]);
  const cameFrom = new Map<number, number>();
  const directionOf = new Map<number, number>();
  const open: Array<{ key: number; i: number; j: number; f: number }> = [
    {
      key: startKey,
      i: startI,
      j: startJ,
      f: Math.abs(xs[startI] - end.x) + Math.abs(ys[startJ] - end.y)
    }
  ];
  const closed = new Set<number>();
  const steps: Array<[number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1]
  ];

  while (open.length > 0) {
    let bestIndex = 0;
    for (let index = 1; index < open.length; index += 1) {
      if (open[index].f < open[bestIndex].f) bestIndex = index;
    }
    const current = open.splice(bestIndex, 1)[0];
    if (current.key === goalKey) break;
    if (closed.has(current.key)) continue;
    closed.add(current.key);
    const currentG = gScore.get(current.key) ?? Number.POSITIVE_INFINITY;

    for (let directionIndex = 0; directionIndex < steps.length; directionIndex += 1) {
      const [di, dj] = steps[directionIndex];
      const ni = current.i + di;
      const nj = current.j + dj;
      if (ni < 0 || nj < 0 || ni >= xs.length || nj >= rows) continue;
      const from = { x: xs[current.i], y: ys[current.j] };
      const to = { x: xs[ni], y: ys[nj] };
      if (blocked.some((rect) => segmentHitsRect(from, to, rect))) continue;
      const nextKey = ni * rows + nj;
      if (closed.has(nextKey)) continue;
      const previousDirection = directionOf.get(current.key);
      const bend = previousDirection === undefined || previousDirection === directionIndex
        ? 0
        : BEND_PENALTY;
      const tentative = currentG + Math.abs(to.x - from.x) + Math.abs(to.y - from.y) + bend;
      if (tentative >= (gScore.get(nextKey) ?? Number.POSITIVE_INFINITY)) continue;
      gScore.set(nextKey, tentative);
      cameFrom.set(nextKey, current.key);
      directionOf.set(nextKey, directionIndex);
      open.push({
        key: nextKey,
        i: ni,
        j: nj,
        f: tentative + Math.abs(to.x - end.x) + Math.abs(to.y - end.y)
      });
    }
  }

  if (!cameFrom.has(goalKey) && goalKey !== startKey) return [];
  const path: Point[] = [];
  let cursor: number | undefined = goalKey;
  while (cursor !== undefined) {
    const i = Math.floor(cursor / rows);
    const j = cursor % rows;
    path.push({ x: xs[i], y: ys[j] });
    cursor = cameFrom.get(cursor);
  }
  path.reverse();
  return simplifyPath(path);
}
