import { z } from "zod";
import type { DiagramDoc } from "./model";

const pointSchema = z
  .object({ x: z.number().finite(), y: z.number().finite() })
  .passthrough();

const sizeSchema = z
  .object({ w: z.number().positive(), h: z.number().positive() })
  .passthrough();

const portSchema = z.enum(["top", "right", "bottom", "left"]);

const nodeSchema = z
  .object({
    id: z.string().min(1),
    type: z.string().min(1),
    text: z.string(),
    size: sizeSchema.optional(),
    data: z.record(z.unknown()).optional()
  })
  .passthrough();

const edgeSchema = z
  .object({
    id: z.string().min(1),
    from: z.object({ node: z.string().min(1), port: portSchema.optional() }).passthrough(),
    to: z.object({ node: z.string().min(1), port: portSchema.optional() }).passthrough(),
    label: z.string().optional(),
    kind: z.string().optional(),
    router: z.enum(["orthogonal", "bezier", "straight"]).optional(),
    waypoints: z.array(pointSchema).optional(),
    dashed: z.boolean().optional(),
    arrow: z.boolean().optional()
  })
  .passthrough();

const groupSchema = z
  .object({
    id: z.string().min(1),
    text: z.string(),
    members: z.array(z.string())
  })
  .passthrough();

export const diagramDocSchema = z
  .object({
    schemaVersion: z.literal(1),
    id: z.string().min(1),
    title: z.string(),
    kind: z.enum(["generic", "datamodel", "tree"]),
    preset: z.enum(["flowchart", "architecture", "deploy", "er", "database", "mindmap"]),
    templateId: z.string().min(1),
    contentTemplateId: z.string().optional(),
    createdAt: z.string().min(1),
    updatedAt: z.string().min(1),
    structure: z
      .object({
        nodes: z.array(nodeSchema),
        edges: z.array(edgeSchema),
        groups: z.array(groupSchema)
      })
      .passthrough(),
    layout: z
      .object({
        positions: z.record(z.object({ x: z.number(), y: z.number() }).passthrough()),
        pinned: z.array(z.string()),
        algorithm: z.enum(["layered", "orthogonal", "radial", "manual"]).optional()
      })
      .passthrough(),
    viewport: z
      .object({ x: z.number(), y: z.number(), zoom: z.number().positive() })
      .passthrough(),
    meta: z.record(z.unknown()).optional()
  })
  .passthrough();

export interface ParseIssue {
  path: string;
  message: string;
}

export type ParseResult =
  | { ok: true; doc: DiagramDoc }
  | { ok: false; issues: ParseIssue[] };

/** 结构完整性：连线端点必须存在，分组成员必须存在。 */
function checkIntegrity(doc: DiagramDoc): ParseIssue[] {
  const issues: ParseIssue[] = [];
  const nodeIds = new Set(doc.structure.nodes.map((n) => n.id));
  doc.structure.edges.forEach((edge, index) => {
    if (!nodeIds.has(edge.from.node)) {
      issues.push({
        path: `structure.edges[${index}].from.node`,
        message: `连线端点不存在：${edge.from.node}`
      });
    }
    if (!nodeIds.has(edge.to.node)) {
      issues.push({
        path: `structure.edges[${index}].to.node`,
        message: `连线端点不存在：${edge.to.node}`
      });
    }
  });
  doc.structure.groups.forEach((group, index) => {
    group.members.forEach((member, memberIndex) => {
      if (!nodeIds.has(member)) {
        issues.push({
          path: `structure.groups[${index}].members[${memberIndex}]`,
          message: `分组成员不存在：${member}`
        });
      }
    });
  });
  return issues;
}

/**
 * 读取外部文档的统一入口：先校验版本，再校验结构。
 * 校验失败时不尝试修复，原样返回具体字段路径。
 */
export function parseDoc(input: unknown): ParseResult {
  if (!input || typeof input !== "object") {
    return { ok: false, issues: [{ path: "", message: "文档内容不是对象" }] };
  }
  const version = (input as { schemaVersion?: unknown }).schemaVersion;
  if (version !== 1) {
    return {
      ok: false,
      issues: [
        {
          path: "schemaVersion",
          message: `不支持的文档版本：${String(version)}，当前应用支持版本 1`
        }
      ]
    };
  }
  const parsed = diagramDocSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message
      }))
    };
  }
  const doc = parsed.data as unknown as DiagramDoc;
  const integrity = checkIntegrity(doc);
  if (integrity.length > 0) return { ok: false, issues: integrity };
  return { ok: true, doc };
}

export function parseDocText(text: string): ParseResult {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    return {
      ok: false,
      issues: [{ path: "", message: `JSON 解析失败：${(error as Error).message}` }]
    };
  }
  return parseDoc(json);
}

/** 序列化：稳定缩进，末尾换行，便于 Git diff 与外部编辑器查看。 */
export function serializeDoc(doc: DiagramDoc): string {
  return `${JSON.stringify(doc, null, 2)}\n`;
}

export function formatIssues(issues: ParseIssue[], filePath?: string): string {
  const head = filePath ? `${filePath} 无法打开：` : "";
  return head + issues.map((issue) => `${issue.path || "文档"} ${issue.message}`).join("；");
}
