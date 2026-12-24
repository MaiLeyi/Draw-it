import { describe, expect, it } from "vitest";
import {
  defaultTitle,
  DOC_EXTENSION,
  fileNameFromTitle,
  sanitizeTitle,
  titleFromFileName,
  uniqueFileName
} from "./filename";

describe("文件名处理", () => {
  it("把跨平台非法字符统一替换为下划线", () => {
    expect(sanitizeTitle('a:b*c?"<>|')).toBe("a_b_c_____");
    expect(fileNameFromTitle("订单/审批")).toBe(`订单_审批${DOC_EXTENSION}`);
  });

  it("空标题回落到未命名，超长标题被截断", () => {
    expect(sanitizeTitle("   ")).toBe("未命名");
    expect(sanitizeTitle("a".repeat(300))).toHaveLength(200);
  });

  it("去掉 Windows 不允许的结尾点与空格", () => {
    expect(sanitizeTitle("需求分析. ")).toBe("需求分析");
  });

  it("标题与文件名互相转换", () => {
    expect(titleFromFileName("订单审批.draw.json")).toBe("订单审批");
    expect(fileNameFromTitle("订单审批")).toBe("订单审批.draw.json");
  });

  it("重名时追加序号且大小写不敏感", () => {
    const existing = ["订单.draw.json", "订单 (2).draw.json"];
    expect(uniqueFileName(existing, "订单")).toBe("订单 (3).draw.json");
    expect(uniqueFileName(["A.draw.json"], "a")).toBe("a (2).draw.json");
  });

  it("默认名按类型计数", () => {
    expect(defaultTitle("flowchart", 3)).toBe("未命名流程图 3");
    expect(defaultTitle("architecture", 0)).toBe("未命名架构图 1");
  });
});
