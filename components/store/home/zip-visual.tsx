// TotBay brand hero artwork: geometric stacked play blocks, glowing lamp halo, and amber spark.
// Pure SVG so it stays razor-sharp at any viewport size with zero extra image bytes.
export function ZipVisual({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 400 500"
      preserveAspectRatio="xMidYMid slice"
      role="img"
      aria-label="TotBay geometric blocks and glowing spark illustration"
      className={className}
    >
      <defs>
        <linearGradient id="tb-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#0f2f2d" />
          <stop offset="0.55" stopColor="#0a1f1e" />
          <stop offset="1" stopColor="#091314" />
        </linearGradient>
        <radialGradient id="tb-glow-teal" cx="0.62" cy="0.34" r="0.48">
          <stop offset="0" stopColor="#2dd4bf" stopOpacity="0.42" />
          <stop offset="0.6" stopColor="#006a63" stopOpacity="0.16" />
          <stop offset="1" stopColor="#006a63" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="tb-glow-amber" cx="0.3" cy="0.72" r="0.42">
          <stop offset="0" stopColor="#ffac5a" stopOpacity="0.28" />
          <stop offset="1" stopColor="#ffac5a" stopOpacity="0" />
        </radialGradient>
        <pattern id="tb-dots" width="24" height="24" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1" fill="#ffffff" fillOpacity="0.06" />
        </pattern>
      </defs>

      <rect width="400" height="500" fill="url(#tb-bg)" />
      <rect width="400" height="500" fill="url(#tb-dots)" />
      <rect width="400" height="500" fill="url(#tb-glow-teal)" />
      <rect width="400" height="500" fill="url(#tb-glow-amber)" />

      {/* Decorative orbit rings */}
      <circle cx="245" cy="185" r="128" fill="none" stroke="#2dd4bf" strokeOpacity="0.16" strokeWidth="1.5" />
      <circle cx="245" cy="185" r="90" fill="none" stroke="#99efe5" strokeOpacity="0.12" strokeWidth="1" strokeDasharray="4 6" />

      {/* Abstract play & gift blocks */}
      <g transform="translate(88 214) rotate(-8)">
        <rect width="128" height="128" rx="28" fill="#134e4a" stroke="#2dd4bf" strokeOpacity="0.35" strokeWidth="2" />
        <circle cx="64" cy="64" r="32" fill="#2dd4bf" fillOpacity="0.18" />
        <circle cx="64" cy="64" r="14" fill="#99efe5" />
      </g>

      <g transform="translate(198 256) rotate(7)">
        <rect width="122" height="122" rx="26" fill="#f6f2f5" fillOpacity="0.08" stroke="#f6f2f5" strokeOpacity="0.22" strokeWidth="1.5" />
        <rect x="26" y="34" width="70" height="14" rx="7" fill="#ffac5a" />
        <rect x="26" y="60" width="48" height="10" rx="5" fill="#99efe5" fillOpacity="0.65" />
        <rect x="26" y="80" width="60" height="10" rx="5" fill="#f6f2f5" fillOpacity="0.35" />
      </g>

      {/* Luminous LED board / lamp frame motif */}
      <g transform="translate(162 118) rotate(3)">
        <rect width="136" height="108" rx="24" fill="#0d2927" stroke="#2dd4bf" strokeOpacity="0.7" strokeWidth="2.5" />
        <rect x="14" y="14" width="108" height="80" rx="14" fill="#2dd4bf" fillOpacity="0.12" />
        <path
          d="M68 28 73.5 47.5 93 53 73.5 58.5 68 78 62.5 58.5 43 53 62.5 47.5Z"
          fill="#ffac5a"
        />
        <rect x="38" y="108" width="60" height="10" rx="5" fill="#2dd4bf" fillOpacity="0.55" />
      </g>

      {/* Floating spark accents */}
      <path d="M112 132 115.5 144.5 128 148 115.5 151.5 112 164 108.5 151.5 96 148 108.5 144.5Z" fill="#ffac5a" fillOpacity="0.9" />
      <circle cx="316" cy="148" r="7" fill="#99efe5" fillOpacity="0.85" />
      <circle cx="118" cy="398" r="6" fill="#ffac5a" fillOpacity="0.75" />
      <rect x="234" y="408" width="76" height="8" rx="4" fill="#2dd4bf" fillOpacity="0.3" />
    </svg>
  );
}
