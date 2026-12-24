import type { Point, PortSide } from "@drawit/core";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function rectCenter(rect: Rect): Point {
  return { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
}

export const OUTWARD: Record<PortSide, Point> = {
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 }
};

export function anchorOf(rect: Rect, side: PortSide): Point {
  switch (side) {
    case "top":
      return { x: rect.x + rect.w / 2, y: rect.y };
    case "right":
      return { x: rect.x + rect.w, y: rect.y + rect.h / 2 };
    case "bottom":
      return { x: rect.x + rect.w / 2, y: rect.y + rect.h };
    default:
      return { x: rect.x, y: rect.y + rect.h / 2 };
  }
}

/** 找离给定点最近的一侧，用于连线落点判定 */
export function nearestSide(rect: Rect, point: Point): PortSide {
  const distances: Array<[PortSide, number]> = [
    ["left", Math.abs(point.x - rect.x)],
    ["right", Math.abs(point.x - (rect.x + rect.w))],
    ["top", Math.abs(point.y - rect.y)],
    ["bottom", Math.abs(point.y - (rect.y + rect.h))]
  ];
  distances.sort((a, b) => a[1] - b[1]);
  return distances[0][0];
}

export function isHorizontalSide(side: PortSide): boolean {
  return side === "left" || side === "right";
}

export function rectOfNode(
  position: Point,
  size: { w: number; h: number }
): Rect {
  return { x: position.x, y: position.y, w: size.w, h: size.h };
}
