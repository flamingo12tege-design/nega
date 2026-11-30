type IconProps = { className?: string | undefined };

const shadow = (id: string, color: string) => (
  <filter id={id} x="-20%" y="-20%" width="140%" height="150%">
    <feDropShadow dx="0" dy="3" stdDeviation="2.5" floodColor={color} floodOpacity="0.35" />
  </filter>
);

/** Glossy 3D newspaper — News tile. */
export function News3DIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="n3d-body" x1="12" y1="10" x2="52" y2="54" gradientUnits="userSpaceOnUse">
          <stop stopColor="#8B7BF8" />
          <stop offset="0.55" stopColor="#5B45E0" />
          <stop offset="1" stopColor="#3730A3" />
        </linearGradient>
        <linearGradient id="n3d-fold" x1="42" y1="10" x2="52" y2="20" gradientUnits="userSpaceOnUse">
          <stop stopColor="#C4BBFF" />
          <stop offset="1" stopColor="#7563EE" />
        </linearGradient>
        {shadow("n3d-shadow", "#312E81")}
      </defs>
      <g filter="url(#n3d-shadow)">
        <path d="M15 9h27l11 11v28a5 5 0 0 1-5 5H20a5 5 0 0 1-5-5V14a5 5 0 0 1 5-5Z" fill="url(#n3d-body)" />
        <path d="M42 9v11h11" fill="url(#n3d-fold)" />
        <rect x="21" y="26" width="18" height="3" rx="1.5" fill="#EDE9FE" opacity="0.9" />
        <rect x="21" y="33" width="22" height="3" rx="1.5" fill="#EDE9FE" opacity="0.75" />
        <rect x="21" y="40" width="14" height="3" rx="1.5" fill="#EDE9FE" opacity="0.6" />
        <path d="M18 13h18" stroke="#FFFFFF" strokeOpacity="0.25" strokeWidth="2" strokeLinecap="round" />
      </g>
    </svg>
  );
}

/** Glossy 3D gift box — Gifts tile. */
export function Gift3DIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="g3d-box" x1="16" y1="28" x2="48" y2="55" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FFB25C" />
          <stop offset="0.55" stopColor="#FB8B24" />
          <stop offset="1" stopColor="#D9600D" />
        </linearGradient>
        <linearGradient id="g3d-lid" x1="10" y1="20" x2="54" y2="32" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FFC978" />
          <stop offset="1" stopColor="#F47B15" />
        </linearGradient>
        <linearGradient id="g3d-ribbon" x1="26" y1="20" x2="38" y2="54" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FFE9A8" />
          <stop offset="1" stopColor="#F5B733" />
        </linearGradient>
        {shadow("g3d-shadow", "#9A3412")}
      </defs>
      <g filter="url(#g3d-shadow)">
        <rect x="15" y="27" width="34" height="27" rx="5" fill="url(#g3d-box)" />
        <rect x="10" y="20" width="44" height="11" rx="4" fill="url(#g3d-lid)" />
        <rect x="27" y="20" width="10" height="34" rx="2" fill="url(#g3d-ribbon)" />
        <rect x="10" y="23" width="44" height="5" rx="2.5" fill="url(#g3d-ribbon)" opacity="0.95" />
        <path d="M32 20c-8-2-11-9-6-11 4-2 7 4 6 11Zm0 0c8-2 11-9 6-11-4-2-7 4-6 11Z" fill="#FFD166" />
        <circle cx="32" cy="19" r="3.2" fill="#F5A524" />
        <rect x="16" y="31" width="3" height="18" rx="1.5" fill="#FFFFFF" opacity="0.18" />
      </g>
    </svg>
  );
}

/** Glossy 3D lucky wheel — Lucky Wheel tile. */
export function Wheel3DIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="w3d-orange" x1="16" y1="12" x2="48" y2="48" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FFC46B" />
          <stop offset="1" stopColor="#F2820C" />
        </linearGradient>
        <linearGradient id="w3d-purple" x1="16" y1="12" x2="48" y2="48" gradientUnits="userSpaceOnUse">
          <stop stopColor="#8B7BF8" />
          <stop offset="1" stopColor="#4F46E5" />
        </linearGradient>
        {shadow("w3d-shadow", "#7C2D12")}
      </defs>
      <g filter="url(#w3d-shadow)">
        <path d="M29 47h6l3 9h-12l3-9Z" fill="#4F46E5" />
        <rect x="20" y="54" width="24" height="4" rx="2" fill="#3730A3" />
        <circle cx="32" cy="29" r="21" fill="#F8FAFC" />
        <path d="M32 8a21 21 0 0 1 18.2 10.5L32 29V8Z" fill="url(#w3d-orange)" />
        <path d="M50.2 18.5A21 21 0 0 1 50.2 39.5L32 29l18.2-10.5Z" fill="url(#w3d-purple)" />
        <path d="M50.2 39.5A21 21 0 0 1 32 50V29l18.2 10.5Z" fill="url(#w3d-orange)" />
        <path d="M32 50a21 21 0 0 1-18.2-10.5L32 29v21Z" fill="url(#w3d-purple)" />
        <path d="M13.8 39.5A21 21 0 0 1 13.8 18.5L32 29 13.8 39.5Z" fill="url(#w3d-orange)" />
        <path d="M13.8 18.5A21 21 0 0 1 32 8v21L13.8 18.5Z" fill="url(#w3d-purple)" />
        <circle cx="32" cy="29" r="6" fill="#F8FAFC" stroke="#C7D2FE" strokeWidth="1.5" />
        <circle cx="32" cy="29" r="2.5" fill="#4F46E5" />
        <path d="M32 4l3 6h-6l3-6Z" fill="#EA580C" />
      </g>
    </svg>
  );
}

/** Glossy 3D info circle — About tile. */
export function About3DIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
      <defs>
        <radialGradient id="ab3d-fill" cx="0.35" cy="0.3" r="0.8">
          <stop stopColor="#9B8BFA" />
          <stop offset="0.6" stopColor="#5B45E0" />
          <stop offset="1" stopColor="#3730A3" />
        </radialGradient>
        {shadow("ab3d-shadow", "#312E81")}
      </defs>
      <g filter="url(#ab3d-shadow)">
        <circle cx="32" cy="32" r="21" fill="url(#ab3d-fill)" />
        <circle cx="32" cy="23" r="3.4" fill="#FFFFFF" />
        <rect x="29.3" y="30" width="5.4" height="17" rx="2.7" fill="#FFFFFF" />
        <path d="M20 20a17 17 0 0 1 10-6" stroke="#FFFFFF" strokeOpacity="0.3" strokeWidth="2.5" strokeLinecap="round" />
      </g>
    </svg>
  );
}

/** Glossy 3D people with sparkle — Invite tile. */
export function Invite3DIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="in3d-main" x1="20" y1="14" x2="44" y2="52" gradientUnits="userSpaceOnUse">
          <stop stopColor="#8B7BF8" />
          <stop offset="1" stopColor="#4338CA" />
        </linearGradient>
        <linearGradient id="in3d-back" x1="14" y1="20" x2="32" y2="46" gradientUnits="userSpaceOnUse">
          <stop stopColor="#B7ACFF" />
          <stop offset="1" stopColor="#7563EE" />
        </linearGradient>
        {shadow("in3d-shadow", "#312E81")}
      </defs>
      <g filter="url(#in3d-shadow)">
        <circle cx="22" cy="23" r="7" fill="url(#in3d-back)" />
        <path d="M9 49c0-8 6-13 13-13s13 5 13 13v3H9v-3Z" fill="url(#in3d-back)" />
        <circle cx="40" cy="25" r="8" fill="url(#in3d-main)" />
        <path d="M25 52c0-9 7-15 15-15s15 6 15 15H25Z" fill="url(#in3d-main)" />
        <path d="M51 9l2.2 4.8L58 16l-4.8 2.2L51 23l-2.2-4.8L44 16l4.8-2.2L51 9Z" fill="#F5B733" />
      </g>
    </svg>
  );
}

/** Glossy 3D headset — Support tile. */
export function Support3DIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="su3d-fill" x1="14" y1="14" x2="50" y2="50" gradientUnits="userSpaceOnUse">
          <stop stopColor="#8B7BF8" />
          <stop offset="0.55" stopColor="#5B45E0" />
          <stop offset="1" stopColor="#3730A3" />
        </linearGradient>
        {shadow("su3d-shadow", "#312E81")}
      </defs>
      <g filter="url(#su3d-shadow)">
        <path d="M14 35v-4a18 18 0 0 1 36 0v4" stroke="url(#su3d-fill)" strokeWidth="9" strokeLinecap="round" />
        <rect x="9" y="31" width="12" height="18" rx="6" fill="url(#su3d-fill)" />
        <rect x="43" y="31" width="12" height="18" rx="6" fill="url(#su3d-fill)" />
        <path d="M51 47c0 5-5 9-12 9h-5" stroke="url(#su3d-fill)" strokeWidth="5" strokeLinecap="round" />
        <circle cx="31" cy="56" r="4" fill="#F5B733" />
        <path d="M20 18a14 14 0 0 1 8-3" stroke="#FFFFFF" strokeOpacity="0.3" strokeWidth="2.5" strokeLinecap="round" />
      </g>
    </svg>
  );
}
