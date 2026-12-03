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
import Ruler from "lucide-react/icons/ruler";
import ShoppingBag from "lucide-react/icons/shopping-bag";
import Truck from "lucide-react/icons/truck";
import { toast } from "sonner";
import { addCartItem, getCartItemQuantity } from "@/client/cart-store";
import { ProductCard } from "@/components/store/product-card";
import { WhatsAppIcon } from "@/components/store/whatsapp-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { formatPKR } from "@/shared/money";
import type {
  StorefrontProductCard,
  StorefrontProductDetail,
  StorefrontProductVariant,
} from "@/shared/storefront";
import { ProductGallery } from "./product-gallery";

export interface ProductDetailProps {
  product: StorefrontProductDetail;
  related: StorefrontProductCard[];
}

function FacebookIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} fill="currentColor">
      <path d="M13.5 21v-8.2h2.75l.41-3.2H13.5V7.56c0-.93.26-1.56 1.59-1.56h1.7V3.14A22.7 22.7 0 0 0 14.3 3c-2.46 0-4.14 1.5-4.14 4.26V9.6H7.4v3.2h2.76V21h3.34Z" />
    </svg>
  );
}

function pickInitialVariant(
  variants: StorefrontProductVariant[],
): StorefrontProductVariant | null {
  if (variants.length === 0) return null;
  return (
    variants.find((v) => v.isDefault && v.stock > 0) ??
    variants.find((v) => v.isDefault) ??
    variants.find((v) => v.stock > 0) ??
    variants[0] ??
    null
  );
}

function optionsMapFromVariant(
  variant: StorefrontProductVariant | null,
): Record<number, number> {
  const map: Record<number, number> = {};
  if (!variant) return map;
  for (const opt of variant.options) {
    map[opt.attributeId] = opt.valueId;
  }
  return map;
}

function findVariantForSelection(
  variants: StorefrontProductVariant[],
  selection: Record<number, number>,
  changedAttrId: number,
  changedValueId: number,
): StorefrontProductVariant | null {
  const entries = Object.entries(selection).map(([k, v]) => [Number(k), v] as const);

  // 1. Exact match for all selected attributes.
  const exact = variants.find((variant) =>
    entries.every(([attrId, valId]) =>
      variant.options.some((opt) => opt.attributeId === attrId && opt.valueId === valId),
    ),
  );
  if (exact) return exact;

  // 2. Graceful fallback: match the newly clicked option, preferring an in-stock variant.
  const withChanged = variants.filter((variant) =>
    variant.options.some(
      (opt) => opt.attributeId === changedAttrId && opt.valueId === changedValueId,
    ),
  );
  return withChanged.find((v) => v.stock > 0) ?? withChanged[0] ?? null;
}

export function ProductDetail({ product, related }: ProductDetailProps) {
  const router = useRouter();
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

  // Sync when navigating between products.
  React.useEffect(() => {
    const nextInit = pickInitialVariant(product.variants);
    setSelectedOptions(optionsMapFromVariant(nextInit));
    setSelectedVariantId(nextInit?.id ?? null);
    setQuantity(nextInit && nextInit.stock > 0 ? 1 : product.inStock ? 1 : 0);
  }, [product.id, product.variants, product.inStock]);

  React.useEffect(() => {
    if (typeof window !== "undefined") {
      setShareUrl(window.location.href);
    }
  }, [product.slug]);

  const selectedVariant = React.useMemo(() => {
    if (selectedVariantId === null) return initialVariant;
    return product.variants.find((v) => v.id === selectedVariantId) ?? initialVariant;
  }, [product.variants, selectedVariantId, initialVariant]);

  const effectivePrice = selectedVariant ? selectedVariant.effectivePrice : product.effectivePrice;
  const listPrice = selectedVariant ? selectedVariant.listPrice : product.listPrice;
  const onSale = selectedVariant ? selectedVariant.onSale : product.onSale;
  const discountPercent = selectedVariant
    ? selectedVariant.discountPercent
    : product.discountPercent;
  const availableStock = selectedVariant ? selectedVariant.stock : product.totalStock;
  const outOfStock = availableStock <= 0;

  // Keep quantity clamped to [1, availableStock] (or 0 when out of stock).
  const clampedQty = outOfStock ? 0 : Math.min(Math.max(quantity, 1), availableStock);
  const showOnlyLeft = !outOfStock && (clampedQty >= availableStock || availableStock <= 5);

  const handleSelectOption = (attributeId: number, valueId: number) => {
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
    const result = addCartItem(selectedVariant.id, clampedQty, availableStock);
    if (result.addedQuantity === 0) {
      toast.warning(t("cart.toast.maxInBag", { count: availableStock }));
      return;
    }
    toast.success(t("cart.toast.added", { name: product.name }), {
      description: result.capped
        ? t("product.qty.maxReached", { count: availableStock })
        : undefined,
      action: {
        label: t("cart.toast.viewBag"),
        onClick: () => router.push("/cart"),
      },
    });
  };

  const handleBuyNow = () => {
    if (outOfStock || !selectedVariant) return;
    addCartItem(selectedVariant.id, clampedQty, availableStock);
    router.push("/checkout"); // FR-4.4: Buy now skips the bag
  };

  const handleWishlist = () => {
    toast.info(t("product.wishlistSoon"));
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

  const whatsappShareHref = `https://wa.me/?text=${encodeURIComponent(`${product.name} — ${shareUrl}`)}`;
  const facebookShareHref = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`;
  const hasSizeGroup = product.attributes.some((g) => g.kind === "size");

  const isOptionInStock = (attributeId: number, valueId: number): boolean => {
    // Prefer checking combination with other currently selected options.
    const otherEntries = Object.entries(selectedOptions)
      .map(([k, v]) => [Number(k), v] as const)
      .filter(([attrId]) => attrId !== attributeId);

    const matchingCombo = product.variants.filter(
      (variant) =>
        variant.options.some(
          (opt) => opt.attributeId === attributeId && opt.valueId === valueId,
        ) &&
        otherEntries.every(([attrId, valId]) =>
          variant.options.some((opt) => opt.attributeId === attrId && opt.valueId === valId),
        ),
    );
    if (matchingCombo.length > 0) {
      return matchingCombo.some((v) => v.stock > 0);
    }
    return product.variants.some(
      (variant) =>
        variant.stock > 0 &&
        variant.options.some(
          (opt) => opt.attributeId === attributeId && opt.valueId === valueId,
        ),
    );
  };

  return (
    <div className="flex flex-col gap-12 pb-24 sm:pb-12">
      {/* Top 2-column product section */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2 lg:gap-12">
        {/* Left: Photo gallery + pinch-zoom lightbox */}
        <ProductGallery images={product.images} productName={product.name} />

        {/* Right: Product info, variants, quantity, CTAs, trust box, share */}
        <div className="flex min-w-0 flex-col gap-5">
          {/* Brand + Title + SKU + Stock badge */}
          <div className="flex flex-col gap-2">
            {product.brand ? (
              <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                {product.brand.name}
              </p>
            ) : null}

            <h1 className="font-heading text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              {product.name}
            </h1>

            <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
              {outOfStock ? (
                <Badge variant="destructive">{t("product.stock.outOfStock")}</Badge>
              ) : availableStock <= 5 ? (
                <Badge variant="warning">
                  {t("product.stock.onlyLeft", { count: availableStock })}
                </Badge>
              ) : (
                <Badge variant="success">{t("product.stock.inStock")}</Badge>
              )}

              {selectedVariant ? (
                <span className="font-mono text-xs text-muted-foreground">
                  {t("product.sku", { sku: selectedVariant.sku })}
                </span>
              ) : null}
            </div>
          </div>

          {/* Pricing (FR-4.2) */}
          <div className="flex flex-wrap items-baseline gap-2.5">
            <span
              data-testid="product-price"
              className="text-2xl font-semibold tracking-tight text-foreground tabular-nums sm:text-3xl"
            >
              {formatPKR(effectivePrice)}
            </span>
            {onSale ? (
              <>
                <span className="text-base text-muted-foreground line-through tabular-nums">
                  {formatPKR(listPrice)}
                </span>
                {discountPercent > 0 ? (
                  <Badge variant="sale">
                    {t("product.savePercent", { percent: discountPercent })}
                  </Badge>
                ) : null}
              </>
            ) : null}
          </div>

          <Separator />

          {/* Variant Option Selectors (FR-4.3) */}
          {product.attributes.length > 0 ? (
            <div className="flex flex-col gap-4">
              {product.attributes.map((group) => {
                const selectedValId = selectedOptions[group.id];
                const selectedVal = group.values.find((v) => v.id === selectedValId);
                return (
                  <div key={group.id} className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-foreground">
                        {selectedVal
                          ? t("product.option.selected", {
                              name: group.name,
                              value: selectedVal.value,
                            })
                          : t("product.option.select", { name: group.name })}
                      </span>
                      {group.kind === "size" ? (
                        <Link
                          href={product.sizeChartHref}
                          className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline lg:min-h-8"
                        >
                          <Ruler aria-hidden className="size-4" />
                          {t("product.sizeChart")}
                        </Link>
                      ) : null}
                    </div>

                    <div
                      role="radiogroup"
                      aria-label={group.name}
                      className="flex flex-wrap gap-2"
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
                            onClick={() => handleSelectOption(group.id, val.id)}
                            className={cn(
                              "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg border px-3.5 text-sm transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 lg:min-h-9 lg:min-w-10",
                              isSelected
                                ? "border-primary bg-brand-soft font-medium text-brand-soft-foreground ring-1 ring-primary"
                                : "border-border bg-background text-foreground hover:bg-muted",
                              !inStock && !isSelected && "opacity-60",
                            )}
                          >
                            {group.kind === "color" ? (
                              <span
                                aria-hidden
                                className={cn(
                                  "size-4 shrink-0 rounded-full border border-foreground/20",
                                  !val.colorHex && "bg-muted",
                                )}
                                style={
                                  val.colorHex ? { backgroundColor: val.colorHex } : undefined
                                }
                              />
                            ) : null}
                            <span className={cn(!inStock && "line-through")}>{val.value}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}

          {!hasSizeGroup ? (
            <div>
              <Link
                href={product.sizeChartHref}
                className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline lg:min-h-8"
              >
                <Ruler aria-hidden className="size-4" />
                {t("product.sizeChart")}
              </Link>
            </div>
          ) : null}

          {/* Quantity Selector (FR-4.4) */}
          <div className="flex flex-col gap-2">
            <label htmlFor="product-quantity" className="text-sm font-medium text-foreground">
              {t("product.qty.label")}
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center rounded-lg border border-input bg-background">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={handleDecreaseQty}
                  disabled={outOfStock || clampedQty <= 1}
                  aria-label={t("product.qty.decrease")}
                  className="rounded-r-none"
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
                  className="h-11 w-14 border-x border-border bg-transparent text-center text-sm font-medium text-foreground outline-none tabular-nums [appearance:textfield] disabled:opacity-50 lg:h-9 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={handleIncreaseQty}
                  disabled={outOfStock || clampedQty >= availableStock}
                  aria-label={t("product.qty.increase")}
                  className="rounded-l-none"
                >
                  <Plus aria-hidden className="size-4" />
                </Button>
              </div>

              {showOnlyLeft ? (
                <p role="status" className="text-sm font-medium text-warning">
                  {t("product.stock.onlyLeft", { count: availableStock })}
                </p>
              ) : null}
            </div>
          </div>

          {/* Primary Actions (FR-4.4) */}
          <div className="flex flex-col gap-2.5 pt-1">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <Button
                type="button"
                size="lg"
                disabled={outOfStock}
                onClick={handleAddToCart}
                className="w-full"
              >
                <ShoppingBag aria-hidden className="size-4" />
                {t("product.addToCart")}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="lg"
                disabled={outOfStock}
                onClick={handleBuyNow}
                className="w-full"
              >
                {t("product.buyNow")}
              </Button>
            </div>
            <Button
              type="button"
              variant="outline"
              size="lg"
              onClick={handleWishlist}
              className="w-full"
            >
              <Heart aria-hidden className="size-4" />
              {t("product.wishlist")}
            </Button>
          </div>

          {/* Delivery & Open-parcel Trust Box (FR-4.5, FR-R.1) */}
          <section
            aria-labelledby="delivery-trust-heading"
            className="rounded-xl border bg-muted/35 p-4"
          >
            <h2
              id="delivery-trust-heading"
              className="text-sm font-semibold text-foreground"
            >
              {t("product.delivery.heading")}
            </h2>
            <ul className="mt-3 flex flex-col gap-2.5 text-sm text-foreground">
              <li className="flex items-start gap-2.5">
                <Truck aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
                <span>{product.delivery.message}</span>
              </li>
              <li className="flex items-start gap-2.5">
                <PackageOpen aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
                <span>{product.openParcelText}</span>
              </li>
              <li className="flex items-start gap-2.5">
                {product.codDisabled ? (
                  <CreditCard aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                ) : (
                  <Banknote aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
                )}
                <span>
                  {product.codDisabled
                    ? t("product.delivery.codDisabled")
                    : t("product.delivery.codAvailable")}
                </span>
              </li>
            </ul>
          </section>

          {/* Share buttons (FR-4.7) */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-muted-foreground">
              {t("product.share.label")}:
            </span>
            <Button variant="outline" size="sm" asChild>
              <a
                href={whatsappShareHref}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t("product.share.whatsapp")}
              >
                <WhatsAppIcon className="size-4" />
                WhatsApp
              </a>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <a
                href={facebookShareHref}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t("footer.social.facebook")}
              >
                <FacebookIcon className="size-4" />
                {t("footer.social.facebook")}
              </a>
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={handleCopyLink}>
              {copied ? (
                <Check aria-hidden className="size-4 text-success" />
              ) : (
                <Copy aria-hidden className="size-4" />
              )}
              {copied ? t("product.share.copied") : t("product.share.copyLink")}
            </Button>
          </div>
        </div>
      </div>

      {/* Description & Specifications (FR-4.2) */}
      {product.descriptionHtml.trim() || product.specifications.length > 0 ? (
        <div className="grid grid-cols-1 gap-8 border-t pt-8 lg:grid-cols-12 lg:gap-12">
          {product.descriptionHtml.trim() ? (
            <section
              aria-labelledby="product-description-heading"
              className={cn(
                "flex flex-col gap-3",
                product.specifications.length > 0 ? "lg:col-span-7" : "lg:col-span-12",
              )}
            >
              <h2
                id="product-description-heading"
                className="font-heading text-lg font-semibold tracking-tight text-foreground"
              >
                {t("product.description.heading")}
              </h2>
              <div
                className="space-y-3 text-sm/relaxed text-muted-foreground [&_a]:text-primary [&_a]:underline [&_h2]:pt-2 [&_h2]:text-base [&_h2]:font-semibold [&_h2]:text-foreground [&_h3]:pt-2 [&_h3]:text-sm [&_h3]:font-semibold [&_h3]:text-foreground [&_li]:ml-5 [&_ol]:list-decimal [&_strong]:font-semibold [&_strong]:text-foreground [&_ul]:list-disc"
                dangerouslySetInnerHTML={{ __html: product.descriptionHtml }}
              />
            </section>
          ) : null}

          {product.specifications.length > 0 ? (
            <section
              aria-labelledby="product-specs-heading"
              className={cn(
                "flex flex-col gap-3",
                product.descriptionHtml.trim() ? "lg:col-span-5" : "lg:col-span-12",
              )}
            >
              <h2
                id="product-specs-heading"
                className="font-heading text-lg font-semibold tracking-tight text-foreground"
              >
                {t("product.specs.heading")}
              </h2>
              <dl className="divide-y divide-border overflow-hidden rounded-xl border">
                {product.specifications.map((spec, index) => (
                  <div
                    key={`${spec.label}-${index}`}
                    className={cn(
                      "grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 px-4 py-3 text-sm",
                      index % 2 === 0 ? "bg-muted/30" : "bg-background",
                    )}
                  >
                    <dt className="font-medium text-foreground">{spec.label}</dt>
                    <dd className="text-muted-foreground">{spec.value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ) : null}
        </div>
      ) : null}

      {/* Related products (FR-4.6) */}
      {related.length > 0 ? (
        <section aria-labelledby="related-products-heading" className="flex flex-col gap-5 border-t pt-8">
          <h2
            id="related-products-heading"
            className="font-heading text-xl font-semibold tracking-tight text-foreground"
          >
            {t("product.related.heading")}
          </h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 lg:gap-5">
            {related.map((item) => (
              <ProductCard key={item.id} product={item} />
            ))}
          </div>
        </section>
      ) : null}

      {/* Sticky Mobile Add-to-cart bar (NFR-1) */}
      <div
        role="region"
        aria-label={t("product.sticky.aria")}
        className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:hidden"
      >
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3">
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-base font-semibold text-foreground tabular-nums">
              {formatPKR(effectivePrice)}
            </span>
            {onSale ? (
              <span className="text-xs text-muted-foreground line-through tabular-nums">
                {formatPKR(listPrice)}
              </span>
            ) : (
              <span className="text-xs text-muted-foreground">
                {outOfStock ? t("product.stock.outOfStock") : t("product.stock.inStock")}
              </span>
            )}
          </div>
          <Button
            type="button"
            size="lg"
            disabled={outOfStock}
            onClick={handleAddToCart}
            className="shrink-0 px-6"
          >
            <ShoppingBag aria-hidden className="size-4" />
            {t("product.addToCart")}
          </Button>
        </div>
      </div>
    </div>
  );
}
