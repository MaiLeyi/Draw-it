/**
 * 轻量 SQL 分词与语句切分。
 * 只覆盖 DDL 需要的语法，不追求完整 SQL 语法树；目标是「原文进、原文出」。
 */

export type TokenKind = "word" | "ident" | "string" | "number" | "punct";

export interface Token {
  kind: TokenKind;
  value: string;
  raw: string;
  start: number;
  end: number;
  upper: string;
}

export interface Statement {
  text: string;
  line: number;
}

function isWordStart(char: string): boolean {
  return /[\p{L}_@$\\\u0080-\uffff]/u.test(char);
}

function isWordChar(char: string): boolean {
  return /[\p{L}\p{N}_@$\\\u0080-\uffff]/u.test(char);
}

function lineAt(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text[i] === "\n") line += 1;
  }
  return line;
}

/** 去掉语句前的注释块，避免注释污染未识别片段 */
function stripLeadingComments(text: string): string {
  let value = text;
  for (;;) {
    const match = /^\s*(?:--[^\n]*(?:\n|$)|#[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)/.exec(value);
    if (!match) break;
    value = value.slice(match[0].length);
  }
  return value.trim();
}

/** 按分号切分语句，跳过字符串、注释与 PG dollar-quote 内的分号 */
export function splitStatements(sql: string): Statement[] {
  const statements: Statement[] = [];
  let start = 0;
  let quote: string | null = null;
  let dollarTag: string | null = null;
  let inLineComment = false;
  let inBlockComment = false;

  const push = (end: number) => {
    const raw = sql.slice(start, end);
    const text = stripLeadingComments(raw);
    if (text) {
      const leading = raw.search(/\S/);
      statements.push({ text, line: lineAt(sql, start + Math.max(0, leading)) });
    }
  };

  for (let i = 0; i < sql.length; i += 1) {
    const char = sql[i];
    const next = sql[i + 1];

    if (inLineComment) {
      if (char === "\n") inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (char === "*" && next === "/") {
        inBlockComment = false;
        i += 1;
      }
      continue;
    }
    if (dollarTag) {
      if (sql.startsWith(dollarTag, i)) {
        i += dollarTag.length - 1;
        dollarTag = null;
      }
      continue;
    }
    if (quote) {
      if (char === "\\" && quote === "'") {
        i += 1;
        continue;
      }
      if (char === quote) {
        if (next === quote) {
          i += 1;
        } else {
          quote = null;
        }
      }
      continue;
    }

    if (char === "-" && next === "-") {
      inLineComment = true;
      i += 1;
      continue;
    }
    if (char === "#") {
      inLineComment = true;
      continue;
    }
    if (char === "/" && next === "*") {
      inBlockComment = true;
      i += 1;
      continue;
    }
    if (char === "'" || char === '"' || char === "`") {
      quote = char;
      continue;
    }
    if (char === "$") {
      const match = /^\$[A-Za-z0-9_]*\$/.exec(sql.slice(i));
      if (match) {
        dollarTag = match[0];
        i += dollarTag.length - 1;
        continue;
      }
    }
    if (char === ";") {
      push(i + 1);
      start = i + 1;
    }
  }
  push(sql.length);
  return statements;
}

/** 语句内分词；注释直接跳过，字符串与标识符保留原文 */
export function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const char = text[i];
    const next = text[i + 1];
    if (/\s/.test(char)) {
      i += 1;
      continue;
    }
    if (char === "-" && next === "-") {
      while (i < text.length && text[i] !== "\n") i += 1;
      continue;
    }
    if (char === "#") {
      while (i < text.length && text[i] !== "\n") i += 1;
      continue;
    }
    if (char === "/" && next === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i += 1;
      i += 2;
      continue;
    }
    if (char === "'" || char === '"' || char === "`") {
      const quote = char;
      const start = i;
      i += 1;
      let value = "";
      while (i < text.length) {
        const current = text[i];
        if (current === "\\" && quote === "'") {
          value += text[i + 1] ?? "";
          i += 2;
          continue;
        }
        if (current === quote) {
          if (text[i + 1] === quote) {
            value += quote;
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        value += current;
        i += 1;
      }
      tokens.push({
        kind: quote === "'" ? "string" : "ident",
        value,
        raw: text.slice(start, i),
        start,
        end: i,
        upper: value.toUpperCase()
      });
      continue;
    }
    if (/[0-9]/.test(char) || (char === "." && /[0-9]/.test(next ?? ""))) {
      const start = i;
      i += 1;
      while (i < text.length && /[0-9.]/.test(text[i])) i += 1;
      const raw = text.slice(start, i);
      tokens.push({ kind: "number", value: raw, raw, start, end: i, upper: raw });
      continue;
    }
    if (isWordStart(char)) {
      const start = i;
      i += 1;
      while (i < text.length && isWordChar(text[i])) i += 1;
      const raw = text.slice(start, i);
      tokens.push({ kind: "word", value: raw, raw, start, end: i, upper: raw.toUpperCase() });
      continue;
    }
    const start = i;
    i += 1;
    tokens.push({ kind: "punct", value: char, raw: char, start, end: i, upper: char });
  }
  return tokens;
}

/** 读取限定名：schema.table / "schema"."table" */
export function readQualifiedName(
  tokens: Token[],
  index: number
): { schema?: string; table: string; next: number } | null {
  const first = tokens[index];
  if (!first || (first.kind !== "word" && first.kind !== "ident")) return null;
  if (tokens[index + 1]?.value === ".") {
    const second = tokens[index + 2];
    if (!second || (second.kind !== "word" && second.kind !== "ident")) return null;
    return { schema: first.value, table: second.value, next: index + 3 };
  }
  return { table: first.value, next: index + 1 };
}

/** 找到与左括号匹配的右括号下标 */
export function matchingParen(tokens: Token[], openIndex: number): number {
  let depth = 0;
  for (let i = openIndex; i < tokens.length; i += 1) {
    if (tokens[i].value === "(") depth += 1;
    if (tokens[i].value === ")") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** 按顶层逗号切分括号内的定义 */
export function splitTopLevel(tokens: Token[]): Token[][] {
  const parts: Token[][] = [];
  let current: Token[] = [];
  let depth = 0;
  for (const token of tokens) {
    if (token.value === "(") depth += 1;
    if (token.value === ")") depth -= 1;
    if (token.value === "," && depth === 0) {
      if (current.length > 0) parts.push(current);
      current = [];
      continue;
    }
    current.push(token);
  }
  if (current.length > 0) parts.push(current);
  return parts;
}
