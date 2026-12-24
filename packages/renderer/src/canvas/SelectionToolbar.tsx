import { useViewport } from "@xyflow/react";
import type { Point } from "@drawit/core";

interface SelectionToolbarProps {
  hostRef: React.RefObject<HTMLDivElement | null>;
  anchor: Point;
  mode: "edge" | "node";
  dashed?: boolean;
  arrow?: boolean;
  labelPlace?: "middle" | "start" | "end";
  onToggleDashed: () => void;
  onToggleArrow: () => void;
  onLabelPlace: (place: "middle" | "start" | "end") => void;
  onEditText: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}

/** 选中对象旁的浮出工具条；跟随视口缩放/平移，自身不参与 React Flow 布局 */
export function SelectionToolbar(props: SelectionToolbarProps): JSX.Element | null {
  const viewport = useViewport();
  const host = props.hostRef.current;
  if (!host) return null;
  const rect = host.getBoundingClientRect();
  const left = props.anchor.x * viewport.zoom + viewport.x - rect.left;
  const top = props.anchor.y * viewport.zoom + viewport.y - rect.top;
  const scale = Math.min(1, Math.max(0.72, viewport.zoom));

  return (
    <div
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
            className={props.dashed ? "" : "on"}
            title="实线"
            onClick={props.onToggleDashed}
          >
            <svg viewBox="0 0 18 10" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M1 5h16" />
            </svg>
          </button>
          <button
            type="button"
            className={props.dashed ? "on" : ""}
            title="虚线"
            onClick={props.onToggleDashed}
          >
            <svg viewBox="0 0 18 10" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M1 5h4M8 5h4M15 5h2" />
            </svg>
          </button>
          <span className="ft-divider" />
          <button
            type="button"
            className={props.arrow === false ? "" : "on"}
            title="有箭头"
            onClick={props.onToggleArrow}
          >
            <svg viewBox="0 0 18 10" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M1 5h13M11 2l3 3-3 3" />
            </svg>
          </button>
          <button
            type="button"
            className={props.arrow === false ? "on" : ""}
            title="无箭头"
            onClick={props.onToggleArrow}
          >
            <svg viewBox="0 0 18 10" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M1 5h16" />
            </svg>
          </button>
          <span className="ft-divider" />
          {(
            [
              { place: "middle" as const, label: "中" },
              { place: "start" as const, label: "起" },
              { place: "end" as const, label: "终" }
            ]
          ).map((option) => (
            <button
              key={option.place}
              type="button"
              className={(props.labelPlace ?? "middle") === option.place ? "on" : ""}
              title={`标签在${option.place === "middle" ? "中间" : option.place === "start" ? "起点" : "终点"}`}
              onClick={() => props.onLabelPlace(option.place)}
            >
              {option.label}
            </button>
          ))}
          <span className="ft-divider" />
          <button type="button" className="ft-danger" title="删除连线" onClick={props.onDelete}>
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
