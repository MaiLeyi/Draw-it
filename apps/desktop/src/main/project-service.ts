import { app, BrowserWindow, dialog, shell } from "electron";
import chokidar, { type FSWatcher } from "chokidar";
import fs from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import {
  DOC_EXTENSION,
  formatIssues,
  parseDocText,
  sanitizeTitle,
  serializeDoc,
  titleFromFileName,
  uniqueFileName,
  type ApiResult,
  type CreateDocRequest,
  type CreateDocResult,
  type DiagramDoc,
  type DocMeta,
  type ExportPngRequest,
  type ExportSqlRequest,
  type ProjectSnapshot,
  type RecentProject,
  type RenameRequest,
  type SaveDocRequest,
  type TreeNode
} from "@drawit/core";
import { atomicWrite, pathExists, resolveInside, toPosixRel } from "./storage";
import { buildTreeFromDocs, scanProject } from "./scan";

interface IndexFile {
  version: 1;
  projectId: string;
  updatedAt: string;
  docs: DocMeta[];
}

let root: string | null = null;
let projectName = "";
let projectId = "";
let writable = false;
let docs: DocMeta[] = [];
let tree: TreeNode | null = null;
let watcher: FSWatcher | null = null;
let rescanTimer: NodeJS.Timeout | null = null;
let indexTimer: NodeJS.Timeout | null = null;
let dirty = false;

const selfWrites = new Map<string, number>();

function broadcast(channel: string, payload: unknown): void {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send(channel, payload);
  }
}

export function setDirty(value: boolean): void {
  dirty = Boolean(value);
}

export function isDirty(): boolean {
  return dirty;
}

export function getSnapshot(): ProjectSnapshot | null {
  if (!root) return null;
  return currentSnapshot();
}

function currentSnapshot(): ProjectSnapshot {
  return {
    root: root!,
    name: projectName,
    projectId,
    writable,
    tree: tree ?? { type: "folder", name: projectName, relPath: "", children: [] },
    docs,
    scannedAt: new Date().toISOString()
  };
}

function markSelfWrite(target: string): void {
  selfWrites.set(path.resolve(target), Date.now());
}

function isSelfWrite(target: string): boolean {
  const key = path.resolve(target);
  const at = selfWrites.get(key);
  if (!at) return false;
  if (Date.now() - at > 800) {
    selfWrites.delete(key);
    return false;
  }
  return true;
}

function shouldIgnore(target: string): boolean {
  if (!root) return true;
  const rel = path.relative(root, target);
  if (!rel) return false;
  const parts = rel.split(path.sep);
  if (
    parts.some(
      (part) => part.startsWith(".") || part === "node_modules" || part === "dist" || part === "build" || part === "out"
    )
  ) {
    return true;
  }
  const base = path.basename(target);
  if (base.endsWith(".tmp")) return true;
  if (base.includes(".") && !base.endsWith(".draw.json")) return true;
  return false;
}

function closeWatcher(): void {
  if (watcher) {
    void watcher.close();
    watcher = null;
  }
  if (rescanTimer) {
    clearTimeout(rescanTimer);
    rescanTimer = null;
  }
  if (indexTimer) {
    clearTimeout(indexTimer);
    indexTimer = null;
  }
}

function startWatcher(rootPath: string): void {
  watcher = chokidar.watch(rootPath, {
    ignoreInitial: true,
    ignored: (target) => shouldIgnore(String(target)),
    awaitWriteFinish: { stabilityThreshold: 120, pollInterval: 40 },
    depth: 24
  });
  watcher.on("all", (_event, changed) => {
    const target = String(changed);
    if (isSelfWrite(target)) return;
    scheduleRescan();
  });
  watcher.on("error", () => {
    // 监听失败不影响读写，交给下一次扫描兜底
  });
}

function scheduleRescan(): void {
  if (rescanTimer) clearTimeout(rescanTimer);
  rescanTimer = setTimeout(() => {
    rescanTimer = null;
    void rescan();
  }, 200);
}

function scheduleIndexWrite(): void {
  if (!root || !writable) return;
  if (indexTimer) clearTimeout(indexTimer);
  indexTimer = setTimeout(() => {
    indexTimer = null;
    void writeIndex();
  }, 500);
}

async function writeIndex(): Promise<void> {
  if (!root || !writable) return;
  try {
    const drawit = path.join(root, ".drawit");
    await fs.mkdir(drawit, { recursive: true });
    const payload: IndexFile = {
      version: 1,
      projectId,
      updatedAt: new Date().toISOString(),
      docs
    };
    markSelfWrite(path.join(drawit, "index.json"));
    await atomicWrite(path.join(drawit, "index.json"), `${JSON.stringify(payload, null, 2)}\n`);
  } catch {
    // 索引是缓存，写入失败不影响数据完整性
  }
}

async function ensureProjectMeta(drawitDir: string, rootPath: string, canWrite: boolean): Promise<string> {
  const metaPath = path.join(drawitDir, "project.json");
  try {
    const meta = JSON.parse(await fs.readFile(metaPath, "utf8")) as { projectId?: string };
    if (meta?.projectId) return String(meta.projectId);
  } catch {
    // 缺失或损坏时重建
  }
  const id = createHash("sha1").update(rootPath).digest("hex").slice(0, 12);
  if (canWrite) {
    try {
      await fs.mkdir(drawitDir, { recursive: true });
      await atomicWrite(
        metaPath,
        `${JSON.stringify({ projectId: id, createdAt: new Date().toISOString() }, null, 2)}\n`
      );
    } catch {
      // 只读目录下允许没有 .drawit
    }
  }
  return id;
}

function recentFilePath(): string {
  return path.join(app.getPath("userData"), "recent.json");
}

export async function getRecent(): Promise<RecentProject[]> {
  try {
    const parsed = JSON.parse(await fs.readFile(recentFilePath(), "utf8")) as RecentProject[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && typeof item.path === "string").slice(0, 5);
  } catch {
    return [];
  }
}

async function rememberProject(target: string): Promise<void> {
  try {
    const list = (await getRecent()).filter((item) => item.path !== target);
    list.unshift({ path: target, name: path.basename(target), openedAt: new Date().toISOString() });
    const trimmed = list.slice(0, 5);
    await fs.mkdir(path.dirname(recentFilePath()), { recursive: true });
    await fs.writeFile(recentFilePath(), `${JSON.stringify(trimmed, null, 2)}\n`, "utf8");
  } catch {
    // 最近项目只是便利功能
  }
}

export async function removeRecent(target: string): Promise<RecentProject[]> {
  const list = (await getRecent()).filter((item) => item.path !== target);
  try {
    await fs.writeFile(recentFilePath(), `${JSON.stringify(list, null, 2)}\n`, "utf8");
  } catch {
    // 忽略
  }
  return list;
}

/** 在指定父目录下新建一个空项目目录并打开；目录必须不存在或为空 */
export async function createProject(
  name: string,
  parent?: string
): Promise<ApiResult<ProjectSnapshot>> {
  const trimmed = name.trim();
  if (!trimmed) return { ok: false, error: "项目名称不能为空" };
  if (/[\\/:*?"<>|]/.test(trimmed) || trimmed === "." || trimmed === "..") {
    return { ok: false, error: "项目名称不能包含 \\ / : * ? \" < > | 等字符" };
  }
  const base = parent?.trim() || app.getPath("documents");
  const target = path.join(base, trimmed);
  try {
    let exists = false;
    try {
      const stat = await fs.stat(target);
      if (!stat.isDirectory()) return { ok: false, error: "同名文件已存在，请换一个名称" };
      exists = true;
      const entries = await fs.readdir(target);
      if (entries.length > 0) return { ok: false, error: "同名文件夹已存在且不为空，请换一个名称" };
    } catch {
      exists = false;
    }
    if (!exists) await fs.mkdir(target, { recursive: true });
    return openProject(target);
  } catch (error) {
    return { ok: false, error: `新建项目失败：${(error as Error).message}` };
  }
}

export async function openProject(target: string): Promise<ApiResult<ProjectSnapshot>> {
  try {
    const stat = await fs.stat(target);
    if (!stat.isDirectory()) return { ok: false, error: "选择的路径不是文件夹" };
    const resolved = await fs.realpath(target);
    await fs.access(resolved, fsConstants.R_OK);
    let canWrite = true;
    try {
      await fs.access(resolved, fsConstants.W_OK);
    } catch {
      canWrite = false;
    }

    closeWatcher();
    root = resolved;
    projectName = path.basename(resolved);
    writable = canWrite;
    dirty = false;
    docs = [];
    tree = null;

    const drawitDir = path.join(resolved, ".drawit");
    let cached: IndexFile | null = null;
    try {
      const raw = JSON.parse(
        await fs.readFile(path.join(drawitDir, "index.json"), "utf8")
      ) as IndexFile;
      if (raw && raw.version === 1 && Array.isArray(raw.docs)) cached = raw;
    } catch {
      cached = null;
    }

    projectId = cached?.projectId ?? (await ensureProjectMeta(drawitDir, resolved, canWrite));

    if (cached) {
      docs = cached.docs;
      tree = buildTreeFromDocs(resolved, cached.docs);
      startWatcher(resolved);
      scheduleIndexWrite();
      void rememberProject(resolved);
      const snapshot = currentSnapshot();
      void rescan();
      return { ok: true, data: snapshot };
    }

    const result = await scanProject(resolved);
    docs = result.docs;
    tree = result.tree;
    startWatcher(resolved);
    scheduleIndexWrite();
    void rememberProject(resolved);
    return { ok: true, data: currentSnapshot() };
  } catch (error) {
    return { ok: false, error: `打开项目失败：${(error as Error).message}` };
  }
}

export async function rescan(): Promise<ApiResult<ProjectSnapshot>> {
  if (!root) return { ok: false, error: "没有打开的项目" };
  try {
    const result = await scanProject(root);
    docs = result.docs;
    tree = result.tree;
    scheduleIndexWrite();
    const snapshot = currentSnapshot();
    broadcast("project:changed", snapshot);
    return { ok: true, data: snapshot };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      const rootPath = root;
      closeWatcher();
      root = null;
      docs = [];
      tree = null;
      broadcast("project:unavailable", {
        root: rootPath,
        reason: "项目目录已被移动或删除，请重新选择"
      });
      return { ok: false, error: "项目目录已被移动或删除" };
    }
    return { ok: false, error: `扫描项目失败：${(error as Error).message}` };
  }
}

export async function refreshProject(): Promise<ApiResult<ProjectSnapshot>> {
  return rescan();
}

export async function readDoc(relPath: string): Promise<ApiResult<DiagramDoc>> {
  if (!root) return { ok: false, error: "没有打开的项目" };
  try {
    const abs = resolveInside(root, relPath);
    const text = await fs.readFile(abs, "utf8");
    const parsed = parseDocText(text);
    if (!parsed.ok) {
      return { ok: false, error: formatIssues(parsed.issues, relPath) };
    }
    return { ok: true, data: parsed.doc };
  } catch (error) {
    return { ok: false, error: `打开文档失败：${(error as Error).message}` };
  }
}

export async function saveDoc(request: SaveDocRequest): Promise<ApiResult<{ updatedAt: string }>> {
  if (!root) return { ok: false, error: "没有打开的项目" };
  if (!writable) return { ok: false, error: "项目为只读，无法保存" };
  try {
    const abs = resolveInside(root, request.relPath);
    const updatedAt = new Date().toISOString();
    const doc: DiagramDoc = {
      ...request.doc,
      title: titleFromFileName(path.basename(abs)),
      updatedAt
    };
    markSelfWrite(abs);
    await atomicWrite(abs, serializeDoc(doc));
    const relPath = toPosixRel(root, abs);
    const meta: DocMeta = {
      relPath,
      id: doc.id,
      title: doc.title,
      kind: doc.kind,
      preset: doc.preset,
      templateId: doc.templateId,
      updatedAt: doc.updatedAt
    };
    docs = docs.map((item) => (item.relPath === relPath ? meta : item));
    tree = buildTreeFromDocs(root, docs);
    scheduleIndexWrite();
    broadcast("project:changed", currentSnapshot());
    return { ok: true, data: { updatedAt } };
  } catch (error) {
    return { ok: false, error: `保存失败：${(error as Error).message}` };
  }
}

export async function createDoc(request: CreateDocRequest): Promise<ApiResult<CreateDocResult>> {
  if (!root) return { ok: false, error: "没有打开的项目" };
  if (!writable) return { ok: false, error: "项目为只读，无法新建文件" };
  try {
    const dirAbs = resolveInside(root, request.dirRel || "");
    const existing = await fs.readdir(dirAbs);
    const fileName = uniqueFileName(existing, request.title);
    const abs = path.join(dirAbs, fileName);
    const doc: DiagramDoc = { ...request.doc, title: titleFromFileName(fileName) };
    markSelfWrite(abs);
    await atomicWrite(abs, serializeDoc(doc));
    const relPath = toPosixRel(root, abs);
    await rescan();
    void rememberProject(root);
    return { ok: true, data: { relPath, doc } };
  } catch (error) {
    return { ok: false, error: `新建文件失败：${(error as Error).message}` };
  }
}

export async function createFolder(dirRel: string, name: string): Promise<ApiResult<ProjectSnapshot>> {
  if (!root) return { ok: false, error: "没有打开的项目" };
  if (!writable) return { ok: false, error: "项目为只读，无法新建文件夹" };
  try {
    const safeName = sanitizeTitle(name);
    if (!safeName || safeName === "." || safeName === "..") throw new Error("文件夹名称不合法");
    const parent = resolveInside(root, dirRel || "");
    const target = path.join(parent, safeName);
    if (await pathExists(target)) throw new Error("同名文件夹已存在");
    await fs.mkdir(target);
    return await rescan();
  } catch (error) {
    return { ok: false, error: `新建文件夹失败：${(error as Error).message}` };
  }
}

export async function renameEntry(request: RenameRequest): Promise<ApiResult<ProjectSnapshot>> {
  if (!root) return { ok: false, error: "没有打开的项目" };
  if (!writable) return { ok: false, error: "项目为只读，无法重命名" };
  try {
    const abs = resolveInside(root, request.relPath);
    if (abs === root) throw new Error("不能重命名项目根目录");
    const stat = await fs.stat(abs);
    const parent = path.dirname(abs);
    const safeName = sanitizeTitle(request.name.replace(/\.draw\.json$/i, "").replace(/\.json$/i, ""));
    if (!safeName) throw new Error("名称不合法");
    const nextName = stat.isDirectory() ? safeName : `${safeName}${DOC_EXTENSION}`;
    const nextAbs = path.join(parent, nextName);
    if (nextAbs !== abs && (await pathExists(nextAbs))) throw new Error("同名文件已存在");
    markSelfWrite(abs);
    markSelfWrite(nextAbs);
    await fs.rename(abs, nextAbs);
    if (stat.isFile() && nextAbs.toLowerCase().endsWith(DOC_EXTENSION)) {
      const parsed = parseDocText(await fs.readFile(nextAbs, "utf8"));
      if (parsed.ok) {
        await atomicWrite(
          nextAbs,
          serializeDoc({
            ...parsed.doc,
            title: titleFromFileName(nextName),
            updatedAt: new Date().toISOString()
          })
        );
      }
    }
    return await rescan();
  } catch (error) {
    return { ok: false, error: `重命名失败：${(error as Error).message}` };
  }
}

export async function deleteEntry(relPath: string): Promise<ApiResult<ProjectSnapshot>> {
  if (!root) return { ok: false, error: "没有打开的项目" };
  if (!writable) return { ok: false, error: "项目为只读，无法删除" };
  try {
    const abs = resolveInside(root, relPath);
    if (abs === root) throw new Error("不能删除项目根目录");
    markSelfWrite(abs);
    await shell.trashItem(abs);
    return await rescan();
  } catch (error) {
    return { ok: false, error: `删除失败：${(error as Error).message}` };
  }
}

export async function revealEntry(relPath: string): Promise<ApiResult<null>> {
  if (!root) return { ok: false, error: "没有打开的项目" };
  try {
    const abs = resolveInside(root, relPath || "");
    if (abs === root) shell.openPath(root);
    else shell.showItemInFolder(abs);
    return { ok: true, data: null };
  } catch (error) {
    return { ok: false, error: `无法定位：${(error as Error).message}` };
  }
}

export async function revealFile(filePath: string): Promise<ApiResult<null>> {
  try {
    const stat = await fs.stat(filePath);
    if (!stat.isFile()) return { ok: false, error: "文件不存在" };
    shell.showItemInFolder(filePath);
    return { ok: true, data: null };
  } catch (error) {
    return { ok: false, error: `无法定位：${(error as Error).message}` };
  }
}

function thumbFileFor(relPath: string): string | null {
  if (!root) return null;
  const key = createHash("sha1").update(relPath).digest("hex").slice(0, 16);
  return path.join(root, ".drawit", "thumbs", `${key}.svg`);
}

/** 保存渲染层生成的缩略图 SVG，失败时静默降级为示意图 */
export async function saveThumb(relPath: string, svg: string): Promise<ApiResult<null>> {
  if (!root) return { ok: false, error: "没有打开的项目" };
  if (!writable) return { ok: false, error: "项目为只读" };
  const target = thumbFileFor(relPath);
  if (!target) return { ok: false, error: "没有打开的项目" };
  try {
    await fs.mkdir(path.dirname(target), { recursive: true });
    markSelfWrite(target);
    await atomicWrite(target, svg);
    return { ok: true, data: null };
  } catch (error) {
    return { ok: false, error: `写入缩略图失败：${(error as Error).message}` };
  }
}

export async function readThumb(relPath: string): Promise<ApiResult<string | null>> {
  const target = thumbFileFor(relPath);
  if (!target) return { ok: false, error: "没有打开的项目" };
  try {
    const svg = await fs.readFile(target, "utf8");
    return { ok: true, data: `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}` };
  } catch {
    return { ok: true, data: null };
  }
}

export async function exportPng(request: ExportPngRequest): Promise<ApiResult<string>> {
  try {
    const base64 = request.dataUrl.replace(/^data:image\/png;base64,/, "");
    if (!base64) return { ok: false, error: "导出数据为空" };
    const win = BrowserWindow.getFocusedWindow();
    const options = {
      title: "导出 PNG",
      defaultPath: `${sanitizeTitle(request.defaultName)}.png`,
      filters: [{ name: "PNG 图片", extensions: ["png"] }]
    };
    const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return { ok: false, error: "已取消导出" };
    await fs.writeFile(result.filePath, Buffer.from(base64, "base64"));
    return { ok: true, data: result.filePath };
  } catch (error) {
    return { ok: false, error: `导出失败：${(error as Error).message}` };
  }
}

export async function exportSql(request: ExportSqlRequest): Promise<ApiResult<string>> {
  try {
    if (!request.content.trim()) return { ok: false, error: "导出内容为空" };
    const win = BrowserWindow.getFocusedWindow();
    const options = {
      title: "导出 SQL",
      defaultPath: `${sanitizeTitle(request.defaultName)}.sql`,
      filters: [{ name: "SQL 文件", extensions: ["sql"] }]
    };
    const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return { ok: false, error: "已取消导出" };
    await fs.writeFile(result.filePath, request.content, "utf8");
    return { ok: true, data: result.filePath };
  } catch (error) {
    return { ok: false, error: `导出失败：${(error as Error).message}` };
  }
}
