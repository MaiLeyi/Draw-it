import { useEffect, useRef, useState } from "react";
import { useViewport } from "@xyflow/react";
import type { Point } from "@drawit/core";

export interface EdgeStylePatch {
  dashed?: boolean;
  width?: number;
  color?: string;
  arrow?: boolean;
  arrowStart?: boolean;
}

export interface EdgeToolbarState {
  dashed?: boolean;
  width?: number;
  color?: string;
  arrow?: boolean;
  arrowStart?: boolean;
}

interface SelectionToolbarProps {
  hostRef: React.RefObject<HTMLDivElement | null>;
  anchor: Point;
  mode: "edge" | "node" | "multi";
  edge?: EdgeToolbarState | null;
  onEdgeStyle: (patch: EdgeStylePatch) => void;
  onEditText: () => void;
  onDuplicate: () => void;
  onCreateGroup: () => void;
  inGroup: boolean;
  onUngroup: () => void;
  onDelete: () => void;
}

const WIDTH_OPTIONS = [
  { value: 1.2, label: "细" },
  { value: 1.8, label: "中" },
  { value: 2.6, label: "粗" }
];

const COLOR_OPTIONS = [
  { value: "#22C55E", label: "绿" },
  { value: "#3B82F6", label: "蓝" },
  { value: "#8B5CF6", label: "紫" },
  { value: "#F59E0B", label: "橙" },
  { value: "#EF4444", label: "红" },
  { value: "#06B6D4", label: "青" },
  { value: "#64748B", label: "灰" }
];

/** 选中对象旁的浮出工具条；跟随视口缩放/平移，自身不参与 React Flow 布局 */
export function SelectionToolbar(props: SelectionToolbarProps): JSX.Element | null {
  const viewport = useViewport();
  const host = props.hostRef.current;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [panel, setPanel] = useState<"width" | "color" | null>(null);

  useEffect(() => {
    if (!panel) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current?.contains(event.target as Node)) return;
      setPanel(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [panel]);

  if (!host) return null;
  const rect = host.getBoundingClientRect();
  const left = props.anchor.x * viewport.zoom + viewport.x - rect.left;
  const top = props.anchor.y * viewport.zoom + viewport.y - rect.top;
  const scale = Math.min(1, Math.max(0.72, viewport.zoom));

  const edge = props.edge;
  const edgeWidth = edge?.width ?? 1.6;
  const edgeDashed = Boolean(edge?.dashed);
  const endArrow = edge?.arrow !== false;

  return (
    <div
      ref={rootRef}
      className={`float-toolbar float-toolbar-${props.mode}`}
      style={{
        left,
        top,
        transform: `translate(-50%, -100%) scale(${scale})`,
        transformOrigin: "bottom center"
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      {props.mode === "edge" ? (
        <>
          <button
            type="button"
            className={edgeDashed ? "on" : ""}
            title={edgeDashed ? "虚线（点击切换为实线）" : "实线（点击切换为虚线）"}
            onClick={() => props.onEdgeStyle({ dashed: !edgeDashed })}
          >
            <svg viewBox="0 0 18 10" fill="none" stroke="currentColor" strokeWidth="1.6">
              {edgeDashed ? (
                <path d="M1 5h4M8 5h4M15 5h2" />
              ) : (
                <path d="M1 5h16" />
              )}
            </svg>
          </button>

          <div className="ft-anchor">
            <button
              type="button"
              className={panel === "width" ? "on" : ""}
              title="粗细"
              onClick={() => setPanel(panel === "width" ? null : "width")}
            >
              <svg viewBox="0 0 18 10" fill="none" stroke="currentColor">
                <path d="M2 5h14" strokeWidth={Math.max(1, edgeWidth)} />
              </svg>
            </button>
            {panel === "width" ? (
              <div className="ft-pop">
                {WIDTH_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={Math.abs(edgeWidth - option.value) < 0.01 ? "on" : ""}
                    title={`粗细：${option.label}`}
                    onClick={() => props.onEdgeStyle({ width: option.value })}
                  >
                    <svg viewBox="0 0 18 12" fill="none" stroke="currentColor">
                      <path d="M2 6h14" strokeWidth={Math.max(1, option.value)} />
                    </svg>
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <button
            type="button"
            className={edge?.arrowStart ? "on" : ""}
            title="起点箭头"
            onClick={() => props.onEdgeStyle({ arrowStart: !edge?.arrowStart })}
          >
            <svg viewBox="0 0 18 10" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M16 5H4M7 2 4 5l3 3" />
            </svg>
          </button>

          <button
            type="button"
            className={endArrow ? "on" : ""}
            title="终点箭头"
            onClick={() => props.onEdgeStyle({ arrow: !endArrow })}
          >
            <svg viewBox="0 0 18 10" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M2 5h12M11 2l3 3-3 3" />
            </svg>
          </button>

          <div className="ft-anchor">
            <button
              type="button"
              className={panel === "color" ? "on" : ""}
              title={edge?.color ? "线条颜色" : "线条颜色：跟随主题"}
              onClick={() => setPanel(panel === "color" ? null : "color")}
            >
              <span
                className={`ft-color-current ${edge?.color ? "" : "theme"}`}
                style={edge?.color ? { background: edge.color } : undefined}
              />
            </button>
            {panel === "color" ? (
              <div className="ft-pop">
                <button
                  type="button"
                  className={`ft-color-dot ft-color-theme ${edge?.color ? "" : "on"}`}
                  title="跟随主题"
                  onClick={() => props.onEdgeStyle({ color: "" })}
                />
                {COLOR_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={`ft-color-dot ${
                      edge?.color === option.value ? "on" : ""
                    }`}
                    style={{ background: option.value }}
                    title={option.label}
                    onClick={() => props.onEdgeStyle({ color: option.value })}
                  />
                ))}
              </div>
            ) : null}
          </div>

          <span className="ft-divider" />
          <button type="button" className="ft-danger" title="删除连线" onClick={props.onDelete}>
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
              <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 8.5h5.6l.7-8.5" />
            </svg>
          </button>
        </>
      ) : props.mode === "multi" ? (
        <>
          <button type="button" title="编组（Cmd/Ctrl+G）" onClick={props.onCreateGroup}>
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
              <rect x="2.5" y="2.5" width="5.5" height="5.5" rx="1" />
              <rect x="8" y="8" width="5.5" height="5.5" rx="1" />
              <path d="M8 5.5h2.5V8M5.5 8v2.5H8" strokeDasharray="1.5 1.5" />
            </svg>
          </button>
          {props.inGroup ? (
            <button type="button" title="取消分组（Cmd/Ctrl+Shift+G）" onClick={props.onUngroup}>
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
                <rect x="2.5" y="2.5" width="5.5" height="5.5" rx="1" strokeDasharray="2 1.5" />
                <rect x="8" y="8" width="5.5" height="5.5" rx="1" strokeDasharray="2 1.5" />
                <path d="M11 4.5 8 7.5" />
              </svg>
            </button>
          ) : null}
          <button type="button" title="再制" onClick={props.onDuplicate}>
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
              <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
              <path d="M10.5 3.5H4a1.5 1.5 0 0 0-1.5 1.5v6.5" />
            </svg>
          </button>
          <span className="ft-divider" />
          <button type="button" className="ft-danger" title="删除" onClick={props.onDelete}>
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
              <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 8.5h5.6l.7-8.5" />
            </svg>
          </button>
        </>
      ) : (
        <>
          <button type="button" title="编辑文字" onClick={props.onEditText}>
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
              <path d="M3 12.5 3.6 10l6.7-6.7 2.4 2.4L6 12.4 3 12.5Z" />
            </svg>
          </button>
          <button type="button" title="再制" onClick={props.onDuplicate}>
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
              <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
              <path d="M10.5 3.5H4a1.5 1.5 0 0 0-1.5 1.5v6.5" />
            </svg>
          </button>
          <span className="ft-divider" />
          <button type="button" className="ft-danger" title="删除" onClick={props.onDelete}>
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
              <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 8.5h5.6l.7-8.5" />
            </svg>
          </button>
        </>
      )}
    </div>
  );
}
