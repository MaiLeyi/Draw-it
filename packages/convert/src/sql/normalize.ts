/**
 * DDL → 中间模型。只做结构识别，不解释业务含义。
 * 无法识别的语句一律保留原文，交给导出阶段回填（宪章原则 8）。
 */
import type { Column, Dialect, FkRef, ImportedEntity, ImportedRelation, RawFragments } from "@drawit/core";
import { detectDialect, normalizedTableName, tableKey } from "./dialect";
import {
  matchingParen,
  readQualifiedName,
  splitStatements,
  splitTopLevel,
  tokenize,
  type Statement,
  type Token
} from "./tokenize";
import type {
  ImportHint,
  SqlError,
  SqlImportOptions,
  SqlImportResult,
  UnrecognizedStatement
} from "../types";

const COLUMN_STOP = new Set([
  "NULL",
  "NOT",
  "DEFAULT",
  "PRIMARY",
  "UNIQUE",
  "AUTO_INCREMENT",
  "AUTOINCREMENT",
  "REFERENCES",
  "CHECK",
  "COMMENT",
  "COLLATE",
  "GENERATED",
  "IDENTITY",
  "ON",
  "CONSTRAINT",
  "STORAGE",
  "ENCODE",
  "COMPRESS",
  "MASKING",
  "DISTKEY",
  "SORTKEY"
]);

interface ParsedTable extends ImportedEntity {
  key: string;
}

interface PendingRelation {
  childSchema?: string;
  childTable: string;
  childKey: string;
  parentSchema?: string;
  parentTable: string;
  refs: FkRef[];
  statement: string;
  line: number;
}

interface PendingIndex {
  schema?: string;
  table: string;
  text: string;
  line: number;
}

interface PendingComment {
  schema?: string;
  table: string;
  column?: string;
  text: string;
  line: number;
}

interface Context {
  dialect: Dialect;
  currentSchema?: string;
  tables: Map<string, ParsedTable>;
  order: string[];
  relations: PendingRelation[];
  unrecognized: UnrecognizedStatement[];
  errors: SqlError[];
  hints: ImportHint[];
  pendingIndexes: PendingIndex[];
  pendingComments: PendingComment[];
  statements: number;
  parsed: number;
}

function emptyRaw(): RawFragments {
  return { tableOptions: [], indexes: [], checks: [], comments: [], unrecognized: [] };
}

function textOf(statement: Statement, tokens: Token[], from: number, toExclusive: number): string {
  const first = tokens[from];
  const last = tokens[Math.min(toExclusive, tokens.length) - 1];
  if (!first || !last) return "";
  return statement.text.slice(first.start, last.end).trim();
}

function splitTableOptions(text: string): string[] {
  const cleaned = text.replace(/;\s*$/, "").trim();
  if (!cleaned) return [];
  const matcher =
    /(?:^|\s)(ENGINE|DEFAULT\s+CHARSET|CHARSET|COLLATE|AUTO_INCREMENT|ROW_FORMAT|COMMENT|PARTITION|TABLESPACE|WITH)\b/gi;
  const starts: number[] = [];
  let match: RegExpExecArray | null;
  while ((match = matcher.exec(cleaned))) {
    starts.push(match.index + (match[0].length - match[1].length));
  }
  if (starts.length === 0) return [cleaned];
  const parts: string[] = [];
  for (let i = 0; i < starts.length; i += 1) {
    const from = starts[i];
    const to = i + 1 < starts.length ? starts[i + 1] : cleaned.length;
    const part = cleaned.slice(from, to).trim().replace(/,\s*$/, "");
    if (part) parts.push(part);
  }
  return parts;
}

function markColumns(columns: Column[], names: string[], patch: Partial<Column>, dialect: Dialect): void {
  for (const name of names) {
    const target = columns.find(
      (column) => normalizedTableName(column.name, dialect) === normalizedTableName(name, dialect)
    );
    if (target) Object.assign(target, patch);
  }
}

function parseColumn(
  tokens: Token[],
  statement: Statement,
  dialect: Dialect,
  tableSchema: string | undefined,
  table: string,
  relations: PendingRelation[]
): Column | null {
  const nameToken = tokens[0];
  if (!nameToken || (nameToken.kind !== "word" && nameToken.kind !== "ident")) return null;

  let index = 1;
  let depth = 0;
  let stop = tokens.length;
  for (; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token.value === "(") depth += 1;
    if (token.value === ")") depth -= 1;
    if (depth === 0 && COLUMN_STOP.has(token.upper)) {
      if (token.upper === "NOT" && tokens[index + 1]?.upper === "NULL") {
        stop = index;
        break;
      }
      if (token.upper === "NULL" && tokens[index - 1]?.upper === "NOT") continue;
      stop = index;
      break;
    }
  }

  const type = textOf(statement, tokens, 1, stop);
  const column: Column = {
    name: nameToken.value,
    type: type || "varchar(255)"
  };
  if (/^(big|small)?serial$/i.test(type.trim())) {
    column.autoIncrement = true;
    column.nullable = false;
  }

  let i = stop;
  while (i < tokens.length) {
    const token = tokens[i];
    if (token.upper === "NOT" && tokens[i + 1]?.upper === "NULL") {
      column.nullable = false;
      i += 2;
      continue;
    }
    if (token.upper === "NULL") {
      column.nullable = true;
      i += 1;
      continue;
    }
    if (token.upper === "PRIMARY" && tokens[i + 1]?.upper === "KEY") {
      column.pk = true;
      column.nullable = false;
      i += 2;
      continue;
    }
    if (token.upper === "UNIQUE") {
      column.unique = true;
      i += 1;
      continue;
    }
    if (token.upper === "AUTO_INCREMENT" || token.upper === "AUTOINCREMENT") {
      column.autoIncrement = true;
      i += 1;
      continue;
    }
    if (token.upper === "GENERATED") {
      column.autoIncrement = true;
      while (i < tokens.length && tokens[i].value !== ")") i += 1;
      i += 1;
      continue;
    }
    if (token.upper === "DEFAULT") {
      const start = i + 1;
      let end = start;
      let localDepth = 0;
      while (end < tokens.length) {
        const current = tokens[end];
        if (current.value === "(") localDepth += 1;
        if (current.value === ")") localDepth -= 1;
        if (
          localDepth === 0 &&
          end > start &&
          (COLUMN_STOP.has(current.upper) || current.upper === "PRIMARY")
        ) {
          break;
        }
        end += 1;
      }
      const value = textOf(statement, tokens, start, end);
      column.defaultValue = value === "NULL" ? null : value || null;
      i = end;
      continue;
    }
    if (token.upper === "COMMENT" && tokens[i + 1]?.kind === "string") {
      column.comment = tokens[i + 1].value;
      i += 2;
      continue;
    }
    if (token.upper === "COLLATE") {
      i += 2;
      continue;
    }
    if (token.upper === "REFERENCES") {
      const parsed = parseReferences(tokens, i, dialect, tableSchema, table, statement);
      if (parsed) {
        relations.push({
          childSchema: tableSchema,
          childTable: table,
          childKey: tableKey(tableSchema, table, dialect),
          parentSchema: parsed.parentSchema,
          parentTable: parsed.parentTable,
          refs: [{ fromColumn: column.name, toColumn: parsed.parentColumns[0] ?? "id" }],
          statement: statement.text,
          line: statement.line
        });
        i = parsed.next;
        continue;
      }
    }
    if (token.upper === "CHECK" || token.upper === "CONSTRAINT") {
      while (i < tokens.length && tokens[i].value !== ")") i += 1;
      i += 1;
      continue;
    }
    i += 1;
  }
  return column;
}

function parseReferences(
  tokens: Token[],
  index: number,
  dialect: Dialect,
  childSchema: string | undefined,
  childTable: string,
  statement: Statement
): { parentSchema?: string; parentTable: string; parentColumns: string[]; next: number } | null {
  let i = index + 1;
  const name = readQualifiedName(tokens, i);
  if (!name) return null;
  i = name.next;
  let parentColumns: string[] = [];
  if (tokens[i]?.value === "(") {
    const close = matchingParen(tokens, i);
    if (close === -1) return null;
    parentColumns = tokens
      .slice(i + 1, close)
      .filter((token) => token.kind === "word" || token.kind === "ident")
      .map((token) => token.value);
    i = close + 1;
  }
  // 跳过 ON DELETE / ON UPDATE / MATCH 等修饰
  while (i < tokens.length) {
    const upper = tokens[i].upper;
    if (upper === "ON" && (tokens[i + 1]?.upper === "DELETE" || tokens[i + 1]?.upper === "UPDATE")) {
      i += 2;
      if (tokens[i]?.upper === "NO" && tokens[i + 1]?.upper === "ACTION") i += 2;
      else if (tokens[i]?.upper === "SET" && tokens[i + 1]?.upper === "NULL") i += 2;
      else if (tokens[i]?.upper === "SET" && tokens[i + 1]?.upper === "DEFAULT") i += 2;
      else i += 1;
      continue;
    }
    if (upper === "MATCH") {
      i += 2;
      continue;
    }
    if (upper === "DEFERRABLE" || upper === "INITIALLY") {
      i += 2;
      continue;
    }
    break;
  }
  void statement;
  void childSchema;
  void childTable;
  return {
    parentSchema: name.schema,
    parentTable: name.table,
    parentColumns,
    next: i
  };
}

function collectColumns(tokens: Token[], dialect: Dialect): string[] {
  return tokens
    .filter((token) => token.kind === "word" || token.kind === "ident")
    .map((token) => token.value)
    .filter((value) => !/^(KEY|INDEX|CONSTRAINT|PRIMARY|UNIQUE)$/i.test(value))
    .filter((value, index, list) => list.indexOf(value) === index)
    .map((value) => value)
    .filter((value) => dialect !== "mysql" || !value.includes("."));
}

function parseConstraint(
  part: Token[],
  statement: Statement,
  dialect: Dialect,
  schema: string | undefined,
  table: string,
  columns: Column[],
  raw: RawFragments,
  relations: PendingRelation[]
): void {
  const first = part[0]?.upper ?? "";
  const findIndex = (word: string, from = 0): number =>
    part.findIndex((token, index) => index >= from && token.upper === word);

  if (first === "CONSTRAINT") {
    const foreign = findIndex("FOREIGN");
    if (foreign !== -1) {
      parseTableForeignKey(part, foreign, statement, dialect, schema, table, relations);
      return;
    }
    const primary = findIndex("PRIMARY");
    if (primary !== -1) {
      const open = part.findIndex((token) => token.value === "(");
      const close = open === -1 ? -1 : matchingParen(part, open);
      if (close !== -1) {
        markColumns(columns, collectColumns(part.slice(open + 1, close), dialect), { pk: true, nullable: false }, dialect);
      }
      return;
    }
    const unique = findIndex("UNIQUE");
    if (unique !== -1) {
      const open = part.findIndex((token) => token.value === "(");
      const close = open === -1 ? -1 : matchingParen(part, open);
      if (close !== -1) {
        markColumns(columns, collectColumns(part.slice(open + 1, close), dialect), { unique: true }, dialect);
      }
      return;
    }
    const checkIndex = findIndex("CHECK");
    if (checkIndex !== -1) {
      raw.checks?.push(statement.text.slice(part[checkIndex].start, part[part.length - 1].end).trim());
    }
    return;
  }
  if (first === "PRIMARY") {
    const open = part.findIndex((token) => token.value === "(");
    const close = open === -1 ? -1 : matchingParen(part, open);
    if (close !== -1) {
      markColumns(columns, collectColumns(part.slice(open + 1, close), dialect), { pk: true, nullable: false }, dialect);
    }
    return;
  }
  if (first === "UNIQUE") {
    const open = part.findIndex((token) => token.value === "(");
    const close = open === -1 ? -1 : matchingParen(part, open);
    if (close !== -1) {
      markColumns(columns, collectColumns(part.slice(open + 1, close), dialect), { unique: true }, dialect);
    }
    return;
  }
  if (first === "FOREIGN") {
    parseTableForeignKey(part, 0, statement, dialect, schema, table, relations);
    return;
  }
  if (first === "KEY" || first === "INDEX" || first === "FULLTEXT" || first === "SPATIAL") {
    raw.indexes?.push(statement.text.slice(part[0].start, part[part.length - 1].end).trim());
    return;
  }
  if (first === "CHECK") {
    raw.checks?.push(statement.text.slice(part[0].start, part[part.length - 1].end).trim());
  }
}

function parseTableForeignKey(
  part: Token[],
  keyIndex: number,
  statement: Statement,
  dialect: Dialect,
  schema: string | undefined,
  table: string,
  relations: PendingRelation[]
): void {
  const open = part.findIndex((token, index) => index > keyIndex && token.value === "(");
  if (open === -1) return;
  const close = matchingParen(part, open);
  if (close === -1) return;
  const childColumns = collectColumns(part.slice(open + 1, close), dialect);
  const references = part.findIndex((token, index) => index > close && token.upper === "REFERENCES");
  if (references === -1) return;
  const parsed = parseReferences(part, references, dialect, schema, table, statement);
  if (!parsed) return;
  const refs: FkRef[] = [];
  const height = Math.min(childColumns.length, parsed.parentColumns.length);
  for (let i = 0; i < height; i += 1) {
    refs.push({ fromColumn: childColumns[i], toColumn: parsed.parentColumns[i] });
  }
  // 捕获 ON DELETE / ON UPDATE 动作
  for (let i = references; i < part.length - 1; i += 1) {
    if (part[i].upper !== "ON") continue;
    const action = collectAction(part, i + 2);
    if (part[i + 1]?.upper === "DELETE") {
      for (const ref of refs) ref.onDelete = action;
    }
    if (part[i + 1]?.upper === "UPDATE") {
      for (const ref of refs) ref.onUpdate = action;
    }
  }
  relations.push({
    childSchema: schema,
    childTable: table,
    childKey: tableKey(schema, table, dialect),
    parentSchema: parsed.parentSchema,
    parentTable: parsed.parentTable,
    refs,
    statement: statement.text,
    line: statement.line
  });
}

function collectAction(tokens: Token[], start: number): string {
  const first = tokens[start];
  if (!first) return "";
  if (first.upper === "NO" && tokens[start + 1]?.upper === "ACTION") return "NO ACTION";
  if (first.upper === "SET" && tokens[start + 1]) return `SET ${tokens[start + 1].upper}`;
  return first.upper;
}

function parseCreateTable(tokens: Token[], start: number, statement: Statement, ctx: Context): void {
  let i = start;
  if (tokens[i]?.upper === "IF" && tokens[i + 1]?.upper === "NOT" && tokens[i + 2]?.upper === "EXISTS") {
    i += 3;
  }
  const name = readQualifiedName(tokens, i);
  if (!name) {
    ctx.errors.push({
      message: "无法读取表名",
      line: statement.line,
      snippet: statement.text.slice(0, 120)
    });
    return;
  }
  const open = tokens.findIndex((token, index) => index >= name.next && token.value === "(");
  if (open === -1) {
    ctx.errors.push({
      message: "CREATE TABLE 缺少字段定义",
      line: statement.line,
      snippet: statement.text.slice(0, 120)
    });
    return;
  }
  const close = matchingParen(tokens, open);
  if (close === -1) {
    ctx.errors.push({
      message: "CREATE TABLE 括号未闭合",
      line: statement.line,
      snippet: statement.text.slice(0, 120)
    });
    return;
  }

  const schema = name.schema ?? ctx.currentSchema;
  const columns: Column[] = [];
  const raw = emptyRaw();
  const body = tokens.slice(open + 1, close);
  for (const part of splitTopLevel(body)) {
    const first = part[0]?.upper ?? "";
    const isConstraint =
      first === "CONSTRAINT" ||
      first === "PRIMARY" ||
      first === "UNIQUE" ||
      first === "FOREIGN" ||
      first === "KEY" ||
      first === "INDEX" ||
      first === "FULLTEXT" ||
      first === "SPATIAL" ||
      first === "CHECK";
    if (isConstraint) {
      parseConstraint(part, statement, ctx.dialect, schema, name.table, columns, raw, ctx.relations);
      continue;
    }
    const column = parseColumn(part, statement, ctx.dialect, schema, name.table, ctx.relations);
    if (!column) continue;
    if (columns.some((item) => item.name === column.name)) {
      ctx.hints.push({ level: "warning", message: `字段名重复已忽略：${name.table}.${column.name}` });
      continue;
    }
    columns.push(column);
  }

  const tailTokens = tokens.slice(close + 1);
  if (tailTokens.length > 0) {
    const optionsText = statement.text.slice(tailTokens[0].start);
    raw.tableOptions = splitTableOptions(optionsText);
  }

  const key = tableKey(schema, name.table, ctx.dialect);
  const existing = ctx.tables.get(key);
  if (existing) {
    for (const column of columns) {
      const target = existing.columns.find((item) => item.name === column.name);
      if (target) Object.assign(target, column);
      else existing.columns.push(column);
    }
    existing.raw = mergeRaw(existing.raw, raw);
    ctx.hints.push({
      level: "warning",
      message: `表重复定义，已合并：${schema ? `${schema}.` : ""}${name.table}`
    });
    return;
  }

  const table: ParsedTable = {
    key,
    schema,
    table: name.table,
    dialect: ctx.dialect,
    columns,
    raw
  };
  ctx.tables.set(key, table);
  ctx.order.push(key);
  ctx.parsed += 1;
}

function mergeRaw(left?: RawFragments, right?: RawFragments): RawFragments {
  const merged = emptyRaw();
  for (const field of ["tableOptions", "indexes", "checks", "comments", "unrecognized"] as const) {
    const values = [...(left?.[field] ?? []), ...(right?.[field] ?? [])];
    if (values.length > 0) merged[field] = values;
  }
  return merged;
}

function parseAlterTable(tokens: Token[], statement: Statement, ctx: Context): void {
  const name = readQualifiedName(tokens, 2);
  if (!name) {
    ctx.unrecognized.push({ text: statement.text, line: statement.line, reason: "无法读取 ALTER TABLE 表名" });
    return;
  }
  const key = tableKey(name.schema ?? ctx.currentSchema, name.table, ctx.dialect);
  const table = ctx.tables.get(key);
  if (!table) {
    ctx.unrecognized.push({
      text: statement.text,
      line: statement.line,
      reason: "ALTER TABLE 目标表未定义"
    });
    return;
  }
  const foreign = tokens.findIndex((token, index) => index > name.next && token.upper === "FOREIGN");
  if (foreign !== -1) {
    const before = ctx.relations.length;
    parseTableForeignKey(
      tokens,
      foreign,
      statement,
      ctx.dialect,
      table.schema,
      table.table,
      ctx.relations
    );
    if (ctx.relations.length > before) {
      ctx.parsed += 1;
      return;
    }
  }
  const primary = tokens.findIndex((token) => token.upper === "PRIMARY");
  if (primary !== -1) {
    const open = tokens.findIndex((token, index) => index > primary && token.value === "(");
    const close = open === -1 ? -1 : matchingParen(tokens, open);
    if (close !== -1) {
      markColumns(
        table.columns,
        collectColumns(tokens.slice(open + 1, close), ctx.dialect),
        { pk: true, nullable: false },
        ctx.dialect
      );
      ctx.parsed += 1;
      return;
    }
  }
  ctx.unrecognized.push({ text: statement.text, line: statement.line, reason: "未识别的 ALTER TABLE 语句" });
}

function parseCommentOn(tokens: Token[], statement: Statement, ctx: Context): void {
  const target = tokens[2]?.upper;
  const isTable = target === "TABLE";
  const isColumn = target === "COLUMN";
  if (!isTable && !isColumn) {
    ctx.unrecognized.push({ text: statement.text, line: statement.line, reason: "未识别的 COMMENT ON 语句" });
    return;
  }
  let i = 3;
  const parts: string[] = [];
  while (i < tokens.length && tokens[i].upper !== "IS") {
    if (tokens[i].value !== ".") parts.push(tokens[i].value);
    i += 1;
  }
  const commentToken = tokens[i + 1];
  if (parts.length === 0 || !commentToken) {
    ctx.unrecognized.push({ text: statement.text, line: statement.line, reason: "COMMENT ON 缺少目标或注释内容" });
    return;
  }
  let schema: string | undefined;
  let table: string;
  let column: string | undefined;
  if (isTable) {
    if (parts.length >= 2) {
      schema = parts[0];
      table = parts[1];
    } else {
      table = parts[0];
    }
  } else if (parts.length >= 3) {
    schema = parts[0];
    table = parts[1];
    column = parts[2];
  } else if (parts.length === 2) {
    table = parts[0];
    column = parts[1];
  } else {
    table = parts[0];
  }
  ctx.pendingComments.push({
    schema: schema ?? ctx.currentSchema,
    table,
    column,
    text: statement.text.trim(),
    line: statement.line
  });
  ctx.parsed += 1;
}

function parseCreateIndex(tokens: Token[], statement: Statement, ctx: Context): void {
  const on = tokens.findIndex((token) => token.upper === "ON");
  if (on === -1) {
    ctx.unrecognized.push({ text: statement.text, line: statement.line, reason: "CREATE INDEX 缺少 ON" });
    return;
  }
  const name = readQualifiedName(tokens, on + 1);
  if (!name) {
    ctx.unrecognized.push({ text: statement.text, line: statement.line, reason: "CREATE INDEX 缺少表名" });
    return;
  }
  ctx.pendingIndexes.push({
    schema: name.schema ?? ctx.currentSchema,
    table: name.table,
    text: statement.text.trim(),
    line: statement.line
  });
  ctx.parsed += 1;
}

function parseStatement(statement: Statement, ctx: Context): void {
  const tokens = tokenize(statement.text);
  if (tokens.length === 0) return;
  const first = tokens[0].upper;

  if (first === "USE") {
    const name = tokens[1];
    if (name) {
      ctx.currentSchema = name.value;
      ctx.parsed += 1;
    } else {
      ctx.unrecognized.push({ text: statement.text, line: statement.line, reason: "USE 缺少库名" });
    }
    return;
  }
  if (first === "\\CONNECT" || (first === "CONNECT" && tokens[1])) {
    ctx.currentSchema = tokens[1]?.value;
    ctx.parsed += 1;
    return;
  }

  if (first === "CREATE") {
    let i = 1;
    if (tokens[i]?.upper === "OR" && tokens[i + 1]?.upper === "REPLACE") i += 2;
    while (
      ["TEMPORARY", "UNLOGGED", "GLOBAL", "LOCAL", "IF"].includes(tokens[i]?.upper ?? "")
    ) {
      if (tokens[i]?.upper === "IF") {
        i += 3;
        continue;
      }
      i += 1;
    }
    if (tokens[i]?.upper === "TABLE") {
      parseCreateTable(tokens, i + 1, statement, ctx);
      return;
    }
    if (tokens[i]?.upper === "UNIQUE" && tokens[i + 1]?.upper === "INDEX") {
      parseCreateIndex(tokens.slice(i + 1), statement, ctx);
      return;
    }
    if (tokens[i]?.upper === "INDEX") {
      parseCreateIndex(tokens.slice(i), statement, ctx);
      return;
    }
    if (tokens[i]?.upper === "DATABASE" || tokens[i]?.upper === "SCHEMA") {
      ctx.unrecognized.push({
        text: statement.text,
        line: statement.line,
        reason: `${tokens[i].upper === "DATABASE" ? "CREATE DATABASE" : "CREATE SCHEMA"} 原文保留`
      });
      return;
    }
    ctx.unrecognized.push({ text: statement.text, line: statement.line, reason: "未识别的 CREATE 语句" });
    return;
  }

  if (first === "ALTER" && tokens[1]?.upper === "TABLE") {
    parseAlterTable(tokens, statement, ctx);
    return;
  }
  if (first === "COMMENT" && tokens[1]?.upper === "ON") {
    parseCommentOn(tokens, statement, ctx);
    return;
  }

  ctx.unrecognized.push({ text: statement.text, line: statement.line, reason: "未识别的语句" });
}

/** 语句切分后逐条解析，再把外键与透传片段挂回表 */
export function parseDdl(text: string, options: SqlImportOptions = {}): SqlImportResult {
  const explicit = options.dialect && options.dialect !== "auto" ? options.dialect : null;
  const documentDialect = options.documentDialect ?? "postgresql";
  const dialect = explicit ?? detectDialect(text) ?? documentDialect;
  const ctx: Context = {
    dialect,
    currentSchema: options.defaultSchema,
    tables: new Map(),
    order: [],
    relations: [],
    unrecognized: [],
    errors: [],
    hints: [],
    pendingIndexes: [],
    pendingComments: [],
    statements: 0,
    parsed: 0
  };

  const statements = splitStatements(text);
  ctx.statements = statements.length;
  for (const statement of statements) parseStatement(statement, ctx);

  // 透传片段回填：索引与注释可能先于建表出现
  for (const pending of ctx.pendingIndexes) {
    const table = findTable(ctx, pending.schema, pending.table);
    if (!table) {
      ctx.unrecognized.push({
        text: pending.text,
        line: pending.line,
        reason: "索引目标表未定义"
      });
      continue;
    }
    table.raw = table.raw ?? emptyRaw();
    table.raw.indexes = [...(table.raw.indexes ?? []), pending.text];
  }
  for (const pending of ctx.pendingComments) {
    const table = findTable(ctx, pending.schema, pending.table);
    if (!table) {
      ctx.unrecognized.push({
        text: pending.text,
        line: pending.line,
        reason: "注释目标表未定义"
      });
      continue;
    }
    table.raw = table.raw ?? emptyRaw();
    table.raw.comments = [...(table.raw.comments ?? []), pending.text];
    if (pending.column) {
      const column = table.columns.find(
        (item) => normalizedTableName(item.name, ctx.dialect) === normalizedTableName(pending.column!, ctx.dialect)
      );
      if (column) {
        const match = /IS\s+'((?:[^']|'')*)'/i.exec(pending.text);
        if (match) column.comment = match[1].replace(/''/g, "'");
      }
    }
  }

  const tables = ctx.order
    .map((key) => ctx.tables.get(key))
    .filter((table): table is ParsedTable => Boolean(table))
    .map(({ key: _key, ...table }) => table);

  const relations = resolveRelations(ctx);

  const blocking: SqlError[] = [];
  if (ctx.errors.length > 0 && tables.length === 0) blocking.push(ctx.errors[0]);
  if (tables.length === 0 && statements.length > 0 && ctx.unrecognized.length > 0 && ctx.errors.length === 0) {
    blocking.push({
      message: "没有识别出任何建表语句",
      line: ctx.unrecognized[0].line,
      snippet: ctx.unrecognized[0].text.slice(0, 120)
    });
  }

  return {
    dialect,
    tables,
    relations,
    unrecognized: ctx.unrecognized,
    errors: ctx.errors,
    blocking,
    hints: ctx.hints,
    stats: {
      statements: statements.length,
      parsed: ctx.parsed,
      failed: ctx.unrecognized.length + ctx.errors.length
    }
  };
}

function findTable(ctx: Context, schema: string | undefined, table: string): ParsedTable | undefined {
  const direct = ctx.tables.get(tableKey(schema ?? ctx.currentSchema, table, ctx.dialect));
  if (direct) return direct;
  return ctx.tables.get(tableKey(undefined, table, ctx.dialect)) ??
    Array.from(ctx.tables.values()).find(
      (item) =>
        normalizedTableName(item.table, ctx.dialect) === normalizedTableName(table, ctx.dialect)
    );
}

/** 外键解析：悬空外键整体进未识别，不建线、不建占位节点 */
function resolveRelations(ctx: Context): ImportedRelation[] {
  const merged = new Map<string, ImportedRelation>();
  for (const pending of ctx.relations) {
    const child = ctx.tables.get(pending.childKey);
    if (!child) {
      ctx.unrecognized.push({
        text: pending.statement,
        line: pending.line,
        reason: "外键所属表未定义",
        danglingFk: true
      });
      continue;
    }
    let parent = pending.parentSchema
      ? ctx.tables.get(tableKey(pending.parentSchema, pending.parentTable, ctx.dialect))
      : undefined;
    if (!parent) {
      parent = Array.from(ctx.tables.values()).find(
        (item) =>
          normalizedTableName(item.table, ctx.dialect) ===
          normalizedTableName(pending.parentTable, ctx.dialect)
      );
    }
    if (!parent) {
      ctx.unrecognized.push({
        text: pending.statement,
        line: pending.line,
        reason: `悬空外键：目标表 ${pending.parentTable} 不存在`,
        danglingFk: true
      });
      ctx.hints.push({
        level: "warning",
        message: `悬空外键已保留原文：${pending.childTable} → ${pending.parentTable}`
      });
      continue;
    }
    const refs = pending.refs.filter((ref) => {
      const valid = parent!.columns.some(
        (column) =>
          normalizedTableName(column.name, ctx.dialect) ===
          normalizedTableName(ref.toColumn, ctx.dialect)
      );
      if (!valid) {
        ctx.hints.push({
          level: "warning",
          message: `外键列不存在，已丢弃映射：${parent!.table}.${ref.toColumn}`
        });
      }
      return valid;
    });
    if (refs.length === 0) {
      ctx.unrecognized.push({
        text: pending.statement,
        line: pending.line,
        reason: "外键映射无效，未建立关系",
        danglingFk: true
      });
      continue;
    }
    const key = `${pending.childKey}\u0001${tableKey(parent.schema, parent.table, ctx.dialect)}`;
    const existing = merged.get(key);
    if (existing) {
      for (const ref of refs) {
        if (!existing.refs.some((item) => item.fromColumn === ref.fromColumn && item.toColumn === ref.toColumn)) {
          existing.refs.push(ref);
        }
      }
    } else {
      merged.set(key, {
        childSchema: child.schema,
        childTable: child.table,
        parentSchema: parent.schema,
        parentTable: parent.table,
        refs
      });
    }
  }
  return Array.from(merged.values());
}
