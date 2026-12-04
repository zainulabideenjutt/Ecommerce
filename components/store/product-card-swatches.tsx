"use client";

import * as React from "react";
import { sliceProductCardSwatches } from "@/components/store/product-card-helpers";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import type { StorefrontCardSwatch } from "@/shared/storefront";

export function ProductCardSwatches({ swatches }: { swatches: StorefrontCardSwatch[] }) {
  const { visible, moreCount } = sliceProductCardSwatches(swatches);
  const [selectedLabel, setSelectedLabel] = React.useState<string | null>(
    () => visible[0]?.label ?? null,
  );

  if (visible.length <= 1) return null;

  return (
    <div className="mt-1 flex flex-wrap items-center gap-0.5 lg:mt-2 lg:gap-1.5" data-testid="card-swatches">
      <span className="sr-only">
        {t("card.swatches", { colours: swatches.map((s) => s.label).join(", ") })}
      </span>
      {visible.map((swatch) => {
        const isSelected = selectedLabel === swatch.label;
        return (
          <button
            key={swatch.label.trim().toLowerCase()}
            type="button"
            aria-pressed={isSelected}
            aria-label={swatch.label}
            title={swatch.label}
            onClick={() => setSelectedLabel(swatch.label)}
            className="-mx-1 -my-2 flex min-h-11 min-w-11 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:m-0 lg:min-h-4 lg:min-w-4"
          >
            <span
              aria-hidden
              className={cn(
                "size-4 rounded-full bg-muted shadow-sm ring-1 ring-foreground/15 transition-transform",
                isSelected && "scale-110 ring-foreground/60",
              )}
              style={swatch.colorHex ? { backgroundColor: swatch.colorHex } : undefined}
            />
          </button>
        );
      })}
      {moreCount > 0 ? (
        <span aria-hidden className="ps-1 text-xs text-muted-foreground tabular-nums">
          {t("card.swatchesMore", { count: moreCount })}
        </span>
      ) : null}
    </div>
  );
}
