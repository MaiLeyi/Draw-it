import { memo, useEffect, useRef, useState } from "react";
import { NodeResizer, type NodeProps } from "@xyflow/react";
import {
  clampSize,
  DEFAULT_SIZE,
  SIZE_LIMITS,
  setNodeText,
  type ShapeType
} from "@drawit/core";
import type { CSSProperties } from "react";
import type { FlowNode } from "./types";

const SIDES = ["top", "right", "bottom", "left"] as const;

function NodeViewInner({ id, data, selected }: NodeProps<FlowNode>): JSX.Element {
  const { node, colors } = data;
  const [editing, setEditing] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [draft, setDraft] = useState(node.text);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const shape = (node.type as ShapeType) ?? "rect";

  useEffect(() => {
    if (data.editing && !editing) {
      setDraft(node.text);
      setEditing(true);
    }
    if (!data.editing && editing) setEditing(false);
    // 只跟随外部编辑信号
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.editing]);

  useEffect(() => {
    if (editing) {
      const textarea = textareaRef.current;
      if (textarea) {
        textarea.focus();
        textarea.select();
      }
    }
  }, [editing]);

  const beginEdit = () => {
    setDraft(node.text);
    setEditing(true);
  };

  const finishEdit = () => {
    if (!editing) return;
    // textarea 的 scrollHeight 不含节点内边距，补 16px 避免文字贴边
    const measured = (textareaRef.current?.scrollHeight ?? 0) + 16;
    const minimum = DEFAULT_SIZE[shape]?.h ?? 32;
    const height = Math.min(
      SIZE_LIMITS.maxH,
      Math.max(measured, minimum, SIZE_LIMITS.minH)
    );
    const value = draft;
    setEditing(false);
    data.onEditingDone();
    data.onCommit(
      (doc) => {
        setNodeText(doc, id, value);
        const target = doc.structure.nodes.find((item) => item.id === id);
        if (target) {
          const width = target.size?.w ?? DEFAULT_SIZE[shape].w;
          target.size = clampSize(width, height);
        }
      },
      { mergeKey: `text:${id}` }
    );
  };

  const classes = ["dnode", `dnode-${shape}`, selected ? "is-selected" : "", data.dimmed ? "is-dimmed" : ""]
    .filter(Boolean)
    .join(" ");
  const style = {
    "--node-bg": colors.fill,
    "--node-border": colors.stroke,
    "--node-text": colors.text,
    background: shape === "text" || shape === "decision" ? undefined : colors.fill,
    borderColor: colors.stroke,
    color: colors.text
  } as CSSProperties;

  return (
    <div
      className={classes}
      data-node-id={id}
      style={style}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onDoubleClick={(event) => {
        event.stopPropagation();
        beginEdit();
      }}
    >
      {shape === "decision" ? (
        <svg className="dnode-diamond" viewBox="0 0 100 100" preserveAspectRatio="none">
          <polygon
            points="50,0.8 99.2,50 50,99.2 0.8,50"
            fill="var(--node-bg)"
            stroke="var(--node-border)"
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      ) : null}

      {shape === "server" || shape === "container" || shape === "database" || shape === "gateway" ? (
        <span className={`dnode-badge dnode-badge-${shape}`} aria-hidden>
          {shape === "server" ? (
            <svg viewBox="0 0 16 16">
              <rect x="2.5" y="3" width="11" height="4" rx="1" />
              <rect x="2.5" y="9" width="11" height="4" rx="1" />
              <path d="M4.5 5h.01M4.5 11h.01" />
            </svg>
          ) : null}
          {shape === "container" ? (
            <svg viewBox="0 0 16 16">
              <rect x="2.5" y="3.5" width="11" height="4" rx="1" />
              <rect x="2.5" y="8.5" width="11" height="4" rx="1" />
              <path d="M8 3.5v9" />
            </svg>
          ) : null}
          {shape === "database" ? (
            <svg viewBox="0 0 16 16">
              <ellipse cx="8" cy="4.5" rx="5" ry="2" />
              <path d="M3 4.5v7c0 1.1 2.2 2 5 2s5-.9 5-2v-7" />
              <path d="M3 8c0 1.1 2.2 2 5 2s5-.9 5-2" />
            </svg>
          ) : null}
          {shape === "gateway" ? (
            <svg viewBox="0 0 16 16">
              <rect x="2.5" y="6" width="11" height="4" rx="2" />
              <path d="M5 8h6M9 6l2 2-2 2" />
            </svg>
          ) : null}
        </span>
      ) : null}

      {editing ? (
        <textarea
          ref={textareaRef}
          className="dnode-input nodrag nopan nowheel"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              finishEdit();
            }
            event.stopPropagation();
          }}
          onBlur={finishEdit}
          onPointerDown={(event) => event.stopPropagation()}
        />
      ) : (
        <span className="dnode-text">
          {node.text || <span className="dnode-placeholder">双击输入文字</span>}
        </span>
      )}

      {selected || hovered
        ? SIDES.map((side) => (
            <span
              key={side}
              className={`dnode-anchor dnode-anchor-${side}`}
              title="拖动建立连线"
              onPointerDown={(event) => data.onStartConnect(id, side, event)}
            />
          ))
        : null}

      <NodeResizer
        isVisible={Boolean(selected) && !editing}
        minWidth={SIZE_LIMITS.minW}
        minHeight={SIZE_LIMITS.minH}
        maxWidth={SIZE_LIMITS.maxW}
        maxHeight={SIZE_LIMITS.maxH}
        lineStyle={{ borderColor: "transparent" }}
        handleStyle={{
          width: 8,
          height: 8,
          borderRadius: 2,
          background: "var(--node-bg)",
          border: "1.5px solid var(--sel)"
        }}
        onResizeEnd={(_event, params) => data.onResize(id, params.width, params.height)}
      />
    </div>
  );
}

export const NodeView = memo(NodeViewInner);
