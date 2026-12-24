/**
 * 数据模型编辑命令：所有命令只修改 draft，由 DocSession 统一入撤销栈。
 * 改名必须走这里，保证 id、边端点、分组、布局键一次迁移完成。
 */
import {
  cloneValue,
  nodeSize,
  type Cardinality,
  type Column,
  type DiagramDoc,
  type DiagramNode,
  type EntityData,
  type FkRef,
  type Point
} from "./model";
import {
  createEntityNode,
  entityCardSize,
  entityNaturalKey,
  isEntityNode,
  sanitizeColumnFlags
} from "./datamodel";

export function createEntityAt(
  draft: DiagramDoc,
  data: EntityData,
  position: Point
): string {
  const node = createEntityNode(data);
  draft.structure.nodes.push(node);
  draft.layout.positions[node.id] = { x: position.x, y: position.y };
  return node.id;
}

export interface RenameEntityResult {
  ok: boolean;
  error?: string;
  id?: string;
}

/** 表改名 / 改 schema：id、布局键、边端点、分组成员、pinned 一次性迁移 */
export function renameEntity(
  draft: DiagramDoc,
  id: string,
  next: { schema?: string; table: string }
): RenameEntityResult {
  const node = draft.structure.nodes.find((item) => item.id === id);
  if (!node || !isEntityNode(node)) return { ok: false, error: "节点不是实体" };
  const data = node.data as unknown as EntityData;
  const table = next.table.trim();
  if (!table) return { ok: false, error: "表名不能为空" };
  const schema = next.schema?.trim() || undefined;
  const nextKey = entityNaturalKey({ schema, table });
  if (nextKey === id) {
    data.table = table;
    data.schema = schema;
    node.text = table;
    return { ok: true, id };
  }
  const conflict = draft.structure.nodes.some(
    (item) => item.id !== id && item.id === nextKey
  );
  if (conflict) return { ok: false, error: `已存在同名实体：${nextKey}` };

  const position = draft.layout.positions[id];
  delete draft.layout.positions[id];
  if (position) draft.layout.positions[nextKey] = position;
  draft.layout.pinned = draft.layout.pinned.map((item) => (item === id ? nextKey : item));
  for (const edge of draft.structure.edges) {
    if (edge.from.node === id) edge.from.node = nextKey;
    if (edge.to.node === id) edge.to.node = nextKey;
  }
  for (const group of draft.structure.groups) {
    group.members = group.members.map((member) => (member === id ? nextKey : member));
  }

  data.schema = schema;
  data.table = table;
  node.id = nextKey;
  node.text = table;
  node.size = entityCardSize(node);
  return { ok: true, id: nextKey };
}

function findEntity(draft: DiagramDoc, nodeId: string): DiagramNode | null {
  const node = draft.structure.nodes.find((item) => item.id === nodeId);
  return node && isEntityNode(node) ? node : null;
}

/** 字段改名：校验唯一、同步所有 fkRefs 与 raw.indexes 中的同名列 */
export function renameColumn(
  draft: DiagramDoc,
  nodeId: string,
  index: number,
  name: string
): { ok: boolean; error?: string } {
  const node = findEntity(draft, nodeId);
  if (!node) return { ok: false, error: "节点不是实体" };
  const data = node.data as unknown as EntityData;
  const column = data.columns[index];
  if (!column) return { ok: false, error: "字段不存在" };
  const next = name.trim();
  if (!next) return { ok: false, error: "字段名不能为空" };
  if (data.columns.some((item, i) => i !== index && item.name === next)) {
    return { ok: false, error: `字段名已存在：${next}` };
  }
  const previous = column.name;
  if (previous === next) return { ok: true };
  column.name = next;

  for (const edge of draft.structure.edges) {
    if (edge.from.node === nodeId) {
      for (const ref of edge.fkRefs ?? []) {
        if (ref.fromColumn === previous) ref.fromColumn = next;
      }
    }
    if (edge.to.node === nodeId) {
      for (const ref of edge.fkRefs ?? []) {
        if (ref.toColumn === previous) ref.toColumn = next;
      }
    }
  }

  const raw = data.raw;
  if (raw?.indexes) {
    const pattern = new RegExp(`\\b${escapeRegExp(previous)}\\b`, "g");
    raw.indexes = raw.indexes.map((item) => item.replace(pattern, next));
  }
  return { ok: true };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function addColumn(
  draft: DiagramDoc,
  nodeId: string,
  column?: Column,
  index?: number
): string | null {
  const node = findEntity(draft, nodeId);
  if (!node) return null;
  const data = node.data as unknown as EntityData;
  const nextColumn: Column = column
    ? cloneValue(column)
    : { name: uniqueColumnName(data.columns), type: "varchar(255)" };
  sanitizeColumnFlags(nextColumn);
  const at = index === undefined ? data.columns.length : Math.max(0, Math.min(index, data.columns.length));
  data.columns.splice(at, 0, nextColumn);
  node.size = entityCardSize(node);
  return nextColumn.name;
}

function uniqueColumnName(columns: Column[]): string {
  let index = columns.length + 1;
  let name = `column_${index}`;
  while (columns.some((column) => column.name === name)) {
    index += 1;
    name = `column_${index}`;
  }
  return name;
}

export function updateColumn(
  draft: DiagramDoc,
  nodeId: string,
  index: number,
  patch: Partial<Column>
): string[] {
  const node = findEntity(draft, nodeId);
  if (!node) return [];
  const data = node.data as unknown as EntityData;
  const column = data.columns[index];
  if (!column) return [];
  Object.assign(column, patch);
  if ("defaultValue" in patch) {
    if (column.defaultValue === "") column.defaultValue = null;
  }
  const notes = sanitizeColumnFlags(column);
  node.size = entityCardSize(node);
  // 主键 / 唯一约束变化后，未被用户覆盖的基数标签自动跟随
  for (const edge of draft.structure.edges) {
    if (edge.kind === "fk" && edge.from.node === nodeId && !edge.cardinality) {
      edge.label = computeEdgeLabel(draft, edge);
    }
  }
  return notes;
}

export function removeColumn(draft: DiagramDoc, nodeId: string, index: number): void {
  const node = findEntity(draft, nodeId);
  if (!node) return;
  const data = node.data as unknown as EntityData;
  const column = data.columns[index];
  if (!column) return;
  const name = column.name;
  data.columns.splice(index, 1);
  for (const edge of draft.structure.edges) {
    if (!edge.fkRefs) continue;
    edge.fkRefs = edge.fkRefs.filter((ref) => {
      if (edge.from.node === nodeId && ref.fromColumn === name) return false;
      if (edge.to.node === nodeId && ref.toColumn === name) return false;
      return true;
    });
    if (edge.kind === "fk") {
      const child = draft.structure.nodes.find((item) => item.id === edge.from.node);
      const childData = child?.data as unknown as EntityData | undefined;
      const allUnique =
        (edge.fkRefs?.length ?? 0) > 0 &&
        (edge.fkRefs ?? []).every((ref) => {
          const target = childData?.columns?.find((item) => item.name === ref.fromColumn);
          return Boolean(target && (target.unique || target.pk));
        });
      if (!edge.cardinality) edge.label = allUnique ? "1:1" : "1:N";
    }
  }
  node.size = entityCardSize(node);
}

export function moveColumn(draft: DiagramDoc, nodeId: string, from: number, to: number): void {
  const node = findEntity(draft, nodeId);
  if (!node) return;
  const data = node.data as unknown as EntityData;
  if (from === to || from < 0 || to < 0 || from >= data.columns.length || to >= data.columns.length) {
    return;
  }
  const [column] = data.columns.splice(from, 1);
  data.columns.splice(to, 0, column);
}

/** 外键映射：写入后按子表列约束重算标签（用户显式覆盖时不改） */
export function setFkRefs(draft: DiagramDoc, edgeId: string, refs: FkRef[]): void {
  const edge = draft.structure.edges.find((item) => item.id === edgeId);
  if (!edge) return;
  edge.fkRefs = refs.map((ref) => ({ ...ref }));
  if (!edge.cardinality) {
    edge.kind = "fk";
    edge.label = computeEdgeLabel(draft, edge);
  }
}

export function setCardinality(
  draft: DiagramDoc,
  edgeId: string,
  value: Cardinality | null
): void {
  const edge = draft.structure.edges.find((item) => item.id === edgeId);
  if (!edge) return;
  if (value) {
    edge.cardinality = value;
    edge.label = value;
  } else {
    delete edge.cardinality;
    edge.label = computeEdgeLabel(draft, edge);
  }
}

export function computeEdgeLabel(draft: DiagramDoc, edge: DiagramDoc["structure"]["edges"][number]): Cardinality {
  if (edge.cardinality) return edge.cardinality;
  const child = draft.structure.nodes.find((item) => item.id === edge.from.node);
  const data = child?.data as unknown as EntityData | undefined;
  const refs = edge.fkRefs ?? [];
  if (!data || refs.length === 0) return "1:N";
  return refs.every((ref) => {
    const column = data.columns.find((item) => item.name === ref.fromColumn);
    return Boolean(column && (column.unique || column.pk));
  })
    ? "1:1"
    : "1:N";
}

/** 修改字段类型时清理失效标记，返回提示供 toast 使用 */
export function setColumnType(
  draft: DiagramDoc,
  nodeId: string,
  index: number,
  type: string
): string[] {
  return updateColumn(draft, nodeId, index, { type: type || "varchar(255)" });
}

/** 实体当前外键列集合：用于卡片左侧高亮条 */
export function fkColumnsOf(doc: DiagramDoc, nodeId: string): Set<string> {
  const columns = new Set<string>();
  for (const edge of doc.structure.edges) {
    if (edge.kind !== "fk") continue;
    if (edge.from.node === nodeId) {
      for (const ref of edge.fkRefs ?? []) columns.add(ref.fromColumn);
    }
    if (edge.to.node === nodeId) {
      for (const ref of edge.fkRefs ?? []) columns.add(ref.toColumn);
    }
  }
  return columns;
}

export function nodeCenter(doc: DiagramDoc, node: DiagramNode): Point {
  const position = doc.layout.positions[node.id] ?? { x: 0, y: 0 };
  const size = nodeSize(node);
  return { x: position.x + size.w / 2, y: position.y + size.h / 2 };
}
