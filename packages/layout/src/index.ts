import ELK from "elkjs/lib/elk-api";
import elkWorkerUrl from "elkjs/lib/elk-worker.min.js?url";
import { layeredFallback } from "./fallback";
import type { LayoutRequest, LayoutResult } from "./types";

let elkInstance: InstanceType<typeof ELK> | null = null;

function getElk(): InstanceType<typeof ELK> {
  if (!elkInstance) {
    elkInstance = new ELK({ workerUrl: elkWorkerUrl });
  }
  return elkInstance;
}

export async function runElk(request: LayoutRequest): Promise<LayoutResult> {
  const started = performance.now();
  const graph = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "RIGHT",
      "elk.edgeRouting": "NONE",
      "elk.layered.spacing.nodeNodeBetweenLayers": "84",
      "elk.spacing.nodeNode": "48",
      "elk.layered.thoroughness": "3",
      "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF"
    },
    children: request.nodes.map((node) => ({
      id: node.id,
      width: node.w,
      height: node.h
    })),
    edges: request.edges.map((edge, index) => ({
      id: `e${index}`,
      sources: [edge.from],
      targets: [edge.to]
    }))
  };

  const result = await getElk().layout(graph);
  const raw: Record<string, { x: number; y: number }> = {};
  for (const child of result.children ?? []) {
    raw[child.id] = { x: child.x ?? 0, y: child.y ?? 0 };
  }

  const positions: Record<string, { x: number; y: number }> = {};
  for (const node of request.nodes) {
    const pinned = request.pinned.includes(node.id) ? request.positions[node.id] : undefined;
    const picked = pinned ?? raw[node.id] ?? request.positions[node.id] ?? { x: 0, y: 0 };
    positions[node.id] = { x: Math.round(picked.x), y: Math.round(picked.y) };
  }
  return { positions, elapsed: performance.now() - started };
}

/**
 * 自动布局入口：elk 自带 worker 不阻塞主线程；
 * 环境不支持 Worker 或 elk 失败时，退回确定性分层布局。
 */
export async function runLayout(request: LayoutRequest): Promise<LayoutResult> {
  if (request.nodes.length === 0) return { positions: {}, elapsed: 0 };
  if (typeof Worker === "undefined") return layeredFallback(request);
  const started = performance.now();
  try {
    const result = await runElk(request);
    return { ...result, elapsed: performance.now() - started };
  } catch {
    const result = layeredFallback(request);
    return { ...result, elapsed: performance.now() - started };
  }
}

export type { LayoutRequest, LayoutResult } from "./types";
