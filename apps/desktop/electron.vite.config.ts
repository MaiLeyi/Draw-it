import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { defineConfig, externalizeDepsPlugin } from "electron-vite";
import react from "@vitejs/plugin-react";

const here = fileURLToPath(new URL(".", import.meta.url));
const at = (path: string) => resolve(here, path);

const alias = {
  "@drawit/ui/styles.css": at("../../packages/ui/src/styles/app.css"),
  "@drawit/core": at("../../packages/core/src/index.ts"),
  "@drawit/convert": at("../../packages/convert/src/index.ts"),
  "@drawit/layout": at("../../packages/layout/src/index.ts"),
  "@drawit/renderer": at("../../packages/renderer/src/index.ts"),
  "@drawit/ui": at("../../packages/ui/src/index.ts")
};

const workspacePackages = [
  "@drawit/core",
  "@drawit/convert",
  "@drawit/layout",
  "@drawit/renderer",
  "@drawit/ui"
];

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin({ exclude: workspacePackages })],
    resolve: { alias }
  },
  preload: {
    plugins: [externalizeDepsPlugin({ exclude: workspacePackages })],
    resolve: { alias }
  },
  renderer: {
    plugins: [react()],
    resolve: { alias },
    build: {
      chunkSizeWarningLimit: 2000
    }
  }
});
