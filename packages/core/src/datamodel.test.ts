import { describe, expect, it } from "vitest";
import {
  applyImport,
  createDoc,
  createEntityAt,
  createEntityNode,
  deriveCardinality,
  docViewMode,
  DocSession,
  entityCardSize,
  entityNaturalKey,
  fkColumnsOf,
  moveColumn,
  normalizeEntityDoc,
  parseDoc,
  removeColumn,
  renameColumn,
  renameEntity,
  setCardinality,
  setFkRefs,
  suggestFkMapping,
  updateColumn,
  type DiagramDoc,
  type EntityData
} from "./index";

function makeDoc(): DiagramDoc {
  const doc = createDoc({ title: "模型", kind: "datamodel", preset: "database" });
  createEntityAt(
    doc,
    {
      schema: "public",
      table: "users",
      dialect: "postgresql",
      columns: [
        { name: "id", type: "bigserial", pk: true, nullable: false, autoIncrement: true },
        { name: "email", type: "varchar(120)", nullable: false, unique: true }
      ]
    },
    { x: 0, y: 0 }
  );
  createEntityAt(
    doc,
    {
      schema: "public",
      table: "orders",
      dialect: "postgresql",
      columns: [
        { name: "id", type: "bigserial", pk: true, nullable: false, autoIncrement: true },
        { name: "user_id", type: "bigint", nullable: false }
      ],
      raw: { indexes: ["CREATE INDEX idx_user ON orders (user_id)"], tableOptions: [] }
    },
    { x: 320, y: 0 }
  );
  doc.structure.edges.push({
    id: "fk_orders_users",
    kind: "fk",
    from: { node: "public.orders" },
    to: { node: "public.users" },
    label: "1:N",
    router: "orthogonal",
    fkRefs: [{ fromColumn: "user_id", toColumn: "id" }]
  });
  doc.structure.groups.push({ id: "g1", text: "基础", members: ["public.users", "public.orders"] });
  doc.layout.pinned.push("public.users");
  return doc;
}

describe("实体卡片尺寸", () => {
  it("高度按字段数推导并锁定 600", () => {
    const node = createEntityNode({
      table: "t",
      dialect: "mysql",
      columns: [{ name: "id", type: "int" }]
    });
    expect(entityCardSize(node)).toEqual({ w: 260, h: 86 });
    const many = createEntityNode({
      table: "t2",
      dialect: "mysql",
      columns: Array.from({ length: 25 }, (_, index) => ({ name: `c${index}`, type: "int" }))
    });
    expect(entityCardSize(many).h).toBe(600);
  });

  it("宽度取文档值并限制在 200-520", () => {
    const node = createEntityNode({ table: "t", dialect: "mysql", columns: [] });
    expect(entityCardSize({ data: node.data, size: { w: 100, h: 10 } }).w).toBe(200);
    expect(entityCardSize({ data: node.data, size: { w: 900, h: 10 } }).w).toBe(520);
  });
});

describe("改名级联", () => {
  it("表改名同步 id、位置、边端点、分组成员与 pinned", () => {
    const doc = makeDoc();
    const result = renameEntity(doc, "public.orders", { schema: "public", table: "order_items" });
    expect(result.ok).toBe(true);
    expect(result.id).toBe("public.order_items");
    expect(doc.structure.nodes.some((node) => node.id === "public.order_items")).toBe(true);
    expect(doc.layout.positions["public.order_items"]).toBeTruthy();
    expect(doc.layout.positions["public.orders"]).toBeUndefined();
    expect(doc.structure.edges[0].from.node).toBe("public.order_items");
    expect(doc.structure.groups[0].members).toContain("public.order_items");
    const users = doc.structure.nodes.find((node) => node.id === "public.users")!;
    renameEntity(doc, "public.users", { schema: "public", table: "app_users" });
    expect(doc.layout.pinned).toContain("public.app_users");
    expect(doc.structure.edges[0].to.node).toBe("public.app_users");
    expect(users.text).toBe("app_users");
  });

  it("改名冲突被拒绝且原数据不变", () => {
    const doc = makeDoc();
    const result = renameEntity(doc, "public.orders", { schema: "public", table: "users" });
    expect(result.ok).toBe(false);
    expect(doc.structure.nodes.some((node) => node.id === "public.orders")).toBe(true);
  });

  it("字段改名同步 fkRefs 与 raw.indexes", () => {
    const doc = makeDoc();
    const result = renameColumn(doc, "public.orders", 1, "buyer_id");
    expect(result.ok).toBe(true);
    expect(doc.structure.edges[0].fkRefs?.[0].fromColumn).toBe("buyer_id");
    const orders = doc.structure.nodes.find((node) => node.id === "public.orders")!;
    expect((orders.data as unknown as EntityData).raw?.indexes?.[0]).toContain("buyer_id");
  });

  it("字段重名被拒绝", () => {
    const doc = makeDoc();
    expect(renameColumn(doc, "public.orders", 1, "id").ok).toBe(false);
  });

  it("删除字段清理外键映射但保留连线", () => {
    const doc = makeDoc();
    removeColumn(doc, "public.orders", 1);
    expect(doc.structure.edges).toHaveLength(1);
    expect(doc.structure.edges[0].fkRefs).toEqual([]);
  });
});

describe("基数与映射建议", () => {
  it("唯一外键推导为 1:1，用户覆盖优先", () => {
    const doc = makeDoc();
    const orders = doc.structure.nodes.find((node) => node.id === "public.orders")!;
    updateColumn(doc, "public.orders", 1, { unique: true });
    expect(doc.structure.edges[0].label).toBe("1:1");
    expect(deriveCardinality(doc, doc.structure.edges[0])).toBe("1:1");
    setCardinality(doc, doc.structure.edges[0].id, "1:N");
    expect(doc.structure.edges[0].label).toBe("1:N");
    expect(deriveCardinality(doc, doc.structure.edges[0])).toBe("1:N");
    setCardinality(doc, doc.structure.edges[0].id, null);
    expect(doc.structure.edges[0].label).toBe("1:1");
    expect((orders.data as unknown as EntityData).columns[1].unique).toBe(true);
  });

  it("同名同类型优先匹配字段", () => {
    const child: EntityData = {
      table: "orders",
      dialect: "mysql",
      columns: [
        { name: "id", type: "bigint" },
        { name: "email", type: "varchar(120)" }
      ]
    };
    const parent: EntityData = {
      table: "users",
      dialect: "mysql",
      columns: [
        { name: "id", type: "bigint" },
        { name: "email", type: "varchar(120)" }
      ]
    };
    expect(suggestFkMapping(child, parent)).toEqual([
      { fromColumn: "id", toColumn: "id" },
      { fromColumn: "email", toColumn: "email" }
    ]);
  });
});

describe("导入合并", () => {
  it("新增、覆盖、保留本地与删除", () => {
    const doc = makeDoc();
    const counts = applyImport(doc, {
      entities: [
        {
          schema: "public",
          table: "orders",
          dialect: "postgresql",
          columns: [{ name: "id", type: "bigint", pk: true }]
        },
        {
          schema: "public",
          table: "products",
          dialect: "postgresql",
          columns: [{ name: "id", type: "bigint", pk: true }]
        }
      ],
      relations: [
        {
          childSchema: "public",
          childTable: "products",
          parentSchema: "public",
          parentTable: "orders",
          refs: [{ fromColumn: "id", toColumn: "id" }]
        }
      ],
      keepLocal: ["public.users"]
    });
    expect(counts).toEqual({ added: 1, updated: 1, removed: 0 });
    expect(doc.structure.nodes.some((node) => node.id === "public.products")).toBe(true);
    expect(doc.structure.nodes.some((node) => node.id === "public.users")).toBe(true);
    const products = doc.structure.nodes.find((node) => node.id === "public.products")!;
    expect(productKey(products)).toBe("public.products");
    expect(doc.structure.edges.some((edge) => edge.kind === "fk")).toBe(true);

    const removed = applyImport(doc, {
      entities: [],
      relations: [],
      removeKeys: ["public.orders"]
    });
    expect(removed.removed).toBe(1);
    expect(doc.structure.nodes.some((node) => node.id === "public.orders")).toBe(false);
  });

  it("150 张表导入只需一次撤销", () => {
    const doc = createDoc({ title: "大模型", kind: "datamodel", preset: "database" });
    const session = new DocSession(doc);
    const before = JSON.stringify(session.doc.structure);
    session.commit((draft) => {
      applyImport(draft, {
        entities: Array.from({ length: 150 }, (_, index) => ({
          table: `bulk_${index}`,
          dialect: "postgresql" as const,
          columns: [
            { name: "id", type: "bigint", pk: true },
            { name: "name", type: "varchar(64)" }
          ]
        })),
        relations: []
      });
    });
    expect(session.doc.structure.nodes).toHaveLength(150);
    expect(Object.keys(session.doc.layout.positions)).toHaveLength(150);
    session.undo();
    expect(JSON.stringify(session.doc.structure)).toBe(before);
    expect(session.doc.structure.nodes).toHaveLength(0);
  });

  it("导入补 schema 时迁移自然键与引用", () => {
    const doc = createDoc({ title: "空", kind: "datamodel", preset: "database" });
    createEntityAt(
      doc,
      { table: "orders", dialect: "postgresql", columns: [{ name: "id", type: "int", pk: true }] },
      { x: 0, y: 0 }
    );
    doc.structure.edges.push({
      id: "e1",
      kind: "fk",
      from: { node: "orders" },
      to: { node: "orders" },
      fkRefs: []
    });
    const counts = applyImport(doc, {
      entities: [
        {
          schema: "public",
          table: "orders",
          dialect: "postgresql",
          columns: [{ name: "id", type: "int", pk: true }]
        }
      ],
      relations: [],
      defaultSchema: undefined
    });
    expect(counts.updated).toBe(1);
    expect(doc.structure.nodes.some((node) => node.id === "public.orders")).toBe(true);
    expect(doc.structure.edges[0].from.node).toBe("public.orders");
    expect(doc.layout.positions["public.orders"]).toBeTruthy();
  });

  it("默认 schema 与未识别片段写入 meta", () => {
    const doc = createDoc({ title: "空", kind: "datamodel", preset: "database" });
    applyImport(doc, {
      entities: [{ table: "t", dialect: "mysql", columns: [{ name: "id", type: "int" }] }],
      relations: [],
      defaultSchema: "shop",
      dialect: "mysql",
      unrecognized: ["CREATE DATABASE shop;"]
    });
    expect(doc.structure.nodes[0].id).toBe("shop.t");
    expect(doc.meta?.dialect).toBe("mysql");
    expect((doc.meta?.raw as { unrecognized: string[] }).unrecognized).toEqual([
      "CREATE DATABASE shop;"
    ]);
  });
});

function productKey(node: { data?: Record<string, unknown> }): string {
  return entityNaturalKey(node.data as unknown as EntityData);
}

describe("视图模式", () => {
  it("数据库图固定为物理模型，旧的逻辑视图设置不再生效", () => {
    const doc = makeDoc();
    doc.meta = { ...doc.meta, viewMode: "logical" };
    expect(docViewMode(doc)).toBe("physical");
    doc.preset = "er";
    expect(docViewMode(doc)).toBe("physical");
  });
});

describe("读取校正", () => {
  it("校正 text、id 与 size.h，并迁移所有引用", () => {
    const doc = makeDoc();
    const orders = doc.structure.nodes.find((node) => node.id === "public.orders")!;
    orders.text = "错误表名";
    orders.size = { w: 300, h: 999 };
    (orders.data as unknown as EntityData).table = "order";
    doc.structure.edges[0].from.node = "public.orders";
    doc.structure.groups[0].members = ["public.users", "public.orders"];
    const notes = normalizeEntityDoc(doc);
    expect(notes.length).toBeGreaterThan(0);
    expect(orders.text).toBe("order");
    expect(orders.id).toBe("public.order");
    expect(orders.size?.h).toBeLessThan(999);
    expect(doc.structure.edges[0].from.node).toBe("public.order");
    expect(doc.structure.groups[0].members).toContain("public.order");
    expect(doc.layout.positions["public.order"]).toBeTruthy();
  });

  it("parseDoc 接受外键映射与基数，拒绝缺失 data 的实体", () => {
    const doc = makeDoc();
    const parsed = parseDoc(JSON.parse(JSON.stringify(doc)));
    expect(parsed.ok).toBe(true);
    const broken = JSON.parse(JSON.stringify(doc));
    delete broken.structure.nodes[0].data;
    const failed = parseDoc(broken);
    expect(failed.ok).toBe(false);
  });

  it("视口外的移动与列重排保持数据自洽", () => {
    const doc = makeDoc();
    moveColumn(doc, "public.orders", 1, 0);
    const orders = doc.structure.nodes.find((node) => node.id === "public.orders")!;
    expect((orders.data as unknown as EntityData).columns[0].name).toBe("user_id");
    expect(Array.from(fkColumnsOf(doc, "public.orders"))).toEqual(["user_id"]);
  });
});
