import {
  appearanceTokens,
  groupBounds,
  nodeSize,
  schemeColors,
  type DiagramDoc,
  type DiagramNode,
  type Point,
  type PortSide
} from "@drawit/core";
import { nearestSide, rectCenter } from "./geometry";
import { pointAlong, polylineLength, routeEdge } from "./routing";

const FONT_STACK =
  "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif";
const PADDING = 32;

export interface ExportOptions {
  transparent?: boolean;
  dark?: boolean;
  /** 只导出指定节点（含节点之间的边） */
  selection?: string[];
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function charWidth(char: string, fontSize: number): number {
  if (/[\u3000-\u9fff\uff00-\uffef]/.test(char)) return fontSize;
  if (char === " ") return fontSize * 0.3;
  return fontSize * 0.56;
}

function wrapText(text: string, maxWidth: number, fontSize: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    let width = 0;
    for (const char of paragraph) {
      const charSize = charWidth(char, fontSize);
      if (line && width + charSize > maxWidth) {
        lines.push(line);
        line = char;
        width = charSize;
      } else {
        line += char;
        width += charSize;
      }
    }
    lines.push(line);
  }
  return lines.length > 0 ? lines : [""];
}

function nodeRect(node: DiagramNode, position: Point): Rect {
  const size = nodeSize(node);
  return { x: position.x, y: position.y, w: size.w, h: size.h };
}

function nodeSvg(
  node: DiagramNode,
  position: Point,
  tokens: Record<string, string>,
  colors?: { fill: string; stroke: string; text: string }
): string {
  const rect = nodeRect(node, position);
  const shape = node.type;
  const fill = colors?.fill ?? tokens["--node-bg"];
  const stroke = colors?.stroke ?? tokens["--node-border"];
  const textColor = colors?.text ?? tokens["--node-text"];
  const fontSize = 13;
  const lineHeight = fontSize * 1.35;
  const paddingX = 14;
  const innerWidth = Math.max(20, rect.w - paddingX * 2);
  const lines = wrapText(node.text, innerWidth, fontSize);
  const totalHeight = lines.length * lineHeight;
  const firstBaseline = rect.y + rect.h / 2 - totalHeight / 2 + lineHeight * 0.72;

  let background = "";
  if (shape === "decision") {
    const points = [
      [rect.x + rect.w / 2, rect.y + 0.8],
      [rect.x + rect.w - 0.8, rect.y + rect.h / 2],
      [rect.x + rect.w / 2, rect.y + rect.h - 0.8],
      [rect.x + 0.8, rect.y + rect.h / 2]
    ]
      .map(([x, y]) => `${x},${y}`)
      .join(" ");
    background = `<polygon points="${points}" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`;
  } else if (shape !== "text") {
    const radius = shape === "pill" ? rect.h / 2 : shape === "round" ? 16 : 10;
    background = `<rect x="${rect.x}" y="${rect.y}" width="${rect.w}" height="${rect.h}" rx="${radius}" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`;
  }

  const text = lines
    .map(
      (line, index) =>
        `<text x="${rect.x + rect.w / 2}" y="${firstBaseline + index * lineHeight}" text-anchor="middle" font-family="${FONT_STACK}" font-size="${fontSize}" fill="${textColor}">${escapeXml(line)}</text>`
    )
    .join("");

  return `<g data-node="${escapeXml(node.id)}">${background}${text}</g>`;
}

function edgePorts(
  source: Rect,
  target: Rect,
  fromPort?: PortSide,
  toPort?: PortSide
): { from: PortSide; to: PortSide } {
  return {
    from: fromPort ?? nearestSide(source, rectCenter(target)),
    to: toPort ?? nearestSide(target, rectCenter(source))
  };
}

export interface ExportBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function contentBounds(doc: DiagramDoc, selection?: string[]): ExportBounds {
  const filter = selection && selection.length > 0 ? new Set(selection) : null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of doc.structure.nodes) {
    if (filter && !filter.has(node.id)) continue;
    const rect = nodeRect(node, doc.layout.positions[node.id] ?? { x: 0, y: 0 });
    minX = Math.min(minX, rect.x);
    minY = Math.min(minY, rect.y);
    maxX = Math.max(maxX, rect.x + rect.w);
    maxY = Math.max(maxY, rect.y + rect.h);
  }
  if (!Number.isFinite(minX)) return { x: 0, y: 0, w: 320, h: 200 };
  return { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };
}

export function buildExportSvg(
  doc: DiagramDoc,
  options: ExportOptions = {}
): { svg: string; width: number; height: number } {
  const dark = options.dark ?? false;
  const tokens = appearanceTokens(doc.templateId, dark);
  const filter = options.selection && options.selection.length > 0 ? new Set(options.selection) : null;
  const bounds = contentBounds(doc, options.selection);
  const width = Math.ceil(bounds.w + PADDING * 2);
  const height = Math.ceil(bounds.h + PADDING * 2);
  const offsetX = -bounds.x + PADDING;
  const offsetY = -bounds.y + PADDING;

  const visibleNodes = doc.structure.nodes.filter((node) => !filter || filter.has(node.id));
  const nodeMap = new Map(
    visibleNodes.map((node) => [
      node.id,
      nodeRect(node, doc.layout.positions[node.id] ?? { x: 0, y: 0 })
    ])
  );

  const groupShapes = groupBounds(doc)
    .map((group) => {
      const visible = group.members.some((id) => nodeMap.has(id));
      if (!visible) return "";
      return `<g><rect x="${group.x}" y="${group.y}" width="${group.w}" height="${group.h}" rx="12" fill="${tokens["--canvas-bg"]}" fill-opacity="0.35" stroke="${tokens["--edge"]}" stroke-opacity="0.55" stroke-dasharray="5 4" stroke-width="1.2"/><text x="${group.x + 12}" y="${group.y + 16}" font-family="${FONT_STACK}" font-size="11" font-weight="600" fill="${tokens["--node-text"]}" fill-opacity="0.55">${escapeXml(group.text)}</text></g>`;
    })
    .join("");

  const edgeShapes = doc.structure.edges
    .map((edge) => {
      const source = nodeMap.get(edge.from.node);
      const target = nodeMap.get(edge.to.node);
      if (!source || !target) return "";
      const ports = edgePorts(source, target, edge.from.port, edge.to.port);
      const route = routeEdge({
        source,
        target,
        fromSide: ports.from,
        toSide: ports.to,
        waypoints: edge.waypoints ?? []
      });
      const dash = edge.dashed ? ' stroke-dasharray="6 5"' : "";
      const marker =
        edge.arrow === false ? "" : ' marker-end="url(#drawit-export-arrow)"';
      const sourceScheme = schemeColors(
        doc.structure.nodes.find((node) => node.id === edge.from.node)?.colorSchemeId ??
          doc.colorSchemeId,
        dark
      );
      const total = polylineLength(route.points);
      const labelPoint =
        edge.labelPlace === "start"
          ? pointAlong(route.points, Math.min(30, total / 2))
          : edge.labelPlace === "end"
            ? pointAlong(route.points, Math.max(total - 30, total / 2))
            : route.labelPoint;
      const label = edge.label
        ? (() => {
            const labelWidth = edge.label.length * 6.6 + 14;
            return `<g transform="translate(${labelPoint.x}, ${labelPoint.y})"><rect x="${-labelWidth / 2}" y="-10" width="${labelWidth}" height="20" rx="4" fill="${tokens["--canvas-bg"]}"/><text x="0" y="0" text-anchor="middle" dominant-baseline="central" font-family="${FONT_STACK}" font-size="11" font-weight="500" fill="${sourceScheme.text}">${escapeXml(edge.label)}</text></g>`;
          })()
        : "";
      return `<g><path d="${route.path}" fill="none" stroke="${sourceScheme.line}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"${dash}${marker}/>${label}</g>`;
    })
    .join("");

  const nodeShapes = visibleNodes
    .map((node) =>
      nodeSvg(
        node,
        doc.layout.positions[node.id] ?? { x: 0, y: 0 },
        tokens,
        schemeColors(node.colorSchemeId ?? doc.colorSchemeId, dark)
      )
    )
    .join("");

  const background = options.transparent
    ? ""
    : `<rect x="0" y="0" width="${width}" height="${height}" fill="${tokens["--canvas-bg"]}"/>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs><marker id="drawit-export-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path d="M1 1 L7 4 L1 7 Z" fill="${tokens["--edge"]}"/></marker></defs>${background}<g transform="translate(${offsetX}, ${offsetY})">${groupShapes}${edgeShapes}${nodeShapes}</g></svg>`;

  return { svg, width, height };
}

async function rasterize(
  svg: string,
  width: number,
  height: number,
  scale: number
): Promise<string> {
  const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("导出图渲染失败"));
      image.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("当前环境不支持 Canvas 导出");
    context.scale(scale, scale);
    context.drawImage(image, 0, 0, width, height);
    return canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** 导出 2x PNG：与画布同一套模板变量与路由算法，但走离屏 SVG，避免 DOM 抓图偏差 */
export async function exportDocPng(
  doc: DiagramDoc,
  options: ExportOptions & { scale?: number } = {}
): Promise<{ dataUrl: string; width: number; height: number }> {
  const { svg, width, height } = buildExportSvg(doc, options);
  const dataUrl = await rasterize(svg, width, height, options.scale ?? 2);
  return { dataUrl, width, height };
}
