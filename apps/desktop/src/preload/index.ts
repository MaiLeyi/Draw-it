import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import type {
  ApiResult,
  CreateDocRequest,
  CreateDocResult,
  DiagramDoc,
  DrawItApi,
  ExportPngRequest,
  ExportSqlRequest,
  ProjectSnapshot,
  RecentProject,
  RenameRequest,
  RevealFileRequest,
  SaveDocRequest
} from "@drawit/core";

const api: DrawItApi = {
  ping: () => ipcRenderer.invoke("app:ping"),
  getPlatform: () => ipcRenderer.invoke("app:platform"),
  pickProject: () => ipcRenderer.invoke("project:pick"),
  createProject: (name: string, parent?: string) =>
    ipcRenderer.invoke("project:create", name, parent),
  documentsDir: () => ipcRenderer.invoke("app:documents"),
  pickDirectory: (defaultPath?: string) =>
    ipcRenderer.invoke("app:pick-directory", defaultPath),
  openProject: (target: string) =>
    ipcRenderer.invoke("project:open", target) as Promise<ApiResult<ProjectSnapshot>>,
  getRecent: () => ipcRenderer.invoke("project:recent") as Promise<RecentProject[]>,
  removeRecent: (target: string) =>
    ipcRenderer.invoke("project:recent:remove", target) as Promise<RecentProject[]>,
  refreshProject: () => ipcRenderer.invoke("project:refresh"),
  readDoc: (relPath: string) =>
    ipcRenderer.invoke("doc:read", relPath) as Promise<ApiResult<DiagramDoc>>,
  saveDoc: (request: SaveDocRequest) => ipcRenderer.invoke("doc:save", request),
  createDoc: (request: CreateDocRequest) =>
    ipcRenderer.invoke("doc:create", request) as Promise<ApiResult<CreateDocResult>>,
  createFolder: (dirRel: string, name: string) =>
    ipcRenderer.invoke("project:mkdir", dirRel, name),
  renameEntry: (request: RenameRequest) => ipcRenderer.invoke("project:rename", request),
  deleteEntry: (relPath: string) => ipcRenderer.invoke("project:trash", relPath),
  revealEntry: (relPath: string) => ipcRenderer.invoke("project:reveal", relPath),
  exportPng: (request: ExportPngRequest) => ipcRenderer.invoke("doc:export-png", request),
  exportSql: (request: ExportSqlRequest) => ipcRenderer.invoke("doc:export-sql", request),
  revealFile: (request: RevealFileRequest) => ipcRenderer.invoke("file:reveal", request),
  saveThumb: (relPath: string, svg: string) =>
    ipcRenderer.invoke("doc:save-thumb", relPath, svg) as Promise<ApiResult<null>>,
  readThumb: (relPath: string) =>
    ipcRenderer.invoke("doc:read-thumb", relPath) as Promise<ApiResult<string | null>>,
  setDirty: (dirty: boolean) => ipcRenderer.invoke("app:set-dirty", dirty),
  onProjectChanged: (listener: (snapshot: ProjectSnapshot) => void) => {
    const handler = (_event: IpcRendererEvent, snapshot: ProjectSnapshot) => listener(snapshot);
    ipcRenderer.on("project:changed", handler);
    return () => ipcRenderer.removeListener("project:changed", handler);
  },
  onProjectUnavailable: (listener: (payload: { root: string; reason: string }) => void) => {
    const handler = (_event: IpcRendererEvent, payload: { root: string; reason: string }) =>
      listener(payload);
    ipcRenderer.on("project:unavailable", handler);
    return () => ipcRenderer.removeListener("project:unavailable", handler);
  },
  onMenuCommand: (listener: (command: string) => void) => {
    const handler = (_event: IpcRendererEvent, command: string) => listener(command);
    ipcRenderer.on("menu:command", handler);
    return () => ipcRenderer.removeListener("menu:command", handler);
  }
};

contextBridge.exposeInMainWorld("api", api);
