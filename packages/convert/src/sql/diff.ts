/**
 * 导入差异：只比较结构与透传，不比较坐标、尺寸与配色。
 * 纯函数，UI 与测试共用。
 */
import {
  entityNaturalKey,
  entityNodes,
  isEntityNode,
  type Column,
  type DiagramDoc,
  type ImportedEntity
} from "@drawit/core";
import type { MergeDiff, TableDiff } from "../types";
import { normalizedTableName } from "./dialect";

function columnMap(columns: Column[]): Map<string, Column> {
  const map = new Map<string, Column>();
  for (const column of columns) map.set(column.name, column);
  return map;
}

function describeColumn(column: Column): string {
  const flags = [
    column.pk ? "PK" : "",
    column.unique ? "UQ" : "",
    column.nullable === false ? "NOT NULL" : "",
    column.autoIncrement ? "AUTO" : "",
    column.defaultValue != null ? `DEFAULT ${column.defaultValue}` : ""
  ].filter(Boolean);
  return `${column.name} ${column.type}${flags.length ? ` [${flags.join(", ")}]` : ""}`;
}

function sameColumn(left: Column, right: Column): boolean {
  return (
    left.type === right.type &&
    Boolean(left.pk) === Boolean(right.pk) &&
    Boolean(left.unique) === Boolean(right.unique) &&
    Boolean(left.autoIncrement) === Boolean(right.autoIncrement) &&
    nullable(left) === nullable(right) &&
    (left.defaultValue ?? null) === (right.defaultValue ?? null) &&
    (left.comment ?? "") === (right.comment ?? "")
  );
}

function nullable(column: Column): boolean {
  return column.nullable !== false && !column.pk;
}

function sameRaw(left?: ImportedEntity["raw"], right?: ImportedEntity["raw"]): boolean {
  const keys = ["tableOptions", "indexes", "checks", "comments", "unrecognized"] as const;
  return keys.every((key) => {
    const a = left?.[key] ?? [];
    const b = right?.[key] ?? [];
    return a.length === b.length && a.every((item, index) => item === b[index]);
  });
}

function diffTable(
  nodeId: string,
  beforeColumns: Column[],
  after: ImportedEntity,
  orderChanged: boolean
): TableDiff {
  const before = columnMap(beforeColumns);
  const afterMap = columnMap(after.columns);
  const summary: string[] = [];
  const details: string[] = [];

  for (const column of after.columns) {
    if (!before.has(column.name)) {
      summary.push(`+${column.name}`);
      details.push(`新增字段 ${describeColumn(column)}`);
    }
  }
  for (const column of beforeColumns) {
    if (!afterMap.has(column.name)) {
      summary.push(`-${column.name}`);
      details.push(`删除字段 ${describeColumn(column)}`);
    }
  }
  for (const column of after.columns) {
    const previous = before.get(column.name);
    if (!previous) continue;
    if (previous.type !== column.type) {
      summary.push(`type: ${previous.name} ${previous.type} → ${column.type}`);
      details.push(`类型变化 ${describeColumn(previous)} → ${column.type}`);
    }
    const flagDiff: string[] = [];
    if (Boolean(previous.pk) !== Boolean(column.pk)) flagDiff.push(`PK ${Boolean(column.pk) ? "开" : "关"}`);
    if (Boolean(previous.unique) !== Boolean(column.unique)) flagDiff.push(`UQ ${Boolean(column.unique) ? "开" : "关"}`);
    if (Boolean(previous.autoIncrement) !== Boolean(column.autoIncrement)) {
      flagDiff.push(`AUTO ${Boolean(column.autoIncrement) ? "开" : "关"}`);
    }
    if (nullable(previous) !== nullable(column)) {
      flagDiff.push(nullable(column) ? "可空" : "非空");
    }
    if ((previous.defaultValue ?? null) !== (column.defaultValue ?? null)) {
      flagDiff.push(`默认值 ${previous.defaultValue ?? "无"} → ${column.defaultValue ?? "无"}`);
    }
    if ((previous.comment ?? "") !== (column.comment ?? "")) {
      flagDiff.push("注释变化");
    }
    if (!sameColumn(previous, column)) {
      summary.push(`${column.name}: ${flagDiff.join(" / ") || "字段属性变化"}`);
      details.push(`${column.name}：${flagDiff.join("；") || "字段属性变化"}`);
    }
  }
  if (orderChanged) {
    summary.push("字段顺序将被重排");
    details.push("字段顺序与 DDL 不一致，应用后按 DDL 顺序重排");
  }

  return {
    key: entityNaturalKey(after),
    table: after.table,
    schema: after.schema,
    status: "changed",
    summary,
    details,
    columnsBefore: beforeColumns.length,
    columnsAfter: after.columns.length,
    orderChanged
  };
}

/** 文档与导入结果的差异：added / changed / removed */
export function diffImport(doc: DiagramDoc, tables: ImportedEntity[]): MergeDiff {
  const entities = entityNodes(doc).map((node) => ({
    id: node.id,
    data: node.data
  }));
  const used = new Set<string>();
  const added: TableDiff[] = [];
  const changed: TableDiff[] = [];

  const findMatch = (table: ImportedEntity) => {
    const exact = entities.find(
      (entity) => !used.has(entity.id) && entityNaturalKey(entity.data) === entityNaturalKey(table)
    );
    if (exact) return exact;
    return entities.find((entity) => {
      if (used.has(entity.id)) return false;
      if (entity.data.table !== table.table) {
        const left = normalizedTableName(entity.data.table, table.dialect);
        const right = normalizedTableName(table.table, table.dialect);
        if (left !== right) return false;
      }
      return !entity.data.schema || !table.schema;
    });
  };

  for (const table of tables) {
    const match = findMatch(table);
    if (!match) {
      added.push({
        key: entityNaturalKey(table),
        table: table.table,
        schema: table.schema,
        status: "added",
        summary: table.columns.slice(0, 3).map((column) => `+${column.name}`),
        details: table.columns.map(describeColumn),
        columnsBefore: 0,
        columnsAfter: table.columns.length,
        orderChanged: false
      });
      continue;
    }
    used.add(match.id);
    const beforeNames = match.data.columns.map((column) => column.name);
    const afterNames = table.columns.map((column) => column.name);
    const orderChanged =
      beforeNames.length === afterNames.length &&
      beforeNames.some((name, index) => name !== afterNames[index]);
    const diff = diffTable(match.id, match.data.columns, table, orderChanged);
    const rawChanged = !sameRaw(match.data.raw, table.raw);
    const dialectChanged = match.data.dialect !== table.dialect;
    const schemaChanged = (match.data.schema ?? "") !== (table.schema ?? "");
    if (diff.summary.length > 0 || rawChanged || dialectChanged || schemaChanged) {
      if (rawChanged) {
        diff.summary.push("表选项/索引/注释将按 DDL 覆盖");
        diff.details.push("透传片段将被 DDL 覆盖");
      }
      if (dialectChanged) {
        diff.summary.push(`方言 ${match.data.dialect} → ${table.dialect}`);
      }
      if (schemaChanged) {
        diff.summary.push(`schema ${match.data.schema ?? "无"} → ${table.schema ?? "无"}`);
      }
      diff.status = "changed";
      changed.push(diff);
    }
  }

  const removed: TableDiff[] = entities
    .filter((entity) => !used.has(entity.id))
    .map((entity) => ({
      key: entityNaturalKey(entity.data),
      table: entity.data.table,
      schema: entity.data.schema,
      status: "removed" as const,
      summary: ["DDL 中不存在"],
      details: entity.data.columns.map(describeColumn),
      columnsBefore: entity.data.columns.length,
      columnsAfter: 0,
      orderChanged: false
    }));

  return {
    added,
    changed,
    removed,
    total: { added: added.length, updated: changed.length, removed: removed.length }
  };
}

/** 文档中混入的非实体节点计数 */
export function countNonEntityNodes(doc: DiagramDoc): number {
  return doc.structure.nodes.filter((node) => !isEntityNode(node)).length;
}
