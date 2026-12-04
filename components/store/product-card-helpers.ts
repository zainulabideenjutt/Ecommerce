import type { StorefrontProductCard } from "@/shared/storefront";

export const CARD_NEW_FOR_MS = 14 * 24 * 60 * 60 * 1000;
export const CARD_MAX_SWATCHES = 4;

export type ProductCardBadgeInfo =
  | { kind: "out_of_stock" }
  | { kind: "sale"; discountPercent: number }
  | { kind: "new" }
  | null;

/**
 * Badge priority (Stitch C1-C3 + DESIGN.md):
 * 1. Out of stock
 * 2. Active sale discount %
 * 3. New (created within 14 days)
 */
export function resolveProductCardBadge(
  product: Pick<StorefrontProductCard, "inStock" | "onSale" | "discountPercent" | "createdAt">,
  now = Date.now(),
): ProductCardBadgeInfo {
  if (!product.inStock) {
    return { kind: "out_of_stock" };
  }
  if (product.onSale && product.discountPercent > 0) {
    return { kind: "sale", discountPercent: product.discountPercent };
  }
  if (now - product.createdAt < CARD_NEW_FOR_MS) {
    return { kind: "new" };
  }
  return null;
}

export function getProductCardDefaultVariantId(
  product: Pick<StorefrontProductCard, "quickAdd">,
): number | null {
  if (product.quickAdd.kind === "single") return product.quickAdd.variantId;
  if (product.quickAdd.kind === "options") {
    return (
      product.quickAdd.options.find((opt) => opt.stock > 0)?.variantId ??
      product.quickAdd.options[0]?.variantId ??
      null
    );
  }
  return null;
}

export function sliceProductCardSwatches(
  swatches: StorefrontProductCard["swatches"],
): {
  visible: StorefrontProductCard["swatches"];
  moreCount: number;
} {
  const seen = new Set<string>();
  const unique: StorefrontProductCard["swatches"] = [];
  for (const swatch of swatches) {
    const normalized = swatch.label.trim().toLowerCase();
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    unique.push(swatch);
  }
  if (unique.length <= 1) {
    return { visible: [], moreCount: 0 };
  }
  const visible = unique.slice(0, CARD_MAX_SWATCHES);
  return {
    visible,
    moreCount: Math.max(0, unique.length - visible.length),
  };
}
