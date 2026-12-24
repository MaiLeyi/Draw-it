import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  createDoc,
  createEntityAt,
  entityNaturalKey,
  type DiagramDoc,
  type Dialect
} from "@drawit/core";
import { generateDdl, parseDdl } from "../index";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function buildDoc(
  tables: ReturnType<typeof parseDdl>["tables"],
  relations: ReturnType<typeof parseDdl>["relations"],
  unrecognized: string[]
): DiagramDoc {
  const doc = createDoc({ title: "roundtrip", kind: "datamodel", preset: "database" });
  tables.forEach((table, index) => {
    createEntityAt(
      doc,
      {
        schema: table.schema,
        table: table.table,
        dialect: table.dialect,
        columns: table.columns.map((column) => ({ ...column })),
        raw: table.raw ? JSON.parse(JSON.stringify(table.raw)) : undefined
      },
      { x: (index % 5) * 340, y: Math.floor(index / 5) * 260 }
    );
  });
  relations.forEach((relation, index) => {
    const child = entityNaturalKey({ schema: relation.childSchema, table: relation.childTable });
    const parent = entityNaturalKey({ schema: relation.parentSchema, table: relation.parentTable });
    if (!doc.structure.nodes.some((node) => node.id === child)) return;
    if (!doc.structure.nodes.some((node) => node.id === parent)) return;
    doc.structure.edges.push({
      id: `fk_${index}`,
      kind: "fk",
      from: { node: child },
      to: { node: parent },
      label: "1:N",
      router: "orthogonal",
      fkRefs: relation.refs.map((ref) => ({ ...ref }))
    });
  });
  if (unrecognized.length > 0) doc.meta = { raw: { unrecognized } };
  return doc;
}

describe("SQL 往返脚本", () => {
  it("生成 → 解析 → 再生成一致，并输出 HTML 报告", () => {
    const file = process.env.ROUNDTRIP_FILE;
    if (!file) return;
    const dialect = (process.env.ROUNDTRIP_DIALECT as Dialect) || "postgresql";
    const out = process.env.ROUNDTRIP_OUT ||
      "docs/validate/2026-12-24-sql-roundtrip.html";
    const original = readFileSync(resolve(file), "utf8");
    const parsed = parseDdl(original, { dialect });
    expect(parsed.blocking).toHaveLength(0);
    const first = generateDdl(
      buildDoc(parsed.tables, parsed.relations, parsed.unrecognized.map((item) => item.text)),
      { dialect }
    ).sql;
    const reparsed = parseDdl(first, { dialect });
    const second = generateDdl(
      buildDoc(
        reparsed.tables,
        reparsed.relations,
        reparsed.unrecognized.map((item) => item.text)
      ),
      { dialect }
    ).sql;
    const equal = first === second;

    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(
      out,
      `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8" />
<title>SQL 往返验证 · ${escapeHtml(file)}</title>
<style>
body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;margin:24px;background:#f6f7f9;color:#1f2937}
h1{font-size:18px;margin:0 0 6px}
.meta{font-size:12px;color:#64748b;margin-bottom:16px}
.badge{display:inline-block;padding:2px 8px;border-radius:999px;background:${equal ? "#dcfce7" : "#fee2e2"};color:${equal ? "#166534" : "#991b1b"};font-size:12px;margin-left:8px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}
section{background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:12px;min-width:0}
h2{font-size:13px;margin:0 0 8px}
pre{font-family:"SF Mono",ui-monospace,Menlo,monospace;font-size:11px;line-height:1.6;white-space:pre-wrap;max-height:70vh;overflow:auto;margin:0}
ul{font-size:12px;line-height:1.7;padding-left:18px}
</style></head><body>
<h1>SQL 往返验证</h1>
<div class="meta">${escapeHtml(file)} · ${dialect} · ${parsed.tables.length} 张表 · ${parsed.relations.length} 条关系
<span class="badge">${equal ? "PASS：两次生成完全一致" : "FAIL：两次生成不一致"}</span></div>
<section style="margin-bottom:16px"><h2>解析统计</h2><ul>
<li>语句 ${parsed.stats.statements} 条，解析成功 ${parsed.stats.parsed} 条，失败/未识别 ${parsed.stats.failed} 条</li>
<li>未识别片段 ${parsed.unrecognized.length} 条，已原样保留并在导出时回填</li>
<li>生成提示 ${generateDdl(buildDoc(reparsed.tables, reparsed.relations, reparsed.unrecognized.map((item) => item.text)), { dialect }).hints.length} 条</li>
</ul></section>
<div class="grid">
<section><h2>原始 SQL</h2><pre>${escapeHtml(original)}</pre></section>
<section><h2>第一次生成（自原文解析后）</h2><pre>${escapeHtml(first)}</pre></section>
</div>
<div class="grid" style="margin-top:16px">
<section><h2>第二次生成（自第一次生成解析后）</h2><pre>${escapeHtml(second)}</pre></section>
<section><h2>第一次与第二次差异</h2><pre>${escapeHtml(
        equal ? "无差异" : "存在差异，请对比左右两栏"
      )}</pre></section>
</div>
</body></html>
`,
      "utf8"
    );
    expect(equal).toBe(true);
    expect(parsed.tables.length).toBeGreaterThan(0);
  });
});
