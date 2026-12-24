import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@drawit/core": at("./packages/core/src/index.ts"),
      "@drawit/layout": at("./packages/layout/src/index.ts"),
      "@drawit/convert": at("./packages/convert/src/index.ts")
    }
  },
  test: {
    include: ["packages/**/src/**/*.test.ts"],
    environment: "node"
  }
});
