import { appearanceTokens, type Preset } from "@drawit/core";

const LINE = "var(--th-line)";
const FILL = "var(--th-fill)";

export function DocThumb({ preset, accent }: { preset: Preset; accent: string }): JSX.Element {
  switch (preset) {
    case "architecture":
      return (
        <svg viewBox="0 0 132 80">
          <rect x="8" y="8" width="116" height="64" rx="4" fill="none" stroke={LINE} strokeWidth="1.2" strokeDasharray="3 3" />
          <rect x="18" y="18" width="34" height="18" rx="2.5" fill={FILL} stroke={accent} strokeWidth="1.4" />
          <rect x="18" y="44" width="34" height="18" rx="2.5" fill={FILL} stroke={LINE} strokeWidth="1.4" />
          <rect x="80" y="30" width="34" height="22" rx="2.5" fill={FILL} stroke={LINE} strokeWidth="1.4" />
          <path d="M52 27h20v14M52 53h20V41" stroke={LINE} strokeWidth="1.3" fill="none" />
        </svg>
      );
    case "deploy":
      return (
        <svg viewBox="0 0 132 80">
          <rect x="12" y="12" width="108" height="26" rx="3" fill="none" stroke={LINE} strokeWidth="1.2" strokeDasharray="3 3" />
          <rect x="20" y="18" width="20" height="14" rx="2" fill={FILL} stroke={accent} strokeWidth="1.4" />
          <rect x="46" y="18" width="20" height="14" rx="2" fill={FILL} stroke={accent} strokeWidth="1.4" />
          <rect x="12" y="46" width="108" height="22" rx="3" fill="none" stroke={LINE} strokeWidth="1.2" strokeDasharray="3 3" />
          <rect x="46" y="50" width="20" height="14" rx="2" fill={FILL} stroke={LINE} strokeWidth="1.4" />
          <path d="M30 32v14M56 32v14" stroke={LINE} strokeWidth="1.3" />
        </svg>
      );
    case "er":
      return (
        <svg viewBox="0 0 132 80">
          <rect x="10" y="16" width="42" height="34" rx="2.5" fill={FILL} stroke={LINE} strokeWidth="1.4" />
          <rect x="10" y="16" width="42" height="10" rx="2.5" fill={accent} fillOpacity="0.12" />
          <path d="M16 32h22M16 38h16M16 44h18" stroke={LINE} strokeWidth="1.3" />
          <rect x="80" y="34" width="42" height="34" rx="2.5" fill={FILL} stroke={LINE} strokeWidth="1.4" />
          <rect x="80" y="34" width="42" height="10" rx="2.5" fill={accent} fillOpacity="0.12" />
          <path d="M86 50h22M86 56h16M86 62h18" stroke={LINE} strokeWidth="1.3" />
          <path d="M52 33c14 0 14 18 28 18" stroke={LINE} strokeWidth="1.4" fill="none" />
        </svg>
      );
    case "database":
      return (
        <svg viewBox="0 0 132 80">
          <ellipse cx="66" cy="20" rx="30" ry="8" fill={FILL} stroke={LINE} strokeWidth="1.4" />
          <path d="M36 20v34c0 4.4 13.4 8 30 8s30-3.6 30-8V20" fill="none" stroke={LINE} strokeWidth="1.4" />
          <path d="M36 32c0 4.4 13.4 8 30 8s30-3.6 30-8M36 44c0 4.4 13.4 8 30 8s30-3.6 30-8" fill="none" stroke={LINE} strokeWidth="1.2" strokeOpacity="0.6" />
        </svg>
      );
    case "mindmap":
      return (
        <svg viewBox="0 0 132 80">
          <circle cx="66" cy="40" r="14" fill={FILL} stroke={accent} strokeWidth="1.6" />
          <path d="M52 34C40 30 34 24 26 20M52 46C40 50 34 56 26 60M80 34c12-4 18-10 26-14M80 46c12 4 18 10 26 14" stroke={LINE} strokeWidth="1.3" fill="none" />
          <rect x="14" y="12" width="22" height="9" rx="4.5" fill={FILL} stroke={LINE} strokeWidth="1.3" />
          <rect x="14" y="58" width="22" height="9" rx="4.5" fill={FILL} stroke={LINE} strokeWidth="1.3" />
          <rect x="96" y="12" width="22" height="9" rx="4.5" fill={FILL} stroke={LINE} strokeWidth="1.3" />
          <rect x="96" y="58" width="22" height="9" rx="4.5" fill={FILL} stroke={LINE} strokeWidth="1.3" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 132 80">
          <rect x="6" y="32" width="26" height="15" rx="7.5" fill="none" stroke={LINE} strokeWidth="1.4" />
          <rect x="46" y="28" width="34" height="23" rx="3" fill={FILL} stroke={accent} strokeWidth="1.6" />
          <path d="M80 39.5h13" stroke={LINE} strokeWidth="1.4" />
          <path d="M93 39.5l-4-2.6v5.2z" fill={LINE} />
          <path d="M104 28l14 11.5-14 11.5-14-11.5z" fill={FILL} stroke={LINE} strokeWidth="1.4" />
          <path d="M32 39.5h13" stroke={LINE} strokeWidth="1.4" />
          <path d="M45 39.5l-4-2.6v5.2z" fill={LINE} />
        </svg>
      );
  }
}

export function TemplatePreview({
  templateId,
  dark
}: {
  templateId: string;
  dark: boolean;
}): JSX.Element {
  const tokens = appearanceTokens(templateId, dark);
  const colors = {
    bg: tokens["--canvas-bg"],
    line: tokens["--node-border"],
    fill: tokens["--node-bg"],
    accent: tokens["--sel"]
  };
  return (
    <svg viewBox="0 0 100 56" style={{ background: colors.bg }}>
      <rect x="8" y="20" width="30" height="16" rx="3" fill={colors.fill} stroke={colors.accent} strokeWidth="1.6" />
      <path d="M38 28h16" stroke={colors.line} strokeWidth="1.4" />
      <rect x="54" y="18" width="38" height="20" rx="3" fill={colors.fill} stroke={colors.line} strokeWidth="1.4" />
      <path d="M62 26h22M62 32h14" stroke={colors.line} strokeWidth="1.2" />
    </svg>
  );
}

export function flowThumb(variant: "flowchart" | "architecture" | "deploy"): JSX.Element {
  const depth = variant === "architecture" ? 0.6 : 1;
  return (
    <svg viewBox="0 0 60 32">
      <rect x="6" y="6" width="48" height="20" rx="3" fill="none" stroke="currentColor" strokeWidth="1.2" strokeDasharray="3 3" opacity={depth * 0.6} />
      <rect x="12" y="11" width="14" height="10" rx="2" fill="none" stroke="currentColor" strokeWidth="1.2" opacity={depth} />
      <rect x="34" y="11" width="14" height="10" rx="2" fill="none" stroke="currentColor" strokeWidth="1.2" opacity={depth} />
      <path d="M26 16h8" stroke="currentColor" strokeWidth="1.1" opacity={depth} />
    </svg>
  );
}
