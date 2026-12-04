import { and, asc, eq, inArray } from "drizzle-orm";
import {
  CART_MAX_ITEM_QUANTITY,
  type CartQuoteDelivery,
  type CartQuoteLine,
  type CartQuoteRequest,
  type CartQuoteResult,
  type CartQuoteWarning,
} from "@/shared/cart";
import type { AppliedCoupon } from "@/shared/coupons";
import { imageSources } from "@/shared/images";
import type { StorefrontProductImage } from "@/shared/storefront";
import type { Conn } from "../db/client";
import {
  attributes,
  attributeValues,
  productImages,
  products,
  productVariants,
  variantOptionValues,
} from "../db/schema";
import { validateAndComputeCoupon } from "./coupons";
import { getSettings } from "./settings";
import { deliveryMessage } from "./store-config";
import { computeEffectivePrice, loadActiveCategories } from "./storefront-catalog";

// Server-side cart pricing and quote engine (FR-5.1, FR-5.2, FR-5.4, FR-S.3, FR-T.1, D6, D10, NFR-15).
// All totals, sale prices, stock caps, delivery rules, and GST are computed strictly on the server.

export interface DeliveryRuleSettings {
  chargeEnabled: boolean;
  freeAboveEnabled: boolean;
  freeAboveAmount: number | null;
}

/**
 * FR-T.1 / D10: Computes integer-paisa GST for a line total.
 * - Inclusive (default): extracts the tax portion already included in `lineTotal`.
 * - Exclusive: calculates tax to be added on top of `lineTotal`.
 */
export function computeLineTax(
  lineTotal: number,
  gstPercent: number | null,
  pricesIncludeTax: boolean,
): number {
  if (!gstPercent || gstPercent <= 0 || lineTotal <= 0) return 0;
  if (pricesIncludeTax) {
    return Math.round((lineTotal * gstPercent) / (100 + gstPercent));
  }
  return Math.round((lineTotal * gstPercent) / 100);
}

/**
 * FR-S.3 / D6: Computes delivery quote from the store's delivery settings.
 * Free-delivery threshold is always compared against `subtotalBeforeCoupon` (before any coupon discount).
 * Per-city zone fees arrive in Phase 13; when charges are enabled and free delivery isn't met,
 * fee stays 0 with `pendingCity: true`.
 */
export function computeDeliveryQuote(
  subtotalBeforeCoupon: number,
  settings: DeliveryRuleSettings,
): CartQuoteDelivery {
  const message = deliveryMessage(settings);

  if (!settings.chargeEnabled) {
    return {
      chargeEnabled: false,
      isFree: true,
      fee: 0,
      pendingCity: false,
      label: "Free",
      message,
      freeAboveEnabled: settings.freeAboveEnabled,
      freeAboveAmount: settings.freeAboveAmount,
      freeDeliveryRemaining: null,
    };
  }

  if (settings.freeAboveEnabled && settings.freeAboveAmount !== null) {
    if (subtotalBeforeCoupon >= settings.freeAboveAmount) {
      return {
        chargeEnabled: true,
        isFree: true,
        fee: 0,
        pendingCity: false,
        label: "Free",
        message,
        freeAboveEnabled: true,
        freeAboveAmount: settings.freeAboveAmount,
        freeDeliveryRemaining: 0,
      };
    }

    return {
      chargeEnabled: true,
      isFree: false,
      fee: 0,
      pendingCity: true,
      label: "Calculated at checkout",
      message,
      freeAboveEnabled: true,
      freeAboveAmount: settings.freeAboveAmount,
      freeDeliveryRemaining: settings.freeAboveAmount - subtotalBeforeCoupon,
    };
  }

  return {
    chargeEnabled: true,
    isFree: false,
    fee: 0,
    pendingCity: true,
    label: "Calculated at checkout",
    message,
    freeAboveEnabled: settings.freeAboveEnabled,
    freeAboveAmount: settings.freeAboveAmount,
    freeDeliveryRemaining: null,
  };
}

/**
 * FR-5.1, FR-5.2, FR-5.4, FR-S.3, FR-T.1, NFR-15:
 * Resolves a guest cart (variant IDs + quantities) against live catalog prices, sale windows,
 * stock availability, delivery settings, and GST rules. Client-supplied prices are ignored.
 */
export function quoteCart(
  db: Conn,
  input: CartQuoteRequest,
  now = Date.now(),
  ctx: { userId?: string | null; phone?: string | null } = {},
): CartQuoteResult {
  const s = getSettings(db, [
    "delivery.charge_enabled",
    "delivery.free_above_enabled",
    "delivery.free_above_amount",
    "tax.prices_include_tax",
    "inventory.low_stock_threshold",
    "policy.open_parcel_text",
  ]);

  const deliveryRule: DeliveryRuleSettings = {
    chargeEnabled: s["delivery.charge_enabled"],
    freeAboveEnabled: s["delivery.free_above_enabled"],
    freeAboveAmount: s["delivery.free_above_amount"],
  };
  const pricesIncludeTax = s["tax.prices_include_tax"];
  const lowStockThreshold = s["inventory.low_stock_threshold"];
  const openParcelText = s["policy.open_parcel_text"];

  // Deduplicate by variantId while preserving first-seen order and capping summed quantity.
  const requestedOrder: number[] = [];
  const requestedQtyByVariant = new Map<number, number>();
  for (const item of input.items) {
    const prev = requestedQtyByVariant.get(item.variantId);
    if (prev === undefined) {
      requestedOrder.push(item.variantId);
      requestedQtyByVariant.set(item.variantId, Math.min(CART_MAX_ITEM_QUANTITY, item.quantity));
    } else {
      requestedQtyByVariant.set(item.variantId, Math.min(CART_MAX_ITEM_QUANTITY, prev + item.quantity));
    }
  }

  if (requestedOrder.length === 0) {
    const delivery = computeDeliveryQuote(0, deliveryRule);
    return {
      lines: [],
      warnings: [],
      removedVariantIds: [],
      itemCount: 0,
      subtotal: 0,
      discountTotal: 0,
      appliedCoupon: null,
      couponError: null,
      deliveryFee: delivery.fee,
      delivery,
      pricesIncludeTax,
      taxTotal: 0,
      grandTotal: delivery.fee,
      hasCodDisabledItem: false,
      canCheckout: false,
      lowStockThreshold,
      openParcelText,
    };
  }

  const rows = db
    .select({
      variantId: productVariants.id,
      productId: products.id,
      sku: productVariants.sku,
      variantPrice: productVariants.price,
      variantSalePrice: productVariants.salePrice,
      stock: productVariants.stock,
      variantIsActive: productVariants.isActive,
      productName: products.name,
      productSlug: products.slug,
      categoryId: products.categoryId,
      productPrice: products.price,
      productSalePrice: products.salePrice,
      saleStartsAt: products.saleStartsAt,
      saleEndsAt: products.saleEndsAt,
      productStatus: products.status,
      gstPercent: products.gstPercent,
      codDisabled: products.codDisabled,
      productDeletedAt: products.deletedAt,
    })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .where(inArray(productVariants.id, requestedOrder))
    .all();

  const rowByVariantId = new Map(rows.map((r) => [r.variantId, r]));
  const activeCategories = loadActiveCategories(db);

  const availableVariantIds: number[] = [];
  const availableProductIdSet = new Set<number>();
  const removedVariantIds: number[] = [];
  const warnings: CartQuoteWarning[] = [];

  for (const variantId of requestedOrder) {
    const row = rowByVariantId.get(variantId);
    const requestedQuantity = requestedQtyByVariant.get(variantId)!;
    const isAvailable =
      row !== undefined &&
      row.variantIsActive === true &&
      row.productDeletedAt === null &&
      row.productStatus === "published" &&
      activeCategories.byId.has(row.categoryId);

    if (!isAvailable) {
      removedVariantIds.push(variantId);
      const productName = row?.productName ?? null;
      warnings.push({
        code: "UNAVAILABLE",
        variantId,
        productName,
        requestedQuantity,
        availableStock: 0,
        adjustedQuantity: 0,
        message: productName
          ? `${productName} is no longer available and was removed from your bag.`
          : "An item in your bag is no longer available and was removed.",
      });
      continue;
    }

    availableVariantIds.push(variantId);
    availableProductIdSet.add(row.productId);
  }

  // Hydrate option labels & primary ready images for all available lines in 2 batched queries.
  const variantLabelMap = new Map<number, string>();
  if (availableVariantIds.length > 0) {
    const optRows = db
      .select({
        variantId: variantOptionValues.variantId,
        attributeName: attributes.name,
        value: attributeValues.value,
      })
      .from(variantOptionValues)
      .innerJoin(attributeValues, eq(attributeValues.id, variantOptionValues.attributeValueId))
      .innerJoin(attributes, eq(attributes.id, attributeValues.attributeId))
      .where(inArray(variantOptionValues.variantId, availableVariantIds))
      .orderBy(asc(attributes.sortOrder), asc(attributes.id), asc(attributeValues.sortOrder), asc(attributeValues.id))
      .all();

    const partsByVariant = new Map<number, string[]>();
    for (const opt of optRows) {
      const list = partsByVariant.get(opt.variantId) ?? [];
      list.push(`${opt.attributeName}: ${opt.value}`);
      partsByVariant.set(opt.variantId, list);
    }
    for (const [vid, parts] of partsByVariant) {
      variantLabelMap.set(vid, parts.join(" · "));
    }
  }

  const imageByProductId = new Map<number, StorefrontProductImage>();
  const availableProductIds = Array.from(availableProductIdSet);
  if (availableProductIds.length > 0) {
    const imgRows = db
      .select({
        id: productImages.id,
        productId: productImages.productId,
        storageKey: productImages.storageKey,
        width: productImages.width,
        height: productImages.height,
        alt: productImages.alt,
      })
      .from(productImages)
      .where(and(inArray(productImages.productId, availableProductIds), eq(productImages.status, "ready")))
      .orderBy(asc(productImages.sortOrder), asc(productImages.id))
      .all();

    for (const img of imgRows) {
      if (!imageByProductId.has(img.productId)) {
        const urls = imageSources(img.storageKey, "product");
        imageByProductId.set(img.productId, {
          id: img.id,
          src: urls.src,
          srcSet: urls.srcSet,
          width: img.width,
          height: img.height,
          alt: img.alt,
        });
      }
    }
  }

  const lines: CartQuoteLine[] = [];
  let itemCount = 0;
  let subtotal = 0;
  let taxTotal = 0;

  for (const variantId of availableVariantIds) {
    const row = rowByVariantId.get(variantId)!;
    const cat = activeCategories.byId.get(row.categoryId)!;
    const requestedQuantity = requestedQtyByVariant.get(variantId)!;

    // Match storefront product detail variant pricing 100%.
    const listPrice = row.variantPrice ?? row.productPrice;
    const rawSalePrice = row.variantSalePrice ?? row.productSalePrice;
    const pricing = computeEffectivePrice(
      {
        price: listPrice,
        salePrice: rawSalePrice,
        saleStartsAt: row.saleStartsAt,
        saleEndsAt: row.saleEndsAt,
      },
      now,
    );

    const availableStock = Math.max(0, row.stock);
    const outOfStock = availableStock <= 0;
    let quantity: number;
    let wasAdjusted = false;

    if (outOfStock) {
      quantity = 0;
      wasAdjusted = true;
      warnings.push({
        code: "OUT_OF_STOCK",
        variantId,
        productName: row.productName,
        requestedQuantity,
        availableStock: 0,
        adjustedQuantity: 0,
        message: `${row.productName} is out of stock. Remove it to continue.`,
      });
    } else if (requestedQuantity > availableStock) {
      quantity = availableStock;
      wasAdjusted = true;
      warnings.push({
        code: "STOCK_LOWERED",
        variantId,
        productName: row.productName,
        requestedQuantity,
        availableStock,
        adjustedQuantity: availableStock,
        message: `Only ${availableStock} left for ${row.productName} — quantity adjusted to ${availableStock}.`,
      });
    } else {
      quantity = requestedQuantity;
    }

    const lineTotal = pricing.effectivePrice * quantity;
    const gstPercent = row.gstPercent ?? 0;
    const lineTax = computeLineTax(lineTotal, row.gstPercent, pricesIncludeTax);

    itemCount += quantity;
    subtotal += lineTotal;
    taxTotal += lineTax;

    lines.push({
      variantId,
      productId: row.productId,
      productName: row.productName,
      productSlug: row.productSlug,
      categorySlug: cat.slug,
      categoryName: cat.name,
      variantLabel: variantLabelMap.get(variantId) ?? "",
      sku: row.sku,
      image: imageByProductId.get(row.productId) ?? null,
      listPrice: pricing.listPrice,
      unitPrice: pricing.effectivePrice,
      onSale: pricing.onSale,
      discountPercent: pricing.discountPercent,
      requestedQuantity,
      quantity,
      availableStock,
      atMaxStock: availableStock > 0 && quantity >= availableStock,
      lowStock: availableStock > 0 && availableStock <= lowStockThreshold,
      outOfStock,
      wasAdjusted,
      lineTotal,
      gstPercent,
      lineTax,
      codDisabled: row.codDisabled,
    });
  }

  let discountTotal = 0;
  let appliedCoupon: AppliedCoupon | null = null;
  let couponError: string | null = null;

  if (input.couponCode && input.couponCode.trim().length > 0 && subtotal > 0) {
    const evalResult = validateAndComputeCoupon(db, {
      code: input.couponCode,
      lines,
      subtotal,
      userId: ctx.userId,
      phone: ctx.phone,
      now,
    });
    discountTotal = evalResult.discountPaisa;
    appliedCoupon = evalResult.appliedCoupon;
    couponError = evalResult.error;
  }

  // D6: Free-delivery threshold is always evaluated against subtotal BEFORE coupon discount.
  const delivery = computeDeliveryQuote(subtotal, deliveryRule);
  const deliveryFee = delivery.fee;
  const discountedSubtotal = Math.max(0, subtotal - discountTotal);
  const effectiveTaxTotal =
    discountTotal > 0 && subtotal > 0 ? Math.round((taxTotal * discountedSubtotal) / subtotal) : taxTotal;
  const grandTotal = discountedSubtotal + deliveryFee + (pricesIncludeTax ? 0 : effectiveTaxTotal);
  const hasCodDisabledItem = lines.some((l) => l.codDisabled);
  const canCheckout = itemCount > 0 && lines.every((l) => !l.outOfStock);

  return {
    lines,
    warnings,
    removedVariantIds,
    itemCount,
    subtotal,
    discountTotal,
    appliedCoupon,
    couponError,
    deliveryFee,
    delivery,
    pricesIncludeTax,
    taxTotal: effectiveTaxTotal,
    grandTotal,
    hasCodDisabledItem,
    canCheckout,
    lowStockThreshold,
    openParcelText,
  };
}
