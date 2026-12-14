import { cn } from "@/lib/utils";

/** Concept #4 / Option B rounded-square "tb" monogram emblem using design tokens. */
export function TotBayMark({
  inverse = false,
  className,
}: {
  /** Keeps white strokes inside the teal tile on dark imagery in both themes. */
  inverse?: boolean;
  className?: string;
}) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 64 64"
      className={cn("size-8 shrink-0", className)}
    >
      <rect width="64" height="64" rx="16" className="fill-brand" />
      <g
        fill="none"
        strokeWidth="5.3"
        strokeLinecap="butt"
        strokeLinejoin="round"
        className={inverse ? "stroke-white" : "stroke-brand-foreground"}
      >
        <path d="M18.5 16.5 V34.8 C18.5 42.6 27.3 44.6 32.8 39.0 C36.1 35.6 38.9 34.4 41.3 35.6" />
        <path d="M12.0 24.8 H25.2" />
        <path d="M31.0 16.5 V32.2" />
        <path d="M31.0 29.8 C33.5 24.9 39.4 23.8 43.9 26.2 C48.3 28.5 49.6 34.3 47.4 39.2 C45.2 44.0 39.4 45.7 34.7 43.3" />
      </g>
    </svg>
  );
}

/**
 * TotBay Option B horizontal brand lockup: the "tb" monogram tile paired with
 * chunky two-tone "totbay" lettering and warm amber four-point sparkle.
 */
export function Wordmark({
  name = "TotBay",
  inverse = false,
  className,
}: {
  /** Store name; renders the Option B custom vector wordmark when set to TotBay. */
  name?: string;
  /** Light logo on dark imagery (same in both themes). */
  inverse?: boolean;
  className?: string;
}) {
  const isDefaultBrand = name.trim().toLowerCase() === "totbay";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-[0.38em] leading-none whitespace-nowrap",
        inverse ? "text-white" : "text-foreground",
        className,
      )}
    >
      <TotBayMark inverse={inverse} className="size-[1.45em] shrink-0" />
      {isDefaultBrand ? (
        <>
          <svg
            aria-hidden
            viewBox="0 0 180 56"
            className="h-[1.24em] w-auto shrink-0"
          >
            <g
              fill="none"
              strokeWidth="8.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              className={inverse ? "stroke-white" : "stroke-foreground"}
            >
              <path d="M12 10 V34.5 C12 39.2 15.2 40.6 19.2 39.8" />
              <path d="M5.5 19.5 H19.5" />
              <circle cx="38.5" cy="30" r="10.4" />
              <path d="M62.5 10 V34.5 C62.5 39.2 65.7 40.6 69.7 39.8" />
              <path d="M56 19.5 H70" />
            </g>
            <g
              fill="none"
              strokeWidth="8.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              className={inverse ? "stroke-white" : "stroke-brand"}
            >
              <path d="M84.5 9 V40" />
              <circle cx="95.0" cy="30" r="10.4" />
              <circle cx="127.0" cy="30" r="10.4" />
              <path d="M137.4 20 V40.3" />
              <path d="M149.5 20 L160.0 39" />
              <path d="M171.5 20 L156.0 49" />
            </g>
            <path
              d="M111.5 2.5 Q112.7 11.3 121.5 12.5 Q112.7 13.7 111.5 22.5 Q110.3 13.7 101.5 12.5 Q110.3 11.3 111.5 2.5 Z"
              className="fill-brand-spark"
            />
          </svg>
          <span className="sr-only">{name}</span>
        </>
      ) : (
        <span className="font-sans font-bold tracking-tight">{name}</span>
      )}
    </span>
  );
}
