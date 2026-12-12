import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import type { ReviewPhoto } from "@/shared/reviews";

/** Review photo thumbnail; opens the full photo in a new tab. */
export function ReviewPhotoLink({ photo, name, className = "size-20" }: { photo: ReviewPhoto; name: string; className?: string }) {
  return (
    <a
      href={photo.full}
      target="_blank"
      rel="noopener"
      aria-label={t("reviews.photoOpen", { name })}
      className={cn("block w-fit shrink-0 overflow-hidden rounded-lg bg-surface-mid transition-opacity hover:opacity-90 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none", className)}
    >
      <img src={photo.thumb} alt={t("reviews.photoAlt", { name })} loading="lazy" decoding="async" className="size-full object-cover" />
    </a>
  );
}
