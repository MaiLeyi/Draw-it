/**
 * 文档模型：结构层 / 布局层 / 视图层的类型定义与默认值。
 * 这里只描述「文档是什么」，不包含任何渲染与样式信息。
 */

export type Kind = "generic" | "datamodel" | "tree";

export type Preset =
  | "flowchart"
  | "architecture"
  | "deploy"
  | "er"
  | "database"
  | "mindmap";

export type PortSide = "top" | "right" | "bottom" | "left";

export type RouterKind = "orthogonal" | "bezier" | "straight";

export type LayoutAlgorithm = "layered" | "orthogonal" | "radial" | "manual";

export interface Point {
  x: number;
  y: number;
}

export interface NodeSize {
  w: number;
  h: number;
}

export interface DiagramNode {
  id: string;
  type: string;
  text: string;
  size?: NodeSize;
  /** 单节点配色覆盖（缺省跟随文档） */
  colorSchemeId?: string;
  data?: Record<string, unknown>;
}

export interface EdgeEnd {
  node: string;
  port?: PortSide;
}

export type Dialect = "mysql" | "postgresql";

export type ViewMode = "logical" | "physical";

export type Cardinality = "1:1" | "1:N";

/** 外键字段映射：一条连线可携带多条，支持复合外键 */
export interface FkRef {
  fromColumn: string;
  toColumn: string;
  onDelete?: string;
  onUpdate?: string;
}

export interface DiagramEdge {
  id: string;
  from: EdgeEnd;
  to: EdgeEnd;
  label?: string;
  kind?: string;
  router?: RouterKind;
  /** 手动折点，按起点到终点排序；为空时由路由算法自动生成 */
  waypoints?: Point[];
  /** 线型：true 为虚线 */
  dashed?: boolean;
  /** 是否绘制箭头，缺省为 true */
  arrow?: boolean;
  /** 起点是否绘制箭头，缺省不绘制 */
  arrowStart?: boolean;
  /** 线宽，缺省 1.6 */
  width?: number;
  /** 线色覆盖，缺省跟随配色方案 */
  color?: string;
  /** 标签相对路由中点的偏移，用于用户拖动标签 */
  labelOffset?: Point;
  /** 标签位置：中点（默认）/ 靠近起点 / 靠近终点 */
  labelPlace?: "middle" | "start" | "end";
  /** 外键字段映射，缺省表示关系存在但无映射 */
  fkRefs?: FkRef[];
  /** 用户覆盖的基数；缺省由 fkRefs 与列约束推导 */
  cardinality?: Cardinality;
}

/** 字段：类型字符串原样保留，category 由渲染时推导，不入库 */
export interface Column {
  name: string;
  type: string;
  nullable?: boolean;
  pk?: boolean;
  unique?: boolean;
  autoIncrement?: boolean;
  defaultValue?: string | null;
  comment?: string;
}

/** 透传片段：图上不渲染，导出时按原顺序回填 */
export interface RawFragments {
  tableOptions?: string[];
  indexes?: string[];
  checks?: string[];
  comments?: string[];
  unrecognized?: string[];
}

export interface EntityData {
  schema?: string;
  table: string;
  dialect: Dialect;
  columns: Column[];
  raw?: RawFragments;
}

export interface Group {
  id: string;
  text: string;
  members: string[];
}

export interface Structure {
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  groups: Group[];
}

export interface Layout {
  positions: Record<string, Point>;
  pinned: string[];
  algorithm?: LayoutAlgorithm;
}

export interface Viewport {
  x: number;
  y: number;
  zoom: number;
}

export interface DiagramDoc {
  schemaVersion: 1;
  id: string;
  title: string;
  kind: Kind;
  preset: Preset;
  templateId: string;
  /** 整图配色方案 id，缺省 default */
  colorSchemeId?: string;
  contentTemplateId?: string;
  createdAt: string;
  updatedAt: string;
  structure: Structure;
  layout: Layout;
  viewport: Viewport;
  meta?: Record<string, unknown>;
}

export const SHAPES = [
  "rect",
  "round",
  "decision",
  "pill",
  "text",
  "server",
  "container",
  "database",
  "gateway"
] as const;
export type ShapeType = (typeof SHAPES)[number];

export const SHAPE_LABELS: Record<ShapeType, string> = {
  rect: "矩形",
  round: "圆角",
  decision: "判断",
  pill: "起止",
  text: "文本",
  server: "服务器",
  container: "容器",
  database: "数据库",
  gateway: "网关"
};

export const DEFAULT_SIZE: Record<ShapeType, NodeSize> = {
  rect: { w: 140, h: 52 },
  round: { w: 140, h: 52 },
  decision: { w: 110, h: 110 },
  pill: { w: 100, h: 44 },
  text: { w: 120, h: 32 },
  server: { w: 132, h: 92 },
  container: { w: 132, h: 88 },
  database: { w: 120, h: 96 },
  gateway: { w: 132, h: 72 }
};

export const SIZE_LIMITS = { minW: 60, maxW: 600, minH: 32, maxH: 600 };

/** 网格与吸附：网格 8px，吸附阈值 6px，对齐辅助线阈值 3px */
export const GRID = 8;
export const SNAP_THRESHOLD = 6;
export const ALIGN_THRESHOLD = 3;

export const PRESET_LABELS: Record<Preset, string> = {
  flowchart: "流程图",
  architecture: "架构图",
  deploy: "部署图",
  er: "ER 图",
  database: "数据库图",
  mindmap: "思维导图"
};

let counter = 0;

export function uid(prefix = ""): string {
  counter = (counter + 1) % 1_000_000;
  const random =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return prefix ? `${prefix}_${random}${counter.toString(36)}` : `${random}${counter.toString(36)}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function nodeSize(node: DiagramNode): NodeSize {
  const fallback = DEFAULT_SIZE[(node.type as ShapeType) ?? "rect"] ?? DEFAULT_SIZE.rect;
  return node.size ?? fallback;
}

export function isShapeType(value: string): value is ShapeType {
  return (SHAPES as readonly string[]).includes(value);
}

export interface CreateDocInput {
  title: string;
  kind?: Kind;
  preset?: Preset;
  templateId?: string;
  colorSchemeId?: string;
  contentTemplateId?: string;
  structure?: Structure;
  positions?: Record<string, Point>;
  id?: string;
}

export function createDoc(input: CreateDocInput): DiagramDoc {
  const now = nowIso();
  return {
    schemaVersion: 1,
    id: input.id ?? uid(),
    title: input.title,
    kind: input.kind ?? "generic",
    preset: input.preset ?? "flowchart",
    templateId: input.templateId ?? "default",
    colorSchemeId: input.colorSchemeId ?? "default",
    ...(input.contentTemplateId ? { contentTemplateId: input.contentTemplateId } : {}),
    createdAt: now,
    updatedAt: now,
    structure: input.structure ?? { nodes: [], edges: [], groups: [] },
    layout: {
      positions: input.positions ?? {},
      pinned: [],
      algorithm: "manual"
    },
    viewport: { x: 0, y: 0, zoom: 1 }
  };
}

export function cloneValue<T>(value: T): T {
  try {
    if (typeof structuredClone === "function") return structuredClone(value);
  } catch {
    // immer draft 等代理对象不能直接结构化克隆，退回 JSON 序列化
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

export function cloneDoc(doc: DiagramDoc): DiagramDoc {
  return cloneValue(doc);
}

export function edgeWaypoints(edge: DiagramEdge): Point[] {
  return edge.waypoints ?? [];
}
