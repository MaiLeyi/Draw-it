import {
  cloneValue,
  GRID,
  isShapeType,
  nodeSize,
  SIZE_LIMITS,
  uid,
  type DiagramDoc,
  type DiagramEdge,
  type DiagramNode,
  type Point,
  type PortSide
} from "./model";

export function snap(value: number, grid = GRID): number {
  return Math.round(value / grid) * grid;
}

export function clampSize(width: number, height: number): { w: number; h: number } {
  return {
    w: Math.min(SIZE_LIMITS.maxW, Math.max(SIZE_LIMITS.minW, Math.round(width))),
    h: Math.min(SIZE_LIMITS.maxH, Math.max(SIZE_LIMITS.minH, Math.round(height)))
  };
}

export function addNode(draft: DiagramDoc, node: DiagramNode, position: Point): void {
  draft.structure.nodes.push(node);
  draft.layout.positions[node.id] = { x: position.x, y: position.y };
}

export function createShapeNode(type: string, text: string, size?: { w: number; h: number }): DiagramNode {
  const shape = isShapeType(type) ? type : "rect";
  return {
    id: uid(),
    type: shape,
    text,
    size: size ?? undefined
  };
}

export function deleteNodes(draft: DiagramDoc, ids: string[]): void {
  if (ids.length === 0) return;
  const idSet = new Set(ids);
  draft.structure.nodes = draft.structure.nodes.filter((n) => !idSet.has(n.id));
  draft.structure.edges = draft.structure.edges.filter(
    (edge) => !idSet.has(edge.from.node) && !idSet.has(edge.to.node)
  );
  draft.structure.groups = draft.structure.groups
    .map((group) => ({ ...group, members: group.members.filter((m) => !idSet.has(m)) }))
    .filter((group) => group.members.length > 0);
  ids.forEach((id) => {
    delete draft.layout.positions[id];
  });
  draft.layout.pinned = draft.layout.pinned.filter((id) => !idSet.has(id));
}

export function deleteEdges(draft: DiagramDoc, ids: string[]): void {
  if (ids.length === 0) return;
  const idSet = new Set(ids);
  draft.structure.edges = draft.structure.edges.filter((edge) => !idSet.has(edge.id));
}

export function moveNodes(
  draft: DiagramDoc,
  positions: Record<string, Point>,
  options: { pin?: boolean } = {}
): void {
  for (const [id, position] of Object.entries(positions)) {
    draft.layout.positions[id] = { x: position.x, y: position.y };
    if (options.pin !== false && !draft.layout.pinned.includes(id)) {
      draft.layout.pinned.push(id);
    }
  }
}

export function setNodeText(draft: DiagramDoc, id: string, text: string): void {
  const node = draft.structure.nodes.find((n) => n.id === id);
  if (node) node.text = text;
}

export function setNodeSize(draft: DiagramDoc, id: string, size: { w: number; h: number }): void {
  const node = draft.structure.nodes.find((n) => n.id === id);
  if (!node) return;
  node.size = clampSize(size.w, size.h);
}

export function setNodeShape(draft: DiagramDoc, id: string, type: string): void {
  const node = draft.structure.nodes.find((n) => n.id === id);
  if (!node) return;
  if (!isShapeType(type)) return;
  node.type = type;
  const defaults = nodeSize(node);
  if (type === "decision") {
    node.size = clampSize(
      Math.max(node.size?.w ?? defaults.w, defaults.w),
      Math.max(node.size?.h ?? defaults.h, defaults.h)
    );
  } else if (!node.size) {
    node.size = { ...defaults };
  }
}

export interface AddEdgeInput {
  from: string;
  fromPort?: PortSide;
  to: string;
  toPort?: PortSide;
  label?: string;
}

export function addEdge(draft: DiagramDoc, input: AddEdgeInput): string | null {
  if (input.from === input.to) return null;
  const exists = draft.structure.edges.some(
    (edge) => edge.from.node === input.from && edge.to.node === input.to
  );
  if (exists) return null;
  const id = uid("e");
  draft.structure.edges.push({
    id,
    from: { node: input.from, port: input.fromPort },
    to: { node: input.to, port: input.toPort },
    kind: "flow",
    router: "orthogonal",
    waypoints: []
  });
  return id;
}

export function updateEdge(draft: DiagramDoc, id: string, patch: Partial<DiagramEdge>): void {
  const edge = draft.structure.edges.find((e) => e.id === id);
  if (!edge) return;
  Object.assign(edge, patch);
}

export function setEdgeWaypoints(draft: DiagramDoc, id: string, waypoints: Point[]): void {
  const edge = draft.structure.edges.find((e) => e.id === id);
  if (!edge) return;
  edge.waypoints = waypoints.map((point) => ({ x: point.x, y: point.y }));
}

/** 设置连线标签相对路由中点的偏移；传 null 恢复自动位置 */
export function setEdgeLabelOffset(draft: DiagramDoc, id: string, offset: Point | null): void {
  const edge = draft.structure.edges.find((e) => e.id === id);
  if (!edge) return;
  if (offset) edge.labelOffset = { x: offset.x, y: offset.y };
  else delete edge.labelOffset;
}

/** 设置连线标签位置：中点 / 起点侧 / 终点侧 */
export function setEdgeLabelPlace(
  draft: DiagramDoc,
  id: string,
  place: "middle" | "start" | "end"
): void {
  const edge = draft.structure.edges.find((e) => e.id === id);
  if (!edge) return;
  if (place === "middle") delete edge.labelPlace;
  else edge.labelPlace = place;
  delete edge.labelOffset;
}

/** 设置整图配色方案 */
export function setColorScheme(draft: DiagramDoc, schemeId: string): void {
  draft.colorSchemeId = schemeId;
}

/** 设置选中节点的配色覆盖；传 null 表示跟随整图 */
export function setNodeColorScheme(
  draft: DiagramDoc,
  nodeIds: string[],
  schemeId: string | null
): void {
  for (const node of draft.structure.nodes) {
    if (!nodeIds.includes(node.id)) continue;
    if (schemeId) node.colorSchemeId = schemeId;
    else delete node.colorSchemeId;
  }
}

export function setTemplate(draft: DiagramDoc, templateId: string): void {
  draft.templateId = templateId;
}

export function groupNodes(draft: DiagramDoc, ids: string[]): string | null {
  if (ids.length < 2) return null;
  const idSet = new Set(ids);
  draft.structure.groups = draft.structure.groups
    .map((group) => ({ ...group, members: group.members.filter((m) => !idSet.has(m)) }))
    .filter((group) => group.members.length > 0);
  const id = uid("g");
  draft.structure.groups.push({ id, text: "分组", members: [...ids] });
  return id;
}

export function ungroup(draft: DiagramDoc, groupIds: string[]): void {
  const idSet = new Set(groupIds);
  draft.structure.groups = draft.structure.groups.filter((group) => !idSet.has(group.id));
}

export function renameGroup(draft: DiagramDoc, groupId: string, text: string): void {
  const group = draft.structure.groups.find((item) => item.id === groupId);
  if (!group) return;
  group.text = text.trim() || "分组";
}

export type AlignMode = "left" | "centerX" | "right" | "top" | "centerY" | "bottom";

export function alignNodes(draft: DiagramDoc, ids: string[], mode: AlignMode): void {
  const nodes = draft.structure.nodes.filter((node) => ids.includes(node.id));
  if (nodes.length < 2) return;
  const rects = nodes.map((node) => {
    const position = draft.layout.positions[node.id] ?? { x: 0, y: 0 };
    const size = nodeSize(node);
    return { id: node.id, x: position.x, y: position.y, w: size.w, h: size.h };
  });
  const minX = Math.min(...rects.map((r) => r.x));
  const maxX = Math.max(...rects.map((r) => r.x + r.w));
  const minY = Math.min(...rects.map((r) => r.y));
  const maxY = Math.max(...rects.map((r) => r.y + r.h));

  for (const rect of rects) {
    let x = rect.x;
    let y = rect.y;
    if (mode === "left") x = minX;
    if (mode === "right") x = maxX - rect.w;
    if (mode === "centerX") x = (minX + maxX) / 2 - rect.w / 2;
    if (mode === "top") y = minY;
    if (mode === "bottom") y = maxY - rect.h;
    if (mode === "centerY") y = (minY + maxY) / 2 - rect.h / 2;
    draft.layout.positions[rect.id] = { x: Math.round(x), y: Math.round(y) };
  }
}

export function bringToFront(draft: DiagramDoc, ids: string[]): void {
  const set = new Set(ids);
  const picked = draft.structure.nodes.filter((n) => set.has(n.id));
  const rest = draft.structure.nodes.filter((n) => !set.has(n.id));
  draft.structure.nodes = rest.concat(picked);
}

export function sendToBack(draft: DiagramDoc, ids: string[]): void {
  const set = new Set(ids);
  const picked = draft.structure.nodes.filter((n) => set.has(n.id));
  const rest = draft.structure.nodes.filter((n) => !set.has(n.id));
  draft.structure.nodes = picked.concat(rest);
}

export interface DuplicateResult {
  nodeIds: string[];
  edgeIds: string[];
}

/** 再制/粘贴共用：克隆节点与内部连线，id 全部重新生成，偏移 16px */
export function duplicateNodes(draft: DiagramDoc, ids: string[]): DuplicateResult {
  const idSet = new Set(ids);
  const mapping = new Map<string, string>();
  const nodeIds: string[] = [];
  const edgeIds: string[] = [];
  const offset = 16;

  for (const node of draft.structure.nodes) {
    if (!idSet.has(node.id)) continue;
    const copy: DiagramNode = cloneValue(node);
    copy.id = uid();
    mapping.set(node.id, copy.id);
    nodeIds.push(copy.id);
    draft.structure.nodes.push(copy);
    const position = draft.layout.positions[node.id] ?? { x: 0, y: 0 };
    draft.layout.positions[copy.id] = { x: position.x + offset, y: position.y + offset };
  }

  for (const edge of draft.structure.edges) {
    if (!mapping.has(edge.from.node) || !mapping.has(edge.to.node)) continue;
    const copy: DiagramEdge = cloneValue(edge);
    copy.id = uid("e");
    copy.from = { ...copy.from, node: mapping.get(edge.from.node)! };
    copy.to = { ...copy.to, node: mapping.get(edge.to.node)! };
    edgeIds.push(copy.id);
    draft.structure.edges.push(copy);
  }

  return { nodeIds, edgeIds };
}

/** 分组边界：成员节点的包围盒 + 内边距 */
export interface GroupBounds {
  id: string;
  text: string;
  members: string[];
  x: number;
  y: number;
  w: number;
  h: number;
}

export function groupBounds(doc: DiagramDoc, padding = 22, headerHeight = 22): GroupBounds[] {
  return doc.structure.groups
    .map((group) => {
      const members = group.members
        .map((id) => doc.structure.nodes.find((n) => n.id === id))
        .filter((node): node is DiagramNode => Boolean(node));
      if (members.length === 0) return null;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const member of members) {
        const position = doc.layout.positions[member.id] ?? { x: 0, y: 0 };
        const size = nodeSize(member);
        minX = Math.min(minX, position.x);
        minY = Math.min(minY, position.y);
        maxX = Math.max(maxX, position.x + size.w);
        maxY = Math.max(maxY, position.y + size.h);
      }
      return {
        id: group.id,
        text: group.text,
        members: [...group.members],
        x: minX - padding,
        y: minY - padding - headerHeight,
        w: maxX - minX + padding * 2,
        h: maxY - minY + padding * 2 + headerHeight
      };
    })
    .filter((bounds): bounds is GroupBounds => Boolean(bounds));
}
