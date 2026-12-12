import Star from "lucide-react/icons/star";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";

const FIVE = [0, 1, 2, 3, 4];

/** Read-only stars, e.g. 4.6 fills four and a bit. Read out as "4.6 out of 5 stars". */
export function StarRating({ rating, className, starClassName = "size-4" }: { rating: number; className?: string; starClassName?: string }) {
  const row = (filled: boolean) => FIVE.map((i) => <Star key={i} aria-hidden className={cn("shrink-0", starClassName, filled && "fill-current")} />);
  return (
    <span role="img" aria-label={t("reviews.stars", { rating })} className={cn("relative inline-flex w-fit shrink-0", className)}>
      <span className="inline-flex gap-0.5 text-muted-foreground/40">{row(false)}</span>
      <span className="absolute inset-y-0 left-0 inline-flex gap-0.5 overflow-hidden text-highlight" style={{ width: `${Math.min(100, Math.max(0, rating * 20))}%` }}>
        {row(true)}
      </span>
    </span>
  );
}
