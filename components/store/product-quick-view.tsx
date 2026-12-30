"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import ArrowRight from "lucide-react/icons/arrow-right";
import ChevronLeft from "lucide-react/icons/chevron-left";
import ChevronRight from "lucide-react/icons/chevron-right";
import Heart from "lucide-react/icons/heart";
import Minus from "lucide-react/icons/minus";
import Package from "lucide-react/icons/package";
import Plus from "lucide-react/icons/plus";
import ShieldCheck from "lucide-react/icons/shield-check";
import ShoppingBag from "lucide-react/icons/shopping-bag";
import { QueryClientContext, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { trackWhatsAppContact } from "@/client/analytics";
import { openCartDrawer } from "@/client/cart-drawer";
import { addCartItem, getCartItemQuantity } from "@/client/cart-store";
import { getQueryClient } from "@/client/query-client";
import { useWishlist } from "@/client/wishlist-store";
import { useStoreWhatsApp } from "@/components/store/whatsapp-context";
import { WhatsAppIcon } from "@/components/store/whatsapp-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { SizeGuideSheet } from "@/components/store/catalog/size-guide-sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { t } from "@/i18n";
import { useCloseOnBack } from "@/client/use-close-on-back";
import { cn } from "@/lib/utils";
import { formatPKR } from "@/shared/money";
import type { StorefrontProductDetail } from "@/shared/storefront";
import { buildWhatsAppChatUrl, formatWhatsAppProductMessage } from "@/shared/whatsapp";
import {
  findVariantForSelection,
  isOptionInStock,
  optionsMapFromVariant,
  pickInitialVariant,
} from "./catalog/variant-utils";

export interface ProductQuickViewProps {
  slug: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialColorLabel?: string | null;
}

async function fetchProductQuickView(slug: string, signal?: AbortSignal): Promise<StorefrontProductDetail> {
  const res = await fetch(`/api/products/${encodeURIComponent(slug)}`, { signal });
  if (!res.ok) {
    throw new Error(`Failed to fetch quick view for ${slug}`);
  }
  return (await res.json()) as StorefrontProductDetail;
}

function QuickViewSkeleton() {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2">
      <Skeleton className="aspect-square w-full rounded-none" />
      <div className="flex min-w-0 flex-col gap-5 bg-surface-lowest p-5 sm:p-8 sm:pb-0">
        <Skeleton className="h-3.5 w-24" />
        <Skeleton className="h-7 w-4/5" />
        <Skeleton className="h-3 w-28" />
        <Skeleton className="h-8 w-40" />
        <div className="flex gap-2 pt-2">
          <Skeleton className="size-8 rounded-full" />
          <Skeleton className="size-8 rounded-full" />
          <Skeleton className="size-8 rounded-full" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-10 w-12" />
          <Skeleton className="h-10 w-12" />
          <Skeleton className="h-10 w-12" />
          <Skeleton className="h-10 w-12" />
        </div>
        <div className="mt-auto flex gap-2 pt-4">
          <Skeleton className="h-11 w-28" />
          <Skeleton className="h-11 flex-1" />
          <Skeleton className="size-11" />
        </div>
      </div>
    </div>
  );
}

export function ProductQuickView({
  slug,
  open,
  onOpenChange,
  initialColorLabel = null,
}: ProductQuickViewProps) {
  const router = useRouter();
  const contextClient = React.useContext(QueryClientContext);
  const queryClient = React.useMemo(() => contextClient ?? getQueryClient(), [contextClient]);
  const wishlist = useWishlist();
  const waCtx = useStoreWhatsApp();
  useCloseOnBack(open, () => onOpenChange(false));

  const productQuery = useQuery<StorefrontProductDetail>(
    {
      queryKey: ["storefront", "quick-view", slug],
      enabled: open && Boolean(slug),
      queryFn: ({ signal }) => fetchProductQuickView(slug, signal),
      staleTime: 30_000,
    },
    queryClient,
  );

  const product = productQuery.data ?? null;

  const [photoIndex, setPhotoIndex] = React.useState(0);
  const [selectedOptions, setSelectedOptions] = React.useState<Record<number, number>>({});
  const [selectedVariantId, setSelectedVariantId] = React.useState<number | null>(null);
  const [quantity, setQuantity] = React.useState(1);

  React.useEffect(() => {
    if (!open || !product) return;
    const init = pickInitialVariant(product.variants, initialColorLabel);
    setSelectedOptions(optionsMapFromVariant(init));
    setSelectedVariantId(init?.id ?? null);
    setQuantity(init && init.stock > 0 ? 1 : product.inStock ? 1 : 0);
    setPhotoIndex(0);
  }, [open, product, initialColorLabel]);

  const selectedVariant = React.useMemo(() => {
    if (!product) return null;
    if (selectedVariantId === null) return pickInitialVariant(product.variants, initialColorLabel);
    return product.variants.find((v) => v.id === selectedVariantId) ?? null;
  }, [product, selectedVariantId, initialColorLabel]);

  const images = product?.images ?? [];
  const safePhotoIndex = images.length > 0 ? photoIndex % images.length : 0;
  const activeImage = images[safePhotoIndex] ?? null;

  const effectivePrice = selectedVariant ? selectedVariant.effectivePrice : (product?.effectivePrice ?? 0);
  const listPrice = selectedVariant ? selectedVariant.listPrice : (product?.listPrice ?? 0);
  const onSale = selectedVariant ? selectedVariant.onSale : (product?.onSale ?? false);
  const discountPercent = selectedVariant ? selectedVariant.discountPercent : (product?.discountPercent ?? 0);
  const availableStock = selectedVariant ? selectedVariant.stock : (product?.totalStock ?? 0);
  const outOfStock = availableStock <= 0;
  const clampedQty = outOfStock ? 0 : Math.min(Math.max(quantity, 1), availableStock);
  const isWishlisted = product ? wishlist.has(product.id) : false;

  const handleSelectOption = (attributeId: number, valueId: number) => {
    if (!product) return;
    const candidate = { ...selectedOptions, [attributeId]: valueId };
    const matched = findVariantForSelection(product.variants, candidate, attributeId, valueId);
    if (matched) {
      setSelectedVariantId(matched.id);
      setSelectedOptions(optionsMapFromVariant(matched));
      setQuantity((prev) =>
        matched.stock <= 0 ? 0 : Math.min(Math.max(prev, 1), matched.stock),
      );
    } else {
      setSelectedOptions(candidate);
    }
  };

  const handleAddToBag = () => {
    if (!product || outOfStock || !selectedVariant) return;
    const existingQty = getCartItemQuantity(selectedVariant.id);
    if (existingQty >= availableStock) {
      toast.warning(t("cart.toast.maxInBag", { count: availableStock }));
      return;
    }
    const result = addCartItem(selectedVariant.id, clampedQty, availableStock, {
      id: product.id,
      name: product.name,
      price: selectedVariant.effectivePrice,
      category: product.category.name,
      variant: selectedVariant.options.map((o) => o.value).join(" / ") || undefined,
    });
    if (result.addedQuantity === 0) {
      toast.warning(t("cart.toast.maxInBag", { count: availableStock }));
      return;
    }
    onOpenChange(false);
    openCartDrawer({ highlightVariantId: selectedVariant.id });
    if (result.capped) {
      toast.warning(t("product.qty.maxReached", { count: availableStock }));
    }
  };

  const handleBuyNow = () => {
    if (!product || outOfStock || !selectedVariant) return;
    addCartItem(selectedVariant.id, clampedQty, availableStock, {
      id: product.id,
      name: product.name,
      price: selectedVariant.effectivePrice,
      category: product.category.name,
      variant: selectedVariant.options.map((o) => o.value).join(" / ") || undefined,
    });
    onOpenChange(false);
    router.push("/checkout");
  };

  const productUrl =
    product && typeof window !== "undefined"
      ? `${window.location.origin}/${product.category.slug}/${product.slug}`
      : product
        ? `/${product.category.slug}/${product.slug}`
        : "";

  const whatsappChatHref =
    product && waCtx.whatsappUrl
      ? buildWhatsAppChatUrl(
          waCtx.whatsappUrl,
          formatWhatsAppProductMessage(waCtx.productMessage, {
            name: product.name,
            qty: clampedQty || 1,
            price: formatPKR(effectivePrice),
            url: productUrl,
          }),
        )
      : null;

  const handleWhatsAppOrder = () => {
    if (!product) return;
    trackWhatsAppContact({
      source: "quick_view",
      item: {
        id: product.id,
        name: product.name,
        price: effectivePrice,
        quantity: clampedQty || 1,
        category: product.category.name,
        variant: selectedVariant?.options.map((o) => o.value).join(" / ") || undefined,
      },
    });
  };

  const handleToggleWishlist = async () => {
    if (!product) return;
    try {
      const res = await wishlist.toggle(product.id, selectedVariant?.id ?? null);
      toast.success(
        res.saved
          ? t("wishlist.savedToast", { name: product.name })
          : t("wishlist.removedToast", { name: product.name }),
      );
    } catch {
      toast.error(t("wishlist.error"));
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] gap-0 overflow-y-auto rounded-2xl p-0 sm:max-w-4xl [&>[data-slot=dialog-close]]:top-4 [&>[data-slot=dialog-close]]:right-4 [&>[data-slot=dialog-close]]:z-10 [&>[data-slot=dialog-close]]:size-11 [&>[data-slot=dialog-close]]:rounded-full [&>[data-slot=dialog-close]]:bg-surface lg:[&>[data-slot=dialog-close]]:size-9">
        {/* Until the product loads the title is hidden; then the visible product heading is the title. */}
        {product ? null : <DialogTitle className="sr-only">{t("quickView.title")}</DialogTitle>}
        <DialogDescription className="sr-only">
          {t("quickView.description")}
        </DialogDescription>

        {productQuery.isLoading ? (
          <div aria-busy="true" aria-label={t("quickView.loading")}>
            <QuickViewSkeleton />
          </div>
        ) : productQuery.isError || !product ? (
          <div className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
            <p className="text-sm text-muted-foreground">{t("quickView.error")}</p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button type="button" variant="outline" onClick={() => void productQuery.refetch()}>
                {t("quickView.retry")}
              </Button>
              <Button asChild variant="ghost" onClick={() => onOpenChange(false)}>
                <Link href={`/search?q=${encodeURIComponent(slug)}`}>
                  {t("quickView.viewFullDetails")}
                </Link>
              </Button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2">
            {/* Left 1:1 photo carousel */}
            <div className="flex items-center bg-surface-mid">
              <div className="relative aspect-square w-full overflow-hidden bg-surface-mid">
                {activeImage ? (
                  <img
                    src={activeImage.src}
                    srcSet={activeImage.srcSet}
                    sizes="(min-width: 768px) 448px, 100vw"
                    alt={activeImage.alt || product.name}
                    width={activeImage.width ?? 640}
                    height={activeImage.height ?? 640}
                    className="size-full object-cover"
                  />
                ) : (
                  <div className="flex size-full items-center justify-center text-muted-foreground/60">
                    <Package aria-hidden className="size-12 stroke-[1.5]" />
                  </div>
                )}

                {images.length > 1 ? (
                  <>
                    <Button
                      type="button"
                      variant="secondary"
                      size="icon"
                      aria-label={t("quickView.prevPhoto")}
                      onClick={() =>
                        setPhotoIndex((prev) => (prev - 1 + images.length) % images.length)
                      }
                      className="absolute top-1/2 start-2.5 size-11 -translate-y-1/2 rounded-full bg-background/85 shadow-sm backdrop-blur-xs hover:bg-background lg:size-9"
                    >
                      <ChevronLeft aria-hidden className="size-4" />
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="icon"
                      aria-label={t("quickView.nextPhoto")}
                      onClick={() => setPhotoIndex((prev) => (prev + 1) % images.length)}
                      className="absolute top-1/2 end-2.5 size-11 -translate-y-1/2 rounded-full bg-background/85 shadow-sm backdrop-blur-xs hover:bg-background lg:size-9"
                    >
                      <ChevronRight aria-hidden className="size-4" />
                    </Button>

                    <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center px-3">
                      <div className="pointer-events-auto inline-flex max-w-full items-center overflow-x-auto rounded-full bg-background/85 px-1.5 shadow-xs backdrop-blur-xs">
                        {images.map((img, i) => {
                          const isActive = i === safePhotoIndex;
                          return (
                            <button
                              key={img.id}
                              type="button"
                              onClick={() => setPhotoIndex(i)}
                              aria-label={t("product.gallery.thumbnail", { index: i + 1 })}
                              aria-current={isActive ? "true" : undefined}
                              className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:min-h-7 lg:min-w-5"
                            >
                              <span
                                aria-hidden
                                className={cn(
                                  "size-2 rounded-full transition-colors",
                                  isActive ? "bg-primary" : "bg-foreground/30",
                                )}
                              />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </>
                ) : null}
              </div>
            </div>

            {/* Right buy box */}
            <div className="flex flex-col gap-4 p-5 sm:p-6">
              <div className="flex flex-col gap-1 pe-8">
                {product.brand ? (
                  <p className="text-xs font-semibold tracking-[0.2em] text-brand uppercase">
                    {product.brand.name}
                  </p>
                ) : null}
                <DialogTitle className="font-heading text-xl leading-snug font-semibold tracking-tight text-foreground md:text-2xl">
                  {product.name}
                </DialogTitle>
                {selectedVariant ? (
                  <p className="font-mono text-xs text-muted-foreground">
                    {t("product.sku", { sku: selectedVariant.sku })}
                  </p>
                ) : null}
              </div>

              {/* Price + Compare at + Save % */}
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 tabular-nums">
                <span className="text-2xl font-bold tracking-tight text-foreground">
                  {formatPKR(effectivePrice)}
                </span>
                {onSale ? (
                  <>
                    <s className="text-sm text-muted-foreground">{formatPKR(listPrice)}</s>
                    {discountPercent > 0 ? (
                      <span className="rounded-full bg-destructive-soft px-2.5 py-0.5 text-xs font-semibold text-destructive-soft-foreground">
                        {t("product.savePercent", { percent: discountPercent })}
                      </span>
                    ) : null}
                  </>
                ) : null}
              </div>

              {/* Variant Selectors */}
              {product.attributes.length > 0 ? (
                <div className="flex flex-col gap-3.5">
                  {[...product.attributes].sort((a, b) => Number(b.kind === "color") - Number(a.kind === "color")).map((group) => {
                    const selectedValId = selectedOptions[group.id];
                    const selectedVal = group.values.find((v) => v.id === selectedValId);
                    return (
                      <div key={group.id} className="flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                            {group.name}
                          </span>
                          {group.kind === "size" && product.sizeGuide ? (
                            <SizeGuideSheet
                              guide={product.sizeGuide}
                              selectedSize={selectedVal?.value ?? null}
                              className="text-xs lg:min-h-6 [&_svg]:size-3.5"
                            />
                          ) : null}
                          {group.kind === "size" && product.sizeGuide ? null : selectedVal ? (
                            <span className="text-xs font-medium text-foreground">{selectedVal.value}</span>
                          ) : null}
                        </div>

                        <div role="radiogroup" aria-label={group.name} className={group.kind === "color" ? "flex flex-wrap gap-2" : "grid grid-cols-4 gap-2 sm:grid-cols-5"}>
                          {group.values.map((val) => {
                            const isSelected = selectedValId === val.id;
                            const inStock = isOptionInStock(
                              product.variants,
                              selectedOptions,
                              group.id,
                              val.id,
                            );

                            if (group.kind === "color") {
                              return (
                                <button
                                  key={val.id}
                                  type="button"
                                  role="radio"
                                  aria-checked={isSelected}
                                  aria-label={
                                    inStock
                                      ? val.value
                                      : t("product.stock.soldOutOption", { value: val.value })
                                  }
                                  title={val.value}
                                  onClick={() => handleSelectOption(group.id, val.id)}
                                  className="flex min-h-11 min-w-11 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:min-h-9 lg:min-w-9"
                                >
                                  <span
                                    aria-hidden
                                    className={cn(
                                      "size-7 rounded-full border border-foreground/20 transition-transform",
                                      !val.colorHex && "bg-muted",
                                      isSelected &&
                                        "ring-2 ring-foreground ring-offset-2 ring-offset-popover",
                                      !inStock && "opacity-45",
                                    )}
                                    style={
                                      val.colorHex ? { backgroundColor: val.colorHex } : undefined
                                    }
                                  />
                                </button>
                              );
                            }

                            return (
                              <button
                                key={val.id}
                                type="button"
                                role="radio"
                                aria-checked={isSelected}
                                aria-label={
                                  inStock
                                    ? val.value
                                    : t("product.stock.soldOutOption", { value: val.value })
                                }
                                onClick={() => handleSelectOption(group.id, val.id)}
                                className={cn(
                                  "inline-flex min-h-11 items-center justify-center rounded-lg px-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:min-h-10",
                                  isSelected ? "bg-inverse text-inverse-foreground" : "bg-surface text-foreground hover:bg-surface-high",
                                  !inStock && "text-muted-foreground line-through opacity-60",
                                )}
                              >
                                {val.value}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : null}

              {/* Stock status */}
              <p role="status" aria-live="polite" className="flex items-center gap-2 text-xs">
                {outOfStock ? (
                  <Badge variant="destructive">{t("product.stock.outOfStock")}</Badge>
                ) : availableStock <= 5 ? (
                  <span className="inline-flex items-center gap-1.5 font-medium text-warning">
                    <span aria-hidden className="size-2 rounded-full bg-warning" />
                    {t("product.stock.onlyLeft", { count: availableStock })}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 font-medium text-success">
                    <span aria-hidden className="size-2 rounded-full bg-success" />
                    {t("product.stock.inStock")}
                  </span>
                )}
              </p>

              {/* Stepper + Add to bag + Wishlist Heart, then Buy now + WhatsApp Order */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <div className="inline-flex items-center rounded-lg bg-surface">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t("product.qty.decrease")}
                      disabled={outOfStock || clampedQty <= 1}
                      onClick={() => setQuantity((prev) => Math.max(1, prev - 1))}
                      className="lg:size-11"
                    >
                      <Minus aria-hidden className="size-4" />
                    </Button>
                    <span className="min-w-8 text-center text-sm font-medium tabular-nums">
                      {clampedQty}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t("product.qty.increase")}
                      disabled={outOfStock || clampedQty >= availableStock}
                      onClick={() =>
                        setQuantity((prev) => Math.min(availableStock, Math.max(1, prev) + 1))
                      }
                      className="lg:size-11"
                    >
                      <Plus aria-hidden className="size-4" />
                    </Button>
                  </div>

                  <Button
                    type="button"
                    disabled={outOfStock || !selectedVariant}
                    onClick={handleAddToBag}
                    className="h-11 min-w-0 flex-1 bg-inverse text-inverse-foreground hover:bg-inverse/90 lg:h-11"
                  >
                    <ShoppingBag aria-hidden className="size-4" />
                    {t("product.addToCart")}
                  </Button>

                  <Button
                    type="button"
                    variant="secondary"
                    size="icon"
                    aria-pressed={isWishlisted}
                    aria-label={isWishlisted ? t("wishlist.remove") : t("wishlist.add")}
                    onClick={handleToggleWishlist}
                    className="size-11 shrink-0 rounded-lg bg-surface hover:bg-surface-high lg:size-11"
                  >
                    <Heart
                      aria-hidden
                      className={cn("size-4", isWishlisted && "fill-current text-sale")}
                    />
                  </Button>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={outOfStock || !selectedVariant}
                    onClick={handleBuyNow}
                    data-testid="quick-view-buy-now"
                    className="h-11 min-w-0 flex-1 rounded-lg bg-surface-mid hover:bg-surface-high lg:h-11"
                  >
                    {t("product.buyNow")}
                  </Button>
                  {whatsappChatHref ? (
                    <Button
                      asChild
                      className="h-11 shrink-0 rounded-lg bg-whatsapp px-4 text-whatsapp-foreground hover:bg-whatsapp-hover lg:h-11"
                    >
                      <a
                        href={whatsappChatHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={t("whatsappFab.label")}
                        data-testid="quick-view-whatsapp-btn"
                        onClick={handleWhatsAppOrder}
                      >
                        <WhatsAppIcon className="size-4.5 shrink-0" />
                        <span>{t("product.whatsappOrder")}</span>
                      </a>
                    </Button>
                  ) : null}
                </div>
              </div>

              {/* Footer: COD/open-parcel note + full PDP link */}
              <div className="mt-auto flex flex-col gap-1 bg-surface px-5 py-4 max-sm:-mx-5 max-sm:-mb-5 sm:-mx-6 sm:-mb-6 sm:px-6">
                <p className="flex items-center gap-2 text-xs text-muted-foreground">
                  <ShieldCheck aria-hidden className="size-4 shrink-0 text-brand" />
                  <span>{t("quickView.codNote")}</span>
                </p>
                <Link
                  href={`/${product.category.slug}/${product.slug}`}
                  onClick={() => onOpenChange(false)}
                  className="inline-flex min-h-11 w-fit items-center gap-1.5 text-sm font-medium text-brand underline-offset-4 hover:underline lg:min-h-8"
                >
                  <span>{t("quickView.viewFullDetails")}</span>
                  <ArrowRight aria-hidden className="size-4" />
                </Link>
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
