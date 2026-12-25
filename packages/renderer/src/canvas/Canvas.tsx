import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState
} from "react";
import {
  Background,
  BackgroundVariant,
  ReactFlow,
  ReactFlowProvider,
  ViewportPortal,
  applyNodeChanges,
  useReactFlow,
  type NodeChange,
  type OnNodeDrag
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  addEdge,
  addNode,
  cloneValue,
  createEntityAt,
  createEntityNode,
  createShapeNode,
  defaultColumn,
  deleteEdges,
  deleteNodes,
  docDefaultSchema,
  docDialect,
  docViewMode,
  duplicateNodes,
  entityCardSize,
  entityNaturalKey,
  fkColumnsOf,
  groupBounds,
  groupNodes,
  isEntityNode,
  moveNodes,
  nodeSize,
  renameColumn,
  renameEntity,
  renameGroup,
  schemeColors,
  setEdgeLabelPlace,
  setEdgeWaypoints,
  setFkRefs,
  setNodeSize,
  SHAPE_LABELS,
  snap,
  suggestFkMapping,
  uid,
  updateEdge,
  type CommitOptions,
  type DiagramDoc,
  type DiagramEdge,
  type DiagramNode,
  type DocRecipe,
  type EntityData,
  type Point,
  type PortSide,
  type ShapeType,
  type Viewport
} from "@drawit/core";
import { EdgeLayer, type ConnectingState } from "./EdgeLayer";
import { EntityNode } from "./EntityNode";
import { NodeView } from "./NodeView";
import { SelectionToolbar } from "./SelectionToolbar";
import { nearestSide, rectCenter } from "../geometry";
import { autoRouteWaypoints } from "../routing";
import { snapPosition, type SnapGuides } from "./snapping";
import type { DNodeData, FlowNode, Selection } from "./types";

export interface CanvasProps {
  doc: DiagramDoc;
  tool: "select" | "edge" | "text";
  zoomKey: string;
  dark: boolean;
  style?: React.CSSProperties;
  onCommit: (recipe: DocRecipe, options?: CommitOptions) => void;
  onViewportChange: (viewport: Viewport) => void;
  onSelectionChange: (selection: Selection) => void;
  onNotice?: (message: string, error?: boolean) => void;
  onImportDdl?: () => void;
  onFkMapping?: (edgeId: string) => void;
}

export interface CanvasHandle {
  addShapeAtCenter: (type: string) => void;
  selectAll: () => void;
  clearSelection: () => void;
  fitView: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
  deleteSelection: () => void;
  duplicateSelection: () => void;
  copySelection: () => void;
  cutSelection: () => void;
  paste: () => void;
  editSelectedText: () => void;
  hasSelection: () => boolean;
  focusNode: (id: string) => void;
  /** 自动调整连线：绕开节点重新布线，返回处理的连线数 */
  autoRouteEdges: () => number;
}

const nodeTypes = { dnode: NodeView, entity: EntityNode };

interface Clipboard {
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  positions: Record<string, Point>;
}

function rectOfNode(node: FlowNode) {
  return {
    x: node.position.x,
    y: node.position.y,
    w: node.measured?.width ?? node.width ?? node.data.width,
    h: node.measured?.height ?? node.height ?? node.data.height
  };
}

const QUICK_SHAPES: ShapeType[] = [
  "rect",
  "round",
  "decision",
  "pill",
  "text",
  "server",
  "container",
  "database",
  "gateway"
];

function uniqueEntityTable(doc: DiagramDoc, base = "新建表"): { schema?: string; table: string } {
  const schema = docDefaultSchema(doc);
  const exists = (table: string) =>
    doc.structure.nodes.some(
      (node) =>
        isEntityNode(node) &&
        entityNaturalKey({ schema, table }) === node.id
    );
  if (!exists(base)) return { schema, table: base };
  let index = 2;
  while (exists(`${base}${index}`)) index += 1;
  return { schema, table: `${base}${index}` };
}

function ShapeIcon({ type }: { type: ShapeType }): JSX.Element {
  if (type === "decision") {
    return (
      <svg viewBox="0 0 30 22" fill="none" stroke="currentColor" strokeWidth="1.5">
        <path d="M15 2.5 27.5 11 15 19.5 2.5 11Z" />
      </svg>
    );
  }
  if (type === "pill") {
    return (
      <svg viewBox="0 0 30 22" fill="none" stroke="currentColor" strokeWidth="1.5">
        <rect x="3" y="5.5" width="24" height="11" rx="5.5" />
      </svg>
    );
  }
  if (type === "text") {
    return (
      <svg viewBox="0 0 30 22" fill="none" stroke="currentColor" strokeWidth="1.5">
        <path d="M6 6h18M6 11h14M6 16h9" />
      </svg>
    );
  }
  if (type === "server") {
    return (
      <svg viewBox="0 0 30 22" fill="none" stroke="currentColor" strokeWidth="1.5">
        <rect x="6" y="3" width="18" height="7" rx="1.5" />
        <rect x="6" y="12" width="18" height="7" rx="1.5" />
        <path d="M9 6.5h.01M9 15.5h.01" />
      </svg>
    );
  }
  if (type === "container") {
    return (
      <svg viewBox="0 0 30 22" fill="none" stroke="currentColor" strokeWidth="1.5">
        <rect x="4" y="4" width="22" height="6" rx="1.5" />
        <rect x="4" y="12" width="22" height="6" rx="1.5" />
        <path d="M15 4v14" />
      </svg>
    );
  }
  if (type === "database") {
    return (
      <svg viewBox="0 0 30 22" fill="none" stroke="currentColor" strokeWidth="1.5">
        <ellipse cx="15" cy="6" rx="9" ry="3" />
        <path d="M6 6v10c0 1.7 4 3 9 3s9-1.3 9-3V6" />
        <path d="M6 11c0 1.7 4 3 9 3s9-1.3 9-3" />
      </svg>
    );
  }
  if (type === "gateway") {
    return (
      <svg viewBox="0 0 30 22" fill="none" stroke="currentColor" strokeWidth="1.5">
        <rect x="4" y="7" width="22" height="8" rx="4" />
        <path d="M10 11h10M17 8l3 3-3 3" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 30 22" fill="none" stroke="currentColor" strokeWidth="1.5">
      <rect
        x={type === "round" ? 3 : 4}
        y={type === "round" ? 4.5 : 5}
        width={type === "round" ? 24 : 22}
        height={type === "round" ? 13 : 12}
        rx={type === "round" ? 4 : 1.5}
      />
    </svg>
  );
}

interface CanvasInnerProps extends CanvasProps {
  innerRef: React.Ref<CanvasHandle>;
}

function CanvasInner(props: CanvasInnerProps): JSX.Element {
  const { doc, tool, zoomKey, dark, innerRef } = props;
  const rf = useReactFlow<FlowNode>();
  const [nodes, setNodes] = useState<FlowNode[]>([]);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [connecting, setConnecting] = useState<ConnectingState | null>(null);
  const [connectTargetId, setConnectTargetId] = useState<string | null>(null);
  const [guides, setGuides] = useState<SnapGuides>({ x: [], y: [], spacing: [] });
  const [livePositions, setLivePositions] = useState<Record<string, Point> | null>(null);
  const [quickAdd, setQuickAdd] = useState<{
    screen: Point;
    flow: Point;
    from: string;
    side: PortSide;
  } | null>(null);
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [labelEditor, setLabelEditor] = useState<{
    edgeId: string;
    value: string;
    x: number;
    y: number;
  } | null>(null);
  const [groupEditor, setGroupEditor] = useState<{
    groupId: string;
    value: string;
    x: number;
    y: number;
  } | null>(null);
  const [zoom, setZoom] = useState(doc.viewport.zoom);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);

  const hostRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const dragSingleRef = useRef(true);
  const pendingSelectRef = useRef<string[] | null>(null);
  const clipboardRef = useRef<Clipboard | null>(null);
  const connectingCleanupRef = useRef<(() => void) | null>(null);
  const commitRef = useRef(props.onCommit);
  const selectionChangeRef = useRef(props.onSelectionChange);
  const viewportChangeRef = useRef(props.onViewportChange);
  commitRef.current = props.onCommit;
  selectionChangeRef.current = props.onSelectionChange;
  viewportChangeRef.current = props.onViewportChange;

  const commit = useCallback((recipe: DocRecipe, options?: CommitOptions) => {
    commitRef.current(recipe, options);
  }, []);

  const notice = useCallback(
    (message: string, error = false) => props.onNotice?.(message, error),
    [props.onNotice]
  );

  const viewMode = docViewMode(doc);
  const overview = zoom < 0.5;

  /** 悬浮节点或连线时，高亮关联外键关系，其余淡化 */
  const focus = useMemo(() => {
    const nodeIds = new Set<string>();
    const edgeIds = new Set<string>();
    const center = hoveredNodeId ?? null;
    if (center) {
      nodeIds.add(center);
      for (const edge of doc.structure.edges) {
        if (edge.kind !== "fk") continue;
        if (edge.from.node === center) {
          edgeIds.add(edge.id);
          nodeIds.add(edge.to.node);
        } else if (edge.to.node === center) {
          edgeIds.add(edge.id);
          nodeIds.add(edge.from.node);
        }
      }
      return { active: true, nodeIds, edgeIds };
    }
    if (hoveredEdgeId) {
      const edge = doc.structure.edges.find((item) => item.id === hoveredEdgeId);
      if (edge) {
        nodeIds.add(edge.from.node);
        nodeIds.add(edge.to.node);
        edgeIds.add(edge.id);
        return { active: true, nodeIds, edgeIds };
      }
    }
    return { active: false, nodeIds, edgeIds };
  }, [doc, hoveredEdgeId, hoveredNodeId]);

  const renameEntitySafe = useCallback(
    (nodeId: string, next: { schema?: string; table: string }) => {
      const table = next.table.trim();
      if (!table) {
        notice("表名不能为空", true);
        return false;
      }
      const key = entityNaturalKey({ schema: next.schema?.trim() || undefined, table });
      if (doc.structure.nodes.some((node) => node.id !== nodeId && node.id === key)) {
        notice(`已存在同名实体：${key}`, true);
        return false;
      }
      commit((draft) => renameEntity(draft, nodeId, { schema: next.schema, table }));
      return true;
    },
    [commit, doc, notice]
  );

  const renameColumnSafe = useCallback(
    (nodeId: string, index: number, name: string) => {
      const node = doc.structure.nodes.find((item) => item.id === nodeId);
      if (!node || !isEntityNode(node)) return false;
      const data = node.data;
      const trimmed = name.trim();
      if (!trimmed) {
        notice("字段名不能为空", true);
        return false;
      }
      if (data.columns.some((column, i) => i !== index && column.name === trimmed)) {
        notice(`字段名已存在：${trimmed}`, true);
        return false;
      }
      commit((draft) => renameColumn(draft, nodeId, index, trimmed));
      return true;
    },
    [commit, doc, notice]
  );

  const startConnect = useCallback(
    (nodeId: string, side: PortSide, event: React.PointerEvent) => {
      event.stopPropagation();
      event.preventDefault();
      const start = rf.screenToFlowPosition({ x: event.clientX, y: event.clientY });
      setConnecting({ nodeId, side, point: start });

      const move = (nativeEvent: PointerEvent) => {
        const point = rf.screenToFlowPosition({
          x: nativeEvent.clientX,
          y: nativeEvent.clientY
        });
        setConnecting((current) => (current ? { ...current, point } : current));
        const element = document
          .elementFromPoint(nativeEvent.clientX, nativeEvent.clientY)
          ?.closest(".react-flow__node") as HTMLElement | null;
        const hovered = element?.dataset.id;
        setConnectTargetId(hovered && hovered !== nodeId ? hovered : null);
      };

      const startScreen = { x: event.clientX, y: event.clientY };
      const up = (nativeEvent: PointerEvent) => {
        cleanup();
        setConnectTargetId(null);
        const element = document
          .elementFromPoint(nativeEvent.clientX, nativeEvent.clientY)
          ?.closest(".react-flow__node") as HTMLElement | null;
        const targetId = element?.dataset.id;
        setConnecting(null);
        const dropPoint = rf.screenToFlowPosition({
          x: nativeEvent.clientX,
          y: nativeEvent.clientY
        });
        if (!targetId || targetId === nodeId) {
          const distance = Math.hypot(
            nativeEvent.clientX - startScreen.x,
            nativeEvent.clientY - startScreen.y
          );
          if (distance > 16 && doc.kind !== "datamodel") {
            setQuickAdd({
              screen: { x: nativeEvent.clientX, y: nativeEvent.clientY },
              flow: dropPoint,
              from: nodeId,
              side
            });
          }
          return;
        }
        const targetNode = rf.getNode(targetId);
        if (!targetNode) return;
        const targetRect = rectOfNode(targetNode);
        const toSide = nearestSide(targetRect, dropPoint);
        const sourceNode = doc.structure.nodes.find((item) => item.id === nodeId);
        const targetData = doc.structure.nodes.find((item) => item.id === targetId);
        const fkPair =
          isEntityNode(sourceNode) && isEntityNode(targetData)
            ? { child: sourceNode.data, parent: targetData.data }
            : null;
        const matched = fkPair ? suggestFkMapping(fkPair.child, fkPair.parent) : [];
        commit((draft) => {
          const edgeId = addEdge(draft, {
            from: nodeId,
            fromPort: side,
            to: targetId,
            toPort: toSide
          });
          if (!edgeId || !fkPair) return;
          const edge = draft.structure.edges.find((item) => item.id === edgeId);
          if (!edge) return;
          edge.kind = "fk";
          edge.fkRefs = matched;
          const oneToOne =
            matched.length > 0 &&
            matched.every((ref) => {
              const column = fkPair.child.columns.find((item) => item.name === ref.fromColumn);
              return Boolean(column && (column.unique || column.pk));
            });
          edge.label = oneToOne ? "1:1" : "1:N";
        });
        if (fkPair && matched.length > 0) {
          notice(`已自动匹配 ${matched.length} 条字段映射，可在外键属性中修改`);
        } else if (fkPair) {
          notice("未自动匹配到字段映射，请在属性面板补充", true);
        }
      };

      const cleanup = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", up);
        connectingCleanupRef.current = null;
      };

      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", up);
      connectingCleanupRef.current = cleanup;
    },
    [commit, doc, notice, rf]
  );

  const handleResize = useCallback(
    (nodeId: string, width: number, height: number) => {
      commit((draft) => {
        const node = draft.structure.nodes.find((item) => item.id === nodeId);
        if (!node) return;
        if (isEntityNode(node)) {
          const next = entityCardSize({ data: node.data, size: { w: width, h: height } });
          setNodeSize(draft, nodeId, next);
          return;
        }
        setNodeSize(draft, nodeId, { w: width, h: height });
      });
    },
    [commit]
  );

  const handleEditingDone = useCallback(() => setEditingNodeId(null), []);

  useEffect(() => {
    if (draggingRef.current) return;
    setNodes((previous) => {
      const selected = pendingSelectRef.current
        ? new Set(pendingSelectRef.current)
        : new Set(previous.filter((node) => node.selected).map((node) => node.id));
      pendingSelectRef.current = null;
      return doc.structure.nodes.map((node) => {
        const size = isEntityNode(node) ? entityCardSize(node) : nodeSize(node);
        const kind = isEntityNode(node) ? "entity" : "dnode";
        const data: DNodeData = {
          node,
          width: size.w,
          height: size.h,
          editing: editingNodeId === node.id,
          colors: schemeColors(node.colorSchemeId ?? doc.colorSchemeId, dark),
          viewMode,
          overview,
          dimmed: focus.active && !focus.nodeIds.has(node.id),
          fkColumns: isEntityNode(node) ? Array.from(fkColumnsOf(doc, node.id)) : [],
          onCommit: commit,
          onStartConnect: startConnect,
          onEditingDone: handleEditingDone,
          onResize: handleResize,
          onRenameEntity: renameEntitySafe,
          onRenameColumn: renameColumnSafe,
          onNotice: notice
        };
        return {
          id: node.id,
          type: kind,
          position: doc.layout.positions[node.id] ?? { x: 0, y: 0 },
          width: size.w,
          height: size.h,
          selected: selected.has(node.id),
          data
        };
      });
    });
  }, [
    doc,
    editingNodeId,
    commit,
    startConnect,
    handleEditingDone,
    handleResize,
    dark,
    viewMode,
    overview,
    focus,
    renameEntitySafe,
    renameColumnSafe,
    notice
  ]);

  useEffect(() => {
    if (connectingCleanupRef.current) connectingCleanupRef.current();
    setConnecting(null);
  }, [tool]);

  const selectedIds = useMemo(
    () => nodes.filter((node) => node.selected).map((node) => node.id),
    [nodes]
  );
  const selectionKey = `${selectedIds.join(",")}|${selectedEdgeId ?? ""}`;

  const toolbarInfo = useMemo(() => {
    if (selectedEdgeId) {
      const edge = doc.structure.edges.find((item) => item.id === selectedEdgeId);
      if (!edge) return null;
      const fromNode = doc.structure.nodes.find((node) => node.id === edge.from.node);
      const toNode = doc.structure.nodes.find((node) => node.id === edge.to.node);
      if (!fromNode || !toNode) return null;
      const fromPos = livePositions?.[fromNode.id] ?? doc.layout.positions[fromNode.id];
      const toPos = livePositions?.[toNode.id] ?? doc.layout.positions[toNode.id];
      if (!fromPos || !toPos) return null;
      const fromSize = nodeSize(fromNode);
      const toSize = nodeSize(toNode);
      return {
        mode: "edge" as const,
        edge,
        anchor: {
          x: (fromPos.x + fromSize.w / 2 + toPos.x + toSize.w / 2) / 2,
          y: (fromPos.y + fromSize.h / 2 + toPos.y + toSize.h / 2) / 2 - 14
        }
      };
    }
    if (selectedIds.length > 1) {
      const rects = selectedIds
        .map((id) => {
          const node = doc.structure.nodes.find((item) => item.id === id);
          const position = livePositions?.[id] ?? doc.layout.positions[id];
          if (!node || !position) return null;
          const size = nodeSize(node);
          return { x: position.x, y: position.y, w: size.w, h: size.h };
        })
        .filter((rect): rect is { x: number; y: number; w: number; h: number } => Boolean(rect));
      if (rects.length === 0) return null;
      const left = Math.min(...rects.map((rect) => rect.x));
      const top = Math.min(...rects.map((rect) => rect.y));
      const right = Math.max(...rects.map((rect) => rect.x + rect.w));
      return {
        mode: "multi" as const,
        edge: null,
        anchor: { x: (left + right) / 2, y: top - 16 }
      };
    }
    if (selectedIds.length === 1) {
      const node = doc.structure.nodes.find((item) => item.id === selectedIds[0]);
      if (!node) return null;
      const position = livePositions?.[node.id] ?? doc.layout.positions[node.id];
      if (!position) return null;
      const size = nodeSize(node);
      return {
        mode: "node" as const,
        edge: null,
        anchor: { x: position.x + size.w / 2, y: position.y - 16 }
      };
    }
    return null;
  }, [doc, livePositions, selectedEdgeId, selectedIds]);

  useEffect(() => {
    selectionChangeRef.current({
      nodes: selectedIds,
      edges: selectedEdgeId ? [selectedEdgeId] : []
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectionKey]);

  const handleNodesChange = useCallback((changes: NodeChange<FlowNode>[]) => {
    setNodes((previous) => applyNodeChanges(changes, previous));
  }, []);

  const handleNodeDragStart = useCallback(() => {
    draggingRef.current = true;
    dragSingleRef.current = nodes.filter((node) => node.selected).length <= 1;
  }, [nodes]);

  const handleNodeDrag = useCallback<OnNodeDrag<FlowNode>>(
    (_event, node) => {
      const live: Record<string, Point> = {};
      for (const item of rf.getNodes()) live[item.id] = item.position;
      setLivePositions(live);
      if (!dragSingleRef.current) return;
      const size = nodeSize(node.data.node);
      const others = doc.structure.nodes
        .filter((item) => item.id !== node.id)
        .map((item) => {
          const position = doc.layout.positions[item.id] ?? { x: 0, y: 0 };
          const otherSize = nodeSize(item);
          return { x: position.x, y: position.y, w: otherSize.w, h: otherSize.h };
        });
      const result = snapPosition(node.position, size, others);
      setGuides(result.guides);
      if (
        result.position.x !== node.position.x ||
        result.position.y !== node.position.y
      ) {
        setNodes((previous) =>
          previous.map((item) =>
            item.id === node.id ? { ...item, position: result.position } : item
          )
        );
      }
    },
    [doc, rf]
  );

  const handleNodeDragStop = useCallback<OnNodeDrag<FlowNode>>(
    (_event, node, dragged) => {
      draggingRef.current = false;
      dragSingleRef.current = true;
      setGuides({ x: [], y: [], spacing: [] });
      const list = dragged && dragged.length > 0 ? dragged : [node];
      const positions: Record<string, Point> = {};
      for (const item of list) {
        positions[item.id] = {
          x: Math.round(item.position.x),
          y: Math.round(item.position.y)
        };
      }
      if (Object.keys(positions).length > 0) {
        commit((draft) => moveNodes(draft, positions, { pin: true }));
      }
      window.setTimeout(() => setLivePositions(null), 80);
    },
    [commit]
  );

  const createShape = useCallback(
    (type: string, center: Point, edit = false) => {
      const node = createShapeNode(type, "");
      const size = nodeSize(node);
      const position = {
        x: snap(center.x - size.w / 2),
        y: snap(center.y - size.h / 2)
      };
      pendingSelectRef.current = [node.id];
      if (edit) setEditingNodeId(node.id);
      commit((draft) => addNode(draft, node, position));
    },
    [commit]
  );

  const createEntity = useCallback(
    (center: Point) => {
      const dialect = docDialect(doc);
      const { schema, table } = uniqueEntityTable(doc);
      const data: EntityData = {
        schema,
        table,
        dialect,
        columns: [defaultColumn("id", dialect)]
      };
      const node = createEntityNode(data);
      const size = nodeSize(node);
      const position = {
        x: snap(center.x - size.w / 2),
        y: snap(center.y - size.h / 2)
      };
      pendingSelectRef.current = [node.id];
      commit((draft) => createEntityAt(draft, data, position));
      notice("已新建表，双击表头可改名");
    },
    [commit, doc, notice]
  );

  const addShapeAtCenter = useCallback(
    (type: string) => {
      const rect = hostRef.current?.getBoundingClientRect();
      const center = rect
        ? rf.screenToFlowPosition({
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2
          })
        : { x: 200, y: 200 };
      if (type === "entity" || doc.kind === "datamodel") {
        createEntity(center);
        return;
      }
      createShape(type, center, type === "text");
    },
    [createEntity, createShape, doc.kind, rf]
  );

  const createQuickNode = useCallback(
    (shape: ShapeType) => {
      const current = quickAdd;
      if (!current) return;
      const node = createShapeNode(shape, "");
      const size = nodeSize(node);
      const position = {
        x: snap(current.flow.x - size.w / 2),
        y: snap(current.flow.y - size.h / 2)
      };
      const toSide = nearestSide(
        { x: position.x, y: position.y, w: size.w, h: size.h },
        current.flow
      );
      pendingSelectRef.current = [node.id];
      setEditingNodeId(node.id);
      commit((draft) => {
        addNode(draft, node, position);
        addEdge(draft, {
          from: current.from,
          fromPort: current.side,
          to: node.id,
          toPort: toSide
        });
      });
      setQuickAdd(null);
    },
    [commit, quickAdd]
  );

  const handleLabelPlace = useCallback(
    (edgeId: string, place: "middle" | "start" | "end") => {
      commit((draft) => setEdgeLabelPlace(draft, edgeId, place), {
        mergeKey: `label-place:${edgeId}`
      });
    },
    [commit]
  );

  const handleWaypoints = useCallback(
    (edgeId: string, waypoints: Point[]) => {
      commit((draft) => setEdgeWaypoints(draft, edgeId, waypoints), {
        mergeKey: `waypoints:${edgeId}`
      });
    },
    [commit]
  );

  /** 自动调整连线：为每条连线绕开节点重新布线，返回处理的连线数 */
  const autoRouteEdges = useCallback((): number => {
    if (doc.structure.edges.length === 0) return 0;
    const rects = new Map(nodes.map((node) => [node.id, rectOfNode(node)]));
    const updates: Array<{ id: string; waypoints: Point[] }> = [];
    for (const edge of doc.structure.edges) {
      const source = rects.get(edge.from.node);
      const target = rects.get(edge.to.node);
      if (!source || !target) continue;
      const fromSide = edge.from.port ?? nearestSide(source, rectCenter(target));
      const toSide = edge.to.port ?? nearestSide(target, rectCenter(source));
      const obstacles = Array.from(rects.values());
      const waypoints = autoRouteWaypoints({ source, target, fromSide, toSide, obstacles });
      updates.push({ id: edge.id, waypoints });
    }
    if (updates.length === 0) return 0;
    commit(
      (draft) => {
        for (const update of updates) {
          setEdgeWaypoints(draft, update.id, update.waypoints);
        }
      },
      { mergeKey: "auto-route" }
    );
    return updates.length;
  }, [commit, doc.structure.edges, nodes]);

  const handleReconnect = useCallback((edgeId: string, end: "from" | "to", target: { nodeId: string; port: PortSide }) => {
      commit((draft) => {
        if (end === "from") {
          updateEdge(draft, edgeId, { from: { node: target.nodeId, port: target.port } });
        } else {
          updateEdge(draft, edgeId, { to: { node: target.nodeId, port: target.port } });
        }
      });
    },
    [commit]
  );

  const handleEditLabel = useCallback(
    (edgeId: string, point: Point) => {
      // flowToScreenPosition 给的是窗口坐标，编辑框是相对画布宿主的绝对定位，需要扣掉宿主偏移
      const screen = rf.flowToScreenPosition(point);
      const host = hostRef.current?.getBoundingClientRect();
      const edge = doc.structure.edges.find((item) => item.id === edgeId);
      setSelectedEdgeId(edgeId);
      setLabelEditor({
        edgeId,
        value: edge?.label ?? "",
        x: screen.x - (host?.left ?? 0),
        y: screen.y - (host?.top ?? 0)
      });
    },
    [doc, rf]
  );

  const handleGroupPointerDown = useCallback(
    (_groupId: string, members: string[], event: React.PointerEvent) => {
      if (event.button !== 0) return;
      event.stopPropagation();
      event.preventDefault();
      const start = rf.screenToFlowPosition({ x: event.clientX, y: event.clientY });
      const memberSet = new Set(members);
      const startPositions = new Map<string, Point>();
      for (const node of rf.getNodes()) {
        if (memberSet.has(node.id)) startPositions.set(node.id, { ...node.position });
      }
      let latest: Record<string, Point> = {};

      const move = (nativeEvent: PointerEvent) => {
        const flow = rf.screenToFlowPosition({
          x: nativeEvent.clientX,
          y: nativeEvent.clientY
        });
        const dx = Math.round(flow.x - start.x);
        const dy = Math.round(flow.y - start.y);
        latest = {};
        for (const [nodeId, position] of startPositions) {
          latest[nodeId] = { x: position.x + dx, y: position.y + dy };
        }
        setNodes((previous) =>
          previous.map((node) => {
            const next = latest[node.id];
            return next ? { ...node, position: next } : node;
          })
        );
      };

      const up = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        if (Object.keys(latest).length > 0) {
          commit((draft) => moveNodes(draft, latest, { pin: true }));
        }
      };

      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
    },
    [commit, rf]
  );

  const handleCreateGroup = useCallback(() => {
    if (selectedIds.length < 2) return;
    commit((draft) => groupNodes(draft, selectedIds));
  }, [commit, selectedIds]);

  const handleEditGroup = useCallback(
    (groupId: string) => {
      const bounds = groupBounds(doc).find((item) => item.id === groupId);
      const group = doc.structure.groups.find((item) => item.id === groupId);
      if (!bounds || !group) return;
      const screen = rf.flowToScreenPosition({ x: bounds.x + 10, y: bounds.y + 3 });
      const host = hostRef.current?.getBoundingClientRect();
      setGroupEditor({
        groupId,
        value: group.text,
        x: screen.x - (host?.left ?? 0),
        y: screen.y - (host?.top ?? 0)
      });
    },
    [doc, rf]
  );

  const handleSelectEdge = useCallback((edgeId: string | null) => {
    setSelectedEdgeId(edgeId);
    if (edgeId) {
      setNodes((previous) =>
        previous.some((node) => node.selected)
          ? previous.map((node) => ({ ...node, selected: false }))
          : previous
      );
    }
  }, []);

  const deleteSelection = useCallback(() => {
    const nodeIds = selectedIds;
    const edgeId = selectedEdgeId;
    if (nodeIds.length === 0 && !edgeId) return;
    commit((draft) => {
      if (nodeIds.length > 0) deleteNodes(draft, nodeIds);
      if (edgeId) deleteEdges(draft, [edgeId]);
    });
    setSelectedEdgeId(null);
  }, [commit, selectedEdgeId, selectedIds]);

  const copySelection = useCallback(() => {
    const idSet = new Set(selectedIds);
    if (idSet.size === 0) return;
    clipboardRef.current = {
      nodes: doc.structure.nodes.filter((node) => idSet.has(node.id)).map((node) => cloneValue(node)),
      edges: doc.structure.edges
        .filter((edge) => idSet.has(edge.from.node) && idSet.has(edge.to.node))
        .map((edge) => cloneValue(edge)),
      positions: Object.fromEntries(
        selectedIds.map((id) => [id, { ...(doc.layout.positions[id] ?? { x: 0, y: 0 }) }])
      )
    };
  }, [doc, selectedIds]);

  const paste = useCallback(() => {
    const clip = clipboardRef.current;
    if (!clip || clip.nodes.length === 0) return;
    let sourceNodes = clip.nodes;
    if (doc.kind === "datamodel") {
      sourceNodes = sourceNodes.filter(isEntityNode);
      if (sourceNodes.length === 0) {
        notice("数据模型文档只接受实体节点", true);
        return;
      }
      if (sourceNodes.length < clip.nodes.length) {
        notice("已忽略非实体节点：数据模型文档只接受实体节点", true);
      }
    }
    const mapping = new Map<string, string>();
    const created: string[] = [];
    const offset = 24;
    commit((draft) => {
      const used = new Set(draft.structure.nodes.map((node) => node.id));
      const unique = (schema: string | undefined, base: string) => {
        let table = base;
        let index = 2;
        while (used.has(entityNaturalKey({ schema, table }))) {
          table = `${base}${index}`;
          index += 1;
        }
        return table;
      };
      for (const node of sourceNodes) {
        const copy = cloneValue(node);
        if (isEntityNode(copy)) {
          const data = copy.data as unknown as EntityData;
          data.table = unique(data.schema, `${data.table}_copy`);
          copy.id = entityNaturalKey(data);
          copy.text = data.table;
          copy.size = entityCardSize(copy);
        } else {
          copy.id = uid();
        }
        mapping.set(node.id, copy.id);
        created.push(copy.id);
        draft.structure.nodes.push(copy);
        const position = clip.positions[node.id] ?? { x: 0, y: 0 };
        draft.layout.positions[copy.id] = {
          x: position.x + offset,
          y: position.y + offset
        };
      }
      for (const edge of clip.edges) {
        if (!mapping.has(edge.from.node) || !mapping.has(edge.to.node)) continue;
        const copy = cloneValue(edge);
        copy.id = uid("e");
        copy.from = { ...copy.from, node: mapping.get(edge.from.node)! };
        copy.to = { ...copy.to, node: mapping.get(edge.to.node)! };
        draft.structure.edges.push(copy);
      }
    });
    pendingSelectRef.current = created;
  }, [commit, doc.kind, notice]);

  const cutSelection = useCallback(() => {
    copySelection();
    deleteSelection();
  }, [copySelection, deleteSelection]);

  const duplicateSelection = useCallback(() => {
    if (selectedIds.length === 0) return;
    let created: string[] = [];
    if (doc.kind === "datamodel") {
      commit((draft) => {
        const used = new Set(draft.structure.nodes.map((node) => node.id));
        for (const id of selectedIds) {
          const node = draft.structure.nodes.find((item) => item.id === id);
          if (!node || !isEntityNode(node)) continue;
          const source = cloneValue(node);
          const data = source.data;
          const base = `${data.table}_copy`;
          let table = base;
          let index = 2;
          while (used.has(entityNaturalKey({ schema: data.schema, table }))) {
            table = `${base}${index}`;
            index += 1;
          }
          data.table = table;
          source.id = entityNaturalKey(data);
          source.text = table;
          source.size = entityCardSize(source);
          used.add(source.id);
          created.push(source.id);
          draft.structure.nodes.push(source);
          const position = draft.layout.positions[id] ?? { x: 0, y: 0 };
          draft.layout.positions[source.id] = { x: position.x + 16, y: position.y + 16 };
        }
      });
      pendingSelectRef.current = created;
      return;
    }
    commit((draft) => {
      created = duplicateNodes(draft, selectedIds).nodeIds;
    });
    pendingSelectRef.current = created;
  }, [commit, doc.kind, selectedIds]);

  const editSelectedText = useCallback(() => {
    if (selectedIds.length === 1) setEditingNodeId(selectedIds[0]);
  }, [selectedIds]);

  const selectAll = useCallback(() => {
    setNodes((previous) => previous.map((node) => ({ ...node, selected: true })));
    setSelectedEdgeId(null);
  }, []);

  const focusNode = useCallback(
    (id: string) => {
      const node = doc.structure.nodes.find((item) => item.id === id);
      if (!node) return;
      const position = doc.layout.positions[id] ?? { x: 0, y: 0 };
      const size = isEntityNode(node) ? entityCardSize(node) : nodeSize(node);
      const current = rf.getViewport();
      const zoom = current.zoom < 0.5 ? 1 : current.zoom;
      setNodes((previous) =>
        previous.map((item) => ({ ...item, selected: item.id === id }))
      );
      setSelectedEdgeId(null);
      void rf.setCenter(position.x + size.w / 2, position.y + size.h / 2, {
        zoom,
        duration: 220
      });
    },
    [doc, rf]
  );

  const clearSelection = useCallback(() => {
    setNodes((previous) =>
      previous.some((node) => node.selected)
        ? previous.map((node) => ({ ...node, selected: false }))
        : previous
    );
    setSelectedEdgeId(null);
  }, []);

  useImperativeHandle(
    innerRef,
    () => ({
      addShapeAtCenter,
      selectAll,
      clearSelection,
      fitView: () => {
        void rf.fitView({ padding: 0.2, duration: 200 });
      },
      zoomIn: () => {
        void rf.zoomIn({ duration: 150 });
      },
      zoomOut: () => {
        void rf.zoomOut({ duration: 150 });
      },
      resetZoom: () => {
        void rf.zoomTo(1, { duration: 150 });
      },
      deleteSelection,
      duplicateSelection,
      copySelection,
      cutSelection,
      paste,
      editSelectedText,
      focusNode,
      autoRouteEdges,
      hasSelection: () => selectedIds.length > 0 || Boolean(selectedEdgeId)
    }),
    [
      addShapeAtCenter,
      autoRouteEdges,
      clearSelection,
      cutSelection,
      deleteSelection,
      duplicateSelection,
      editSelectedText,
      paste,
      copySelection,
      focusNode,
      rf,
      selectAll,
      selectedEdgeId,
      selectedIds
    ]
  );

  useEffect(() => {
    if (doc.structure.nodes.length === 0) return;
    const { x, y, zoom: initialZoom } = doc.viewport;
    if (x === 0 && y === 0 && initialZoom === 1) {
      const frame = requestAnimationFrame(() => {
        void rf.fitView({ padding: 0.2 });
      });
      return () => cancelAnimationFrame(frame);
    }
    return undefined;
    // 仅在挂载时执行一次；切文档由上层 key 重新挂载
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 自己接管滚轮：按住 ⌘/Ctrl 缩放（保持光标锚点），否则平移，速度比默认更缓
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    const onWheel = (event: WheelEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("textarea, input")) return;
      event.preventDefault();
      event.stopPropagation();
      const unit =
        event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? host.clientHeight : 1;
      const deltaX = event.deltaX * unit;
      const deltaY = event.deltaY * unit;
      const current = rf.getViewport();
      if (event.ctrlKey || event.metaKey) {
        const factor = Math.exp(-deltaY * 0.0011);
        const zoom = Math.min(4, Math.max(0.1, current.zoom * factor));
        const rect = host.getBoundingClientRect();
        const mx = event.clientX - rect.left;
        const my = event.clientY - rect.top;
        const ratio = zoom / current.zoom;
        void rf.setViewport({
          x: mx - (mx - current.x) * ratio,
          y: my - (my - current.y) * ratio,
          zoom
        });
        return;
      }
      const factor = 0.55;
      void rf.setViewport({
        x: current.x - deltaX * factor,
        y: current.y - deltaY * factor,
        zoom: current.zoom
      });
    };
    host.addEventListener("wheel", onWheel, { passive: false, capture: true });
    return () => host.removeEventListener("wheel", onWheel, { capture: true });
  }, [rf]);

  return (
    <div
      className={`canvas-shell tool-${tool}`}
      ref={hostRef}
      style={props.style}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("application/drawit-shape")) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
      }}
      onContextMenu={(event) => event.preventDefault()}
      onDoubleClick={(event) => {
        const target = event.target as HTMLElement;
        if (target.closest(".dnode, .entity-card, .edge-item, .quick-add, .float-toolbar, .canvas-zoom")) {
          return;
        }
        if (tool === "edge") return;
        const point = rf.screenToFlowPosition({
          x: event.clientX,
          y: event.clientY
        });
        if (doc.kind === "datamodel") {
          createEntity(point);
          return;
        }
        createShape("rect", point, true);
      }}
      onDrop={(event) => {
        const shape = event.dataTransfer.getData("application/drawit-shape");
        if (!shape) return;
        event.preventDefault();
        const point = rf.screenToFlowPosition({ x: event.clientX, y: event.clientY });
        if (shape === "entity" || doc.kind === "datamodel") {
          createEntity(point);
          return;
        }
        createShape(shape, point);
      }}
    >
      <ReactFlow
        nodes={nodes}
        edges={[]}
        nodeTypes={nodeTypes}
        onNodesChange={handleNodesChange}
        onNodeDragStart={handleNodeDragStart}
        onNodeDrag={handleNodeDrag}
        onNodeDragStop={handleNodeDragStop}
        onNodeMouseEnter={(_event, node) => setHoveredNodeId(node.id)}
        onNodeMouseLeave={() => setHoveredNodeId(null)}
        onSelectionChange={({ nodes: selection }) => {
          if (selection.length > 0) setSelectedEdgeId(null);
        }}
        onPaneClick={(event) => {
          setSelectedEdgeId(null);
          setQuickAdd(null);
          if (tool === "text") {
            const point = rf.screenToFlowPosition({ x: event.clientX, y: event.clientY });
            createShape("text", point, true);
          }
        }}
        onMoveEnd={(_event, viewport) => {
          setZoom(viewport.zoom);
          viewportChangeRef.current(viewport);
        }}
        onMove={(_event, viewport) => setZoom(viewport.zoom)}
        defaultViewport={doc.viewport}
        minZoom={0.1}
        maxZoom={4}
        zoomOnDoubleClick={false}
        zoomOnScroll={false}
        zoomOnPinch
        panOnScroll={false}
        panOnDrag={[2]}
        selectionOnDrag={tool === "select"}
        panActivationKeyCode="Space"
        zoomActivationKeyCode={zoomKey}
        nodesDraggable={tool !== "edge"}
        nodesConnectable={false}
        edgesFocusable={false}
        elementsSelectable
        deleteKeyCode={null}
        multiSelectionKeyCode={["Meta", "Control", "Shift"]}
        proOptions={{ hideAttribution: false }}
      >
        <Background variant={BackgroundVariant.Dots} gap={8} size={1.6} color="var(--dot)" />
        <ViewportPortal>
          <EdgeLayer
            doc={doc}
            selectedEdgeId={selectedEdgeId}
            onSelectEdge={handleSelectEdge}
            onWaypoints={handleWaypoints}
            onEditLabel={handleEditLabel}
            onGroupPointerDown={handleGroupPointerDown}
            connecting={connecting}
            guides={guides}
            livePositions={livePositions}
            dark={dark}
            onLabelPlace={handleLabelPlace}
            connectTargetId={connectTargetId}
            onReconnect={handleReconnect}
            focus={focus}
            onHoverEdge={setHoveredEdgeId}
            onFkMapping={props.onFkMapping}
            onEditGroup={handleEditGroup}
          />
        </ViewportPortal>
      </ReactFlow>

      {doc.kind === "datamodel" && doc.structure.nodes.length === 0 ? (
        <div className="canvas-empty">
          <div className="canvas-empty-card">
            <div className="canvas-empty-title">开始你的数据模型</div>
            <div className="canvas-empty-actions">
              <button type="button" className="btn primary" onClick={() => props.onImportDdl?.()}>
                粘贴 SQL 导入
              </button>
              <button type="button" className="btn" onClick={() => addShapeAtCenter("entity")}>
                新建表
              </button>
            </div>
            <div className="canvas-empty-note">
              也可以从左侧形状面板拖入实体，或双击画布空白新建表
            </div>
          </div>
        </div>
      ) : null}

      {quickAdd
        ? (() => {
            const host = hostRef.current?.getBoundingClientRect();
            const left = quickAdd.screen.x - (host?.left ?? 0);
            const top = quickAdd.screen.y - (host?.top ?? 0);
            return (
              <div
                className="quick-add"
                style={{ left, top }}
                onPointerDown={(event) => event.stopPropagation()}
              >
                <div className="quick-add-title">连接到新节点</div>
                <div className="quick-add-grid">
                  {QUICK_SHAPES.map((shape) => (
                    <button
                      key={shape}
                      type="button"
                      className="quick-add-item"
                      onClick={() => createQuickNode(shape)}
                    >
                      <span className="quick-add-icon">
                        <ShapeIcon type={shape} />
                      </span>
                      <span>{SHAPE_LABELS[shape]}</span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })()
        : null}

      <div className="canvas-zoom">
        <button type="button" title="缩小" onClick={() => void rf.zoomOut({ duration: 150 })}>
          −
        </button>
        <button
          type="button"
          className="canvas-zoom-value"
          title="复位到 100%"
          onClick={() => void rf.zoomTo(1, { duration: 150 })}
        >
          {Math.round(zoom * 100)}%
        </button>
        <button type="button" title="放大" onClick={() => void rf.zoomIn({ duration: 150 })}>
          +
        </button>
      </div>

      {toolbarInfo && !labelEditor && !editingNodeId && !groupEditor ? (
        <SelectionToolbar
          hostRef={hostRef}
          anchor={toolbarInfo.anchor}
          mode={toolbarInfo.mode}
          edge={toolbarInfo.edge ?? null}
          onCreateGroup={handleCreateGroup}
          onEdgeStyle={(patch) => {
            const edge = toolbarInfo.edge;
            if (!edge) return;
            const next: Partial<DiagramEdge> = { ...patch };
            // 空字符串表示恢复跟随主题
            if (patch.color === "") next.color = undefined;
            commit((draft) => updateEdge(draft, edge.id, next));
          }}
          onEditText={editSelectedText}
          onDuplicate={duplicateSelection}
          onDelete={deleteSelection}
        />
      ) : null}

      {groupEditor ? (
        <div
          className="edge-label-editor group-label-editor"
          style={{ left: groupEditor.x, top: groupEditor.y }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <input
            autoFocus
            value={groupEditor.value}
            placeholder="分组名称"
            style={{
              width: Math.max(
                72,
                [...groupEditor.value].reduce(
                  (sum, char) => sum + (/[\u3000-\u9fff\uff00-\uffef]/.test(char) ? 14 : 8),
                  0
                ) + 26
              )
            }}
            onChange={(event) =>
              setGroupEditor((current) =>
                current ? { ...current, value: event.target.value } : current
              )
            }
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === "Enter") {
                commit((draft) => renameGroup(draft, groupEditor.groupId, groupEditor.value));
                setGroupEditor(null);
              }
              if (event.key === "Escape") setGroupEditor(null);
            }}
            onBlur={() => {
              commit((draft) => renameGroup(draft, groupEditor.groupId, groupEditor.value));
              setGroupEditor(null);
            }}
          />
        </div>
      ) : null}

      {labelEditor ? (
        <div
          className="edge-label-editor"
          style={{ left: labelEditor.x, top: labelEditor.y }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <input
            autoFocus
            value={labelEditor.value}
            placeholder="连线标签"
            style={{
              width: Math.max(
                56,
                [...labelEditor.value].reduce(
                  (sum, char) => sum + (/[\u3000-\u9fff\uff00-\uffef]/.test(char) ? 14 : 8),
                  0
                ) + 26
              )
            }}
            onChange={(event) =>
              setLabelEditor((current) =>
                current ? { ...current, value: event.target.value } : current
              )
            }
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === "Enter") {
                commit((draft) =>
                  updateEdge(draft, labelEditor.edgeId, {
                    label: labelEditor.value.trim() || undefined
                  })
                );
                setLabelEditor(null);
              }
              if (event.key === "Escape") setLabelEditor(null);
            }}
            onBlur={() => {
              commit((draft) =>
                updateEdge(draft, labelEditor.edgeId, {
                  label: labelEditor.value.trim() || undefined
                })
              );
              setLabelEditor(null);
            }}
          />
        </div>
      ) : null}
    </div>
  );
}

const CanvasWithProvider = forwardRef<CanvasHandle, CanvasProps>((props, ref) => (
  <ReactFlowProvider>
    <CanvasInner {...props} innerRef={ref} />
  </ReactFlowProvider>
));

CanvasWithProvider.displayName = "Canvas";

export const Canvas = CanvasWithProvider;
