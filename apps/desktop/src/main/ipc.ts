import { app, BrowserWindow, dialog, ipcMain } from "electron";
import type {
  CreateDocRequest,
  ExportPngRequest,
  ExportSqlRequest,
  RenameRequest,
  RevealFileRequest,
  SaveDocRequest
} from "@drawit/core";
import * as service from "./project-service";

export function registerIpc(): void {
  ipcMain.handle("app:ping", () => "pong");
  ipcMain.handle("app:platform", () => process.platform);
  ipcMain.handle("app:set-dirty", (_event, dirty: boolean) => {
    service.setDirty(Boolean(dirty));
  });

  ipcMain.handle("project:pick", async () => {
    const win = BrowserWindow.getFocusedWindow();
    const options = {
      title: "打开项目文件夹",
      buttonLabel: "打开",
      properties: ["openDirectory", "createDirectory"] as Array<
        "openDirectory" | "createDirectory"
      >
    };
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    if (result.canceled || result.filePaths.length === 0) {
      return { ok: false, error: "cancelled" };
    }
    return service.openProject(result.filePaths[0]);
  });

  ipcMain.handle("app:documents", () => app.getPath("documents"));

  ipcMain.handle("app:pick-directory", async (_event, defaultPath?: string) => {
    const win = BrowserWindow.getFocusedWindow();
    const options = {
      title: "选择项目存放位置",
      buttonLabel: "选择",
      defaultPath,
      properties: ["openDirectory", "createDirectory"] as Array<
        "openDirectory" | "createDirectory"
      >
    };
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    if (result.canceled || result.filePaths.length === 0) {
      return { ok: false, error: "cancelled" };
    }
    return { ok: true, data: result.filePaths[0] };
  });

  ipcMain.handle("project:create", (_event, name: string, parent?: string) =>
    service.createProject(name, parent)
  );

  ipcMain.handle("project:open", (_event, target: string) => service.openProject(target));
  ipcMain.handle("project:recent", () => service.getRecent());
  ipcMain.handle("project:recent:remove", (_event, target: string) => service.removeRecent(target));
  ipcMain.handle("project:refresh", () => service.refreshProject());
  ipcMain.handle("project:snapshot", () => service.getSnapshot());

  ipcMain.handle("doc:read", (_event, relPath: string) => service.readDoc(relPath));
  ipcMain.handle("doc:save", (_event, request: SaveDocRequest) => service.saveDoc(request));
  ipcMain.handle("doc:create", (_event, request: CreateDocRequest) => service.createDoc(request));
  ipcMain.handle("doc:export-png", (_event, request: ExportPngRequest) =>
    service.exportPng(request)
  );
  ipcMain.handle("doc:export-sql", (_event, request: ExportSqlRequest) =>
    service.exportSql(request)
  );
  ipcMain.handle("file:reveal", (_event, request: RevealFileRequest) =>
    service.revealFile(request.filePath)
  );
  ipcMain.handle("doc:save-thumb", (_event, relPath: string, svg: string) =>
    service.saveThumb(relPath, svg)
  );
  ipcMain.handle("doc:read-thumb", (_event, relPath: string) => service.readThumb(relPath));

  ipcMain.handle("project:mkdir", (_event, dirRel: string, name: string) =>
    service.createFolder(dirRel, name)
  );
  ipcMain.handle("project:rename", (_event, request: RenameRequest) =>
    service.renameEntry(request)
  );
  ipcMain.handle("project:trash", (_event, relPath: string) => service.deleteEntry(relPath));
  ipcMain.handle("project:reveal", (_event, relPath: string) => service.revealEntry(relPath));
}
