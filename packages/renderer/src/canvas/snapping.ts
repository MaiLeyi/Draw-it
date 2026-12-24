import type { Point, PortSide } from "@drawit/core";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SpacingGuide {
  orientation: "h" | "v";
  from: number;
  to: number;
  at: number;
  gap: number;
}

export interface SnapGuides {
  x: number[];
  y: number[];
  spacing: SpacingGuide[];
}

export interface SnapResult {
  position: Point;
  guides: SnapGuides;
}

const GRID = 8;
const GRID_THRESHOLD = 6;
const ALIGN_THRESHOLD = 3;

interface AxisSnap {
  delta: number;
  guide?: number;
  distance: number;
}

function bestAlignment(
  start: number,
  size: number,
  others: Rect[],
  axis: "x" | "y"
): AxisSnap | null {
  const own = [start, start + size / 2, start + size];
  let best: AxisSnap | null = null;
  for (const rect of others) {
    const otherStart = axis === "x" ? rect.x : rect.y;
    const otherSize = axis === "x" ? rect.w : rect.h;
    const targets = [otherStart, otherStart + otherSize / 2, otherStart + otherSize];
    for (const target of targets) {
      for (const coordinate of own) {
        const delta = target - coordinate;
        const distance = Math.abs(delta);
        if (distance > ALIGN_THRESHOLD) continue;
        if (!best || distance < best.distance) {
          best = { delta, guide: target, distance };
        }
      }
    }
  }
  return best;
}

export function snapPosition(
  position: Point,
  size: { w: number; h: number },
  others: Rect[]
): SnapResult {
  const guides: SnapGuides = { x: [], y: [], spacing: [] };
  let x = position.x;
  let y = position.y;

  const alignX = bestAlignment(x, size.w, others, "x");
  if (alignX) {
    x += alignX.delta;
    if (alignX.guide !== undefined) guides.x.push(alignX.guide);
  } else {
    const gridX = Math.round(x / GRID) * GRID;
    if (Math.abs(gridX - x) <= GRID_THRESHOLD) x = gridX;
  }

  const alignY = bestAlignment(y, size.h, others, "y");
  if (alignY) {
    y += alignY.delta;
    if (alignY.guide !== undefined) guides.y.push(alignY.guide);
  } else {
    const gridY = Math.round(y / GRID) * GRID;
    if (Math.abs(gridY - y) <= GRID_THRESHOLD) y = gridY;
  }

  // 等距提示：左右（或上下）最近邻到自身的间距相等时吸附并画标尺
  const centerY = y + size.h / 2;
  const row = others.filter(
    (rect) => Math.abs(rect.y + rect.h / 2 - centerY) <= Math.min(rect.h, size.h) / 2 + 4
  );
  const left = row
    .filter((rect) => rect.x + rect.w <= x + 0.5)
    .sort((a, b) => b.x + b.w - (a.x + a.w))[0];
  const right = row
    .filter((rect) => rect.x >= x + size.w - 0.5)
    .sort((a, b) => a.x - b.x)[0];
  if (left && right) {
    const leftEdge = left.x + left.w;
    const span = right.x - leftEdge - size.w;
    const candidate = leftEdge + span / 2;
    if (span > 16 && Math.abs(candidate - x) <= 8) {
      x = candidate;
      const gap = Math.round(span / 2);
      guides.spacing.push({ orientation: "h", from: leftEdge, to: x, at: centerY, gap });
      guides.spacing.push({ orientation: "h", from: x + size.w, to: right.x, at: centerY, gap });
    }
  }

  const centerX = x + size.w / 2;
  const column = others.filter(
    (rect) => Math.abs(rect.x + rect.w / 2 - centerX) <= Math.min(rect.w, size.w) / 2 + 4
  );
  const above = column
    .filter((rect) => rect.y + rect.h <= y + 0.5)
    .sort((a, b) => b.y + b.h - (a.y + a.h))[0];
  const below = column
    .filter((rect) => rect.y >= y + size.h - 0.5)
    .sort((a, b) => a.y - b.y)[0];
  if (above && below) {
    const topEdge = above.y + above.h;
    const span = below.y - topEdge - size.h;
    const candidate = topEdge + span / 2;
    if (span > 16 && Math.abs(candidate - y) <= 8) {
      y = candidate;
      const gap = Math.round(span / 2);
      guides.spacing.push({ orientation: "v", from: topEdge, to: y, at: centerX, gap });
      guides.spacing.push({ orientation: "v", from: y + size.h, to: below.y, at: centerX, gap });
    }
  }

  return { position: { x: Math.round(x), y: Math.round(y) }, guides };
}

export type { PortSide };
