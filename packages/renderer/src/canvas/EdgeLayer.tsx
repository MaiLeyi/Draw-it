import { useEffect, useRef, useState } from "react";
import { useNodes, useReactFlow } from "@xyflow/react";
import {
  groupBounds,
  schemeColors,
  snap,
  type DiagramDoc,
  type DiagramEdge,
  type Point,
  type PortSide
} from "@drawit/core";
import { anchorOf, nearestSide, rectCenter } from "../geometry";
import {
  ensureWaypoint,
  pointAlong,
  polylineLength,
  projectOnPolyline,
  pruneWaypoints,
  routeEdge,
  type RoutedEdge
} from "../routing";
import type { FlowNode } from "./types";
import type { SnapGuides } from "./snapping";

export interface ConnectingState {
  nodeId: string;
  side: PortSide;
  point: Point;
}

interface EdgeLayerProps {
  doc: DiagramDoc;
  selectedEdgeId: string | null;
  onSelectEdge: (id: string | null) => void;
  onWaypoints: (id: string, waypoints: Point[]) => void;
  onEditLabel: (id: string, point: Point) => void;
  onGroupPointerDown: (groupId: string, members: string[], event: React.PointerEvent) => void;
  connecting: ConnectingState | null;
  guides: SnapGuides;
  livePositions?: Record<string, Point> | null;
  dark: boolean;
  onLabelPlace: (id: string, place: "middle" | "start" | "end") => void;
  connectTargetId: string | null;
  onReconnect: (
    id: string,
    end: "from" | "to",
    target: { nodeId: string; port: PortSide }
  ) => void;
  focus: { active: boolean; nodeIds: Set<string>; edgeIds: Set<string> };
  onHoverEdge: (id: string | null) => void;
  onFkMapping?: (edgeId: string) => void;
  onEditGroup?: (groupId: string) => void;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function rectOfNode(node: FlowNode, live?: Point): Rect {
  return {
    x: live?.x ?? node.position.x,
    y: live?.y ?? node.position.y,
    w: node.measured?.width ?? node.width ?? node.data.width,
    h: node.measured?.height ?? node.height ?? node.data.height
  };
}

function sideOf(node: FlowNode, other: Rect, port?: PortSide): PortSide {
  const rect = rectOfNode(node);
  return port ?? nearestSide(rect, rectCenter(other));
}

function labelWidth(text: string): number {
  let width = 0;
  for (const char of text) {
    width += /[\u3000-\u9fff\uff00-\uffef]/.test(char) ? 11 : 6.6;
  }
  return Math.max(28, width + 16);
}

interface HandleDrag {
  edgeId: string;
  /** 被拖动的折点下标；平移线段时同时包含两端的两个折点 */
  indices: number[];
  points: Point[];
  start: Point;
  originals: Point[];
  /** x / y 表示整段沿垂直方向平移，free 表示单点自由拖动 */
  axis: "x" | "y" | "free";
}

export function EdgeLayer(props: EdgeLayerProps): JSX.Element {
  const { doc, selectedEdgeId, onSelectEdge, onWaypoints, onEditLabel, connecting, guides, livePositions, dark, onLabelPlace, connectTargetId, onReconnect, focus, onHoverEdge, onFkMapping } = props;
  const nodes = useNodes<FlowNode>();
  const { screenToFlowPosition } = useReactFlow();
  const [hoveredEdge, setHoveredEdge] = useState<string | null>(null);
  const [drag, setDrag] = useState<HandleDrag | null>(null);
  const dragRef = useRef<HandleDrag | null>(null);
  const [labelDrag, setLabelDrag] = useState<{ edgeId: string; offset: Point } | null>(null);
  const [handleGuides, setHandleGuides] = useState<{ x: number[]; y: number[] }>({
    x: [],
    y: []
  });
  const [reconnect, setReconnect] = useState<{
    edgeId: string;
    end: "from" | "to";
    fixed: Point;
    point: Point;
    targetId: string | null;
  } | null>(null);

  useEffect(() => {
    dragRef.current = drag;
  }, [drag]);

  const nodeMap = new Map(nodes.map((node) => [node.id, node]));

  const routed = new Map<string, RoutedEdge>();
  for (const edge of doc.structure.edges) {
    const sourceNode = nodeMap.get(edge.from.node);
    const targetNode = nodeMap.get(edge.to.node);
    if (!sourceNode || !targetNode) continue;
    const sourceRect = rectOfNode(sourceNode, livePositions?.[sourceNode.id]);
    const targetRect = rectOfNode(targetNode, livePositions?.[targetNode.id]);
    const fromSide = sideOf(sourceNode, targetRect, edge.from.port);
    const toSide = sideOf(targetNode, sourceRect, edge.to.port);
    const waypoints = drag && drag.edgeId === edge.id ? drag.points : edge.waypoints ?? [];
    routed.set(
      edge.id,
      routeEdge({ source: sourceRect, target: targetRect, fromSide, toSide, waypoints })
    );
  }

  const groups = groupBounds(doc);

  const startHandleDrag = (
    event: React.PointerEvent<SVGCircleElement>,
    edge: DiagramEdge,
    handleIndex: number
  ) => {
    event.stopPropagation();
    event.preventDefault();
    const route = routed.get(edge.id);
    if (!route) return;
    const existing = edge.waypoints ?? [];
    const points = existing.length > 0 ? existing.map((p) => ({ ...p })) : [route.interior[handleIndex] ?? route.labelPoint];
    const index = existing.length > 0 ? handleIndex : 0;
    const start = screenToFlowPosition({ x: event.clientX, y: event.clientY });
    const next: HandleDrag = {
      edgeId: edge.id,
      indices: [index],
      points,
      start,
      originals: [points[index]],
      axis: "free"
    };
    setDrag(next);
    dragRef.current = next;
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const applyDragMove = (current: HandleDrag, flow: Point) => {
    let dx = flow.x - current.start.x;
    let dy = flow.y - current.start.y;
    // 线段平移只沿垂直方向移动
    if (current.axis === "x") dy = 0;
    if (current.axis === "y") dx = 0;
    const anchor = current.originals[0];
    let x = snap(anchor.x + dx);
    let y = snap(anchor.y + dy);
    // 折点吸附：靠近其它节点的中心/边时对齐，并给出参考线
    const xs: number[] = [];
    const ys: number[] = [];
    for (const node of nodes) {
      const rect = rectOfNode(node, livePositions?.[node.id]);
      xs.push(rect.x, rect.x + rect.w / 2, rect.x + rect.w);
      ys.push(rect.y, rect.y + rect.h / 2, rect.y + rect.h);
    }
    const tolerance = 5;
    let alignedX: number | null = null;
    if (current.axis !== "y") {
      for (const candidate of xs) {
        if (Math.abs(candidate - x) <= tolerance) alignedX = candidate;
      }
    }
    let alignedY: number | null = null;
    if (current.axis !== "x") {
      for (const candidate of ys) {
        if (Math.abs(candidate - y) <= tolerance) alignedY = candidate;
      }
    }
    if (alignedX !== null) x = alignedX;
    if (alignedY !== null) y = alignedY;
    setHandleGuides({
      x: alignedX === null ? [] : [alignedX],
      y: alignedY === null ? [] : [alignedY]
    });
    const shiftX = x - anchor.x;
    const shiftY = y - anchor.y;
    const points = current.points.map((point, index) => {
      const slot = current.indices.indexOf(index);
      if (slot < 0) return point;
      return {
        x: current.originals[slot].x + shiftX,
        y: current.originals[slot].y + shiftY
      };
    });
    const next = { ...current, points };
    dragRef.current = next;
    setDrag(next);
  };

  const moveHandle = (event: React.PointerEvent<SVGCircleElement>) => {
    const current = dragRef.current;
    if (!current) return;
    applyDragMove(
      current,
      screenToFlowPosition({ x: event.clientX, y: event.clientY })
    );
  };

  /**
   * 在线上拖动：按住某一段时整段沿垂直方向平移，保持正交；
   * 只有紧贴节点的首末段退回「插入单点」的弯曲方式，避免把端点拽离节点。
   */
  const startBend = (
    event: React.PointerEvent<SVGPathElement>,
    edge: DiagramEdge,
    route: RoutedEdge
  ) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    const start = screenToFlowPosition({ x: event.clientX, y: event.clientY });
    const projection = projectOnPolyline(route.points, start);
    const segment = projection.segment;
    const points = route.points;
    const movable = segment > 0 && segment < points.length - 2;
    let begun = false;
    const move = (nativeEvent: PointerEvent) => {
      const flow = screenToFlowPosition({
        x: nativeEvent.clientX,
        y: nativeEvent.clientY
      });
      if (!begun) {
        if (Math.hypot(flow.x - start.x, flow.y - start.y) < 3) return;
        if (movable) {
          const a = points[segment];
          const b = points[segment + 1];
          // 冻结当前整条折线为折点后再平移这一段，避免每次拖动都重新推导拐点、越拖越乱
          const frozen = points.slice(1, -1).map((point) => ({ ...point }));
          const firstIndex = segment - 1;
          const secondIndex = segment;
          const next: HandleDrag = {
            edgeId: edge.id,
            indices: [firstIndex, secondIndex],
            points: frozen,
            start,
            originals: [frozen[firstIndex], frozen[secondIndex]],
            axis: Math.abs(a.x - b.x) < 0.01 ? "x" : "y"
          };
          begun = true;
          dragRef.current = next;
          setDrag(next);
          return;
        }
        // 首末段贴着节点，改为拖动相邻折点；没有折点时只在当前位置插入一次，
        // 反复拖动不会每次都新增折点
        const adjacent =
          segment === 0
            ? route.interior[0]
            : route.interior[route.interior.length - 1];
        const seed = adjacent ?? { x: projection.point.x, y: projection.point.y };
        const inserted = ensureWaypoint(route, edge.waypoints ?? [], seed);
        const point = {
          x: snap(inserted.waypoints[inserted.index].x),
          y: snap(inserted.waypoints[inserted.index].y)
        };
        const next: HandleDrag = {
          edgeId: edge.id,
          indices: [inserted.index],
          points: inserted.waypoints.map((item, index) =>
            index === inserted.index ? point : item
          ),
          start,
          originals: [point],
          axis: "free"
        };
        begun = true;
        dragRef.current = next;
        setDrag(next);
        return;
      }
      const current = dragRef.current;
      if (current) applyDragMove(current, flow);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      if (begun) endHandleDrag();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  const startReconnect = (
    event: React.PointerEvent<SVGCircleElement>,
    edge: DiagramEdge,
    end: "from" | "to",
    own: Point,
    fixed: Point
  ) => {
    event.stopPropagation();
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setReconnect({ edgeId: edge.id, end, fixed, point: own, targetId: null });
    const move = (nativeEvent: PointerEvent) => {
      const point = screenToFlowPosition({
        x: nativeEvent.clientX,
        y: nativeEvent.clientY
      });
      const element = document
        .elementFromPoint(nativeEvent.clientX, nativeEvent.clientY)
        ?.closest(".react-flow__node") as HTMLElement | null;
      const targetId = element?.dataset.id ?? null;
      setReconnect((current) =>
        current && current.edgeId === edge.id ? { ...current, point, targetId } : current
      );
    };
    const up = (nativeEvent: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      setReconnect(null);
      const element = document
        .elementFromPoint(nativeEvent.clientX, nativeEvent.clientY)
        ?.closest(".react-flow__node") as HTMLElement | null;
      const targetId = element?.dataset.id;
      if (!targetId) return;
      const targetNode = nodeMap.get(targetId);
      if (!targetNode) return;
      const other = edge[end === "from" ? "to" : "from"].node;
      if (targetId === other) return;
      const pointer = screenToFlowPosition({
        x: nativeEvent.clientX,
        y: nativeEvent.clientY
      });
      const port = nearestSide(rectOfNode(targetNode), pointer);
      onReconnect(edge.id, end, { nodeId: targetId, port });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };


  const endHandleDrag = () => {
    const current = dragRef.current;
    if (!current) return;
    onWaypoints(current.edgeId, pruneWaypoints(current.points));
    dragRef.current = null;
    setDrag(null);
    setHandleGuides({ x: [], y: [] });
  };

  const selectedEdge = doc.structure.edges.find((edge) => edge.id === selectedEdgeId);
  const selectedRoute = selectedEdge ? routed.get(selectedEdge.id) : undefined;

  return (
    <>
    <svg
      className="edge-layer"
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        width: 1,
        height: 1,
        overflow: "visible",
        pointerEvents: "none"
      }}
    >
      <defs>
        <marker
          id="drawit-arrow"
          viewBox="0 0 8 8"
          refX="7"
          refY="4"
          markerWidth="8"
          markerHeight="8"
          markerUnits="userSpaceOnUse"
          orient="auto"
        >
          <path d="M1 1 L7 4 L1 7 Z" fill="context-stroke" />
        </marker>
        <marker
          id="drawit-arrow-start"
          viewBox="0 0 8 8"
          refX="7"
          refY="4"
          markerWidth="8"
          markerHeight="8"
          markerUnits="userSpaceOnUse"
          orient="auto-start-reverse"
        >
          <path d="M1 1 L7 4 L1 7 Z" fill="context-stroke" />
        </marker>
        <marker
          id="drawit-arrow-sel"
          viewBox="0 0 8 8"
          refX="7"
          refY="4"
          markerWidth="8"
          markerHeight="8"
          markerUnits="userSpaceOnUse"
          orient="auto"
        >
          <path d="M1 1 L7 4 L1 7 Z" fill="var(--sel)" />
        </marker>
      </defs>

      {groups.map((group) => (
        <g key={group.id} className="edge-group">
          <rect
            x={group.x}
            y={group.y}
            width={group.w}
            height={group.h}
            rx={12}
            fill="var(--canvas-bg)"
            fillOpacity={0.35}
            stroke="var(--edge)"
            strokeOpacity={0.55}
            strokeDasharray="5 4"
            strokeWidth={1.2}
            style={{ pointerEvents: "all", cursor: "move" }}
            onPointerDown={(event) => props.onGroupPointerDown(group.id, group.members, event)}
            onDoubleClick={(event) => {
              event.stopPropagation();
              props.onEditGroup?.(group.id);
            }}
          />
          <text
            x={group.x + 12}
            y={group.y + 16}
            fontSize={11}
            fontWeight={600}
            fill="var(--node-text)"
            opacity={0.55}
            style={{ pointerEvents: "none", userSelect: "none" }}
          >
            {group.text}
          </text>
        </g>
      ))}

      {doc.structure.edges.map((edge) => {
        const route = routed.get(edge.id);
        if (!route) return null;
        const selected = selectedEdgeId === edge.id;
        const hovered = hoveredEdge === edge.id;
        const inFocus = focus.active && focus.edgeIds.has(edge.id);
        const dimmed = focus.active && !inFocus;
        const sourceScheme = schemeColors(
          doc.structure.nodes.find((node) => node.id === edge.from.node)?.colorSchemeId ??
            doc.colorSchemeId,
          dark
        );
        const stroke = edge.color ?? sourceScheme.line;
        const baseWidth = edge.width ?? 1.6;
        const lineWidth = selected ? baseWidth + 0.6 : inFocus ? baseWidth + 1 : hovered ? baseWidth + 0.4 : baseWidth;
        const total = polylineLength(route.points);
        const startPoint = pointAlong(route.points, Math.min(30, total / 2));
        const endPoint = pointAlong(route.points, Math.max(total - 30, total / 2));
        const basePoint =
          edge.labelPlace === "start"
            ? startPoint
            : edge.labelPlace === "end"
              ? endPoint
              : route.labelPoint;
        const offset =
          labelDrag?.edgeId === edge.id ? labelDrag.offset : { x: 0, y: 0 };
        const labelPoint = {
          x: basePoint.x + offset.x,
          y: basePoint.y + offset.y
        };
        const existingWaypoints = edge.waypoints ?? [];
        const handles =
          existingWaypoints.length > 0
            ? existingWaypoints
            : route.interior.length > 0
              ? route.interior
              : [route.labelPoint];
        const showHandles = selected || hovered;
        return (
          <g
            key={edge.id}
            className="edge-item"
            data-edge-id={edge.id}
            opacity={dimmed ? 0.4 : 1}
          >
            <path
              d={route.path}
              fill="none"
              stroke="transparent"
              strokeWidth={14}
              style={{ pointerEvents: "stroke", cursor: "pointer" }}
              onPointerEnter={() => {
                setHoveredEdge(edge.id);
                onHoverEdge(edge.id);
              }}
              onPointerLeave={() => {
                setHoveredEdge((current) => (current === edge.id ? null : current));
                onHoverEdge(null);
              }}
              onClick={(event) => {
                event.stopPropagation();
                onSelectEdge(edge.id);
              }}
              onPointerDown={(event) => {
                // 悬停或选中时都可以直接在线上拖动加折点；未选中先选中，便于继续微调
                if (!selected && !hovered) return;
                if (!selected) onSelectEdge(edge.id);
                startBend(event, edge, route);
              }}
              onDoubleClick={(event) => {
                event.stopPropagation();
                if (edge.kind === "fk" && onFkMapping) {
                  onFkMapping(edge.id);
                  return;
                }
                onEditLabel(edge.id, labelPoint);
              }}
            />
            {selected ? (
              // 选中高亮用外发光，线本身保持用户设置的颜色
              <path
                d={route.path}
                fill="none"
                stroke="var(--sel)"
                strokeOpacity={0.16}
                strokeWidth={lineWidth + 4}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray={edge.dashed ? "6 5" : undefined}
                style={{ pointerEvents: "none" }}
              />
            ) : null}
            <path
              d={route.path}
              fill="none"
              stroke={stroke}
              strokeWidth={lineWidth}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={edge.dashed ? "6 5" : undefined}
              markerStart={
                edge.arrowStart ? "url(#drawit-arrow-start)" : undefined
              }
              markerEnd={edge.arrow === false ? undefined : "url(#drawit-arrow)"}
              style={{ pointerEvents: "none" }}
            />
            {edge.label ? (
              <g
                transform={`translate(${labelPoint.x}, ${labelPoint.y})`}
                style={{ pointerEvents: "all", cursor: "grab" }}
                onDoubleClick={(event) => {
                  event.stopPropagation();
                  if (edge.kind === "fk" && onFkMapping) {
                    onFkMapping(edge.id);
                    return;
                  }
                  onEditLabel(edge.id, labelPoint);
                }}
                onPointerEnter={() => {
                  setHoveredEdge(edge.id);
                  onHoverEdge(edge.id);
                }}
                onPointerLeave={() => onHoverEdge(null)}
                onPointerDown={(event) => {
                  if (event.button !== 0) return;
                  event.stopPropagation();
                  event.preventDefault();
                  const start = screenToFlowPosition({
                    x: event.clientX,
                    y: event.clientY
                  });
                  const base = { x: 0, y: 0 };
                  let latest: Point = base;
                  const move = (nativeEvent: PointerEvent) => {
                    const point = screenToFlowPosition({
                      x: nativeEvent.clientX,
                      y: nativeEvent.clientY
                    });
                    latest = {
                      x: snap(base.x + point.x - start.x),
                      y: snap(base.y + point.y - start.y)
                    };
                    setLabelDrag({ edgeId: edge.id, offset: latest });
                  };
                  const up = () => {
                    window.removeEventListener("pointermove", move);
                    window.removeEventListener("pointerup", up);
                    setLabelDrag(null);
                    const dropped = {
                      x: basePoint.x + latest.x,
                      y: basePoint.y + latest.y
                    };
                    const candidates: Array<{
                      place: "middle" | "start" | "end";
                      point: Point;
                    }> = [
                      { place: "middle", point: route.labelPoint },
                      { place: "start", point: startPoint },
                      { place: "end", point: endPoint }
                    ];
                    let best = candidates[0];
                    for (const candidate of candidates) {
                      const bestDistance = Math.hypot(
                        dropped.x - best.point.x,
                        dropped.y - best.point.y
                      );
                      const distance = Math.hypot(
                        dropped.x - candidate.point.x,
                        dropped.y - candidate.point.y
                      );
                      if (distance < bestDistance) best = candidate;
                    }
                    onLabelPlace(edge.id, best.place);
                  };
                  window.addEventListener("pointermove", move);
                  window.addEventListener("pointerup", up, { once: true });
                }}
              >
                <rect
                  x={-labelWidth(edge.label) / 2}
                  y={-10}
                  width={labelWidth(edge.label)}
                  height={20}
                  rx={4}
                  fill="var(--canvas-bg)"
                />
                <text
                  x={0}
                  y={0}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={11}
                  fontWeight={500}
                  fill={sourceScheme.text}
                  style={{ userSelect: "none" }}
                >
                  {edge.label}
                </text>
              </g>
            ) : null}
            {showHandles
              ? handles.map((point, index) => (
                  <circle
                    key={`${edge.id}-h-${index}`}
                    cx={point.x}
                    cy={point.y}
                    r={3.2}
                    fill="var(--canvas-bg)"
                    stroke={sourceScheme.line}
                    strokeWidth={1.2}
                    opacity={0.75}
                    style={{ pointerEvents: "all", cursor: "grab" }}
                    onPointerDown={(event) => startHandleDrag(event, edge, index)}
                    onPointerMove={moveHandle}
                    onPointerUp={endHandleDrag}
                    onPointerCancel={endHandleDrag}
                    onDoubleClick={(event) => {
                      event.stopPropagation();
                      if (!edge.waypoints || edge.waypoints.length === 0) return;
                      onWaypoints(
                        edge.id,
                        edge.waypoints.filter((_, waypointIndex) => waypointIndex !== index)
                      );
                    }}
                  />
                ))
              : null}
            {selected || hovered
              ? (() => {
                  const first = route.points[0];
                  const last = route.points[route.points.length - 1];
                  const interactive = selected;
                  return (
                    <>
                      <circle
                        cx={first.x}
                        cy={first.y}
                        r={4}
                        fill="var(--canvas-bg)"
                        stroke="var(--sel)"
                        strokeWidth={1.6}
                        style={{
                          pointerEvents: interactive ? "all" : "none",
                          cursor: "crosshair"
                        }}
                        onPointerDown={(event) =>
                          startReconnect(event, edge, "from", first, last)
                        }
                      />
                      <circle
                        cx={last.x}
                        cy={last.y}
                        r={4}
                        fill="var(--canvas-bg)"
                        stroke="var(--sel)"
                        strokeWidth={1.6}
                        style={{
                          pointerEvents: interactive ? "all" : "none",
                          cursor: "crosshair"
                        }}
                        onPointerDown={(event) =>
                          startReconnect(event, edge, "to", last, first)
                        }
                      />
                    </>
                  );
                })()
              : null}
          </g>
        );
      })}

      {connecting
        ? (() => {
            const node = nodeMap.get(connecting.nodeId);
            if (!node) return null;
            const sourceRect = rectOfNode(node, livePositions?.[node.id]);
            const targetNode = connectTargetId ? nodeMap.get(connectTargetId) : null;
            const targetRect = targetNode
              ? rectOfNode(targetNode, livePositions?.[targetNode.id])
              : { x: connecting.point.x, y: connecting.point.y, w: 0, h: 0 };
            // 悬停到目标节点时按落点取最近边；悬空时按拖拽方向决定进入边，
            // 保证预览与实际连上后的走线一致。
            let toSide: PortSide;
            if (targetNode) {
              toSide = nearestSide(targetRect, connecting.point);
            } else {
              const anchor = anchorOf(sourceRect, connecting.side);
              const dx = connecting.point.x - anchor.x;
              const dy = connecting.point.y - anchor.y;
              toSide =
                Math.abs(dx) >= Math.abs(dy)
                  ? dx >= 0
                    ? "left"
                    : "right"
                  : dy >= 0
                    ? "top"
                    : "bottom";
            }
            const preview = routeEdge({
              source: sourceRect,
              target: targetRect,
              fromSide: connecting.side,
              toSide,
              waypoints: []
            });
            return (
              <path
                d={preview.path}
                fill="none"
                stroke="var(--sel)"
                strokeWidth={1.6}
                strokeDasharray="6 4"
                markerEnd="url(#drawit-arrow-sel)"
                style={{ pointerEvents: "none" }}
              />
            );
          })()
        : null}

      {[connectTargetId, reconnect?.targetId ?? null].map((targetId, index) => {
        if (!targetId) return null;
        const node = nodeMap.get(targetId);
        if (!node) return null;
        const rect = rectOfNode(node, livePositions?.[node.id]);
        return (
          <rect
            key={`target-${index}-${targetId}`}
            x={rect.x - 3}
            y={rect.y - 3}
            width={rect.w + 6}
            height={rect.h + 6}
            rx={12}
            fill="var(--sel)"
            fillOpacity={0.06}
            stroke="var(--sel)"
            strokeWidth={1.6}
            strokeDasharray="6 4"
            style={{ pointerEvents: "none" }}
          />
        );
      })}

      {reconnect
        ? (() => {
            const edge = doc.structure.edges.find(
              (item) => item.id === reconnect.edgeId
            );
            if (!edge) return null;
            const fixedNode = nodeMap.get(
              reconnect.end === "from" ? edge.to.node : edge.from.node
            );
            if (!fixedNode) return null;
            const fixedRect = rectOfNode(
              fixedNode,
              livePositions?.[fixedNode.id]
            );
            const freeRect = {
              x: reconnect.point.x,
              y: reconnect.point.y,
              w: 0,
              h: 0
            };
            const fixedPort =
              reconnect.end === "from" ? edge.to.port : edge.from.port;
            const fixedSide =
              fixedPort ?? nearestSide(fixedRect, reconnect.point);
            const freePort =
              reconnect.end === "from" ? edge.from.port : edge.to.port;
            const freeSide =
              freePort ?? nearestSide(freeRect, anchorOf(fixedRect, fixedSide));
            const preview =
              reconnect.end === "from"
                ? routeEdge({
                    source: freeRect,
                    target: fixedRect,
                    fromSide: freeSide,
                    toSide: fixedSide,
                    waypoints: edge.waypoints ?? []
                  })
                : routeEdge({
                    source: fixedRect,
                    target: freeRect,
                    fromSide: fixedSide,
                    toSide: freeSide,
                    waypoints: edge.waypoints ?? []
                  });
            return (
              <path
                d={preview.path}
                fill="none"
                stroke="var(--sel)"
                strokeWidth={1.6}
                strokeDasharray="6 4"
                style={{ pointerEvents: "none" }}
              />
            );
          })()
        : null}

      {handleGuides.x.map((x) => (
        <line
          key={`hgx-${x}`}
          x1={x}
          y1={-20000}
          x2={x}
          y2={20000}
          stroke="var(--sel)"
          strokeWidth={1}
          strokeDasharray="4 4"
          opacity={0.75}
          style={{ pointerEvents: "none" }}
        />
      ))}
      {handleGuides.y.map((y) => (
        <line
          key={`hgy-${y}`}
          x1={-20000}
          y1={y}
          x2={20000}
          y2={y}
          stroke="var(--sel)"
          strokeWidth={1}
          strokeDasharray="4 4"
          opacity={0.75}
          style={{ pointerEvents: "none" }}
        />
      ))}

      {guides.x.map((x) => (
        <line
          key={`gx-${x}`}
          x1={x}
          y1={-20000}
          x2={x}
          y2={20000}
          stroke="var(--sel)"
          strokeWidth={1}
          strokeDasharray="4 4"
          opacity={0.75}
          style={{ pointerEvents: "none" }}
        />
      ))}
      {guides.y.map((y) => (
        <line
          key={`gy-${y}`}
          x1={-20000}
          y1={y}
          x2={20000}
          y2={y}
          stroke="var(--sel)"
          strokeWidth={1}
          strokeDasharray="4 4"
          opacity={0.75}
          style={{ pointerEvents: "none" }}
        />
      ))}

      {guides.spacing.map((guide, index) => {
        const horizontal = guide.orientation === "h";
        const mid = (guide.from + guide.to) / 2;
        const ticks = horizontal
          ? `M ${guide.from} ${guide.at - 4} V ${guide.at + 4} M ${guide.to} ${guide.at - 4} V ${guide.at + 4}`
          : `M ${guide.at - 4} ${guide.from} H ${guide.at + 4} M ${guide.at - 4} ${guide.to} H ${guide.at + 4}`;
        return (
          <g key={`sp-${index}`} style={{ pointerEvents: "none" }}>
            <line
              x1={horizontal ? guide.from : guide.at}
              y1={horizontal ? guide.at : guide.from}
              x2={horizontal ? guide.to : guide.at}
              y2={horizontal ? guide.at : guide.to}
              stroke="var(--sel)"
              strokeWidth={1}
              strokeDasharray="3 3"
              opacity={0.9}
            />
            <path d={ticks} stroke="var(--sel)" strokeWidth={1} opacity={0.9} />
            <text
              x={horizontal ? mid : guide.at + 5}
              y={horizontal ? guide.at - 6 : mid + 3}
              fontSize={9}
              fill="var(--sel)"
              textAnchor={horizontal ? "middle" : "start"}
              style={{ userSelect: "none" }}
            >
              {guide.gap}
            </text>
          </g>
        );
      })}
    </svg>
    {selectedRoute && selectedEdge ? (
      (() => {
        const overlayScheme = schemeColors(
          doc.structure.nodes.find((node) => node.id === selectedEdge.from.node)
            ?.colorSchemeId ?? doc.colorSchemeId,
          dark
        );
        const overlayStroke = selectedEdge.color ?? overlayScheme.line;
        const overlayWidth = (selectedEdge.width ?? 1.6) + 0.6;
        return (
          <svg
            className="edge-overlay"
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              width: 1,
              height: 1,
              overflow: "visible",
              pointerEvents: "none",
              zIndex: 1000
            }}
          >
            <path
              d={selectedRoute.path}
              fill="none"
              stroke="var(--sel)"
              strokeOpacity={0.16}
              strokeWidth={overlayWidth + 4}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={selectedEdge.dashed ? "6 5" : undefined}
            />
            <path
              d={selectedRoute.path}
              fill="none"
              stroke={overlayStroke}
              strokeWidth={overlayWidth}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={selectedEdge.dashed ? "6 5" : undefined}
              markerStart={selectedEdge.arrowStart ? "url(#drawit-arrow-start)" : undefined}
              markerEnd={selectedEdge.arrow === false ? undefined : "url(#drawit-arrow)"}
            />
          </svg>
        );
      })()
    ) : null}
    </>
  );
}
