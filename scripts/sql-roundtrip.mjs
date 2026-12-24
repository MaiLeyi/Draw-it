#!/usr/bin/env node
/**
 * SQL 往返验证：解析 → 生成 → 再解析 → 再生成，并输出 HTML 报告。
 * 用法：node scripts/sql-roundtrip.mjs tests/fixtures/sql/mysql-production.sql --dialect=mysql
 */
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const args = process.argv.slice(2);
const file = args.find((arg) => !arg.startsWith("--"));
if (!file) {
  console.error("用法：node scripts/sql-roundtrip.mjs <file.sql> --dialect=mysql|postgresql [--out=path]");
  process.exit(1);
}
const dialectArg = args.find((arg) => arg.startsWith("--dialect="));
const outArg = args.find((arg) => arg.startsWith("--out="));
const dialect = dialectArg ? dialectArg.split("=")[1] : "postgresql";
const out = outArg
  ? resolve(outArg.split("=")[1])
  : resolve("docs/validate/2026-12-24-sql-roundtrip.html");

const result = spawnSync(
  "npx",
  ["vitest", "run", "packages/convert/src/sql/roundtrip.test.ts", "--reporter=basic"],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      ROUNDTRIP_FILE: resolve(file),
      ROUNDTRIP_DIALECT: dialect,
      ROUNDTRIP_OUT: out
    }
  }
);
if (result.status === 0) {
  console.log(`\n往返报告已写入：${out}`);
}
process.exit(result.status ?? 1);
