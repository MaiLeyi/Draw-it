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
