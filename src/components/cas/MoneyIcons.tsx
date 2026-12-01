type IconProps = { className?: string | undefined };

/** Dimensional navy + orange gift for the Free Daily Task reward card. */
export function FreeTaskGiftIcon({ className }: IconProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={className}
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id="cas-gift-box"
          x1="12"
          y1="26"
          x2="52"
          y2="54"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#1E3C61" />
          <stop offset="1" stopColor="#092653" />
        </linearGradient>
        <linearGradient
          id="cas-gift-lid"
          x1="9"
          y1="18"
          x2="55"
          y2="31"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#FFB347" />
          <stop offset="1" stopColor="#F7930B" />
        </linearGradient>
        <linearGradient
          id="cas-gift-ribbon"
          x1="27"
          y1="20"
          x2="37"
          y2="54"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#FFD166" />
          <stop offset="1" stopColor="#F7930B" />
        </linearGradient>
      </defs>
      <ellipse cx="32" cy="56" rx="20" ry="3.5" fill="#092653" opacity="0.16" />
      <rect
        x="13"
        y="26"
        width="39"
        height="28"
        rx="6"
        fill="url(#cas-gift-box)"
      />
      <path
        d="M52 30v20a6 6 0 0 1-6 4H13v-4h33a2 2 0 0 0 2-2V30Z"
        fill="#071E40"
        opacity="0.55"
      />
      <rect
        x="9"
        y="19"
        width="46"
        height="11"
        rx="3.5"
        fill="url(#cas-gift-lid)"
      />
      <path d="M9 25h46" stroke="#FFD8A0" strokeWidth="1.4" opacity="0.75" />
      <rect
        x="27.5"
        y="19"
        width="9"
        height="35"
        rx="2"
        fill="url(#cas-gift-ribbon)"
      />
      <path
        d="M32 19c-6-1-10-4-10-8 0-3 4-4 7-2 2 1.5 3 4 3 10Z"
        fill="#FFB347"
      />
      <path
        d="M32 19c6-1 10-4 10-8 0-3-4-4-7-2-2 1.5-3 4-3 10Z"
        fill="#F7930B"
      />
      <circle cx="32" cy="19" r="4" fill="#FFD166" />
      <path
        d="M17 31v17"
        stroke="#FFFFFF"
        strokeWidth="1.4"
        strokeLinecap="round"
        opacity="0.16"
      />
    </svg>
  );
}

/** White wallet with a gold flap and orange plus badge — home Recharge tile. */
export function RechargeTileIcon({ className }: IconProps) {
  return (
    <svg
      viewBox="0 0 48 48"
      className={className}
      fill="none"
      aria-hidden="true"
    >
      <rect x="5" y="14" width="30" height="23" rx="5" fill="#FFFFFF" />
      <path d="M11 9h20a5 5 0 0 1 5 5v3H6v-3a5 5 0 0 1 5-5Z" fill="#F5BE45" />
      <path d="M6 16h30" stroke="#E6EAF2" strokeWidth="1.5" />
      <rect x="9" y="27" width="10" height="3" rx="1.5" fill="#D7DEEA" />
      <circle
        cx="35"
        cy="34"
        r="9"
        fill="#F7930B"
        stroke="#FFFFFF"
        strokeWidth="2"
      />
      <path
        d="M35 30v8M31 34h8"
        stroke="#FFFFFF"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Navy card with a dollar sign and orange up-arrow badge — home Withdraw tile. */
export function WithdrawTileIcon({ className }: IconProps) {
  return (
    <svg
      viewBox="0 0 48 48"
      className={className}
      fill="none"
      aria-hidden="true"
    >
      <rect x="5" y="14" width="30" height="23" rx="5" fill="#132C4B" />
      <path d="M11 9h20a5 5 0 0 1 5 5v3H6v-3a5 5 0 0 1 5-5Z" fill="#F5BE45" />
      <path d="M6 16h30" stroke="#1E3C61" strokeWidth="1.5" />
      <text
        x="20"
        y="30"
        textAnchor="middle"
        fontSize="13"
        fontWeight="800"
        fill="#FFFFFF"
      >
        $
      </text>
      <circle
        cx="35"
        cy="34"
        r="9"
        fill="#F7930B"
        stroke="#FFFFFF"
        strokeWidth="2"
      />
      <path
        d="M35 38v-8M31 34l4-4 4 4"
        stroke="#FFFFFF"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Blue wallet with a gold coin and an add badge — used for deposits. */
export function DepositIcon({ className }: IconProps) {
  return (
    <svg
      viewBox="0 0 48 48"
      className={className}
      fill="none"
      aria-hidden="true"
    >
      {/* Card / wallet */}
      <rect x="4" y="19" width="34" height="22" rx="4" fill="#2F80C9" />
      <path d="M4 24h34v4H4z" fill="#1F65A6" />
      <rect
        x="8"
        y="31"
        width="12"
        height="3"
        rx="1.5"
        fill="#8FC6F0"
        opacity="0.85"
      />
      {/* Coin */}
      <circle cx="22" cy="15" r="10" fill="#E8A317" />
      <circle
        cx="22"
        cy="15"
        r="7.5"
        fill="#FFD24A"
        stroke="#C8860B"
        strokeWidth="1.2"
      />
      <text
        x="22"
        y="19.5"
        textAnchor="middle"
        fontSize="11"
        fontWeight="800"
        fill="#8A5A05"
      >
        $
      </text>
      {/* Plus badge */}
      <circle
        cx="38"
        cy="36"
        r="7"
        fill="#2F80C9"
        stroke="#fff"
        strokeWidth="1.5"
      />
      <path
        d="M38 32.5v7M34.5 36h7"
        stroke="#fff"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Green card with a dollar sign and a downward arrow — used for withdrawals. */
export function WithdrawIcon({ className }: IconProps) {
  return (
    <svg
      viewBox="0 0 48 48"
      className={className}
      fill="none"
      aria-hidden="true"
    >
      {/* Card */}
      <rect x="5" y="5" width="38" height="27" rx="4" fill="#1FA463" />
      <rect x="9" y="9" width="30" height="19" rx="2" fill="#0E7A4A" />
      <path d="M9 14h30" stroke="#48C98A" strokeWidth="1.5" opacity="0.7" />
      <text
        x="24"
        y="23.5"
        textAnchor="middle"
        fontSize="15"
        fontWeight="800"
        fill="#8EE9B8"
      >
        $
      </text>
      {/* Down arrow */}
      <path
        d="M24 31v10"
        stroke="#E8891E"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <path d="M18 37l6 6 6-6" fill="#F5A623" />
    </svg>
  );
}
