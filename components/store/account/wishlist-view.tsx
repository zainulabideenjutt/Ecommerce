"use client";

import * as React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import ArrowRight from "lucide-react/icons/arrow-right";
import Heart from "lucide-react/icons/heart";
import Package from "lucide-react/icons/package";
import RefreshCw from "lucide-react/icons/refresh-cw";
import { toast } from "sonner";
import { openCartDrawer } from "@/client/cart-drawer";
import { addCartItem } from "@/client/cart-store";
import { useWishlist } from "@/client/wishlist-store";
import { StorePageShell } from "@/components/store/orders/order-parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { formatPKR } from "@/shared/money";
import type { WishlistItemDTO } from "@/shared/wishlist";
import { accountApi, accountKeys } from "./account-api";
import {
  collectMovableItems,
  getDefaultWishlistVariantId,
  resolveWishlistSelection,
} from "./account-helpers";

const IMAGE_SIZES = "(min-width: 1024px) 24vw, (min-width: 640px) 31vw, 47vw";

export interface WishlistCardViewProps {
  item: WishlistItemDTO;
  selectedVariantId: number | null;
  onSelectVariant: (variantId: number) => void;
  onRemove: () => void;
  onMoveToBag: (variantId: number, stock: number, productId: number) => void;
}

export function WishlistCardView({
  item,
  selectedVariantId,
  onSelectVariant,
  onRemove,
  onMoveToBag,
}: WishlistCardViewProps) {
  const product = item.product;
  if (!product) return null;

  const href = `/${product.category.slug}/${product.slug}`;
  const alt = product.image?.alt?.trim() || product.name;
  const selection = resolveWishlistSelection(item, selectedVariantId);
  const activeVariantId =
    selectedVariantId ?? getDefaultWishlistVariantId(item);

  return (
    <article className="group/card relative flex h-full flex-col">
      <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-surface-mid">
        <Link
          href={href}
          className="block size-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          {product.image ? (
            <img
              src={product.image.src}
              srcSet={product.image.srcSet}
              sizes={IMAGE_SIZES}
              alt={alt}
              width={640}
              height={640}
              loading="lazy"
              decoding="async"
              className={cn("h-full w-full object-cover", !product.inStock && "opacity-75")}
            />
          ) : (
            <span className="flex size-full items-center justify-center text-muted-foreground/60">
              <Package aria-hidden className="size-10 stroke-[1.5]" />
            </span>
          )}
        </Link>

        {/* Top-left badge (max 1: Out of stock > Sale %) */}
        {!product.inStock ? (
          <div className="pointer-events-none absolute top-2.5 left-2.5">
            <Badge variant="secondary">{t("catalog.badge.outOfStock")}</Badge>
          </div>
        ) : product.onSale && product.discountPercent > 0 ? (
          <div className="pointer-events-none absolute top-2.5 left-2.5">
            <Badge variant="sale">{t("card.badge.sale", { percent: product.discountPercent })}</Badge>
          </div>
        ) : null}

        {/* Top-right 44x44px hit-area heart remove button */}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t("wishlist.remove")}
          onClick={onRemove}
          className="absolute top-1.5 right-1.5 size-11 rounded-full bg-transparent p-0 hover:bg-transparent"
        >
          <span className="flex size-9 items-center justify-center rounded-full bg-card/90 text-destructive shadow-sm backdrop-blur-sm">
            <Heart aria-hidden className="size-4 fill-current" />
          </span>
        </Button>
      </div>

      <div className="flex flex-1 flex-col pt-3">
        {product.brand ? (
          <p className="truncate text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            {product.brand.name}
          </p>
        ) : null}

        <Link
          href={href}
          className="mt-0.5 line-clamp-1 text-sm font-semibold text-foreground underline-offset-4 hover:underline"
        >
          {product.name}
        </Link>

        <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 tabular-nums">
          {product.onSale ? (
            <>
              <span className="text-sm font-semibold text-sale">
                {formatPKR(product.effectivePrice)}
              </span>
              <s className="text-xs text-muted-foreground">{formatPKR(product.listPrice)}</s>
            </>
          ) : (
            <span className="text-sm font-semibold text-foreground">
              {formatPKR(product.effectivePrice)}
            </span>
          )}
        </div>

        {product.quickAdd.kind === "options" ? (
          <div
            role="group"
            aria-label={t("wishlist.selectSize")}
            className="mt-3 flex flex-wrap gap-1.5"
          >
            {product.quickAdd.options.slice(0, 8).map((opt) => {
              const soldOut = !product.inStock || opt.stock <= 0;
              const isSelected = activeVariantId === opt.variantId && !soldOut;
              return (
                <Button
                  key={opt.variantId}
                  type="button"
                  size="sm"
                  variant={isSelected ? "default" : "outline"}
                  disabled={soldOut}
                  aria-pressed={isSelected}
                  onClick={() => onSelectVariant(opt.variantId)}
                  className={cn(
                    "min-h-11 min-w-11 flex-1 px-2 text-xs lg:h-9 lg:min-h-0 lg:min-w-9",
                    soldOut && "line-through opacity-50",
                  )}
                >
                  {opt.label}
                </Button>
              );
            })}
          </div>
        ) : null}

        <div className="mt-auto pt-3">
          {selection.kind === "outOfStock" ? (
            <Button type="button" disabled className="h-11 w-full lg:h-11">
              {t("wishlist.outOfStock")}
            </Button>
          ) : selection.kind === "choose" ? (
            <Button asChild variant="outline" className="h-11 w-full lg:h-11">
              <Link href={selection.href}>{t("card.quickAdd.chooseOptions")}</Link>
            </Button>
          ) : (
            <Button
              type="button"
              className="h-11 w-full lg:h-11"
              onClick={() => onMoveToBag(selection.variantId, selection.stock, product.id)}
            >
              {t("wishlist.moveToBag")}
            </Button>
          )}
        </div>
      </div>
    </article>
  );
}

export function WishlistView({ signedIn = false }: { signedIn?: boolean }) {
  const { items, toggle, count, isReady, isAuthenticated: clientAuthenticated } = useWishlist();
  // The server knows the session on first paint; the client store catches up after hydration.
  const isAuthenticated = clientAuthenticated || (signedIn && !isReady);
  const [selectedByProduct, setSelectedByProduct] = React.useState<Record<number, number | null>>({});

  const missingProductIds = React.useMemo(
    () => items.filter((item) => !item.product).map((item) => item.productId),
    [items],
  );

  const guestHydrationQuery = useQuery({
    queryKey: accountKeys.guestWishlistProducts(missingProductIds),
    enabled: isReady && missingProductIds.length > 0,
    queryFn: ({ signal }) => accountApi.fetchProductsByIds(missingProductIds, signal),
  });

  const hydratedItems = React.useMemo<WishlistItemDTO[]>(() => {
    const productMap = guestHydrationQuery.data;
    return items
      .map((item) => ({
        ...item,
        product: item.product ?? productMap?.get(item.productId),
      }))
      .filter((item) => Boolean(item.product));
  }, [items, guestHydrationQuery.data]);

  const movableItems = React.useMemo(
    () => collectMovableItems(hydratedItems, selectedByProduct),
    [hydratedItems, selectedByProduct],
  );

  const handleRemove = async (item: WishlistItemDTO) => {
    try {
      await toggle(item.productId, item.variantId);
      if (item.product) {
        toast.success(t("wishlist.removedToast", { name: item.product.name }));
      }
    } catch {
      toast.error(t("wishlist.error"));
    }
  };

  // NFR-11: add-to-cart event data, display only.
  const trackFor = (productId: number) => {
    const p = hydratedItems.find((i) => i.productId === productId)?.product;
    return p ? { id: p.id, name: p.name, price: p.effectivePrice, category: p.category.name } : undefined;
  };

  const handleMoveToBag = (variantId: number, stock: number, productId: number) => {
    const result = addCartItem(variantId, 1, stock, trackFor(productId));
    if (result.addedQuantity === 0) {
      toast.info(t("cart.toast.maxInBag", { count: stock }));
      return;
    }
    openCartDrawer({ highlightVariantId: variantId });
  };

  const handleMoveAllToBag = () => {
    if (movableItems.length === 0) return;
    let movedCount = 0;
    let lastVariantId: number | undefined;
    for (const entry of movableItems) {
      const res = addCartItem(entry.variantId, 1, entry.stock, trackFor(entry.productId));
      if (res.addedQuantity > 0) {
        movedCount += 1;
        lastVariantId = entry.variantId;
      }
    }
    if (movedCount > 0) {
      toast.success(t("wishlist.movedAllToast", { count: movedCount }));
      openCartDrawer(lastVariantId ? { highlightVariantId: lastVariantId } : {});
    } else {
      toast.info(t("cart.toast.maxInBag", { count: movableItems[0]?.stock ?? 1 }));
    }
  };

  const crumbs = [
    { label: t("account.crumb"), href: "/account" },
    { label: t("account.nav.wishlist") },
  ];

  const isLoadingProducts =
    !isReady || (missingProductIds.length > 0 && guestHydrationQuery.isLoading);

  const content = (
      <div className="flex flex-col gap-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-heading text-3xl font-semibold tracking-tight sm:text-4xl">
              {t("wishlist.heading")}
            </h1>
            {isReady ? (
              <Badge variant="secondary" className="tabular-nums">
                {count === 1
                  ? t("catalog.countOne")
                  : t("catalog.countMany", { count })}
              </Badge>
            ) : null}
          </div>

          <Link
            href="/shop"
            className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-brand hover:underline lg:min-h-0"
          >
            <span>{t("cart.summary.continueShopping")}</span>
            <ArrowRight aria-hidden className="size-4" />
          </Link>
        </header>

        {/* Sync & Bulk Action Bar */}
        {isReady && (!isAuthenticated || count > 0) ? (
          <div className="flex flex-col gap-3 rounded-xl bg-surface p-4 sm:flex-row sm:items-center sm:justify-between lg:px-6 lg:py-4">
            {!isAuthenticated ? (
              <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                <RefreshCw aria-hidden className="size-4 shrink-0 text-brand" />
                <span>{t("wishlist.syncBanner")}</span>
                <Link
                  href="/account/login?next=/account/wishlist"
                  className="inline-flex min-h-11 items-center font-medium text-brand underline-offset-4 hover:underline lg:min-h-0"
                >
                  {t("wishlist.syncSignIn")}
                </Link>
              </div>
            ) : (
              <span className="text-sm text-muted-foreground">
                {t("wishlist.headingCount", { count })}
              </span>
            )}

            {count > 0 ? (
              <Button
                type="button"
                variant="ghost"
                disabled={movableItems.length === 0}
                onClick={handleMoveAllToBag}
                className="w-full bg-surface-lowest shadow-card sm:w-auto"
              >
                {t("wishlist.moveAllToBag")}
              </Button>
            ) : null}
          </div>
        ) : null}

        {isLoadingProducts ? (
          <div
            aria-hidden
            className={cn("grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 sm:gap-x-6 lg:gap-y-10", signedIn ? "lg:grid-cols-3" : "lg:grid-cols-4")}
          >
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex flex-col gap-3">
                <Skeleton className="aspect-square w-full rounded-xl" />
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-4 w-4/5" />
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-11 w-full rounded-lg" />
              </div>
            ))}
          </div>
        ) : hydratedItems.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-xl bg-surface px-6 py-14 text-center">
            <span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <Heart aria-hidden className="size-6" />
            </span>
            <h2 className="font-heading text-lg font-semibold">{t("wishlist.empty.title")}</h2>
            <p className="max-w-md text-sm text-muted-foreground">{t("wishlist.empty.body")}</p>
            <Button asChild className="mt-1">
              <Link href="/shop">{t("wishlist.empty.cta")}</Link>
            </Button>
          </div>
        ) : (
          <div className={cn("grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 sm:gap-x-6 lg:gap-y-10", signedIn ? "lg:grid-cols-3" : "lg:grid-cols-4")}>
            {hydratedItems.map((item) => (
              <WishlistCardView
                key={item.productId}
                item={item}
                selectedVariantId={selectedByProduct[item.productId] ?? null}
                onSelectVariant={(variantId) =>
                  setSelectedByProduct((prev) => ({
                    ...prev,
                    [item.productId]: variantId,
                  }))
                }
                onRemove={() => void handleRemove(item)}
                onMoveToBag={handleMoveToBag}
              />
            ))}
          </div>
        )}
      </div>
  );

  // Signed in: the account layout already draws the sidebar around this page.
  if (signedIn) return content;
  return <StorePageShell crumbs={crumbs}>{content}</StorePageShell>;
}
