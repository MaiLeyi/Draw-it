import type { DiagramDoc, Kind, Preset } from "./model";

/** 主进程扫描与索引共用的文档摘要 */
export interface DocMeta {
  relPath: string;
  id?: string;
  title: string;
  kind: Kind;
  preset: Preset;
  templateId: string;
  updatedAt: string;
  invalid?: boolean;
  error?: string;
}

export interface FolderNode {
  type: "folder";
  name: string;
  relPath: string;
  children: TreeNode[];
}

export interface DocNode {
  type: "doc";
  name: string;
  relPath: string;
  doc: DocMeta;
}

export type TreeNode = FolderNode | DocNode;

export interface ProjectSnapshot {
  root: string;
  name: string;
  projectId: string;
  writable: boolean;
  tree: TreeNode;
  docs: DocMeta[];
  scannedAt: string;
}

export interface RecentProject {
  path: string;
  name: string;
  openedAt: string;
}

export interface CreateDocRequest {
  dirRel: string;
  title: string;
  doc: DiagramDoc;
}

export interface CreateDocResult {
  relPath: string;
  doc: DiagramDoc;
}

export interface SaveDocRequest {
  relPath: string;
  doc: DiagramDoc;
}

export interface RenameRequest {
  relPath: string;
  name: string;
}

export interface ExportPngRequest {
  dataUrl: string;
  defaultName: string;
}

export interface ExportSqlRequest {
  content: string;
  defaultName: string;
}

export interface RevealFileRequest {
  filePath: string;
}

export interface ApiResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

export interface DrawItApi {
  ping(): Promise<string>;
  getPlatform(): Promise<"darwin" | "win32" | "linux">;
  pickProject(): Promise<ApiResult<ProjectSnapshot>>;
  createProject(name: string, parent?: string): Promise<ApiResult<ProjectSnapshot>>;
  documentsDir(): Promise<string>;
  pickDirectory(defaultPath?: string): Promise<ApiResult<string>>;
  openProject(path: string): Promise<ApiResult<ProjectSnapshot>>;
  getRecent(): Promise<RecentProject[]>;
  removeRecent(path: string): Promise<RecentProject[]>;
  refreshProject(): Promise<ApiResult<ProjectSnapshot>>;
  readDoc(relPath: string): Promise<ApiResult<DiagramDoc>>;
  saveDoc(request: SaveDocRequest): Promise<ApiResult<{ updatedAt: string }>>;
  createDoc(request: CreateDocRequest): Promise<ApiResult<CreateDocResult>>;
  createFolder(dirRel: string, name: string): Promise<ApiResult<ProjectSnapshot>>;
  renameEntry(request: RenameRequest): Promise<ApiResult<ProjectSnapshot>>;
  deleteEntry(relPath: string): Promise<ApiResult<ProjectSnapshot>>;
  revealEntry(relPath: string): Promise<ApiResult<null>>;
  exportPng(request: ExportPngRequest): Promise<ApiResult<string>>;
  exportSql(request: ExportSqlRequest): Promise<ApiResult<string>>;
  revealFile(request: RevealFileRequest): Promise<ApiResult<null>>;
  saveThumb(relPath: string, svg: string): Promise<ApiResult<null>>;
  readThumb(relPath: string): Promise<ApiResult<string | null>>;
  setDirty(dirty: boolean): Promise<void>;
  onProjectChanged(listener: (snapshot: ProjectSnapshot) => void): () => void;
  onProjectUnavailable(listener: (payload: { root: string; reason: string }) => void): () => void;
  onMenuCommand(listener: (command: string) => void): () => void;
}

export const MENU_COMMANDS = [
  "new-file",
  "save",
  "undo",
  "redo",
  "export",
  "layout",
  "import-ddl",
  "export-ddl",
  "find-table",
  "back-to-project"
] as const;

export type MenuCommand = (typeof MENU_COMMANDS)[number];
