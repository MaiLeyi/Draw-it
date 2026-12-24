import { app, screen, type BrowserWindow } from "electron";
import fs from "node:fs";
import path from "node:path";

interface WindowState {
  x?: number;
  y?: number;
  width: number;
  height: number;
}

function statePath(): string {
  return path.join(app.getPath("userData"), "window.json");
}

export function loadWindowState(): WindowState | null {
  try {
    const raw = JSON.parse(fs.readFileSync(statePath(), "utf8")) as WindowState;
    if (!raw || typeof raw.width !== "number" || typeof raw.height !== "number") return null;
    if (typeof raw.x === "number" && typeof raw.y === "number") {
      const visible = screen.getAllDisplays().some((display) => {
        const bounds = display.bounds;
        return (
          raw.x! >= bounds.x - 40 &&
          raw.y! >= bounds.y - 40 &&
          raw.x! < bounds.x + bounds.width - 40 &&
          raw.y! < bounds.y + bounds.height - 40
        );
      });
      if (!visible) return { width: raw.width, height: raw.height };
    }
    return raw;
  } catch {
    return null;
  }
}

export function saveWindowState(win: BrowserWindow): void {
  if (win.isDestroyed()) return;
  try {
    const bounds = win.getNormalBounds();
    fs.mkdirSync(path.dirname(statePath()), { recursive: true });
    fs.writeFileSync(statePath(), `${JSON.stringify(bounds, null, 2)}\n`, "utf8");
  } catch {
    // 窗口位置只是便利功能
  }
}
