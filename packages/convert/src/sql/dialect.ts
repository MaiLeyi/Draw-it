import type { Dialect } from "@drawit/core";

/** 常见保留字：只在生成 DDL 时决定是否加引号，不追求完整列表 */
const RESERVED = new Set(
  (
    "add all alter and any as asc authorization between bigint binary blob both by case cast char " +
    "character check collate column commit constraint create cross current_date current_time " +
    "current_timestamp database date decimal default delete desc distinct double drop else end " +
    "exists false float for foreign from full grant group having in index inner insert int integer " +
    "intersect into is join key left like limit natural not null numeric offset on or order outer " +
    "primary references rename replace revoke right schema select serial set smallint table then to " +
    "trigger true union unique update user using values varchar view when where with"
  ).split(" ")
);

export function isReservedWord(name: string): boolean {
  return RESERVED.has(name.toLowerCase());
}

export function quoteIdent(name: string, dialect: Dialect): string {
  const needsQuote = !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || isReservedWord(name);
  if (!needsQuote) return name;
  if (dialect === "mysql") return `\`${name.replace(/`/g, "``")}\``;
  return `"${name.replace(/"/g, '""')}"`;
}

export function quoteQualified(schema: string | undefined, table: string, dialect: Dialect): string {
  const quotedTable = quoteIdent(table, dialect);
  return schema ? `${quoteIdent(schema, dialect)}.${quotedTable}` : quotedTable;
}

/** 自动识别方言：显式特征优先，无法判断时返回 null 由调用方回退 */
export function detectDialect(text: string): Dialect | null {
  let mysql = 0;
  let postgres = 0;
  if (/`/.test(text)) mysql += 2;
  if (/AUTO_INCREMENT/i.test(text)) mysql += 2;
  if (/ENGINE\s*=/i.test(text)) mysql += 2;
  if (/\bTINYINT\b|\bMEDIUMINT\b|\bLONGTEXT\b|\bDATETIME\b/i.test(text)) mysql += 1;
  if (/\bSERIAL\b|\bBIGSERIAL\b|\bSMALLSERIAL\b/i.test(text)) postgres += 2;
  if (/COMMENT\s+ON\s+/i.test(text)) postgres += 2;
  if (/::/.test(text)) postgres += 2;
  if (/\bJSONB\b|\bBYTEA\b|\bTIMESTAMPTZ\b|\bUUID\b/i.test(text)) postgres += 1;
  if (/\bUSE\s+[`"\w]/i.test(text)) mysql += 1;
  if (mysql === 0 && postgres === 0) return null;
  return postgres > mysql ? "postgresql" : "mysql";
}

/** MySQL 表名大小写不敏感，归一化只用于比对，不改展示名 */
export function normalizedTableName(name: string, dialect: Dialect): string {
  return dialect === "mysql" ? name.toLowerCase() : name;
}

export function tableKey(
  schema: string | undefined,
  table: string,
  dialect: Dialect
): string {
  const normalizedSchema = schema ? normalizedTableName(schema, dialect) : "";
  return `${normalizedSchema}\u0000${normalizedTableName(table, dialect)}`;
}
