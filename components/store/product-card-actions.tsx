"use client";

import * as React from "react";
import Eye from "lucide-react/icons/eye";
import Heart from "lucide-react/icons/heart";
import { showToast } from "@/client/toast";
import { useStoreWishlist } from "@/components/store/wishlist-provider";
import { t } from "@/i18n/store";
import { cn } from "@/lib/utils";

const LazyProductQuickView = React.lazy(() =>
  import("@/components/store/product-quick-view").then((m) => ({ default: m.ProductQuickView })),
);

export interface ProductCardActionsProps {
  productId: number;
  productName: string;
  slug: string;
  defaultVariantId?: number | null;
}

export function ProductCardActions({
  productId,
  productName,
  slug,
  defaultVariantId = null,
}: ProductCardActionsProps) {
  const wishlist = useStoreWishlist();
  const [quickViewOpen, setQuickViewOpen] = React.useState(false);
  const [hasOpenedQuickView, setHasOpenedQuickView] = React.useState(false);

  const isWishlisted = wishlist.has(productId);

  const handleToggleWishlist = async () => {
    try {
      const res = await wishlist.toggle(productId, defaultVariantId);
      showToast.success(
        res.saved
          ? t("wishlist.savedToast", { name: productName })
          : t("wishlist.removedToast", { name: productName }),
      );
    } catch {
      showToast.error(t("wishlist.error"));
    }
  };

  const handleOpenQuickView = () => {
    setHasOpenedQuickView(true);
    setQuickViewOpen(true);
  };

  return (
    <>
      <div className="pointer-events-none absolute top-1 end-1 z-20 flex flex-col gap-0.5 lg:top-2 lg:end-2 lg:gap-1.5">
        {/* 44x44px touch target wrapper below lg around 36px visual circle */}
        <button
          type="button"
          onClick={handleToggleWishlist}
          aria-pressed={isWishlisted}
          aria-label={isWishlisted ? t("wishlist.remove") : t("wishlist.add")}
          title={isWishlisted ? t("wishlist.remove") : t("wishlist.add")}
          className="pointer-events-auto flex min-h-11 min-w-11 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:min-h-9 lg:min-w-9"
        >
          <span className="flex size-9 items-center justify-center rounded-full border border-border/50 bg-card/90 text-foreground shadow-sm backdrop-blur-md transition-all duration-150 hover:scale-105 hover:bg-card hover:text-brand hover:shadow-md lg:size-8">
            <Heart
              aria-hidden
              className={cn("size-4 transition-colors", isWishlisted && "fill-current text-sale")}
            />
          </span>
        </button>

        <button
          type="button"
          onClick={handleOpenQuickView}
          aria-label={t("quickView.triggerAria", { name: productName })}
          title={t("quickView.triggerLabel")}
          className={cn(
            "pointer-events-auto flex min-h-11 min-w-11 items-center justify-center rounded-full transition-opacity duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:min-h-9 lg:min-w-9",
            "pointer-fine:opacity-0 group-hover/card:opacity-100 focus-visible:opacity-100",
          )}
        >
          <span className="flex size-9 items-center justify-center rounded-full border border-border/50 bg-card/90 text-foreground shadow-sm backdrop-blur-md transition-all duration-150 hover:scale-105 hover:bg-card hover:text-brand hover:shadow-md lg:size-8">
            <Eye aria-hidden className="size-4" />
          </span>
        </button>
      </div>

      {hasOpenedQuickView ? (
        <React.Suspense fallback={null}>
          <LazyProductQuickView
            slug={slug}
            open={quickViewOpen}
            onOpenChange={setQuickViewOpen}
          />
        </React.Suspense>
      ) : null}
    </>
  );
}
