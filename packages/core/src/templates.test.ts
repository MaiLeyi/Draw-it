import { describe, expect, it } from "vitest";
import {
  CONTENT_TEMPLATES,
  getAppearanceTemplate,
  instantiateContentTemplate,
  appearanceTokens
} from "./templates";
import { groupBounds } from "./commands";
import { createDoc } from "./model";

describe("模板体系", () => {
  it("三套外观模板都有明暗两套完整变量", () => {
    for (const id of ["default", "blueprint", "ink"]) {
      const tpl = getAppearanceTemplate(id);
      for (const tokens of [tpl.light, tpl.dark]) {
        expect(tokens["--canvas-bg"]).toBeTruthy();
        expect(tokens["--node-border"]).toBeTruthy();
        expect(tokens["--edge"]).toBeTruthy();
        expect(tokens["--sel"]).toBeTruthy();
      }
    }
    expect(appearanceTokens("default", true)["--node-bg"]).toBe("#1D2024");
  });

  it("每套内容模板都能实例化出可编辑结构", () => {
    for (const tpl of CONTENT_TEMPLATES) {
      const built = instantiateContentTemplate(tpl.id);
      expect(built.structure.nodes.length).toBeGreaterThan(0);
      expect(Object.keys(built.positions).length).toBe(built.structure.nodes.length);
    }
  });

  it("实例之间互不影响，也不引用模板本身", () => {
    const first = instantiateContentTemplate("starter-approval");
    const second = instantiateContentTemplate("starter-approval");
    first.structure.nodes[0].text = "被改掉了";
    expect(second.structure.nodes[0].text).not.toBe("被改掉了");

    const third = instantiateContentTemplate("starter-approval");
    expect(third.structure.nodes[0].text).not.toBe("被改掉了");
  });

  it("分组包围盒覆盖全部成员节点", () => {
    const { structure, positions } = instantiateContentTemplate("starter-approval");
    const doc = createDoc({ title: "t" });
    doc.structure = {
      ...structure,
      groups: [{ id: "g-review", text: "审批", members: ["n-check", "n-ok"] }]
    };
    doc.layout.positions = positions;
    const bounds = groupBounds(doc);
    expect(bounds).toHaveLength(1);
    const check = positions["n-check"];
    expect(bounds[0].x).toBeLessThan(check.x);
    expect(bounds[0].y).toBeLessThan(check.y);
  });
});
