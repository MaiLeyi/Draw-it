import type {
  Column,
  Dialect,
  ImportedEntity,
  ImportedRelation,
  RawFragments
} from "@drawit/core";

export type { Column, Dialect, ImportedEntity, ImportedRelation, RawFragments };

export interface SqlError {
  message: string;
  line: number;
  snippet: string;
}

export interface UnrecognizedStatement {
  text: string;
  line: number;
  reason: string;
  danglingFk?: boolean;
}

export interface ImportHint {
  level: "info" | "warning";
  message: string;
  tableKey?: string;
}

export interface SqlImportOptions {
  dialect?: "auto" | Dialect;
  documentDialect?: Dialect;
  defaultSchema?: string;
}

export interface SqlImportResult {
  dialect: Dialect;
  tables: ImportedEntity[];
  relations: ImportedRelation[];
  unrecognized: UnrecognizedStatement[];
  errors: SqlError[];
  blocking: SqlError[];
  hints: ImportHint[];
  stats: { statements: number; parsed: number; failed: number };
}

export interface TableDiff {
  key: string;
  table: string;
  schema?: string;
  status: "added" | "changed" | "removed";
  summary: string[];
  details: string[];
  columnsBefore: number;
  columnsAfter: number;
  orderChanged: boolean;
}

export interface MergeDiff {
  added: TableDiff[];
  changed: TableDiff[];
  removed: TableDiff[];
  total: { added: number; updated: number; removed: number };
}

export interface GenerateOptions {
  dialect: Dialect;
  includeIndexes?: boolean;
  includeComments?: boolean;
  includeTableOptions?: boolean;
  targetSchema?: string;
}

export interface GenerateHint {
  level: "warning" | "blocking";
  message: string;
  nodeId?: string;
  edgeId?: string;
}

export interface GenerateResult {
  sql: string;
  hints: GenerateHint[];
  stats: { tables: number; skippedEmpty: number; ignoredNodes: number };
}
