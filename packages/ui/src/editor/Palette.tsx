import type { ShapeType } from "@drawit/core";
import {
  IconLink,
  IconShapeDecision,
  IconShapePill,
  IconShapeRect,
  IconShapeRound,
  IconShapeText
} from "../icons";

interface PaletteProps {
  tool: "select" | "edge" | "text";
  onToolChange: (tool: "select" | "edge" | "text") => void;
  onAddShape: (type: ShapeType) => void;
}

const SHAPES: Array<{ type: ShapeType; label: string; icon: JSX.Element }> = [
  { type: "rect", label: "矩形", icon: <IconShapeRect /> },
  { type: "round", label: "圆角", icon: <IconShapeRound /> },
  { type: "decision", label: "判断", icon: <IconShapeDecision /> },
  { type: "pill", label: "起止", icon: <IconShapePill /> },
  { type: "text", label: "文本", icon: <IconShapeText /> }
];

export function Palette({ tool, onToolChange, onAddShape }: PaletteProps): JSX.Element {
  return (
    <aside className="palette">
      <div className="sec-label">流程图形状</div>
      <div className="shape-grid">
        {SHAPES.map((shape) => (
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

      <div className="sec-label">数据模型</div>
      <div className="shape-grid">
        <button type="button" className="shape-btn" disabled title="后续开放">
          <svg viewBox="0 0 30 22" fill="none" stroke="currentColor" strokeWidth="1.5">
            <rect x="3" y="4" width="24" height="14" rx="1.5" />
            <path d="M3 8.5h24" />
          </svg>
          实体
        </button>
        <button type="button" className="shape-btn" disabled title="后续开放">
          <svg viewBox="0 0 30 22" fill="none" stroke="currentColor" strokeWidth="1.5">
            <rect x="3" y="4" width="24" height="14" rx="1.5" />
            <path d="M7 11h10M7 15h6" />
          </svg>
          视图
        </button>
      </div>

      <div className="note">单击形状在视口中心创建，也可以直接把形状拖到画布上。</div>
    </aside>
  );
}
