import { type ReactNode, useId } from "react";

interface IconProps {
  /** Rendered square size. 16 suits controls and text rows, 18 suits navigation. */
  readonly size?: 16 | 18;
}

// Every glyph shares one 24-unit grid, stroke weight and cap style. Icons are
// decorative: the control that contains them always owns the accessible name.
function Icon({ size = 16, children }: IconProps & { readonly children: ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      className="icon"
      fill="none"
      focusable="false"
      height={size}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.75"
      viewBox="0 0 24 24"
      width={size}
    >
      {children}
    </svg>
  );
}

export function CalendarIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect height="16" rx="3" width="18" x="3" y="5" />
      <path d="M8 3v4M16 3v4M3 10.5h18" />
    </Icon>
  );
}

export function AnalyticsIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 19V11M10 19V5M16 19v-6M21 19H3" />
    </Icon>
  );
}

export function CreateIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect height="16" rx="3" width="18" x="3" y="4" />
      <path d="m10 8.75 5 3.25-5 3.25z" />
    </Icon>
  );
}

export function BrandIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 3.5s6.5 6.3 6.5 10.7a6.5 6.5 0 0 1-13 0C5.5 9.8 12 3.5 12 3.5Z" />
      <path d="M12 17.5a3.2 3.2 0 0 0 3.2-3.2" />
    </Icon>
  );
}

export function SettingsIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 8h8M18 8h2M4 16h2M12 16h8" />
      <circle cx="15" cy="8" r="3" />
      <circle cx="9" cy="16" r="3" />
    </Icon>
  );
}

export function MenuIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 7h16M4 12h16M4 17h16" />
    </Icon>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="m6 6 12 12M18 6 6 18" />
    </Icon>
  );
}

export function PlusIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 5v14M5 12h14" />
    </Icon>
  );
}

export function ChevronDownIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="m6 9 6 6 6-6" />
    </Icon>
  );
}

export function ChevronLeftIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="m15 6-6 6 6 6" />
    </Icon>
  );
}

export function ChevronRightIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="m9 6 6 6-6 6" />
    </Icon>
  );
}

export function ArrowUpIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 19V5M6 11l6-6 6 6" />
    </Icon>
  );
}

export function ArrowDownIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 5v14M6 13l6 6 6-6" />
    </Icon>
  );
}

export function SunIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M2.5 12h2M19.5 12h2M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
    </Icon>
  );
}

export function MoonIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M20 14.5A8.25 8.25 0 0 1 9.5 4a8.25 8.25 0 1 0 10.5 10.5Z" />
    </Icon>
  );
}

export function LogOutIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M15 8l4 4-4 4M19 12H9.5" />
    </Icon>
  );
}

/**
 * AdFuse mark on the Theorvane brand grid: 128 canvas, rx 28 obsidian tile,
 * 30/64/98 construction points, 14.8 stroke and a single pink accent.
 * Keep frontend/index.html's favicon in sync with this geometry.
 */
export function BrandMark({ size = 28 }: { readonly size?: number }) {
  // Unique per instance: a gradient inside a display:none sidebar cannot be
  // referenced by the visible copy in the mobile drawer.
  const gradientId = useId();
  return (
    <svg
      aria-hidden="true"
      className="brand-mark"
      focusable="false"
      height={size}
      viewBox="0 0 128 128"
      width={size}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#25262B" />
          <stop offset="0.5" stopColor="#18181C" />
          <stop offset="1" stopColor="#111114" />
        </linearGradient>
      </defs>
      <rect fill={`url(#${gradientId})`} height="128" rx="28" width="128" />
      <path
        d="M30 98 64 30l34 68"
        fill="none"
        stroke="#FFFFFF"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="14.8"
      />
      <circle cx="64" cy="88" fill="#FF4D94" r="10.5" />
    </svg>
  );
}

export function BrandLogo({ size = 28 }: { readonly size?: number }) {
  return (
    <span className="brand-logo">
      <BrandMark size={size} />
      <span className="brand-name">AdFuse</span>
    </span>
  );
}

/** Stand-in logo for the customer's brand, colored by the surrounding --bp-* variables. */
export function BrandMonogram({ name }: { readonly name: string }) {
  return (
    <span aria-hidden="true" className="brand-monogram">
      {Array.from(name.trim())[0]?.toUpperCase() ?? "B"}
    </span>
  );
}
