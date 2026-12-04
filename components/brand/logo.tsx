import { cn } from "@/lib/utils";

// Zain Wear wordmark: the name in spaced Marcellus capitals, as on the Stitch screens.
export function Wordmark({
  name = "Zain Wear",
  inverse = false,
  className,
}: {
  name?: string;
  /** White logo on dark imagery (same in both themes). */
  inverse?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "font-brand inline-block leading-none tracking-[0.05em] whitespace-nowrap uppercase",
        inverse ? "text-white" : "text-foreground",
        className,
      )}
    >
      {name}
    </span>
  );
}
