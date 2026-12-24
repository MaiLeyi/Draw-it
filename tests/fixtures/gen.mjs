#!/usr/bin/env node
/**
 * 压测文档生成器：node tests/fixtures/gen.mjs --nodes 200 --edges 240 --out tests/fixtures/stress-200.draw.json
 */
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  return process.argv[index + 1] ?? fallback;
}

let seed = Number(arg("seed", 42));
function random() {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
}

const nodeCount = Number(arg("nodes", 200));
const edgeCount = Number(arg("edges", Math.round(nodeCount * 1.2)));
const outPath = arg("out", "tests/fixtures/stress-200.draw.json");
const textSize = Number(arg("text", 6));

const nodes = [];
const positions = {};
const columns = 10;

for (let index = 0; index < nodeCount; index += 1) {
  const id = `n${index + 1}`;
  nodes.push({
    id,
    type: index % 7 === 0 ? "decision" : index % 13 === 0 ? "pill" : "rect",
    text: `节点 ${index + 1} ${"说明文字".repeat(Math.max(0, Math.ceil(textSize / 4)))}`.trim(),
    size: index % 7 === 0 ? { w: 110, h: 110 } : { w: 140, h: 52 }
  });
  positions[id] = {
    x: (index % columns) * 240,
    y: Math.floor(index / columns) * 140
  };
}

const edges = [];
const seen = new Set();
let guard = 0;
while (edges.length < edgeCount && guard < edgeCount * 40) {
  guard += 1;
  const from = `n${1 + Math.floor(random() * nodeCount)}`;
  const to = `n${1 + Math.floor(random() * nodeCount)}`;
  if (from === to) continue;
  const key = `${from}->${to}`;
  if (seen.has(key)) continue;
  seen.add(key);
  edges.push({
    id: `e${edges.length + 1}`,
    from: { node: from, port: "right" },
    to: { node: to, port: "left" },
    kind: "flow",
    router: "orthogonal",
    waypoints: []
  });
}

const now = new Date().toISOString();
const doc = {
  schemaVersion: 1,
  id: randomUUID().replace(/-/g, "").slice(0, 8),
  title: path.basename(outPath).replace(/\.draw\.json$/, ""),
  kind: "generic",
  preset: "flowchart",
  templateId: "default",
  createdAt: now,
  updatedAt: now,
  structure: { nodes, edges, groups: [] },
  layout: { positions, pinned: [], algorithm: "manual" },
  viewport: { x: 0, y: 0, zoom: 1 }
};

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, `${JSON.stringify(doc, null, 2)}\n`, "utf8");
console.log(`已生成 ${outPath}：${nodes.length} 节点 / ${edges.length} 连线`);
