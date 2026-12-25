/** 整图配色方案：只存 id，具体色值在这里定义，便于统一「美化」。 */

export interface SchemeColors {
  fill: string;
  stroke: string;
  text: string;
  line: string;
}

export interface ColorScheme {
  id: string;
  name: string;
  light: SchemeColors;
  dark: SchemeColors;
}

export const COLOR_SCHEMES: ColorScheme[] = [
  {
    id: "default",
    name: "默认",
    light: { fill: "#FFFFFF", stroke: "#C9D1DA", text: "#1F2937", line: "#98A2B3" },
    dark: { fill: "#1A1E23", stroke: "#3A424C", text: "#E6EAF0", line: "#5B6673" }
  },
  {
    id: "blue",
    name: "海蓝",
    light: { fill: "#EAF3FF", stroke: "#3B82F6", text: "#0B2A5B", line: "#6FA8FF" },
    dark: { fill: "#10243F", stroke: "#60A5FA", text: "#DCEBFF", line: "#3B82F6" }
  },
  {
    id: "green",
    name: "青绿",
    light: { fill: "#EAFBF1", stroke: "#22C55E", text: "#0B3B22", line: "#34D399" },
    dark: { fill: "#0E2F21", stroke: "#34D399", text: "#D7FBE8", line: "#22C55E" }
  },
  {
    id: "purple",
    name: "紫罗兰",
    light: { fill: "#F3EEFF", stroke: "#8B5CF6", text: "#2E1065", line: "#B794F6" },
    dark: { fill: "#261B3F", stroke: "#A78BFA", text: "#EDE4FF", line: "#8B5CF6" }
  },
  {
    id: "orange",
    name: "暖橙",
    light: { fill: "#FFF3E6", stroke: "#F59E0B", text: "#7C2D12", line: "#FBBF24" },
    dark: { fill: "#3A2610", stroke: "#FBBF24", text: "#FFE9CC", line: "#F59E0B" }
  },
  {
    id: "cyan",
    name: "天青",
    light: { fill: "#E6FAFB", stroke: "#06B6D4", text: "#083344", line: "#22D3EE" },
    dark: { fill: "#0B2F36", stroke: "#22D3EE", text: "#D6F8FF", line: "#06B6D4" }
  },
  {
    id: "slate",
    name: "石墨",
    light: { fill: "#F1F5F9", stroke: "#64748B", text: "#0F172A", line: "#94A3B8" },
    dark: { fill: "#232A33", stroke: "#94A3B8", text: "#E2E8F0", line: "#64748B" }
  },
  {
    id: "yellow",
    name: "明黄",
    light: { fill: "#FEFCE8", stroke: "#EAB308", text: "#422006", line: "#FACC15" },
    dark: { fill: "#332B08", stroke: "#FACC15", text: "#FFF7CC", line: "#EAB308" }
  },
  {
    id: "red",
    name: "绯红",
    light: { fill: "#FFF1F2", stroke: "#EF4444", text: "#4C0519", line: "#F87171" },
    dark: { fill: "#3A1219", stroke: "#F87171", text: "#FFE1E5", line: "#EF4444" }
  },
  {
    id: "mint",
    name: "薄荷",
    light: { fill: "#E8FBF5", stroke: "#14B8A6", text: "#0B3B36", line: "#2DD4BF" },
    dark: { fill: "#0B2F2B", stroke: "#2DD4BF", text: "#D5FBF5", line: "#14B8A6" }
  },
  {
    id: "coral",
    name: "珊瑚",
    light: { fill: "#FFF1EE", stroke: "#FB7185", text: "#5C1020", line: "#FDA4AF" },
    dark: { fill: "#3A121A", stroke: "#FDA4AF", text: "#FFE4E8", line: "#FB7185" }
  },
  {
    id: "indigo",
    name: "靛蓝",
    light: { fill: "#EEF0FF", stroke: "#6366F1", text: "#1E1B4B", line: "#A5B4FC" },
    dark: { fill: "#171A3A", stroke: "#818CF8", text: "#E4E6FF", line: "#6366F1" }
  },
  {
    id: "coffee",
    name: "咖啡",
    light: { fill: "#F8F2EA", stroke: "#A16207", text: "#3F2A12", line: "#D6B48A" },
    dark: { fill: "#2A2118", stroke: "#D6B48A", text: "#F5E9DA", line: "#A16207" }
  },
  {
    id: "midnight",
    name: "午夜",
    light: { fill: "#EEF2F7", stroke: "#334155", text: "#0B1220", line: "#7C8DA6" },
    dark: { fill: "#0F1722", stroke: "#7C8DA6", text: "#DEE7F2", line: "#334155" }
  },
  {
    id: "lime",
    name: "青柠",
    light: { fill: "#F7FEE7", stroke: "#65A30D", text: "#1A2E05", line: "#A3E635" },
    dark: { fill: "#1F2A08", stroke: "#A3E635", text: "#F0FDD2", line: "#65A30D" }
  }
];

export function getColorScheme(id?: string): ColorScheme {
  return COLOR_SCHEMES.find((scheme) => scheme.id === id) ?? COLOR_SCHEMES[0];
}

export function schemeColors(id: string | undefined, dark: boolean): SchemeColors {
  const scheme = getColorScheme(id);
  return dark ? scheme.dark : scheme.light;
}
