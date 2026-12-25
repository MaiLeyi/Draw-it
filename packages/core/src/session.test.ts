import { describe, expect, it } from "vitest";
import { createDoc } from "./model";
import { DocSession, HISTORY_LIMIT } from "./session";
import {
  deleteNodes,
  duplicateNodes,
  groupNodes,
  renameGroup,
  setNodeText,
  setTemplate
} from "./commands";

function docWithNodes() {
  const doc = createDoc({ title: "测试" });
  doc.structure.nodes.push(
    { id: "n1", type: "rect", text: "A", size: { w: 140, h: 52 } },
    { id: "n2", type: "rect", text: "B", size: { w: 140, h: 52 } }
  );
  doc.layout.positions = { n1: { x: 0, y: 0 }, n2: { x: 200, y: 0 } };
  doc.structure.edges.push({ id: "e1", from: { node: "n1" }, to: { node: "n2" } });
  return doc;
}

describe("文档会话与撤销", () => {
  it("提交、撤销、重做", () => {
    const session = new DocSession(docWithNodes());
    session.commit((draft) => setNodeText(draft, "n1", "已修改"));
    expect(session.doc.structure.nodes[0].text).toBe("已修改");
    expect(session.canUndo).toBe(true);

    session.undo();
    expect(session.doc.structure.nodes[0].text).toBe("A");
    expect(session.canRedo).toBe(true);

    session.redo();
    expect(session.doc.structure.nodes[0].text).toBe("已修改");
  });

  it("相同 mergeKey 在窗口内合并为一步", () => {
    const session = new DocSession(docWithNodes());
    session.commit((draft) => setNodeText(draft, "n1", "输"), { mergeKey: "text:n1" });
    session.commit((draft) => setNodeText(draft, "n1", "输入"), { mergeKey: "text:n1" });
    session.commit((draft) => setNodeText(draft, "n1", "输入中"), { mergeKey: "text:n1" });
    expect(session.undoDepth).toBe(1);

    session.undo();
    expect(session.doc.structure.nodes[0].text).toBe("A");
    expect(session.canUndo).toBe(false);
  });

  it("不同 mergeKey 不合并", () => {
    const session = new DocSession(docWithNodes());
    session.commit((draft) => setNodeText(draft, "n1", "X"), { mergeKey: "text:n1" });
    session.commit((draft) => setNodeText(draft, "n2", "Y"), { mergeKey: "text:n2" });
    expect(session.undoDepth).toBe(2);
  });

  it("栈深上限 100，超出丢弃最旧记录", () => {
    const session = new DocSession(docWithNodes());
    for (let i = 0; i < 120; i += 1) {
      session.commit((draft) => setNodeText(draft, "n1", `第${i}次`));
    }
    expect(session.undoDepth).toBe(HISTORY_LIMIT);
    for (let i = 0; i < HISTORY_LIMIT; i += 1) session.undo();
    expect(session.canUndo).toBe(false);
    // 最早 20 次操作已被丢弃，无法回到初始文本
    expect(session.doc.structure.nodes[0].text).not.toBe("A");
  });

  it("删除节点会一并删除关联连线与分组", () => {
    const session = new DocSession(docWithNodes());
    session.commit((draft) => {
      groupNodes(draft, ["n1", "n2"]);
    });
    session.commit((draft) => deleteNodes(draft, ["n1"]));
    expect(session.doc.structure.nodes.map((n) => n.id)).toEqual(["n2"]);
    expect(session.doc.structure.edges).toHaveLength(0);
    expect(session.doc.structure.groups[0].members).toEqual(["n2"]);
  });

  it("分组可以改名，空名称回落为默认", () => {
    const session = new DocSession(docWithNodes());
    session.commit((draft) => {
      groupNodes(draft, ["n1", "n2"]);
    });
    const id = session.doc.structure.groups[0].id;
    session.commit((draft) => renameGroup(draft, id, "数据层"));
    expect(session.doc.structure.groups[0].text).toBe("数据层");
    session.commit((draft) => renameGroup(draft, id, "   "));
    expect(session.doc.structure.groups[0].text).toBe("分组");
  });

  it("换模板只改 templateId，结构与布局字节不变", () => {
    const session = new DocSession(docWithNodes());
    const before = JSON.stringify({
      structure: session.doc.structure,
      layout: session.doc.layout
    });
    session.commit((draft) => setTemplate(draft, "ink"));
    const after = JSON.stringify({
      structure: session.doc.structure,
      layout: session.doc.layout
    });
    expect(session.doc.templateId).toBe("ink");
    expect(after).toBe(before);
  });

  it("再制生成新 id，内部连线一起复制，位置偏移 16", () => {
    const session = new DocSession(docWithNodes());
    let created: string[] = [];
    session.commit((draft) => {
      created = duplicateNodes(draft, ["n1", "n2"]).nodeIds;
    });
    expect(created).toHaveLength(2);
    expect(created).not.toContain("n1");
    expect(session.doc.structure.edges).toHaveLength(2);
    expect(session.doc.layout.positions[created[0]]).toEqual({ x: 16, y: 16 });
  });

  it("切换文档会清空撤销栈", () => {
    const session = new DocSession(docWithNodes());
    session.commit((draft) => setNodeText(draft, "n1", "X"));
    session.replace(createDoc({ title: "另一份" }));
    expect(session.canUndo).toBe(false);
    expect(session.isDirty).toBe(false);
  });

  it("markSaved 清除 dirty，后续编辑重新置脏", () => {
    const session = new DocSession(docWithNodes());
    session.commit((draft) => setNodeText(draft, "n1", "X"));
    expect(session.isDirty).toBe(true);
    session.markSaved();
    expect(session.isDirty).toBe(false);
    session.commit((draft) => setNodeText(draft, "n1", "Y"));
    expect(session.isDirty).toBe(true);
  });
});
