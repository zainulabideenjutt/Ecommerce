import { sliceProductCardSwatches } from "@/components/store/product-card-helpers";
import { t } from "@/i18n";
import type { StorefrontCardSwatch } from "@/shared/storefront";

/** Non-interactive colour indicators (cards remain a single clean link). */
export function ProductCardSwatches({ swatches }: { swatches: StorefrontCardSwatch[] }) {
  const { visible, moreCount } = sliceProductCardSwatches(swatches);

  if (visible.length <= 1) return null;

  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 lg:mt-2" data-testid="card-swatches">
      <span className="sr-only">
        {t("card.swatches", { colours: swatches.map((s) => s.label).join(", ") })}
      </span>
      {visible.map((swatch) => (
        <span
          key={swatch.label.trim().toLowerCase()}
          title={swatch.label}
          aria-hidden
          className="size-3.5 rounded-full bg-muted shadow-xs ring-1 ring-foreground/15 lg:size-4"
          style={swatch.colorHex ? { backgroundColor: swatch.colorHex } : undefined}
        />
      ))}
      {moreCount > 0 ? (
        <span aria-hidden className="ps-0.5 text-xs text-muted-foreground tabular-nums">
          {t("card.swatchesMore", { count: moreCount })}
        </span>
      ) : null}
    </div>
  );
}
