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
  createShapeNode,
  deleteEdges,
  deleteNodes,
  duplicateNodes,
  moveNodes,
  nodeSize,
  setEdgeWaypoints,
  setNodeSize,
  snap,
  uid,
  updateEdge,
  type CommitOptions,
  type DiagramDoc,
  type DiagramEdge,
  type DiagramNode,
  type DocRecipe,
  type Point,
  type PortSide,
  type ShapeType,
  type Viewport
} from "@drawit/core";
import { EdgeLayer, type ConnectingState } from "./EdgeLayer";
import { NodeView } from "./NodeView";
import { nearestSide } from "../geometry";
import { snapPosition, type SnapGuides } from "./snapping";
import type { DNodeData, FlowNode, Selection } from "./types";

export interface CanvasProps {
  doc: DiagramDoc;
  tool: "select" | "edge" | "text";
  zoomKey: string;
  style?: React.CSSProperties;
  onCommit: (recipe: DocRecipe, options?: CommitOptions) => void;
  onViewportChange: (viewport: Viewport) => void;
  onSelectionChange: (selection: Selection) => void;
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
}

const nodeTypes = { dnode: NodeView };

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

interface CanvasInnerProps extends CanvasProps {
  innerRef: React.Ref<CanvasHandle>;
}

function CanvasInner(props: CanvasInnerProps): JSX.Element {
  const { doc, tool, zoomKey, innerRef } = props;
  const rf = useReactFlow<FlowNode>();
  const [nodes, setNodes] = useState<FlowNode[]>([]);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [connecting, setConnecting] = useState<ConnectingState | null>(null);
  const [guides, setGuides] = useState<SnapGuides>({ x: [], y: [], spacing: [] });
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [labelEditor, setLabelEditor] = useState<{
    edgeId: string;
    value: string;
    x: number;
    y: number;
  } | null>(null);
  const [zoom, setZoom] = useState(doc.viewport.zoom);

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
      };

      const up = (nativeEvent: PointerEvent) => {
        cleanup();
        const element = document
          .elementFromPoint(nativeEvent.clientX, nativeEvent.clientY)
          ?.closest(".react-flow__node") as HTMLElement | null;
        const targetId = element?.dataset.id;
        setConnecting(null);
        if (!targetId || targetId === nodeId) return;
        const targetNode = rf.getNode(targetId);
        if (!targetNode) return;
        const targetRect = rectOfNode(targetNode);
        const dropPoint = rf.screenToFlowPosition({
          x: nativeEvent.clientX,
          y: nativeEvent.clientY
        });
        const toSide = nearestSide(targetRect, dropPoint);
        commit((draft) => {
          addEdge(draft, { from: nodeId, fromPort: side, to: targetId, toPort: toSide });
        });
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
    [commit, rf]
  );

  const handleResize = useCallback(
    (nodeId: string, width: number, height: number) => {
      commit((draft) => setNodeSize(draft, nodeId, { w: width, h: height }));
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
        const size = nodeSize(node);
        const data: DNodeData = {
          node,
          width: size.w,
          height: size.h,
          editing: editingNodeId === node.id,
          onCommit: commit,
          onStartConnect: startConnect,
          onEditingDone: handleEditingDone,
          onResize: handleResize
        };
        return {
          id: node.id,
          type: "dnode" as const,
          position: doc.layout.positions[node.id] ?? { x: 0, y: 0 },
          width: size.w,
          height: size.h,
          selected: selected.has(node.id),
          data
        };
      });
    });
  }, [doc, editingNodeId, commit, startConnect, handleEditingDone, handleResize]);

  useEffect(() => {
    if (connectingCleanupRef.current) connectingCleanupRef.current();
    setConnecting(null);
  }, [tool]);

  const selectedIds = useMemo(
    () => nodes.filter((node) => node.selected).map((node) => node.id),
    [nodes]
  );
  const selectionKey = `${selectedIds.join(",")}|${selectedEdgeId ?? ""}`;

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
    [doc]
  );

  const handleNodeDragStop = useCallback(() => {
    draggingRef.current = false;
    dragSingleRef.current = true;
    setGuides({ x: [], y: [], spacing: [] });
    const positions: Record<string, Point> = {};
    for (const node of rf.getNodes()) {
      if (!node.selected) continue;
      positions[node.id] = {
        x: Math.round(node.position.x),
        y: Math.round(node.position.y)
      };
    }
    if (Object.keys(positions).length > 0) {
      commit((draft) => moveNodes(draft, positions, { pin: true }));
    }
  }, [commit, rf]);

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

  const addShapeAtCenter = useCallback(
    (type: string) => {
      const rect = hostRef.current?.getBoundingClientRect();
      const center = rect
        ? rf.screenToFlowPosition({
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2
          })
        : { x: 200, y: 200 };
      createShape(type, center, type === "text");
    },
    [createShape, rf]
  );

  const handleWaypoints = useCallback(
    (edgeId: string, waypoints: Point[]) => {
      commit((draft) => setEdgeWaypoints(draft, edgeId, waypoints), {
        mergeKey: `waypoints:${edgeId}`
      });
    },
    [commit]
  );

  const handleEditLabel = useCallback(
    (edgeId: string, point: Point) => {
      const screen = rf.flowToScreenPosition(point);
      const edge = doc.structure.edges.find((item) => item.id === edgeId);
      setSelectedEdgeId(edgeId);
      setLabelEditor({ edgeId, value: edge?.label ?? "", x: screen.x, y: screen.y });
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
    const mapping = new Map<string, string>();
    const created: string[] = [];
    const offset = 24;
    commit((draft) => {
      for (const node of clip.nodes) {
        const copy = cloneValue(node);
        copy.id = uid();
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
  }, [commit]);

  const cutSelection = useCallback(() => {
    copySelection();
    deleteSelection();
  }, [copySelection, deleteSelection]);

  const duplicateSelection = useCallback(() => {
    if (selectedIds.length === 0) return;
    let created: string[] = [];
    commit((draft) => {
      created = duplicateNodes(draft, selectedIds).nodeIds;
    });
    pendingSelectRef.current = created;
  }, [commit, selectedIds]);

  const editSelectedText = useCallback(() => {
    if (selectedIds.length === 1) setEditingNodeId(selectedIds[0]);
  }, [selectedIds]);

  const selectAll = useCallback(() => {
    setNodes((previous) => previous.map((node) => ({ ...node, selected: true })));
    setSelectedEdgeId(null);
  }, []);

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
      hasSelection: () => selectedIds.length > 0 || Boolean(selectedEdgeId)
    }),
    [
      addShapeAtCenter,
      clearSelection,
      cutSelection,
      deleteSelection,
      duplicateSelection,
      editSelectedText,
      paste,
      copySelection,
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
      onDrop={(event) => {
        const shape = event.dataTransfer.getData("application/drawit-shape");
        if (!shape) return;
        event.preventDefault();
        const point = rf.screenToFlowPosition({ x: event.clientX, y: event.clientY });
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
        onSelectionChange={({ nodes: selection }) => {
          if (selection.length > 0) setSelectedEdgeId(null);
        }}
        onPaneClick={(event) => {
          setSelectedEdgeId(null);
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
        panOnScroll
        panOnScrollSpeed={0.7}
        panOnDrag={[1]}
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
          />
        </ViewportPortal>
      </ReactFlow>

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
