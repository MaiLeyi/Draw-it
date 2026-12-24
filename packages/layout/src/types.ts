export interface LayoutNodeInput {
  id: string;
  w: number;
  h: number;
}

export interface LayoutEdgeInput {
  from: string;
  to: string;
}

export interface LayoutRequest {
  nodes: LayoutNodeInput[];
  edges: LayoutEdgeInput[];
  /** 用户手动拖过的节点，布局不覆盖其坐标 */
  pinned: string[];
  positions: Record<string, { x: number; y: number }>;
}

export interface LayoutResult {
  positions: Record<string, { x: number; y: number }>;
  elapsed: number;
  fallback?: boolean;
}
