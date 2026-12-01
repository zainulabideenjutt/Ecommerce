// Hero illustration: a tracksuit zip on black knit, opening below the pull.
// Monochrome SVG, so it is sharp at any size, tiny, and needs no photo.
export function ZipVisual({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 400 500"
      preserveAspectRatio="xMidYMid slice"
      role="img"
      aria-label="Close-up of a black tracksuit zip, half open"
      className={className}
    >
      <defs>
        <pattern id="zw-knit" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="6" stroke="#ffffff" strokeOpacity="0.06" strokeWidth="2" />
        </pattern>
        <pattern id="zw-rib" width="6" height="6" patternUnits="userSpaceOnUse">
          <line x1="0" y1="0" x2="0" y2="6" stroke="#000000" strokeOpacity="0.08" strokeWidth="2" />
        </pattern>
        <pattern id="zw-teeth" width="16" height="12" patternUnits="userSpaceOnUse">
          <rect x="1" y="0" width="7" height="5.5" rx="1.5" fill="#d9d9d9" />
          <rect x="8" y="6" width="7" height="5.5" rx="1.5" fill="#a6a6a6" />
        </pattern>
        <pattern id="zw-teeth-l" width="8" height="12" patternUnits="userSpaceOnUse">
          <rect x="0" y="0" width="7" height="5.5" rx="1.5" fill="#d9d9d9" />
        </pattern>
        <pattern id="zw-teeth-r" width="8" height="12" patternUnits="userSpaceOnUse">
          <rect x="1" y="6" width="7" height="5.5" rx="1.5" fill="#a6a6a6" />
        </pattern>
        <linearGradient id="zw-light" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2a2a2a" />
          <stop offset="0.6" stopColor="#111111" />
          <stop offset="1" stopColor="#050505" />
        </linearGradient>
      </defs>

      <rect width="400" height="500" fill="url(#zw-light)" />
      <rect width="400" height="500" fill="url(#zw-knit)" />

      <path d="M200 214 266 520 134 520Z" fill="#f2f2f2" />
      <path d="M200 214 266 520 134 520Z" fill="url(#zw-rib)" />
      <path d="M200 214 266 520 134 520Z" fill="none" stroke="#000000" strokeOpacity="0.5" strokeWidth="6" />

      <rect x="192" y="-10" width="16" height="214" fill="url(#zw-teeth)" />
      <g transform="rotate(12.2 200 214)">
        <rect x="192" y="214" width="8" height="320" fill="url(#zw-teeth-l)" />
      </g>
      <g transform="rotate(-12.2 200 214)">
        <rect x="200" y="214" width="8" height="320" fill="url(#zw-teeth-r)" />
      </g>

      <path d="M184 186h32l-5 34h-22Z" fill="#e6e6e6" />
      <path d="M184 186h32l-1.5 8h-29Z" fill="#ffffff" fillOpacity="0.6" />
      <rect x="187" y="216" width="26" height="70" rx="12" fill="#ffffff" />
      <rect x="187" y="216" width="26" height="70" rx="12" fill="none" stroke="#000000" strokeOpacity="0.2" />
      <path d="M200 258 207 265 200 272 193 265Z" fill="#000000" />
    </svg>
  );
}
