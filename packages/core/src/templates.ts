/**
 * 模板体系：
 * - 外观模板只提供 CSS 变量，跨图类型复用，文档只存 id
 * - 内容模板只提供起步结构，新建时深拷贝进文档，之后与模板彻底解耦
 */
import {
  cloneValue,
  DEFAULT_SIZE,
  uid,
  type DiagramNode,
  type DiagramEdge,
  type Point,
  type Preset,
  type ShapeType,
  type Structure
} from "./model";

export interface AppearanceTemplate {
  id: "default" | "blueprint" | "ink";
  name: string;
  desc: string;
  /** 模板色点，用于项目视图卡片 */
  dot: string;
  light: Record<string, string>;
  dark: Record<string, string>;
}

export const APPEARANCE_TEMPLATES: AppearanceTemplate[] = [
  {
    id: "default",
    name: "默认",
    desc: "白底 · 品牌绿",
    dot: "#0AB861",
    light: {
      "--canvas-bg": "#FBFBFC",
      "--dot": "rgba(20,23,26,.13)",
      "--node-bg": "#FFFFFF",
      "--node-head": "#F7F8FA",
      "--node-border": "#D5DAE1",
      "--node-text": "#1F2937",
      "--edge": "#9AA6B4",
      "--sel": "#0AB861",
      "--label-bg": "#FFFFFF"
    },
    dark: {
      "--canvas-bg": "#0F1113",
      "--dot": "rgba(255,255,255,.10)",
      "--node-bg": "#1D2024",
      "--node-head": "#23272D",
      "--node-border": "#3A4048",
      "--node-text": "#E3E6EA",
      "--edge": "#5B636D",
      "--sel": "#32F08C",
      "--label-bg": "#1D2024"
    }
  },
  {
    id: "blueprint",
    name: "蓝图",
    desc: "冷色 · 技术文档",
    dot: "#2563EB",
    light: {
      "--canvas-bg": "#F7FAFF",
      "--dot": "rgba(37,99,235,.16)",
      "--node-bg": "#F6FAFF",
      "--node-head": "#E4EEFF",
      "--node-border": "#8FB8F5",
      "--node-text": "#12356E",
      "--edge": "#6E9EE6",
      "--sel": "#2563EB",
      "--label-bg": "#F6FAFF"
    },
    dark: {
      "--canvas-bg": "#0D121A",
      "--dot": "rgba(96,165,250,.18)",
      "--node-bg": "#131A26",
      "--node-head": "#1A2436",
      "--node-border": "#2F4E7D",
      "--node-text": "#CFE0FF",
      "--edge": "#4A7099",
      "--sel": "#60A5FA",
      "--label-bg": "#131A26"
    }
  },
  {
    id: "ink",
    name: "墨线",
    desc: "黑白 · 打印友好",
    dot: "#1F2937",
    light: {
      "--canvas-bg": "#FAFAFA",
      "--dot": "rgba(17,24,39,.16)",
      "--node-bg": "#FFFFFF",
      "--node-head": "#F3F4F5",
      "--node-border": "#1F2937",
      "--node-text": "#111827",
      "--edge": "#6B7280",
      "--sel": "#111827",
      "--label-bg": "#FFFFFF"
    },
    dark: {
      "--canvas-bg": "#0C0D0F",
      "--dot": "rgba(255,255,255,.12)",
      "--node-bg": "#101214",
      "--node-head": "#1B1E22",
      "--node-border": "#B9C0C8",
      "--node-text": "#F2F4F7",
      "--edge": "#8A929C",
      "--sel": "#E7E9EC",
      "--label-bg": "#101214"
    }
  }
];

export function getAppearanceTemplate(id: string): AppearanceTemplate {
  return APPEARANCE_TEMPLATES.find((tpl) => tpl.id === id) ?? APPEARANCE_TEMPLATES[0];
}

export function appearanceTokens(id: string, dark: boolean): Record<string, string> {
  const tpl = getAppearanceTemplate(id);
  return dark ? tpl.dark : tpl.light;
}

export interface ContentTemplate {
  id: string;
  name: string;
  preset: Preset;
  /** 起步结构，新建时深拷贝 */
  build(): { structure: Structure; positions: Record<string, Point> };
}

function node(type: ShapeType, text: string, x: number, y: number, id: string): DiagramNode {
  return { id, type, text, size: { ...DEFAULT_SIZE[type] } };
}

function edge(
  id: string,
  from: string,
  to: string,
  label?: string,
  ports?: { from?: DiagramEdge["from"]["port"]; to?: DiagramEdge["to"]["port"] }
): DiagramEdge {
  return {
    id,
    from: { node: from, port: ports?.from },
    to: { node: to, port: ports?.to },
    ...(label ? { label } : {}),
    kind: "flow",
    router: "orthogonal",
    waypoints: []
  };
}

export const CONTENT_TEMPLATES: ContentTemplate[] = [
  {
    id: "starter-approval",
    name: "审批流程",
    preset: "flowchart",
    build() {
      const nodes = [
        node("pill", "开始", 120, 200, "n-start"),
        node("rect", "提交申请", 280, 194, "n-submit"),
        node("decision", "是否通过", 480, 165, "n-check"),
        node("rect", "审批通过", 660, 120, "n-ok"),
        node("rect", "退回修改", 660, 240, "n-reject"),
        node("pill", "结束", 880, 126, "n-end")
      ];
      const edges = [
        edge("e1", "n-start", "n-submit", undefined, { from: "right", to: "left" }),
        edge("e2", "n-submit", "n-check", undefined, { from: "right", to: "left" }),
        edge("e3", "n-check", "n-ok", "通过", { from: "right", to: "left" }),
        edge("e4", "n-check", "n-reject", "退回", { from: "right", to: "left" }),
        edge("e5", "n-ok", "n-end", undefined, { from: "right", to: "left" })
      ];
      const positions: Record<string, Point> = {
        "n-start": { x: 120, y: 200 },
        "n-submit": { x: 280, y: 194 },
        "n-check": { x: 480, y: 165 },
        "n-ok": { x: 660, y: 120 },
        "n-reject": { x: 660, y: 240 },
        "n-end": { x: 880, y: 126 }
      };
      return { structure: { nodes, edges, groups: [] }, positions };
    }
  },
  {
    id: "starter-layers",
    name: "三层架构",
    preset: "architecture",
    build() {
      const nodes = [
        node("rect", "接入网关", 160, 120, "n-gateway"),
        node("rect", "管理控制台", 160, 240, "n-console"),
        node("rect", "订单服务", 420, 120, "n-order"),
        node("rect", "用户服务", 420, 240, "n-user"),
        node("rect", "MySQL", 680, 120, "n-mysql"),
        node("rect", "Redis", 680, 240, "n-redis")
      ];
      const edges = [
        edge("e1", "n-gateway", "n-order", undefined, { from: "right", to: "left" }),
        edge("e2", "n-console", "n-order", undefined, { from: "right", to: "left" }),
        edge("e3", "n-order", "n-mysql", undefined, { from: "right", to: "left" }),
        edge("e4", "n-user", "n-redis", undefined, { from: "right", to: "left" })
      ];
      const groups = [
        { id: "g-ui", text: "接入层", members: ["n-gateway", "n-console"] },
        { id: "g-service", text: "服务层", members: ["n-order", "n-user"] },
        { id: "g-data", text: "数据层", members: ["n-mysql", "n-redis"] }
      ];
      const positions: Record<string, Point> = {
        "n-gateway": { x: 160, y: 120 },
        "n-console": { x: 160, y: 240 },
        "n-order": { x: 420, y: 120 },
        "n-user": { x: 420, y: 240 },
        "n-mysql": { x: 680, y: 120 },
        "n-redis": { x: 680, y: 240 }
      };
      return { structure: { nodes, edges, groups }, positions };
    }
  },
  {
    id: "starter-deploy",
    name: "部署拓扑",
    preset: "deploy",
    build() {
      const nodes = [
        node("gateway", "负载均衡 :443", 160, 152, "d-lb"),
        node("server", "生产 · API-1 :8080", 400, 90, "d-api1"),
        node("server", "生产 · API-2 :8081", 400, 214, "d-api2"),
        node("container", "订单服务（容器）", 400, 338, "d-order"),
        node("database", "MySQL 主库 :3306", 680, 110, "d-mysql"),
        node("database", "Redis 缓存 :6379", 680, 250, "d-redis")
      ];
      const edges = [
        edge("e1", "d-lb", "d-api1", undefined, { from: "right", to: "left" }),
        edge("e2", "d-lb", "d-api2", undefined, { from: "right", to: "left" }),
        edge("e3", "d-lb", "d-order", undefined, { from: "right", to: "left" }),
        edge("e4", "d-api1", "d-mysql", undefined, { from: "right", to: "left" }),
        edge("e5", "d-api2", "d-redis", undefined, { from: "right", to: "left" })
      ];
      const groups = [
        { id: "g-ingress", text: "接入层", members: ["d-lb"] },
        { id: "g-app", text: "应用层 · 生产环境", members: ["d-api1", "d-api2", "d-order"] },
        { id: "g-data", text: "数据层", members: ["d-mysql", "d-redis"] }
      ];
      const positions: Record<string, Point> = {
        "d-lb": { x: 160, y: 152 },
        "d-api1": { x: 400, y: 90 },
        "d-api2": { x: 400, y: 214 },
        "d-order": { x: 400, y: 338 },
        "d-mysql": { x: 680, y: 110 },
        "d-redis": { x: 680, y: 250 }
      };
      return { structure: { nodes, edges, groups }, positions };
    }
  }
];

export const BLANK_TEMPLATE_ID = "blank";

export function contentTemplatesForPreset(preset: Preset): ContentTemplate[] {
  return CONTENT_TEMPLATES.filter((tpl) => tpl.preset === preset);
}

export function getContentTemplate(id: string): ContentTemplate | undefined {
  return CONTENT_TEMPLATES.find((tpl) => tpl.id === id);
}

/** 新建时调用：每次都返回全新副本，文档与模板之间不存在运行时引用 */
export function instantiateContentTemplate(id: string): {
  structure: Structure;
  positions: Record<string, Point>;
} {
  const tpl = getContentTemplate(id);
  if (!tpl) return { structure: { nodes: [], edges: [], groups: [] }, positions: {} };
  const built = tpl.build();
  return cloneValue(built);
}

/** 给内容模板生成稳定 id（供新建空白文档时使用） */
export function newGroupId(): string {
  return uid("g");
}
