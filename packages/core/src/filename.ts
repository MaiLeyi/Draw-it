import { PRESET_LABELS, type Preset } from "./model";

export const DOC_EXTENSION = ".draw.json";

/** Windows 与 macOS 的并集：统一替换为下划线，避免跨平台产生非法路径 */
const ILLEGAL_CHARS = /[\\/:*?"<>|]/g;
const CONTROL_CHARS = /[\u0000-\u001f]/g;
const MAX_TITLE_LENGTH = 200;

/** 文件名过滤：非法字符替换、去首尾空白、去结尾点与空格、长度截断 */
export function sanitizeTitle(raw: string): string {
  let title = raw.replace(ILLEGAL_CHARS, "_").replace(CONTROL_CHARS, "").trim();
  title = title.replace(/[. ]+$/g, "");
  if (!title) title = "未命名";
  if (title.length > MAX_TITLE_LENGTH) title = title.slice(0, MAX_TITLE_LENGTH).trim();
  return title;
}

export function titleFromFileName(fileName: string): string {
  if (fileName.toLowerCase().endsWith(DOC_EXTENSION)) {
    return fileName.slice(0, -DOC_EXTENSION.length);
  }
  return fileName.replace(/\.json$/i, "");
}

export function fileNameFromTitle(title: string): string {
  return `${sanitizeTitle(title)}${DOC_EXTENSION}`;
}

export function isDrawFile(fileName: string): boolean {
  return fileName.toLowerCase().endsWith(DOC_EXTENSION);
}

/** 同名冲突时追加 (2)、(3)…，不覆盖已有文件 */
export function uniqueFileName(
  existing: Iterable<string>,
  desired: string,
  extension = DOC_EXTENSION
): string {
  const set = new Set(Array.from(existing, (name) => name.toLowerCase()));
  const base = sanitizeTitle(desired.replace(/\.draw\.json$/i, "").replace(/\.json$/i, ""));
  let candidate = `${base}${extension}`;
  let index = 2;
  while (set.has(candidate.toLowerCase())) {
    candidate = `${base} (${index})${extension}`;
    index += 1;
  }
  return candidate;
}

export function defaultTitle(preset: Preset, count: number): string {
  return `未命名${PRESET_LABELS[preset]} ${Math.max(1, count)}`;
}
