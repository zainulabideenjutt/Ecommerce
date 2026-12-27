"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Banknote from "lucide-react/icons/banknote";
import Check from "lucide-react/icons/check";
import Copy from "lucide-react/icons/copy";
import CreditCard from "lucide-react/icons/credit-card";
import Heart from "lucide-react/icons/heart";
import Minus from "lucide-react/icons/minus";
import PackageOpen from "lucide-react/icons/package-open";
import Plus from "lucide-react/icons/plus";
import RefreshCw from "lucide-react/icons/refresh-cw";
import ShoppingBag from "lucide-react/icons/shopping-bag";
import Star from "lucide-react/icons/star";
import Truck from "lucide-react/icons/truck";
import { toast } from "sonner";
import { trackViewItem, trackWhatsAppContact } from "@/client/analytics";
import { openCartDrawer } from "@/client/cart-drawer";
import { addCartItem, getCartItemQuantity } from "@/client/cart-store";
import { useWishlist } from "@/client/wishlist-store";
import { routes } from "@/components/store/links";
import { ProductCard } from "@/components/store/product-card";
import { useStoreWhatsApp } from "@/components/store/whatsapp-context";
import { WhatsAppIcon } from "@/components/store/whatsapp-icon";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { formatPKR } from "@/shared/money";
import type {
  StorefrontProductCard,
  StorefrontProductDetail,
  StorefrontProductVariant,
} from "@/shared/storefront";
import { buildWhatsAppChatUrl, formatWhatsAppProductMessage } from "@/shared/whatsapp";
import { ProductGallery } from "./product-gallery";
import { SizeGuideSheet } from "./size-guide-sheet";
import {
  findVariantForSelection,
  formatVariantLabel,
  isOptionInStock as checkOptionInStock,
  optionsMapFromVariant,
  pickInitialVariant,
} from "./variant-utils";

export interface ProductDetailProps {
  product: StorefrontProductDetail;
  related: StorefrontProductCard[];
  /** The customer reviews section, rendered by the page (FR-4.6). */
  reviews: React.ReactNode;
  /** Store WhatsApp chat URL when configured in Admin → Settings. */
  whatsappUrl?: string | null;
  /** Product order auto-draft template from Admin → Settings. */
  whatsappProductMessage?: string;
}

function FacebookIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} fill="currentColor">
      <path d="M13.5 21v-8.2h2.75l.41-3.2H13.5V7.56c0-.93.26-1.56 1.59-1.56h1.7V3.14A22.7 22.7 0 0 0 14.3 3c-2.46 0-4.14 1.5-4.14 4.26V9.6H7.4v3.2h2.76V21h3.34Z" />
    </svg>
  );
}

export function ProductDetail({
  product,
  related,
  reviews,
  whatsappUrl = null,
  whatsappProductMessage,
}: ProductDetailProps) {
  const router = useRouter();
  const wishlist = useWishlist();
  const waCtx = useStoreWhatsApp();
  const initialVariant = React.useMemo(
    () => pickInitialVariant(product.variants),
    [product.variants],
  );

  const [selectedOptions, setSelectedOptions] = React.useState<Record<number, number>>(() =>
    optionsMapFromVariant(initialVariant),
  );
  const [selectedVariantId, setSelectedVariantId] = React.useState<number | null>(
    () => initialVariant?.id ?? null,
  );
  const [quantity, setQuantity] = React.useState<number>(() =>
    initialVariant && initialVariant.stock > 0 ? 1 : product.inStock ? 1 : 0,
  );
  const [shareUrl, setShareUrl] = React.useState<string>(
    `/${product.category.slug}/${product.slug}`,
  );
  const [copied, setCopied] = React.useState(false);
  // Shown under the pickers when the sticky bar is used on a sold-out selection.
  const [optionHint, setOptionHint] = React.useState<string | null>(null);
  // The mobile sticky bar shows only while the main Add to bag button is out of view.
  const [mainCtaInView, setMainCtaInView] = React.useState(true);
  const mainCtaRef = React.useRef<HTMLDivElement>(null);
  const optionsRef = React.useRef<HTMLDivElement>(null);

  // Sync when navigating between products.
  React.useEffect(() => {
    const nextInit = pickInitialVariant(product.variants);
    setSelectedOptions(optionsMapFromVariant(nextInit));
    setSelectedVariantId(nextInit?.id ?? null);
    setQuantity(nextInit && nextInit.stock > 0 ? 1 : product.inStock ? 1 : 0);
    setOptionHint(null);
  }, [product.id, product.variants, product.inStock]);

  React.useEffect(() => {
    if (typeof window !== "undefined") {
      setShareUrl(window.location.href);
    }
  }, [product.slug]);

  // NFR-11: one view_item / ViewContent per product opened.
  React.useEffect(() => {
    trackViewItem({ id: product.id, name: product.name, price: product.effectivePrice, category: product.category.name });
  }, [product.id]); // eslint-disable-line react-hooks/exhaustive-deps

  React.useEffect(() => {
    const node = mainCtaRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry) setMainCtaInView(entry.isIntersecting);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const selectedVariant = React.useMemo(() => {
    if (selectedVariantId === null) return initialVariant;
    return product.variants.find((v) => v.id === selectedVariantId) ?? initialVariant;
  }, [product.variants, selectedVariantId, initialVariant]);

  const effectivePrice = selectedVariant ? selectedVariant.effectivePrice : product.effectivePrice;
  const trackItem = (v: StorefrontProductVariant) => ({
    id: product.id,
    name: product.name,
    price: v.effectivePrice,
    category: product.category.name,
    variant: v.options.map((o) => o.value).join(" / ") || undefined,
  });
  const listPrice = selectedVariant ? selectedVariant.listPrice : product.listPrice;
  const onSale = selectedVariant ? selectedVariant.onSale : product.onSale;
  // Display only: the "Save N%" pill next to the struck price.
  const savePercent = onSale && listPrice > 0 ? Math.round(((listPrice - effectivePrice) / listPrice) * 100) : 0;
  const availableStock = selectedVariant ? selectedVariant.stock : product.totalStock;
  const outOfStock = availableStock <= 0;

  // Keep quantity clamped to [1, availableStock] (or 0 when out of stock).
  const clampedQty = outOfStock ? 0 : Math.min(Math.max(quantity, 1), availableStock);

  const handleSelectOption = (attributeId: number, valueId: number) => {
    setOptionHint(null);
    const candidate = { ...selectedOptions, [attributeId]: valueId };
    const matched = findVariantForSelection(
      product.variants,
      candidate,
      attributeId,
      valueId,
    );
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

  const handleDecreaseQty = () => {
    if (outOfStock) return;
    setQuantity((prev) => Math.max(1, prev - 1));
  };

  const handleIncreaseQty = () => {
    if (outOfStock) return;
    setQuantity((prev) => Math.min(availableStock, Math.max(1, prev) + 1));
  };

  const handleQuantityInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (outOfStock) return;
    const raw = event.target.value.trim();
    if (raw === "") {
      setQuantity(1);
      return;
    }
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return;
    setQuantity(Math.min(availableStock, Math.max(1, parsed)));
  };

  const handleAddToCart = () => {
    if (outOfStock || !selectedVariant) return;
    const existingQty = getCartItemQuantity(selectedVariant.id);
    if (existingQty >= availableStock) {
      toast.warning(t("cart.toast.maxInBag", { count: availableStock }));
      return;
    }
    const result = addCartItem(selectedVariant.id, clampedQty, availableStock, trackItem(selectedVariant));
    if (result.addedQuantity === 0) {
      toast.warning(t("cart.toast.maxInBag", { count: availableStock }));
      return;
    }
    // Spec v2: the bag drawer replaces the "added" toast; keep a toast only when stock capped the add.
    openCartDrawer({ highlightVariantId: selectedVariant.id });
    if (result.capped) {
      toast.warning(t("product.qty.maxReached", { count: availableStock }));
    }
  };

  // Sticky bar: a sold-out selection sends the shopper back to the pickers instead of failing silently.
  const handleStickyBuyNow = () => {
    if (outOfStock || !selectedVariant) {
      const group = product.attributes.find((g) => g.kind === "size") ?? product.attributes[0];
      setOptionHint(
        group ? t("product.option.chooseAnother", { name: group.name.toLowerCase() }) : null,
      );
      optionsRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      optionsRef.current?.querySelector<HTMLElement>('[role="radio"]')?.focus({ preventScroll: true });
      return;
    }
    handleBuyNow();
  };

  const handleBuyNow = () => {
    if (outOfStock || !selectedVariant) return;
    addCartItem(selectedVariant.id, clampedQty, availableStock, trackItem(selectedVariant));
    router.push("/checkout"); // FR-4.4: Buy now skips the bag
  };

  const isWishlisted = wishlist.has(product.id);
  const selectedVariantLabel = formatVariantLabel(selectedVariant);

  const handleWishlist = async () => {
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

  const handleCopyLink = async () => {
    const url = typeof window !== "undefined" ? window.location.href : shareUrl;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast.success(t("product.share.copied"));
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.info(url);
    }
  };

  const effectiveWhatsappUrl = whatsappUrl ?? waCtx.whatsappUrl;
  const effectiveWhatsappTemplate = whatsappProductMessage ?? waCtx.productMessage;
  const whatsappChatHref = effectiveWhatsappUrl
    ? buildWhatsAppChatUrl(
        effectiveWhatsappUrl,
        formatWhatsAppProductMessage(effectiveWhatsappTemplate, {
          name: product.name,
          qty: clampedQty || 1,
          price: formatPKR(effectivePrice),
          url: shareUrl,
        }),
      )
    : null;
  const handleWhatsAppOrder = (source: "product_page" | "sticky_bar") => {
    const item = selectedVariant
      ? { ...trackItem(selectedVariant), quantity: clampedQty || 1 }
      : { id: product.id, name: product.name, price: effectivePrice, quantity: clampedQty || 1, category: product.category.name };
    trackWhatsAppContact({ source, item });
  };

  const whatsappShareHref = `https://wa.me/?text=${encodeURIComponent(`${product.name} — ${shareUrl}`)}`;
  const facebookShareHref = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`;
  const hasSizeGroup = product.attributes.some((g) => g.kind === "size");
  const hasDescription = product.descriptionHtml.trim().length > 0;
  const hasSpecs = product.specifications.length > 0;
  const exchangePolicyHref = routes.page("return-exchange-policy");

  const isOptionInStock = (attributeId: number, valueId: number): boolean =>
    checkOptionInStock(product.variants, selectedOptions, attributeId, valueId);

  // FR-4.3: the guide opens in a panel on this page, with the picked size highlighted.
  const sizeGroup = product.attributes.find((g) => g.kind === "size");
  const pickedSize = sizeGroup ? (sizeGroup.values.find((v) => v.id === selectedOptions[sizeGroup.id])?.value ?? null) : null;
  const sizeGuideLink = product.sizeGuide ? <SizeGuideSheet guide={product.sizeGuide} selectedSize={pickedSize} /> : null;

  // Colour first, then the other pickers, as on the product screen.
  const optionGroups = [...product.attributes].sort((a, b) => Number(b.kind === "color") - Number(a.kind === "color"));
  const pillButtonClass =
    "relative inline-flex min-h-11 items-center justify-center gap-1.5 overflow-hidden rounded-lg px-2 text-sm font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

  return (
    <div className="flex flex-col gap-8 pb-6 lg:gap-16 lg:pb-12">
      {/* Top section: gallery 7 / info 5 on desktop */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start lg:gap-8">
        {/* Left: Photo gallery with hover zoom + pinch-zoom lightbox */}
        <div className="-mx-4 min-w-0 sm:mx-0 lg:col-span-7">
          <ProductGallery
            images={product.images}
            productName={product.name}
            topRightOverlay={
              <Button
                type="button"
                variant="secondary"
                size="icon"
                onClick={handleWishlist}
                aria-pressed={isWishlisted}
                aria-label={isWishlisted ? t("wishlist.remove") : t("wishlist.add")}
                title={isWishlisted ? t("wishlist.remove") : t("wishlist.add")}
                className="size-11 rounded-full bg-background/85 shadow-sm backdrop-blur-xs hover:bg-background lg:hidden"
              >
                <Heart aria-hidden className={cn("size-5 transition-colors", isWishlisted && "fill-current text-sale")} />
              </Button>
            }
          />
        </div>

        {/* Right: info column, sticky on desktop */}
        <div className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-40 lg:col-span-5">
          {/* Brand + title + rating (only if ratingCount > 0) + SKU */}
          <div className="flex flex-col gap-1.5">
            {product.brand ? (
              <p className="text-xs font-semibold tracking-widest text-brand uppercase">{product.brand.name}</p>
            ) : null}
            <h1 className="font-heading text-xl font-semibold tracking-tight text-foreground lg:text-3xl">{product.name}</h1>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              {product.ratingCount > 0 ? (
                <a
                  href="#reviews"
                  aria-label={t("product.reviews.jump", { rating: product.ratingAvg.toFixed(1), count: product.ratingCount })}
                  className="relative inline-flex items-center gap-1 text-xs font-medium text-foreground tabular-nums underline-offset-4 after:absolute after:-inset-3 hover:underline"
                >
                  <Star aria-hidden className="size-3.5 fill-current text-highlight" />
                  <span>{product.ratingAvg.toFixed(1)}</span>
                  <span className="text-muted-foreground">({product.ratingCount})</span>
                </a>
              ) : (
                <span />
              )}
              {selectedVariant ? (
                <span className="font-mono text-xs text-muted-foreground">
                  {t("product.sku", { sku: selectedVariant.sku })}
                </span>
              ) : null}
            </div>
          </div>

          {/* Pricing (FR-4.2): price, struck list price, saving pill and GST note */}
          <div className="flex flex-col gap-1 lg:rounded-xl lg:bg-surface lg:p-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <span data-testid="product-price" className="text-2xl font-bold tracking-tight text-foreground tabular-nums">
                {formatPKR(effectivePrice)}
              </span>
              {onSale ? (
                <>
                  <span className="text-sm text-muted-foreground line-through tabular-nums">{formatPKR(listPrice)}</span>
                  {savePercent > 0 ? (
                    <span className="rounded-full bg-destructive-soft px-2.5 py-0.5 text-xs font-semibold text-destructive-soft-foreground tabular-nums">
                      {t("product.savePercent", { percent: savePercent })}
                    </span>
                  ) : null}
                </>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground">{t("cart.summary.pricesIncludeGst")}</p>
          </div>

          {/* Variant Option Selectors (FR-4.3) */}
          {optionGroups.length > 0 ? (
            <div ref={optionsRef} className="flex scroll-mt-28 flex-col gap-4">
              {optionGroups.map((group) => {
                const selectedValId = selectedOptions[group.id];
                const selectedVal = group.values.find((v) => v.id === selectedValId);
                const isColor = group.kind === "color";
                return (
                  <div key={group.id} className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm text-muted-foreground">
                        {selectedVal ? (
                          <>
                            {group.name}: <span className="font-semibold text-foreground">{selectedVal.value}</span>
                          </>
                        ) : (
                          t("product.option.select", { name: group.name })
                        )}
                      </span>
                      {group.kind === "size" ? sizeGuideLink : null}
                    </div>

                    <div
                      role="radiogroup"
                      aria-label={group.name}
                      className={isColor ? "flex flex-wrap gap-2.5" : "grid grid-cols-4 gap-2 sm:grid-cols-5"}
                    >
                      {group.values.map((val) => {
                        const isSelected = selectedValId === val.id;
                        const inStock = isOptionInStock(group.id, val.id);
                        return (
                          <button
                            key={val.id}
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            aria-label={inStock ? val.value : t("product.stock.soldOutOption", { value: val.value })}
                            title={val.value}
                            onClick={() => handleSelectOption(group.id, val.id)}
                            className={
                              isColor
                                ? cn(
                                    "relative flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-full shadow-sm ring-1 ring-foreground/15 transition outline-none focus-visible:ring-3 focus-visible:ring-ring/50 lg:size-9",
                                    isSelected && "ring-2 ring-brand ring-offset-2 ring-offset-background",
                                    !val.colorHex && "bg-surface-high",
                                    !inStock && "opacity-50",
                                  )
                                : cn(
                                    pillButtonClass,
                                    isSelected
                                      ? "bg-primary text-primary-foreground"
                                      : "bg-surface text-foreground hover:bg-surface-high",
                                    !inStock && !isSelected && "bg-surface-mid text-muted-foreground",
                                  )
                            }
                            style={isColor && val.colorHex ? { backgroundColor: val.colorHex } : undefined}
                          >
                            {isColor ? null : <span>{val.value}</span>}
                            {!inStock ? (
                              // A diagonal strike marks a sold-out option.
                              <span
                                aria-hidden
                                className="pointer-events-none absolute top-1/2 left-1/2 h-px w-[130%] -translate-x-1/2 -translate-y-1/2 -rotate-[24deg] bg-muted-foreground/70"
                              />
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}

          {!hasSizeGroup && sizeGuideLink ? <div>{sizeGuideLink}</div> : null}

          {/* Stock line */}
          <div className="flex flex-col gap-1.5">
            <p role="status" aria-live="polite" className="text-xs font-medium">
              <span
                className={cn(
                  "inline-flex items-center gap-2",
                  outOfStock ? "text-destructive" : availableStock <= 5 ? "text-warning" : "text-success",
                )}
              >
                <span aria-hidden className="size-2 rounded-full bg-current" />
                {outOfStock
                  ? t("product.stock.outOfStock")
                  : availableStock <= 5
                    ? t("product.stock.onlyLeft", { count: availableStock })
                    : t("product.stock.inStock")}
              </span>
            </p>
            {optionHint ? (
              <p role="alert" className="text-sm font-medium text-destructive">
                {optionHint}
              </p>
            ) : null}
          </div>

          {/* Quantity, Add to bag, wishlist, Buy now (FR-4.4) */}
          <div ref={mainCtaRef} className="flex flex-col gap-2">
            <div className="flex gap-2">
              <div className="flex shrink-0 items-center rounded-lg bg-surface">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={handleDecreaseQty}
                  disabled={outOfStock || clampedQty <= 1}
                  aria-label={t("product.qty.decrease")}
                  className="h-12 lg:h-12"
                >
                  <Minus aria-hidden className="size-4" />
                </Button>
                <input
                  id="product-quantity"
                  type="number"
                  inputMode="numeric"
                  min={outOfStock ? 0 : 1}
                  max={availableStock}
                  value={clampedQty}
                  disabled={outOfStock}
                  onChange={handleQuantityInputChange}
                  aria-label={t("product.qty.label")}
                  className="h-12 w-8 bg-transparent text-center text-sm font-medium text-foreground outline-none tabular-nums [appearance:textfield] focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={handleIncreaseQty}
                  disabled={outOfStock || clampedQty >= availableStock}
                  aria-label={t("product.qty.increase")}
                  className="h-12 lg:h-12"
                >
                  <Plus aria-hidden className="size-4" />
                </Button>
              </div>
              <Button
                type="button"
                disabled={outOfStock || !selectedVariant}
                onClick={handleAddToCart}
                className="h-12 min-w-0 flex-1 rounded-lg lg:h-12"
              >
                <ShoppingBag aria-hidden className="size-4" />
                {t("product.addToCart")}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="icon"
                onClick={handleWishlist}
                aria-pressed={isWishlisted}
                aria-label={isWishlisted ? t("wishlist.remove") : t("wishlist.add")}
                title={isWishlisted ? t("wishlist.remove") : t("wishlist.add")}
                className="hidden size-12 shrink-0 rounded-lg bg-surface hover:bg-surface-high lg:inline-flex lg:size-12"
              >
                <Heart aria-hidden className={cn("size-5", isWishlisted && "fill-current text-sale")} />
              </Button>
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={outOfStock || !selectedVariant}
                onClick={handleBuyNow}
                className="h-12 min-w-0 flex-1 rounded-lg bg-surface-mid hover:bg-surface-high lg:h-12"
              >
                {t("product.buyNow")}
              </Button>
              {whatsappChatHref ? (
                <Button
                  asChild
                  className="h-12 shrink-0 rounded-lg bg-whatsapp px-4 text-whatsapp-foreground hover:bg-whatsapp-hover lg:h-12"
                >
                  <a
                    href={whatsappChatHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={t("whatsappFab.label")}
                    data-testid="product-whatsapp-btn"
                    onClick={() => handleWhatsAppOrder("product_page")}
                  >
                    <WhatsAppIcon className="size-4.5 shrink-0" />
                    <span>{t("product.whatsappOrder")}</span>
                  </a>
                </Button>
              ) : null}
            </div>
          </div>

          {/* Delivery box + trust list (FR-4.5, FR-R.1) */}
          <section aria-labelledby="delivery-trust-heading" className="rounded-xl bg-brand-soft p-4 text-brand-soft-foreground">
            <h2 id="delivery-trust-heading" className="sr-only">
              {t("product.delivery.heading")}
            </h2>
            <ul className="flex flex-col gap-2 text-xs leading-relaxed">
              <li className="flex items-start gap-2.5">
                <Truck aria-hidden className="mt-0.5 size-4 shrink-0" />
                <span className="font-semibold">{product.delivery.message}</span>
              </li>
              {product.openParcelText ? (
                <li className="flex items-start gap-2.5">
                  <PackageOpen aria-hidden className="mt-0.5 size-4 shrink-0" />
                  <span>{product.openParcelText}</span>
                </li>
              ) : null}
              <li className="flex items-start gap-2.5">
                {product.codDisabled ? (
                  <CreditCard aria-hidden className="mt-0.5 size-4 shrink-0" />
                ) : (
                  <Banknote aria-hidden className="mt-0.5 size-4 shrink-0" />
                )}
                <span>{product.codDisabled ? t("product.delivery.codDisabled") : t("product.delivery.codAvailable")}</span>
              </li>
              <li className="flex items-start gap-2.5">
                <RefreshCw aria-hidden className="mt-0.5 size-4 shrink-0" />
                <span>
                  {t("product.trust.exchange")} ·{" "}
                  <Link href={exchangePolicyHref} className="font-semibold underline underline-offset-4">
                    {t("product.trust.exchangeLink")}
                  </Link>
                </span>
              </li>
            </ul>
          </section>

          {/* Description, details and delivery & returns (FR-4.2) */}
          <Accordion type="multiple" defaultValue={hasSpecs ? ["details"] : ["description"]} className="flex flex-col gap-2">
            {hasDescription ? (
              <AccordionItem value="description" className="rounded-lg border-0 bg-surface px-4">
                <AccordionTrigger className="py-3 text-sm font-semibold hover:no-underline">
                  {t("product.accordion.description")}
                </AccordionTrigger>
                <AccordionContent>
                  <div
                    className="space-y-3 text-sm/relaxed text-muted-foreground [&_a]:text-brand [&_h2]:pt-2 [&_h2]:text-base [&_h2]:font-semibold [&_h2]:text-foreground [&_h3]:pt-2 [&_h3]:text-sm [&_h3]:font-semibold [&_h3]:text-foreground [&_li]:ml-5 [&_ol]:list-decimal [&_strong]:font-semibold [&_strong]:text-foreground [&_ul]:list-disc"
                    dangerouslySetInnerHTML={{ __html: product.descriptionHtml }}
                  />
                </AccordionContent>
              </AccordionItem>
            ) : null}
            {hasSpecs ? (
              <AccordionItem value="details" className="rounded-lg border-0 bg-surface px-4">
                <AccordionTrigger className="py-3 text-sm font-semibold hover:no-underline">
                  {t("product.accordion.details")}
                </AccordionTrigger>
                <AccordionContent>
                  <dl className="flex flex-col gap-1.5 text-sm">
                    {product.specifications.map((spec, index) => (
                      <div key={`${spec.label}-${index}`} className="flex gap-2">
                        <dt className="shrink-0 font-medium text-foreground">{spec.label}:</dt>
                        <dd className="min-w-0 text-muted-foreground">{spec.value}</dd>
                      </div>
                    ))}
                  </dl>
                </AccordionContent>
              </AccordionItem>
            ) : null}
            <AccordionItem value="delivery" className="rounded-lg border-0 bg-surface px-4">
              <AccordionTrigger className="py-3 text-sm font-semibold hover:no-underline">
                {t("product.accordion.delivery")}
              </AccordionTrigger>
              <AccordionContent>
                <div className="flex flex-col gap-2 text-sm/relaxed text-muted-foreground">
                  <p>{product.delivery.message}</p>
                  {product.openParcelText ? <p>{product.openParcelText}</p> : null}
                  <p>
                    {t("product.accordion.deliveryReturns")}{" "}
                    <Link href={exchangePolicyHref} className="font-medium text-brand underline underline-offset-4">
                      {t("product.trust.exchangeLink")}
                    </Link>
                  </p>
                </div>
              </AccordionContent>
            </AccordionItem>
          </Accordion>

          {/* Share buttons (FR-4.7) */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">{t("product.share.label")}:</span>
            <div className="flex flex-wrap items-center gap-1">
              <Button variant="ghost" size="sm" asChild className="text-xs font-normal text-muted-foreground">
                <a href={whatsappShareHref} target="_blank" rel="noopener noreferrer" aria-label={t("product.share.whatsapp")}>
                  <WhatsAppIcon className="size-3.5" />
                  {t("product.share.whatsapp")}
                </a>
              </Button>
              <Button variant="ghost" size="sm" asChild className="text-xs font-normal text-muted-foreground">
                <a href={facebookShareHref} target="_blank" rel="noopener noreferrer" aria-label={t("footer.social.facebook")}>
                  <FacebookIcon className="size-3.5" />
                  {t("footer.social.facebook")}
                </a>
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={handleCopyLink} className="text-xs font-normal text-muted-foreground">
                {copied ? <Check aria-hidden className="size-3.5 text-success" /> : <Copy aria-hidden className="size-3.5" />}
                {copied ? t("product.share.copied") : t("product.share.copyLink")}
              </Button>
            </div>
          </div>
        </div>
      </div>

      {reviews}

      {/* Related products (FR-4.6) */}
      {related.length > 0 ? (
        <section aria-labelledby="related-products-heading" className="flex flex-col gap-4 lg:gap-6">
          <div className="flex items-end justify-between gap-4">
            <div>
              <p className="mb-1 hidden text-xs font-semibold tracking-widest text-muted-foreground uppercase lg:block">
                {t("product.related.kicker")}
              </p>
              <h2 id="related-products-heading" className="font-heading text-lg font-semibold tracking-tight lg:text-2xl">
                {t("product.related.heading")}
              </h2>
            </div>
            <Link href={routes.shop} className="inline-flex min-h-11 items-center text-sm font-medium text-brand underline-offset-4 hover:underline lg:min-h-8">
              {t("product.related.viewAll")}
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-6 md:grid-cols-3 lg:grid-cols-4 lg:gap-x-4">
            {related.map((item) => (
              <ProductCard key={item.id} product={item} />
            ))}
          </div>
        </section>
      ) : null}

      {/* Sticky Buy-now + Buy-on-WhatsApp bar below lg, only while the main CTAs are out of view (NFR-1) */}
      <div
        role="region"
        aria-label={t("product.sticky.aria")}
        data-mobile-buybar=""
        inert={mainCtaInView}
        className={cn(
          "fixed inset-x-0 bottom-0 z-30 bg-background/95 px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-4px_16px_rgb(0_0_0/0.06)] backdrop-blur-xl transition-[transform,visibility] duration-200 ease-out motion-reduce:transition-none sm:px-4 lg:hidden",
          mainCtaInView ? "invisible translate-y-full" : "visible translate-y-0",
        )}
      >
        <div className="mx-auto flex max-w-7xl items-center gap-2 sm:gap-3">
          <div className="flex max-w-[32%] shrink-0 flex-col">
            <span className="text-sm font-bold whitespace-nowrap text-foreground tabular-nums">{formatPKR(effectivePrice)}</span>
            <span className="truncate text-[0.6875rem] text-muted-foreground">
              {selectedVariantLabel ?? (outOfStock ? t("product.stock.outOfStock") : t("product.stock.inStock"))}
            </span>
          </div>
          <div className={cn("grid min-w-0 flex-1 gap-1.5 sm:gap-2", whatsappChatHref ? "grid-cols-2" : "grid-cols-1")}>
            {whatsappChatHref ? (
              <Button
                asChild
                className="h-11 w-full min-w-0 gap-1 rounded-xl bg-whatsapp px-1.5 text-[0.6875rem] font-semibold text-whatsapp-foreground hover:bg-whatsapp-hover sm:gap-1.5 sm:px-3 sm:text-xs lg:h-11"
              >
                <a
                  href={whatsappChatHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t("whatsappFab.label")}
                  data-testid="sticky-whatsapp-btn"
                  onClick={() => handleWhatsAppOrder("sticky_bar")}
                >
                  <WhatsAppIcon className="size-3.5 shrink-0 sm:size-4" />
                  <span className="truncate">{t("product.whatsappOrder")}</span>
                </a>
              </Button>
            ) : null}
            <Button
              type="button"
              disabled={!selectedVariant}
              onClick={handleStickyBuyNow}
              className="h-11 w-full min-w-0 rounded-xl px-2 text-[0.6875rem] font-semibold sm:px-4 sm:text-xs lg:h-11"
            >
              <span className="truncate">{t("product.buyNow")}</span>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
