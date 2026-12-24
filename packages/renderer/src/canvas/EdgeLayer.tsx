import { useEffect, useRef, useState } from "react";
import { useNodes, useReactFlow } from "@xyflow/react";
import { groupBounds, snap, type DiagramDoc, type DiagramEdge, type Point, type PortSide } from "@drawit/core";
import { nearestSide, rectCenter } from "../geometry";
import { routeEdge, type RoutedEdge } from "../routing";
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
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function rectOfNode(node: FlowNode): Rect {
  return {
    x: node.position.x,
    y: node.position.y,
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
  index: number;
  points: Point[];
  start: Point;
  original: Point;
}

export function EdgeLayer(props: EdgeLayerProps): JSX.Element {
  const { doc, selectedEdgeId, onSelectEdge, onWaypoints, onEditLabel, connecting, guides } = props;
  const nodes = useNodes<FlowNode>();
  const { screenToFlowPosition } = useReactFlow();
  const [hoveredEdge, setHoveredEdge] = useState<string | null>(null);
  const [drag, setDrag] = useState<HandleDrag | null>(null);
  const dragRef = useRef<HandleDrag | null>(null);

  useEffect(() => {
    dragRef.current = drag;
  }, [drag]);

  const nodeMap = new Map(nodes.map((node) => [node.id, node]));

  const routed = new Map<string, RoutedEdge>();
  for (const edge of doc.structure.edges) {
    const sourceNode = nodeMap.get(edge.from.node);
    const targetNode = nodeMap.get(edge.to.node);
    if (!sourceNode || !targetNode) continue;
    const sourceRect = rectOfNode(sourceNode);
    const targetRect = rectOfNode(targetNode);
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
      index,
      points,
      start,
      original: points[index]
    };
    setDrag(next);
    dragRef.current = next;
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const moveHandle = (event: React.PointerEvent<SVGCircleElement>) => {
    const current = dragRef.current;
    if (!current) return;
    const flow = screenToFlowPosition({ x: event.clientX, y: event.clientY });
    const dx = flow.x - current.start.x;
    const dy = flow.y - current.start.y;
    const point = {
      x: snap(current.original.x + dx),
      y: snap(current.original.y + dy)
    };
    const points = current.points.map((p, index) => (index === current.index ? point : p));
    const next = { ...current, points };
    dragRef.current = next;
    setDrag(next);
  };

  const endHandleDrag = () => {
    const current = dragRef.current;
    if (!current) return;
    onWaypoints(current.edgeId, current.points);
    dragRef.current = null;
    setDrag(null);
  };

  return (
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
          <path d="M1 1 L7 4 L1 7 Z" fill="var(--edge)" />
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
        const stroke = selected ? "var(--sel)" : "var(--edge)";
        const existingWaypoints = edge.waypoints ?? [];
        const handles =
          existingWaypoints.length > 0
            ? existingWaypoints
            : route.interior.length > 0
              ? route.interior
              : [route.labelPoint];
        const showHandles = selected || hovered;
        return (
          <g key={edge.id} className="edge-item" data-edge-id={edge.id}>
            <path
              d={route.path}
              fill="none"
              stroke="transparent"
              strokeWidth={14}
              style={{ pointerEvents: "stroke", cursor: "pointer" }}
              onPointerEnter={() => setHoveredEdge(edge.id)}
              onPointerLeave={() => setHoveredEdge((current) => (current === edge.id ? null : current))}
              onClick={(event) => {
                event.stopPropagation();
                onSelectEdge(edge.id);
              }}
            />
            <path
              d={route.path}
              fill="none"
              stroke={stroke}
              strokeWidth={selected ? 2 : 1.6}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={edge.dashed ? "6 5" : undefined}
              markerEnd={
                edge.arrow === false
                  ? undefined
                  : `url(#${selected ? "drawit-arrow-sel" : "drawit-arrow"})`
              }
              style={{ pointerEvents: "none" }}
            />
            {edge.label ? (
              <g
                transform={`translate(${route.labelPoint.x}, ${route.labelPoint.y})`}
                style={{ pointerEvents: "all", cursor: "text" }}
                onDoubleClick={(event) => {
                  event.stopPropagation();
                  onEditLabel(edge.id, route.labelPoint);
                }}
                onPointerEnter={() => setHoveredEdge(edge.id)}
              >
                <rect
                  x={-labelWidth(edge.label) / 2}
                  y={-10}
                  width={labelWidth(edge.label)}
                  height={20}
                  rx={10}
                  fill="var(--label-bg, var(--node-bg))"
                  stroke="var(--node-border)"
                  strokeWidth={1}
                />
                <text
                  x={0}
                  y={0}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={10.5}
                  fontWeight={600}
                  fill="var(--node-text)"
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
                    r={4.5}
                    fill="var(--node-bg)"
                    stroke="var(--sel)"
                    strokeWidth={1.5}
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
          </g>
        );
      })}

      {connecting
        ? (() => {
            const node = nodeMap.get(connecting.nodeId);
            if (!node) return null;
            const rect = rectOfNode(node);
            const anchor = {
              x:
                connecting.side === "left"
                  ? rect.x
                  : connecting.side === "right"
                    ? rect.x + rect.w
                    : rect.x + rect.w / 2,
              y:
                connecting.side === "top"
                  ? rect.y
                  : connecting.side === "bottom"
                    ? rect.y + rect.h
                    : rect.y + rect.h / 2
            };
            return (
              <path
                d={`M ${anchor.x} ${anchor.y} L ${connecting.point.x} ${connecting.point.y}`}
                fill="none"
                stroke="var(--sel)"
                strokeWidth={1.6}
                strokeDasharray="6 4"
                style={{ pointerEvents: "none" }}
              />
            );
          })()
        : null}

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
  );
}
