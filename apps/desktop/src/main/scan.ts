import fs from "node:fs/promises";
import path from "node:path";
import {
  formatIssues,
  isDrawFile,
  parseDocText,
  titleFromFileName,
  type DocMeta,
  type FolderNode,
  type TreeNode
} from "@drawit/core";

const SKIP_DIRS = new Set(["node_modules", "dist", "build", "out", ".git"]);
const MAX_FILES = 10_000;
const collator = new Intl.Collator("zh-CN", { numeric: true, sensitivity: "base" });

export interface ScanResult {
  docs: DocMeta[];
  tree: FolderNode;
  truncated: boolean;
}

async function readMeta(abs: string, relPath: string): Promise<DocMeta> {
  const title = titleFromFileName(path.basename(abs));
  try {
    const text = await fs.readFile(abs, "utf8");
    const parsed = parseDocText(text);
    if (parsed.ok) {
      const doc = parsed.doc;
      return {
        relPath,
        id: doc.id,
        title,
        kind: doc.kind,
        preset: doc.preset,
        templateId: doc.templateId,
        updatedAt: doc.updatedAt
      };
    }
    const stat = await fs.stat(abs);
    return {
      relPath,
      title,
      kind: "generic",
      preset: "flowchart",
      templateId: "default",
      updatedAt: stat.mtime.toISOString(),
      invalid: true,
      error: formatIssues(parsed.issues)
    };
  } catch (error) {
    const stat = await fs.stat(abs).catch(() => null);
    return {
      relPath,
      title,
      kind: "generic",
      preset: "flowchart",
      templateId: "default",
      updatedAt: stat?.mtime.toISOString() ?? new Date().toISOString(),
      invalid: true,
      error: `读取失败：${(error as Error).message}`
    };
  }
}

function sortFolder(folder: FolderNode): void {
  folder.children.sort((a, b) => {
    if (a.type !== b.type) return a.type === "folder" ? -1 : 1;
    return collator.compare(a.name, b.name);
  });
  for (const child of folder.children) {
    if (child.type === "folder") sortFolder(child);
  }
}

export async function scanProject(root: string): Promise<ScanResult> {
  const docs: DocMeta[] = [];
  const rootNode: FolderNode = {
    type: "folder",
    name: path.basename(root),
    relPath: "",
    children: []
  };
  const folders = new Map<string, FolderNode>([["", rootNode]]);
  let truncated = false;

  async function walk(absDir: string, relDir: string): Promise<void> {
    const entries = await fs.readdir(absDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith(".") || SKIP_DIRS.has(entry.name)) continue;
      const abs = path.join(absDir, entry.name);
      const relPath = relDir ? `${relDir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        const folder: FolderNode = {
          type: "folder",
          name: entry.name,
          relPath,
          children: []
        };
        folders.get(relDir)?.children.push(folder);
        folders.set(relPath, folder);
        await walk(abs, relPath);
        continue;
      }
      if (!entry.isFile() || !isDrawFile(entry.name)) continue;
      if (docs.length >= MAX_FILES) {
        truncated = true;
        return;
      }
      const meta = await readMeta(abs, relPath);
      docs.push(meta);
      folders.get(relDir)?.children.push({
        type: "doc",
        name: meta.title,
        relPath,
        doc: meta
      });
    }
  }

  await walk(root, "");
  sortFolder(rootNode);
  return { docs, tree: rootNode, truncated };
}

/** 仅用于「先用索引出首屏」：按文档路径重建文件夹树 */
export function buildTreeFromDocs(root: string, docs: DocMeta[]): FolderNode {
  const rootNode: FolderNode = {
    type: "folder",
    name: path.basename(root),
    relPath: "",
    children: []
  };
  const folders = new Map<string, FolderNode>([["", rootNode]]);
  const ensureFolder = (relDir: string): FolderNode => {
    const cached = folders.get(relDir);
    if (cached) return cached;
    const segments = relDir.split("/");
    const name = segments[segments.length - 1];
    const parentRel = segments.slice(0, -1).join("/");
    const node: FolderNode = { type: "folder", name, relPath: relDir, children: [] };
    ensureFolder(parentRel).children.push(node);
    folders.set(relDir, node);
    return node;
  };
  for (const doc of docs) {
    const segments = doc.relPath.split("/");
    const parentRel = segments.slice(0, -1).join("/");
    ensureFolder(parentRel).children.push({
      type: "doc",
      name: doc.title,
      relPath: doc.relPath,
      doc
    });
  }
  sortFolder(rootNode);
  return rootNode;
}

export function countDocs(tree: TreeNode): number {
  if (tree.type === "doc") return 1;
  return tree.children.reduce((total, child) => total + countDocs(child), 0);
}
