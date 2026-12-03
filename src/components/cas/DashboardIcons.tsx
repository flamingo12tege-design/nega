/**
 * Unified soft-3D icon family for the CAS dashboard.
 * Navy body, orange highlight, consistent 48px canvas and grounded shadow.
 * Decorative only — every caller supplies its own accessible label.
 */
import type { ReactNode } from "react";

type IconProps = { className?: string | undefined };

const NAVY = "#0B2855";
const NAVY_DARK = "#071E40";
const ORANGE = "#FF9418";
const ORANGE_LIGHT = "#FFC46B";
const PAPER = "#FFFFFF";

function Base({ children, className }: IconProps & { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 48 48"
      className={className}
      fill="none"
      aria-hidden="true"
    >
      <ellipse cx="24" cy="43" rx="14" ry="2.5" fill={NAVY} opacity="0.12" />
      {children}
    </svg>
  );
}

export function NewsIcon({ className }: IconProps) {
  return (
    <Base className={className}>
      <rect x="7" y="9" width="34" height="29" rx="4" fill={NAVY} />
      <rect
        x="10"
        y="12"
        width="13"
        height="10"
        rx="2"
        fill={PAPER}
        opacity="0.95"
      />
      <path
        d="M26 13h11M26 17h8M26 21h10M11 27h26M11 31h20"
        stroke={ORANGE_LIGHT}
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="36" cy="8" r="6" fill={ORANGE} />
      <path
        d="M36 5v6M33 8h6"
        stroke={PAPER}
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </Base>
  );
}

export function GiftsIcon({ className }: IconProps) {
  return (
    <Base className={className}>
      <rect x="10" y="20" width="28" height="20" rx="4" fill={NAVY} />
      <path
        d="M38 24v12a4 4 0 0 1-4 4H10v-4h24a2 2 0 0 0 2-2V24Z"
        fill={NAVY_DARK}
        opacity="0.5"
      />
      <rect x="8" y="16" width="32" height="7" rx="2.5" fill={ORANGE} />
      <rect
        x="21.5"
        y="16"
        width="5"
        height="24"
        rx="1.5"
        fill={ORANGE_LIGHT}
      />
      <path
        d="M24 16c-4-1-6.5-3-6.5-5.5 0-2 2.5-2.5 4.2-1.2 1.4 1 2.3 3 2.3 6.7Z"
        fill={ORANGE_LIGHT}
      />
      <path
        d="M24 16c4-1 6.5-3 6.5-5.5 0-2-2.5-2.5-4.2-1.2-1.4 1-2.3 3-2.3 6.7Z"
        fill={ORANGE}
      />
      <circle cx="24" cy="16" r="2.6" fill={ORANGE_LIGHT} />
    </Base>
  );
}

export function LuckyWheelIcon({ className }: IconProps) {
  return (
    <Base className={className}>
      <circle cx="24" cy="23" r="16" fill={NAVY} />
      <path d="M24 23 24 7a16 16 0 0 1 13.8 8Z" fill={ORANGE} />
      <path d="M24 23 37.8 15A16 16 0 0 1 35 35Z" fill={ORANGE_LIGHT} />
      <path d="M24 23 35 35A16 16 0 0 1 13 35Z" fill={ORANGE} />
      <path d="M24 23 13 35A16 16 0 0 1 10.2 15Z" fill={ORANGE_LIGHT} />
      <circle cx="24" cy="23" r="5.5" fill={PAPER} />
      <circle cx="24" cy="23" r="2.5" fill={NAVY} />
      <path d="m24 3 3.5 6h-7Z" fill={ORANGE} />
    </Base>
  );
}

export function AboutIcon({ className }: IconProps) {
  return (
    <Base className={className}>
      <circle cx="24" cy="23" r="16" fill={NAVY} />
      <circle cx="24" cy="23" r="12" fill={NAVY_DARK} opacity="0.45" />
      <circle cx="24" cy="17" r="2.4" fill={ORANGE} />
      <rect x="21.8" y="22" width="4.4" height="11" rx="2.2" fill={ORANGE} />
    </Base>
  );
}

export function InviteIcon({ className }: IconProps) {
  return (
    <Base className={className}>
      <circle cx="19" cy="17" r="7" fill={NAVY} />
      <path d="M7 38c0-7 5.4-11 12-11s12 4 12 11Z" fill={NAVY} />
      <circle cx="33" cy="15" r="4.5" fill={ORANGE_LIGHT} />
      <path
        d="M25 38c0-5 3.2-8.2 8-8.2 4.8 0 8 3.2 8 8.2Z"
        fill={ORANGE_LIGHT}
      />
      <circle cx="37" cy="9" r="6" fill={ORANGE} />
      <path
        d="M37 6v6M34 9h6"
        stroke={PAPER}
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </Base>
  );
}

export function SupportIcon({ className }: IconProps) {
  return (
    <Base className={className}>
      <path
        d="M10 25v-4a14 14 0 0 1 28 0v4"
        stroke={NAVY}
        strokeWidth="5"
        strokeLinecap="round"
      />
      <rect x="7" y="23" width="7" height="11" rx="3" fill={ORANGE} />
      <rect x="34" y="23" width="7" height="11" rx="3" fill={ORANGE} />
      <path
        d="M38 33v3a5 5 0 0 1-5 5h-5"
        stroke={NAVY}
        strokeWidth="3"
        strokeLinecap="round"
      />
      <circle cx="26" cy="41" r="3" fill={ORANGE} />
    </Base>
  );
}

export function AppIcon({ className }: IconProps) {
  return (
    <Base className={className}>
      <rect x="13" y="6" width="22" height="36" rx="5" fill={NAVY} />
      <rect
        x="16"
        y="11"
        width="16"
        height="26"
        rx="2.5"
        fill={PAPER}
        opacity="0.96"
      />
      <rect x="21" y="8" width="6" height="1.8" rx="0.9" fill={ORANGE_LIGHT} />
      <circle cx="24" cy="21" r="5" fill={ORANGE} />
      <path
        d="M24 17.5v7M20.5 21l3.5 3.5L27.5 21"
        stroke={PAPER}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M19 31h10"
        stroke={NAVY}
        strokeWidth="1.6"
        strokeLinecap="round"
        opacity="0.5"
      />
    </Base>
  );
}

export function MemberAvatar({ className }: IconProps) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <circle cx="24" cy="24" r="22" fill={NAVY} />
      <circle cx="24" cy="24" r="18.5" fill={NAVY_DARK} opacity="0.5" />
      <circle cx="24" cy="19" r="6.5" fill={PAPER} />
      <path d="M11 41c0-8 5.8-12.5 13-12.5S37 33 37 41Z" fill={PAPER} />
      <circle
        cx="38"
        cy="10"
        r="4"
        fill={ORANGE}
        stroke={PAPER}
        strokeWidth="2"
      />
    </svg>
  );
}
