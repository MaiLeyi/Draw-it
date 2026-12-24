import type { LayoutRequest, LayoutResult } from "./types";

/**
 * elk 不可用时的确定性兜底：按入度分层、层内顺序排列。
 * 只保证「有层级、不重叠」，不追求路由质量。
 */
export function layeredFallback(request: LayoutRequest): LayoutResult {
  const started = performance.now();
  const ids = request.nodes.map((node) => node.id);
  const index = new Set(ids);
  const level = new Map<string, number>(ids.map((id) => [id, 0]));
  const outgoing = new Map<string, string[]>();
  for (const edge of request.edges) {
    if (!index.has(edge.from) || !index.has(edge.to) || edge.from === edge.to) continue;
    const list = outgoing.get(edge.from) ?? [];
    list.push(edge.to);
    outgoing.set(edge.from, list);
  }

  // 最多迭代 N 次，天然截断环
  for (let round = 0; round < Math.min(ids.length, 50); round += 1) {
    let changed = false;
    for (const [from, targets] of outgoing) {
      const base = level.get(from) ?? 0;
      for (const to of targets) {
        const next = Math.max(level.get(to) ?? 0, base + 1);
        if (next !== level.get(to)) {
          level.set(to, next);
          changed = true;
        }
      }
    }
    if (!changed) break;
  }

  const rows = new Map<number, string[]>();
  for (const id of ids) {
    const key = level.get(id) ?? 0;
    const list = rows.get(key) ?? [];
    list.push(id);
    rows.set(key, list);
  }

  const positions: Record<string, { x: number; y: number }> = {};
  const sizes = new Map(request.nodes.map((node) => [node.id, node]));
  for (const [row, members] of rows) {
    let y = 0;
    for (const id of members) {
      if (request.pinned.includes(id) && request.positions[id]) {
        positions[id] = request.positions[id];
        continue;
      }
      const size = sizes.get(id) ?? { id, w: 140, h: 52 };
      positions[id] = { x: row * 240, y };
      y += size.h + 48;
    }
  }

  return { positions, elapsed: performance.now() - started, fallback: true };
}
