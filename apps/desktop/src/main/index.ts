import { app, BrowserWindow, dialog, session, shell } from "electron";
import path from "node:path";
import { registerIpc } from "./ipc";
import { buildMenu } from "./menu";
import { isDirty } from "./project-service";
import { loadWindowState, saveWindowState } from "./window-state";

const devServerUrl = process.env.ELECTRON_RENDERER_URL;

function createWindow(): void {
  const state = loadWindowState();
  const win = new BrowserWindow({
    width: state?.width ?? 1280,
    height: state?.height ?? 800,
    x: state?.x,
    y: state?.y,
    minWidth: 960,
    minHeight: 640,
    show: false,
    title: "DrawIt",
    backgroundColor: "#EFF0F3",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  win.once("ready-to-show", () => win.show());

  win.on("close", (event) => {
    saveWindowState(win);
    if (!isDirty()) return;
    const choice = dialog.showMessageBoxSync(win, {
      type: "warning",
      buttons: ["取消", "仍然退出"],
      defaultId: 0,
      cancelId: 0,
      title: "有未保存的修改",
      message: "当前文档还有未保存的修改",
      detail: "自动保存可能尚未完成。退出会丢失最近的改动。"
    });
    if (choice === 0) event.preventDefault();
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: "deny" };
  });

  if (devServerUrl) {
    void win.loadURL(devServerUrl);
  } else {
    void win.loadFile(path.join(__dirname, "../renderer/index.html"));
  }
}

app.whenReady().then(() => {
  if (!devServerUrl) {
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          "Content-Security-Policy": [
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'"
          ]
        }
      });
    });
  }

  registerIpc();
  buildMenu();
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  app.quit();
});
