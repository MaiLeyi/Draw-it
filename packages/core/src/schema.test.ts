import { describe, expect, it } from "vitest";
import { createDoc } from "./model";
import { formatIssues, parseDoc, parseDocText, serializeDoc } from "./schema";

function sampleDoc() {
  const doc = createDoc({ title: "订单审批", contentTemplateId: "starter-approval" });
  doc.structure.nodes.push(
    { id: "n1", type: "rect", text: "提交申请", size: { w: 140, h: 52 } },
    { id: "n2", type: "rect", text: "审批通过", size: { w: 140, h: 52 } }
  );
  doc.structure.edges.push({
    id: "e1",
    from: { node: "n1", port: "right" },
    to: { node: "n2", port: "left" },
    label: "通过",
    kind: "flow",
    router: "orthogonal",
    waypoints: []
  });
  doc.layout.positions = { n1: { x: 200, y: 120 }, n2: { x: 420, y: 120 } };
  return doc;
}

describe("文档校验", () => {
  it("规范文档可以通过校验", () => {
    const result = parseDoc(sampleDoc());
    expect(result.ok).toBe(true);
  });

  it("拒绝未知的 schemaVersion，并给出字段路径", () => {
    const doc = { ...sampleDoc(), schemaVersion: 2 };
    const result = parseDoc(doc);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues[0].path).toBe("schemaVersion");
      expect(result.issues[0].message).toContain("版本 1");
    }
  });

  it("拒绝端点不存在的连线", () => {
    const doc = sampleDoc();
    doc.structure.edges.push({
      id: "e2",
      from: { node: "n1" },
      to: { node: "missing" }
    });
    const result = parseDoc(doc);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.some((issue) => issue.path.includes("to.node"))).toBe(true);
    }
  });

  it("保留未知字段，不静默丢弃", () => {
    const doc = { ...sampleDoc(), futureField: { hello: "world" } };
    const result = parseDoc(doc);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect((result.doc as unknown as { futureField?: unknown }).futureField).toEqual({
        hello: "world"
      });
    }
  });

  it("连线标签位置三档写盘后仍然保留", () => {
    const doc = sampleDoc();
    doc.structure.edges[0].labelPlace = "end";
    const result = parseDocText(serializeDoc(doc));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.doc.structure.edges[0].labelPlace).toBe("end");
  });

  it("序列化后可再次解析且结构等价", () => {
    const doc = sampleDoc();
    const text = serializeDoc(doc);
    const result = parseDocText(text);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.doc.structure).toEqual(doc.structure);
      expect(result.doc.layout).toEqual(doc.layout);
      expect(result.doc.templateId).toBe(doc.templateId);
    }
  });

  it("非法 JSON 给出可定位的错误", () => {
    const result = parseDocText("{oops");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(formatIssues(result.issues)).toContain("JSON 解析失败");
  });
});
