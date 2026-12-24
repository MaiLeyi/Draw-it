import type { CSSProperties } from "react";
import { appearanceTokens } from "@drawit/core";

/** 外观模板 → CSS 变量，挂到画布容器上，换模板只换变量 */
export function templateStyle(templateId: string, dark: boolean): CSSProperties {
  return appearanceTokens(templateId, dark) as CSSProperties;
}
