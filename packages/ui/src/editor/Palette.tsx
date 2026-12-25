import type { Kind, Preset, ShapeType } from "@drawit/core";
import {
  IconLink,
  IconShapeDecision,
  IconShapePill,
  IconShapeRect,
  IconShapeRound,
  IconShapeText
} from "../icons";

interface PaletteProps {
  kind: Kind;
  preset: Preset;
  tool: "select" | "edge" | "text";
  onToolChange: (tool: "select" | "edge" | "text") => void;
  onAddShape: (type: ShapeType | "entity") => void;
}

interface ShapeItem {
  type: ShapeType;
  label: string;
  icon: JSX.Element;
}

const FLOW_SHAPES: ShapeItem[] = [
  { type: "rect", label: "矩形", icon: <IconShapeRect /> },
  { type: "round", label: "圆角", icon: <IconShapeRound /> },
  { type: "decision", label: "判断", icon: <IconShapeDecision /> },
  { type: "pill", label: "起止", icon: <IconShapePill /> },
  { type: "text", label: "文本", icon: <IconShapeText /> }
];

const ARCH_SHAPES: ShapeItem[] = [
  { type: "rect", label: "模块", icon: <IconShapeRect /> },
  { type: "round", label: "服务", icon: <IconShapeRound /> },
  {
    type: "database",
    label: "存储",
    icon: (
      <svg viewBox="0 0 30 22" fill="none" stroke="currentColor" strokeWidth="1.5">
        <ellipse cx="15" cy="6" rx="9" ry="3" />
        <path d="M6 6v10c0 1.7 4 3 9 3s9-1.3 9-3V6" />
        <path d="M6 11c0 1.7 4 3 9 3s9-1.3 9-3" />
      </svg>
    )
  },
  {
    type: "gateway",
    label: "网关",
    icon: (
      <svg viewBox="0 0 30 22" fill="none" stroke="currentColor" strokeWidth="1.5">
        <rect x="4" y="7" width="22" height="8" rx="4" />
        <path d="M10 11h10M17 8l3 3-3 3" />
      </svg>
    )
  },
  { type: "text", label: "注释", icon: <IconShapeText /> }
];

const DEPLOY_SHAPES: ShapeItem[] = [
  {
    type: "server",
    label: "服务器",
    icon: (
      <svg viewBox="0 0 30 22" fill="none" stroke="currentColor" strokeWidth="1.5">
        <rect x="6" y="3" width="18" height="7" rx="1.5" />
        <rect x="6" y="12" width="18" height="7" rx="1.5" />
        <path d="M9 6.5h.01M9 15.5h.01" />
      </svg>
    )
  },
  {
    type: "container",
    label: "容器",
    icon: (
      <svg viewBox="0 0 30 22" fill="none" stroke="currentColor" strokeWidth="1.5">
        <rect x="4" y="4" width="22" height="6" rx="1.5" />
        <rect x="4" y="12" width="22" height="6" rx="1.5" />
        <path d="M15 4v14" />
      </svg>
    )
  },
  {
    type: "database",
    label: "数据库",
    icon: (
      <svg viewBox="0 0 30 22" fill="none" stroke="currentColor" strokeWidth="1.5">
        <ellipse cx="15" cy="6" rx="9" ry="3" />
        <path d="M6 6v10c0 1.7 4 3 9 3s9-1.3 9-3V6" />
        <path d="M6 11c0 1.7 4 3 9 3s9-1.3 9-3" />
      </svg>
    )
  },
  {
    type: "gateway",
    label: "网关",
    icon: (
      <svg viewBox="0 0 30 22" fill="none" stroke="currentColor" strokeWidth="1.5">
        <rect x="4" y="7" width="22" height="8" rx="4" />
        <path d="M10 11h10M17 8l3 3-3 3" />
      </svg>
    )
  }
];

const ENTITY_ICON = (
  <svg viewBox="0 0 30 22" fill="none" stroke="currentColor" strokeWidth="1.5">
    <rect x="3" y="4" width="24" height="14" rx="1.5" />
    <path d="M3 8.5h24" />
    <path d="M6 12.5h9M6 15.5h6" />
  </svg>
);

/** 按图类型给出对应的形状集合，流程图形状不会出现在部署图里，反之亦然 */
function shapesForPreset(preset: Preset): { label: string; shapes: ShapeItem[] } {
  switch (preset) {
    case "deploy":
      return { label: "部署图元", shapes: DEPLOY_SHAPES };
    case "architecture":
      return { label: "架构图形状", shapes: ARCH_SHAPES };
    default:
      return { label: "流程图形状", shapes: FLOW_SHAPES };
  }
}

export function Palette({
  kind,
  preset,
  tool,
  onToolChange,
  onAddShape
}: PaletteProps): JSX.Element {
  if (kind === "datamodel") {
    return (
      <aside className="palette">
        <div className="sec-label">数据模型</div>
        <div className="shape-grid">
          <button
            type="button"
            className="shape-btn"
            draggable
            onClick={() => onAddShape("entity")}
            onDragStart={(event) => {
              event.dataTransfer.setData("application/drawit-shape", "entity");
              event.dataTransfer.effectAllowed = "copy";
            }}
          >
            {ENTITY_ICON}
            实体
          </button>
          <button
            type="button"
            className={`shape-btn ${tool === "edge" ? "on" : ""}`}
            onClick={() => onToolChange("edge")}
            title="从实体连接点拖出外键线"
          >
            <IconLink size={22} />
            外键线
          </button>
        </div>
        <div className="note">
          数据模型文档只接受实体节点。双击画布空白也可以新建表，从锚点拖到另一张表会生成外键关系。
        </div>
      </aside>
    );
  }

  const { label, shapes } = shapesForPreset(preset);

  return (
    <aside className="palette">
      <div className="sec-label">{label}</div>
      <div className="shape-grid">
        {shapes.map((shape) => (
          <button
            key={shape.type}
            type="button"
            className="shape-btn"
            draggable
            onClick={() => onAddShape(shape.type)}
            onDragStart={(event) => {
              event.dataTransfer.setData("application/drawit-shape", shape.type);
              event.dataTransfer.effectAllowed = "copy";
            }}
          >
            {shape.icon}
            {shape.label}
          </button>
        ))}
        <button
          type="button"
          className={`shape-btn ${tool === "edge" ? "on" : ""}`}
          onClick={() => onToolChange("edge")}
          title="从节点锚点拖出连线"
        >
          <IconLink size={22} />
          连接点
        </button>
      </div>

      <div className="note">单击形状在视口中心创建，也可以直接把形状拖到画布上。</div>
    </aside>
  );
}
