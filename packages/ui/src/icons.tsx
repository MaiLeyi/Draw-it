import type { ReactNode, SVGProps } from "react";

interface IconProps extends SVGProps<SVGSVGElement> {
  size?: number;
}

function Base({ children, size = 16, ...rest }: IconProps & { children: ReactNode }): JSX.Element {
  return (
    <svg
      viewBox="0 0 18 18"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...rest}
    >
      {children}
    </svg>
  );
}

export const IconFolder = (props: IconProps) => (
  <Base {...props}>
    <path d="M2.8 5.6h5l1.4 1.6h6v6.8a1.4 1.4 0 0 1-1.4 1.4H4.2a1.4 1.4 0 0 1-1.4-1.4z" />
    <path d="M2.8 5.6V4.2a1 1 0 0 1 1-1h3l1.2 1.4h4.6a1 1 0 0 1 1 1v1.6" />
  </Base>
);

export const IconFile = (props: IconProps) => (
  <Base {...props}>
    <path d="M4.5 2.8h5.4l3.6 3.6v8.8H4.5z" />
    <path d="M9.8 2.8v3.7h3.7" />
  </Base>
);

export const IconPlus = (props: IconProps) => (
  <Base {...props}>
    <path d="M9 4v10M4 9h10" />
  </Base>
);

export const IconGrid = (props: IconProps) => (
  <Base {...props}>
    <rect x="3" y="3" width="5" height="5" rx="1" />
    <rect x="10" y="3" width="5" height="5" rx="1" />
    <rect x="3" y="10" width="5" height="5" rx="1" />
    <rect x="10" y="10" width="5" height="5" rx="1" />
  </Base>
);

export const IconList = (props: IconProps) => (
  <Base {...props}>
    <path d="M3 5h12M3 9h12M3 13h12" />
  </Base>
);

export const IconMoon = (props: IconProps) => (
  <Base {...props}>
    <path d="M11.6 3.2a5.4 5.4 0 1 0 3.2 8.2 4.4 4.4 0 0 1-3.2-8.2z" />
  </Base>
);

export const IconSun = (props: IconProps) => (
  <Base {...props}>
    <circle cx="9" cy="9" r="3.4" />
    <path d="M9 2.4v1.6M9 14v1.6M2.4 9H4M14 9h1.6M4.3 4.3l1.1 1.1M12.6 12.6l1.1 1.1M13.7 4.3l-1.1 1.1M5.4 12.6l-1.1 1.1" />
  </Base>
);

export const IconBack = (props: IconProps) => (
  <Base {...props}>
    <path d="M11 4l-5 5 5 5" />
  </Base>
);

export const IconUndo = (props: IconProps) => (
  <Base {...props}>
    <path d="M7 4.5L3.2 8.2 7 11.9" />
    <path d="M3.2 8.2h7.4a3.6 3.6 0 1 1 0 7.2H8" />
  </Base>
);

export const IconRedo = (props: IconProps) => (
  <Base {...props}>
    <path d="M11 4.5l3.8 3.7L11 11.9" />
    <path d="M14.8 8.2H7.4a3.6 3.6 0 1 0 0 7.2H10" />
  </Base>
);

export const IconExport = (props: IconProps) => (
  <Base {...props}>
    <path d="M9 3v8" />
    <path d="M6 6l3-3 3 3" />
    <path d="M4.5 12.5v2h9v-2" />
  </Base>
);

export const IconTrash = (props: IconProps) => (
  <Base {...props}>
    <path d="M3.5 5h11" />
    <path d="M5.2 5l.7 9.1h6.2L12.8 5" />
    <path d="M7 5V3.6h4V5" />
  </Base>
);

export const IconCursor = (props: IconProps) => (
  <Base {...props}>
    <path d="M4 2.5l9.5 6.6-4.3.7 2.2 4.6-1.9.9-2.2-4.6-3.3 2.9z" />
  </Base>
);

export const IconLink = (props: IconProps) => (
  <Base {...props}>
    <circle cx="4" cy="13" r="1.6" />
    <circle cx="14" cy="5" r="1.6" />
    <path d="M5.6 12.2c4 0 4.4-6.4 6.8-6.4" />
  </Base>
);

export const IconTextTool = (props: IconProps) => (
  <Base {...props}>
    <path d="M4 4.5h10M9 4.5v10M7 14.5h4" />
  </Base>
);

export const IconShapeRect = (props: IconProps) => (
  <svg viewBox="0 0 30 22" width={30} height={22} fill="none" stroke="currentColor" strokeWidth={1.5}>
    <rect x="3" y="5" width="24" height="12" rx="1.5" />
  </svg>
);

export const IconShapeRound = (props: IconProps) => (
  <svg viewBox="0 0 30 22" width={30} height={22} fill="none" stroke="currentColor" strokeWidth={1.5}>
    <rect x="3" y="5" width="24" height="12" rx="6" />
  </svg>
);

export const IconShapeDecision = (props: IconProps) => (
  <svg viewBox="0 0 30 22" width={30} height={22} fill="none" stroke="currentColor" strokeWidth={1.5}>
    <path d="M15 3l12 8-12 8-12-8z" />
  </svg>
);

export const IconShapePill = (props: IconProps) => (
  <svg viewBox="0 0 30 22" width={30} height={22} fill="none" stroke="currentColor" strokeWidth={1.5}>
    <ellipse cx="15" cy="11" rx="12" ry="7" />
  </svg>
);

export const IconShapeText = (props: IconProps) => (
  <svg viewBox="0 0 30 22" width={30} height={22} fill="none" stroke="currentColor" strokeWidth={1.5}>
    <path d="M6 6h18M6 11h12M6 16h8" />
  </svg>
);

export const IconLayout = (props: IconProps) => (
  <Base {...props}>
    <rect x="2.6" y="4" width="4.6" height="4.6" rx="1" />
    <rect x="10.7" y="2.4" width="4.6" height="4.6" rx="1" />
    <rect x="10.7" y="11" width="4.6" height="4.6" rx="1" />
    <path d="M7.2 6.3h3.5M13 7v4" />
  </Base>
);

export const IconGroup = (props: IconProps) => (
  <Base {...props}>
    <rect x="2.8" y="2.8" width="12.4" height="12.4" rx="2.4" strokeDasharray="3 2.4" />
    <rect x="5.6" y="5.6" width="3.4" height="3.4" rx="1" />
    <rect x="9.6" y="9.6" width="3.2" height="3.2" rx="1" />
  </Base>
);

export const IconClose = (props: IconProps) => (
  <Base {...props}>
    <path d="M5 5l8 8M13 5l-8 8" />
  </Base>
);

export const IconSearch = (props: IconProps) => (
  <Base {...props}>
    <circle cx="8" cy="8" r="4.6" />
    <path d="M11.4 11.4L15 15" />
  </Base>
);

export const IconChevron = (props: IconProps) => (
  <Base {...props}>
    <path d="M7 4.5l4.5 4.5L7 13.5" />
  </Base>
);
