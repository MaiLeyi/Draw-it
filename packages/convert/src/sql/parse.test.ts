import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  createDoc,
  createEntityAt,
  entityNaturalKey,
  type DiagramDoc,
  type ImportedEntity,
  type ImportedRelation
} from "@drawit/core";
import { detectDialect, diffImport, generateDdl, parseDdl } from "../index";

const fixture = (name: string): string =>
  readFileSync(new URL(`../../../../tests/fixtures/sql/${name}`, import.meta.url), "utf8");

function buildDoc(
  tables: ImportedEntity[],
  relations: ImportedRelation[],
  unrecognized: string[] = []
): DiagramDoc {
  const doc = createDoc({ title: "模型", kind: "datamodel", preset: "database" });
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
      { x: (index % 6) * 340, y: Math.floor(index / 6) * 240 }
    );
  });
  relations.forEach((relation, index) => {
    const childKey = entityNaturalKey({
      schema: relation.childSchema,
      table: relation.childTable
    });
    const parentKey = entityNaturalKey({
      schema: relation.parentSchema,
      table: relation.parentTable
    });
    if (!doc.structure.nodes.some((node) => node.id === childKey)) return;
    if (!doc.structure.nodes.some((node) => node.id === parentKey)) return;
    doc.structure.edges.push({
      id: `fk_${index}`,
      kind: "fk",
      from: { node: childKey },
      to: { node: parentKey },
      label: "1:N",
      router: "orthogonal",
      fkRefs: relation.refs.map((ref) => ({ ...ref }))
    });
  });
  if (unrecognized.length > 0) {
    doc.meta = { raw: { unrecognized } };
  }
  return doc;
}

describe("MySQL 解析", () => {
  const sql = fixture("mysql-production.sql");
  const parsed = parseDdl(sql);

  it("识别 30 张表、29 条外键与表选项", () => {
    expect(parsed.dialect).toBe("mysql");
    expect(parsed.tables).toHaveLength(30);
    expect(parsed.relations).toHaveLength(29);
    const first = parsed.tables[0];
    expect(first.schema).toBe("shop");
    expect(first.table).toBe("t01");
    const id = first.columns.find((column) => column.name === "id")!;
    expect(id.type).toBe("BIGINT UNSIGNED");
    expect(id.pk).toBe(true);
    expect(id.autoIncrement).toBe(true);
    expect(id.nullable).toBe(false);
    const name = first.columns.find((column) => column.name === "name")!;
    expect(name.unique).toBe(true);
    expect(name.comment).toBe("名称");
    expect(first.columns.find((column) => column.name === "amount")?.defaultValue).toBe("0.00");
    expect(first.raw?.tableOptions).toEqual([
      "ENGINE=InnoDB",
      "DEFAULT CHARSET=utf8mb4",
      "COLLATE=utf8mb4_0900_ai_ci"
    ]);
    expect(first.raw?.indexes?.length).toBeGreaterThanOrEqual(1);
    const firstRelation = parsed.relations[0];
    expect(firstRelation.childTable).toBe("t02");
    expect(firstRelation.parentTable).toBe("t01");
    expect(firstRelation.refs[0]).toMatchObject({
      fromColumn: "t01_id",
      toColumn: "id",
      onDelete: "CASCADE"
    });
  });

  it("未识别语句保留原文，不阻断解析", () => {
    expect(parsed.blocking).toHaveLength(0);
    expect(parsed.unrecognized.map((item) => item.text)).toEqual([
      "CREATE DATABASE shop;",
      "SET NAMES utf8mb4;"
    ]);
  });

  it("解析 30 张表耗时低于 2 秒", () => {
    const started = performance.now();
    const again = parseDdl(sql);
    expect(again.tables).toHaveLength(30);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe("PostgreSQL 解析", () => {
  const parsed = parseDdl(fixture("postgres-production.sql"));

  it("识别 schema、serial、注释与带时区类型", () => {
    expect(parsed.dialect).toBe("postgresql");
    expect(parsed.tables).toHaveLength(30);
    expect(parsed.relations).toHaveLength(29);
    const first = parsed.tables[0];
    expect(first.schema).toBe("public");
    const id = first.columns.find((column) => column.name === "id")!;
    expect(id.pk).toBe(true);
    expect(id.autoIncrement).toBe(true);
    expect(first.columns.find((column) => column.name === "name")?.comment).toBe("名称");
    expect(first.columns.find((column) => column.name === "created_at")?.type).toBe(
      "TIMESTAMP WITH TIME ZONE"
    );
    expect(first.raw?.comments?.length).toBe(2);
    expect(parsed.unrecognized[0].text).toContain("CREATE EXTENSION");
  });
});

describe("外键边界", () => {
  it("循环与自引用外键全部识别", () => {
    const parsed = parseDdl(fixture("circular-fk.sql"));
    expect(parsed.tables).toHaveLength(3);
    expect(parsed.relations).toHaveLength(3);
    const self = parsed.relations.find((relation) => relation.childTable === "self_ref");
    expect(self?.parentTable).toBe("self_ref");
  });

  it("复合外键与 ALTER TABLE 外键可识别", () => {
    const parsed = parseDdl(fixture("composite-fk.sql"));
    expect(parsed.tables).toHaveLength(2);
    const composite = parsed.relations.find((relation) => relation.childTable === "child");
    expect(composite?.refs).toHaveLength(2);
    expect(composite?.refs[0].onDelete).toBe("CASCADE");
    expect(composite?.refs[0].onUpdate).toBe("NO ACTION");
  });

  it("悬空外键不建占位实体，原文保留", () => {
    const parsed = parseDdl(
      "CREATE TABLE child (id INT PRIMARY KEY, parent_id INT, FOREIGN KEY (parent_id) REFERENCES missing (id));"
    );
    expect(parsed.tables).toHaveLength(1);
    expect(parsed.relations).toHaveLength(0);
    expect(parsed.unrecognized.some((item) => item.danglingFk)).toBe(true);
  });

  it("MySQL 表名大小写不同视为同一张表并提示", () => {
    const parsed = parseDdl(
      "CREATE TABLE Foo (id INT PRIMARY KEY, a INT); CREATE TABLE foo (b INT);",
      { dialect: "mysql" }
    );
    expect(parsed.tables).toHaveLength(1);
    expect(parsed.tables[0].table).toBe("Foo");
    expect(parsed.tables[0].columns.map((column) => column.name)).toEqual(["id", "a", "b"]);
    expect(parsed.hints.some((hint) => hint.message.includes("重复定义"))).toBe(true);
  });
});

describe("差异预览", () => {
  it("给出新增、变更与删除", () => {
    const parsed = parseDdl(fixture("mysql-production.sql"));
    const doc = buildDoc(parsed.tables, parsed.relations);
    const changed: ImportedEntity[] = parsed.tables.map((table) => ({
      ...table,
      columns: table.columns.map((column) => ({ ...column }))
    }));
    changed[0].columns[1].type = "VARCHAR(128)";
    changed[0].columns.push({ name: "status", type: "tinyint", nullable: false });
    const diff = diffImport(doc, [...changed.slice(0, 29), {
      schema: "shop",
      table: "t31",
      dialect: "mysql",
      columns: [{ name: "id", type: "bigint", pk: true }]
    }]);
    expect(diff.total.added).toBe(1);
    expect(diff.total.updated).toBe(1);
    expect(diff.total.removed).toBe(1);
    expect(diff.changed[0].summary.join(" ")).toContain("status");
  });
});

describe("DDL 生成与往返", () => {
  it("父表先建，循环外键拆为 ALTER TABLE", () => {
    const parsed = parseDdl(fixture("circular-fk.sql"));
    const doc = buildDoc(parsed.tables, parsed.relations);
    const generated = generateDdl(doc, { dialect: "postgresql" });
    const createB = generated.sql.indexOf("CREATE TABLE b");
    const createA = generated.sql.indexOf("CREATE TABLE a");
    expect(createA).toBeGreaterThanOrEqual(0);
    expect(createB).toBeGreaterThan(createA);
    expect(generated.sql).toContain("ALTER TABLE");
    expect(generated.hints.some((hint) => hint.message.includes("循环"))).toBe(true);
  });

  it("MySQL 往返稳定：生成 → 解析 → 再生成", () => {
    const parsed = parseDdl(fixture("mysql-production.sql"));
    const doc = buildDoc(
      parsed.tables,
      parsed.relations,
      parsed.unrecognized.map((item) => item.text)
    );
    const first = generateDdl(doc, { dialect: "mysql" }).sql;
    const reparsed = parseDdl(first, { dialect: "mysql", defaultSchema: "shop" });
    expect(reparsed.tables).toHaveLength(30);
    expect(reparsed.relations).toHaveLength(29);
    const second = generateDdl(
      buildDoc(
        reparsed.tables,
        reparsed.relations,
        reparsed.unrecognized.map((item) => item.text)
      ),
      { dialect: "mysql" }
    ).sql;
    expect(second).toBe(first);
  });

  it("PostgreSQL 往返稳定，注释不重复", () => {
    const parsed = parseDdl(fixture("postgres-production.sql"));
    const doc = buildDoc(
      parsed.tables,
      parsed.relations,
      parsed.unrecognized.map((item) => item.text)
    );
    const first = generateDdl(doc, { dialect: "postgresql" }).sql;
    expect(first.split("COMMENT ON COLUMN public.t01.name").length - 1).toBe(1);
    const reparsed = parseDdl(first, { dialect: "postgresql" });
    expect(reparsed.tables).toHaveLength(30);
    expect(reparsed.relations).toHaveLength(29);
    const second = generateDdl(
      buildDoc(
        reparsed.tables,
        reparsed.relations,
        reparsed.unrecognized.map((item) => item.text)
      ),
      { dialect: "postgresql" }
    ).sql;
    expect(second).toBe(first);
  });

  it("复合外键往返保留两条映射", () => {
    const parsed = parseDdl(fixture("composite-fk.sql"));
    const doc = buildDoc(parsed.tables, parsed.relations);
    const sql = generateDdl(doc, { dialect: "postgresql" }).sql;
    expect(sql).toContain("FOREIGN KEY (tenant_id, parent_code)");
    const again = parseDdl(sql, { dialect: "postgresql" });
    const composite = again.relations.find((relation) => relation.childTable === "child");
    expect(composite?.refs).toHaveLength(2);
  });

  it("自然键重复为阻断级提示，空表跳过", () => {
    const doc = createDoc({ title: "坏模型", kind: "datamodel", preset: "database" });
    const data = { table: "dup", dialect: "postgresql" as const, columns: [{ name: "id", type: "int", pk: true }] };
    createEntityAt(doc, data, { x: 0, y: 0 });
    createEntityAt(doc, data, { x: 300, y: 0 });
    createEntityAt(
      doc,
      { table: "empty", dialect: "postgresql", columns: [] },
      { x: 600, y: 0 }
    );
    const generated = generateDdl(doc, { dialect: "postgresql" });
    expect(generated.hints.some((hint) => hint.level === "blocking")).toBe(true);
    expect(generated.hints.some((hint) => hint.message.includes("空表"))).toBe(true);
    expect(generated.stats.skippedEmpty).toBe(1);
  });

  it("MySQL 的 CREATE INDEX 并入建表语句", () => {
    const parsed = parseDdl(fixture("mysql-production.sql"));
    const doc = buildDoc(parsed.tables, parsed.relations);
    const sql = generateDdl(doc, { dialect: "mysql" }).sql;
    expect(sql).not.toContain("CREATE INDEX idx_t01_created");
    expect(sql).toContain("KEY idx_t01_created (created_at)");
  });

  it("方言识别覆盖典型标记", () => {
    expect(detectDialect("CREATE TABLE t (id INT AUTO_INCREMENT)")).toBe("mysql");
    expect(detectDialect("CREATE TABLE t (id BIGSERIAL); COMMENT ON TABLE t IS 'x';")).toBe(
      "postgresql"
    );
  });
});
