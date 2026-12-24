/**
 * 数据模型图的纯函数与文档校正。
 * 这里的函数不依赖渲染层，索引、布局、导入导出共用同一套推导规则。
 */
import {
  cloneValue,
  nodeSize,
  uid,
  type Cardinality,
  type Column,
  type DiagramDoc,
  type DiagramEdge,
  type DiagramNode,
  type Dialect,
  type EntityData,
  type FkRef,
  type Point,
  type RawFragments,
  type ViewMode
} from "./model";

export const ENTITY_TYPE = "entity";
export const ENTITY_DEFAULT_WIDTH = 260;
export const ENTITY_MIN_WIDTH = 200;
export const ENTITY_MAX_WIDTH = 520;
export const ENTITY_HEADER_HEIGHT = 36;
export const ENTITY_ROW_HEIGHT = 26;
export const ENTITY_FOOTER_HEIGHT = 24;
export const ENTITY_MAX_HEIGHT = 600;
export const ENTITY_SCROLL_ROWS = 21;

export function isEntityNode(node: DiagramNode | undefined | null): node is DiagramNode & {
  data: EntityData;
} {
  return Boolean(node && node.type === ENTITY_TYPE && node.data && typeof node.data === "object");
}

export function entityData(node: DiagramNode | undefined | null): EntityData | null {
  return isEntityNode(node) ? (node.data as unknown as EntityData) : null;
}

/** 自然键：有 schema 时为 schema.table，否则为 table */
export function entityNaturalKey(data: Pick<EntityData, "schema" | "table">): string {
  const table = data.table.trim();
  const schema = data.schema?.trim();
  return schema ? `${schema}.${table}` : table;
}

export function parseNaturalKey(key: string): { schema?: string; table: string } {
  const index = key.indexOf(".");
  if (index === -1) return { table: key };
  return { schema: key.slice(0, index), table: key.slice(index + 1) };
}

/** 卡片尺寸：高度由内容推导，宽度取文档值 */
export function entityCardSize(
  node: Pick<DiagramNode, "data" | "size">
): { w: number; h: number } {
  const data = node.data as EntityData | undefined;
  const rows = Math.max(1, data?.columns?.length ?? 0);
  const width = Math.min(
    ENTITY_MAX_WIDTH,
    Math.max(ENTITY_MIN_WIDTH, Math.round(node.size?.w ?? ENTITY_DEFAULT_WIDTH))
  );
  const rawHeight = ENTITY_HEADER_HEIGHT + ENTITY_ROW_HEIGHT * rows + ENTITY_FOOTER_HEIGHT;
  return { w: width, h: Math.min(ENTITY_MAX_HEIGHT, rawHeight) };
}

const NUMERIC_TYPES =
  /^(?:tiny|small|medium|big)?(?:int|serial)|^serial|^decimal|^numeric|^number|^real$|^double|^float|^money/;
const TIME_TYPES = /^(?:date|time|timestamp|datetime|year|interval)/;
const BOOL_TYPES = /^(?:bool|boolean|bit)/;
const BINARY_TYPES = /^(?:blob|binary|varbinary|bytea|image|longblob|mediumblob|tinyblob)/;
const JSON_TYPES = /^(?:json|jsonb)/;
const STRING_TYPES = /^(?:char|varchar|character|nvarchar|nchar|text|citext|clob|uuid|enum|set)/;

export type ColumnCategory =
  | "int"
  | "decimal"
  | "string"
  | "time"
  | "bool"
  | "json"
  | "binary"
  | "other";

/** 类型类别只用于渲染着色，永不写入文档 */
export function columnCategory(type: string): ColumnCategory {
  const value = type.trim().toLowerCase();
  if (!value) return "other";
  if (JSON_TYPES.test(value)) return "json";
  if (BINARY_TYPES.test(value)) return "binary";
  if (BOOL_TYPES.test(value)) return "bool";
  if (TIME_TYPES.test(value)) return "time";
  if (STRING_TYPES.test(value)) return "string";
  if (NUMERIC_TYPES.test(value)) {
    return /decimal|numeric|number|real|double|float|money/.test(value) ? "decimal" : "int";
  }
  return "other";
}

export function isNumericType(type: string): boolean {
  return NUMERIC_TYPES.test(type.trim().toLowerCase());
}

/** 类型变更后清理失效标记；返回被清理项的提示文案 */
export function sanitizeColumnFlags(column: Column): string[] {
  const notes: string[] = [];
  if (column.autoIncrement && !isNumericType(column.type)) {
    delete column.autoIncrement;
    notes.push(`类型 ${column.type || "空"} 不支持自增，已清除自增标记`);
  }
  if (column.pk && column.nullable === true) {
    column.nullable = false;
    notes.push("主键字段必须非空，已取消可空");
  }
  return notes;
}

export function defaultColumn(type: "id" | "normal", dialect: Dialect): Column {
  if (type === "id") {
    return dialect === "mysql"
      ? { name: "id", type: "bigint", pk: true, nullable: false, autoIncrement: true }
      : { name: "id", type: "bigserial", pk: true, nullable: false, autoIncrement: true };
  }
  return { name: "", type: dialect === "mysql" ? "varchar(255)" : "varchar(255)" };
}

export function createEntityNode(data: EntityData): DiagramNode {
  const node: DiagramNode = {
    id: entityNaturalKey(data),
    type: ENTITY_TYPE,
    text: data.table,
    data: cloneValue(data) as unknown as Record<string, unknown>
  };
  node.size = entityCardSize(node);
  return node;
}

export function docDialect(doc: DiagramDoc): Dialect {
  const value = doc.meta?.dialect;
  if (value === "mysql" || value === "postgresql") return value;
  return doc.preset === "er" ? "postgresql" : "mysql";
}

export function docViewMode(doc: DiagramDoc): ViewMode {
  const value = doc.meta?.viewMode;
  if (value === "logical" || value === "physical") return value;
  return doc.preset === "er" ? "logical" : "physical";
}

export function docDefaultSchema(doc: DiagramDoc): string | undefined {
  const value = doc.meta?.defaultSchema;
  return typeof value === "string" && value ? value : undefined;
}

export function docUnrecognized(doc: DiagramDoc): string[] {
  const raw = doc.meta?.raw;
  if (!raw || typeof raw !== "object") return [];
  const list = (raw as { unrecognized?: unknown }).unrecognized;
  return Array.isArray(list) ? list.filter((item): item is string => typeof item === "string") : [];
}

export function entityNodes(doc: DiagramDoc): Array<DiagramNode & { data: EntityData }> {
  return doc.structure.nodes.filter(isEntityNode) as Array<DiagramNode & { data: EntityData }>;
}

/** 子表外键列唯一（或本身是主键）时基数为 1:1，否则 1:N */
export function deriveCardinality(doc: DiagramDoc, edge: DiagramEdge): Cardinality {
  if (edge.cardinality) return edge.cardinality;
  const child = doc.structure.nodes.find((node) => node.id === edge.from.node);
  const data = entityData(child);
  if (!data) return "1:N";
  const refs = edge.fkRefs ?? [];
  if (refs.length === 0) return "1:N";
  const oneToOne = refs.every((ref) => {
    const column = data.columns.find((item) => item.name === ref.fromColumn);
    return Boolean(column && (column.unique || column.pk));
  });
  return oneToOne ? "1:1" : "1:N";
}

/** 自动套用字段映射建议：同名同类型优先，其次 {x}_id ↔ id */
export function suggestFkMapping(child: EntityData, parent: EntityData): FkRef[] {
  const refs: FkRef[] = [];
  const used = new Set<string>();
  for (const column of child.columns) {
    const exact = parent.columns.find(
      (item) => item.name.toLowerCase() === column.name.toLowerCase() && item.type === column.type
    );
    if (exact && !used.has(exact.name)) {
      refs.push({ fromColumn: column.name, toColumn: exact.name });
      used.add(exact.name);
      continue;
    }
    const base = column.name.replace(/_?id$/i, "");
    const suffix = column.name.toLowerCase().endsWith("id")
      ? parent.columns.find(
          (item) =>
            item.name.toLowerCase() === "id" &&
            (item.type === column.type || columnCategory(item.type) === columnCategory(column.type))
        )
      : undefined;
    if (suffix && !used.has(suffix.name)) {
      refs.push({ fromColumn: column.name, toColumn: suffix.name });
      used.add(suffix.name);
      continue;
    }
    if (base && base !== column.name) {
      const named = parent.columns.find((item) => item.name.toLowerCase() === base.toLowerCase());
      if (named && !used.has(named.name)) {
        refs.push({ fromColumn: column.name, toColumn: named.name });
        used.add(named.name);
      }
    }
  }
  return refs;
}

export interface ImportedEntity {
  schema?: string;
  table: string;
  dialect: Dialect;
  columns: Column[];
  raw?: RawFragments;
}

export interface ImportedRelation {
  childSchema?: string;
  childTable: string;
  parentSchema?: string;
  parentTable: string;
  refs: FkRef[];
}

export interface ApplyImportInput {
  entities: ImportedEntity[];
  relations: ImportedRelation[];
  removeMissing?: boolean;
  removeKeys?: string[];
  keepLocal?: string[];
  defaultSchema?: string;
  dialect?: Dialect;
  unrecognized?: string[];
  dropUnrecognized?: boolean;
}

export interface ApplyImportResult {
  added: number;
  updated: number;
  removed: number;
}

function findEntityNode(
  doc: DiagramDoc,
  table: string,
  schema?: string,
  defaultSchema?: string
): DiagramNode | undefined {
  const candidates = [
    entityNaturalKey({ schema: schema ?? defaultSchema, table }),
    entityNaturalKey({ table })
  ];
  return doc.structure.nodes.find(
    (node) => isEntityNode(node) && candidates.includes(entityNaturalKey(node.data as unknown as EntityData))
  );
}

/** 导入覆盖导致自然键变化时，同步迁移所有引用 */
function migrateEntityId(draft: DiagramDoc, node: DiagramNode, nextId: string): void {
  if (node.id === nextId) return;
  if (draft.structure.nodes.some((item) => item.id !== node.id && item.id === nextId)) return;
  const previous = node.id;
  const position = draft.layout.positions[previous];
  if (position) {
    draft.layout.positions[nextId] = position;
    delete draft.layout.positions[previous];
  }
  draft.layout.pinned = draft.layout.pinned.map((id) => (id === previous ? nextId : id));
  for (const edge of draft.structure.edges) {
    if (edge.from.node === previous) edge.from.node = nextId;
    if (edge.to.node === previous) edge.to.node = nextId;
  }
  for (const group of draft.structure.groups) {
    group.members = group.members.map((id) => (id === previous ? nextId : id));
  }
  node.id = nextId;
}

/** 导入应用：新增 / 覆盖 / 可选删除，一次命令完成 */
export function applyImport(draft: DiagramDoc, input: ApplyImportInput): ApplyImportResult {
  const keep = new Set(input.keepLocal ?? []);
  let added = 0;
  let updated = 0;
  let removed = 0;

  const seen = new Set<string>();
  for (const entity of input.entities) {
    const key = entityNaturalKey(entity);
    if (keep.has(key)) continue;
    seen.add(key);
    const schema = entity.schema ?? input.defaultSchema;
    const existing = findEntityNode(draft, entity.table, schema, input.defaultSchema);
    if (existing) {
      const data = existing.data as unknown as EntityData;
      data.schema = schema;
      data.table = entity.table;
      data.dialect = entity.dialect;
      data.columns = cloneValue(entity.columns);
      if (entity.raw) data.raw = cloneValue(entity.raw);
      else delete data.raw;
      existing.text = entity.table;
      migrateEntityId(draft, existing, entityNaturalKey({ schema, table: entity.table }));
      existing.size = entityCardSize(existing);
      updated += 1;
    } else {
      const node = createEntityNode({
        schema,
        table: entity.table,
        dialect: entity.dialect,
        columns: cloneValue(entity.columns),
        raw: entity.raw ? cloneValue(entity.raw) : undefined
      });
      if (!node.size) node.size = entityCardSize(node);
      draft.structure.nodes.push(node);
      added += 1;
    }
  }

  const removeSet = new Set(input.removeKeys ?? []);
  const shouldRemove = (key: string): boolean => {
    if (keep.has(key)) return false;
    if (input.removeMissing) return !seen.has(key);
    return removeSet.has(key);
  };
  const removeIds = draft.structure.nodes
    .filter((node) => isEntityNode(node) && shouldRemove(entityNaturalKey(node.data as unknown as EntityData)))
    .map((node) => node.id);
  if (removeIds.length > 0) {
    const remove = new Set(removeIds);
    draft.structure.nodes = draft.structure.nodes.filter((node) => !remove.has(node.id));
    draft.structure.edges = draft.structure.edges.filter(
      (edge) => !remove.has(edge.from.node) && !remove.has(edge.to.node)
    );
    draft.structure.groups = draft.structure.groups
      .map((group) => ({ ...group, members: group.members.filter((id) => !remove.has(id)) }))
      .filter((group) => group.members.length > 0);
    removeIds.forEach((id) => delete draft.layout.positions[id]);
    draft.layout.pinned = draft.layout.pinned.filter((id) => !remove.has(id));
    removed = removeIds.length;
  }

  const layoutNew = () => {
    const unplaced = draft.structure.nodes.filter(
      (node) => isEntityNode(node) && !draft.layout.positions[node.id]
    );
    if (unplaced.length === 0) return;
    const existing = draft.structure.nodes.filter((node) => draft.layout.positions[node.id]);
    let baseX = 0;
    let baseY = 0;
    for (const node of existing) {
      const position = draft.layout.positions[node.id];
      const size = nodeSize(node);
      baseX = Math.max(baseX, position.x + size.w);
      baseY = Math.max(baseY, position.y + size.h);
    }
    if (existing.length === 0) {
      baseX = 0;
      baseY = 0;
    } else {
      baseX += 120;
      baseY = 0;
    }
    unplaced.forEach((node, index) => {
      const size = nodeSize(node);
      draft.layout.positions[node.id] = {
        x: baseX + (index % 4) * (size.w + 80),
        y: baseY + Math.floor(index / 4) * (size.h + 56)
      };
    });
  };
  layoutNew();

  for (const relation of input.relations) {
    const child = findEntityNode(draft, relation.childTable, relation.childSchema, input.defaultSchema);
    const parent = findEntityNode(draft, relation.parentTable, relation.parentSchema, input.defaultSchema);
    if (!child || !parent || child.id === parent.id) continue;
    const existing = draft.structure.edges.find(
      (edge) =>
        edge.kind === "fk" && edge.from.node === child.id && edge.to.node === parent.id
    );
    const refs = cloneValue(relation.refs);
    if (existing) {
      existing.fkRefs = refs;
      const childData = entityData(child)!;
      const oneToOne = refs.length > 0 && refs.every((ref) => {
        const column = childData.columns.find((item) => item.name === ref.fromColumn);
        return Boolean(column && (column.unique || column.pk));
      });
      existing.label = oneToOne ? "1:1" : "1:N";
    } else {
      const oneToOne = refs.length > 0 && refs.every((ref) => {
        const column = entityData(child)!.columns.find((item) => item.name === ref.fromColumn);
        return Boolean(column && (column.unique || column.pk));
      });
      draft.structure.edges.push({
        id: uid("fk"),
        kind: "fk",
        from: { node: child.id },
        to: { node: parent.id },
        label: oneToOne ? "1:1" : "1:N",
        router: "orthogonal",
        waypoints: [],
        fkRefs: refs
      });
    }
  }

  const meta = { ...(draft.meta ?? {}) };
  if (input.dialect) meta.dialect = input.dialect;
  if (input.defaultSchema) meta.defaultSchema = input.defaultSchema;
  if (input.unrecognized) {
    const existing = meta.raw && typeof meta.raw === "object"
      ? { ...(meta.raw as Record<string, unknown>) }
      : {};
    if (input.dropUnrecognized) {
      // 用户选择丢弃本次导入片段：不写入新片段，已有片段保持不变
    } else {
      const previous = Array.isArray(existing.unrecognized)
        ? (existing.unrecognized as string[])
        : [];
      existing.unrecognized = Array.from(new Set([...previous, ...input.unrecognized]));
    }
    meta.raw = existing;
  }
  draft.meta = meta;

  return { added, updated, removed };
}

/** 读取校正：不拒绝加载，只把文档修正到自洽 */
export function normalizeEntityDoc(doc: DiagramDoc): string[] {
  const notes: string[] = [];
  const remap = new Map<string, string>();

  for (const node of doc.structure.nodes) {
    if (!isEntityNode(node)) continue;
    const data = node.data as unknown as EntityData;
    if (!data.columns) data.columns = [];
    if (data.table !== node.text) {
      node.text = data.table;
      notes.push(`实体 ${node.id} 的表名已按 data.table 校正`);
    }
    const key = entityNaturalKey(data);
    if (key !== node.id) {
      remap.set(node.id, key);
      node.id = key;
      notes.push(`实体 id 已校正为 ${key}`);
    }
    node.size = entityCardSize(node);
  }

  if (remap.size > 0) {
    const positions: Record<string, Point> = {};
    for (const [id, position] of Object.entries(doc.layout.positions)) {
      positions[remap.get(id) ?? id] = position;
    }
    doc.layout.positions = positions;
    doc.layout.pinned = doc.layout.pinned.map((id) => remap.get(id) ?? id);
    for (const edge of doc.structure.edges) {
      edge.from.node = remap.get(edge.from.node) ?? edge.from.node;
      edge.to.node = remap.get(edge.to.node) ?? edge.to.node;
    }
    for (const group of doc.structure.groups) {
      group.members = group.members.map((id) => remap.get(id) ?? id);
    }
  }

  return notes;
}

/** 校正后的实体 id 列表，供导入/导出提示 */
export function invalidEntityWarnings(doc: DiagramDoc): string[] {
  const warnings: string[] = [];
  const seen = new Set<string>();
  for (const node of doc.structure.nodes) {
    if (!isEntityNode(node)) continue;
    const data = node.data as unknown as EntityData;
    if (!data.columns || data.columns.length === 0) {
      warnings.push(`空表实体：${entityNaturalKey(data)}`);
    }
    if (seen.has(entityNaturalKey(data))) {
      warnings.push(`自然键重复：${entityNaturalKey(data)}`);
    }
    seen.add(entityNaturalKey(data));
  }
  return warnings;
}
