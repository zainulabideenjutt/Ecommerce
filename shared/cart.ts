import { z } from "zod";
import type { AppliedCoupon } from "./coupons";
import type { StorefrontProductImage } from "./storefront";

// Phase 6 guest shopping cart & server-side quote schemas and DTOs (FR-5.1, FR-5.2, FR-5.4, FR-S.3, FR-T.1, D6, D10, NFR-15).
// Money is integer paisa (Rs. 1,499 = 149900); time is unix ms UTC.

export const CART_MAX_LINES = 50;
export const CART_MAX_ITEM_QUANTITY = 999;

export const guestCartItemSchema = z.object({
  variantId: z.number().int().positive(),
  quantity: z.number().int().min(1).max(CART_MAX_ITEM_QUANTITY),
  addedAt: z.number().int().nonnegative(),
});
export type GuestCartItem = z.output<typeof guestCartItemSchema>;

// Unknown fields (e.g. client-supplied price, subtotal, total) are stripped by default (NFR-15).
export const cartQuoteItemInputSchema = z.object({
  variantId: z.number().int().positive(),
  quantity: z.number().int().min(1).max(CART_MAX_ITEM_QUANTITY),
});
export type CartQuoteItemInput = z.output<typeof cartQuoteItemInputSchema>;

export const cartQuoteRequestSchema = z.object({
  items: z.array(cartQuoteItemInputSchema).max(CART_MAX_LINES),
  couponCode: z.string().trim().max(64).optional().nullable(),
  cityId: z.number().int().positive().optional().nullable(),
});
export type CartQuoteRequest = z.output<typeof cartQuoteRequestSchema>;
export type CartQuoteRequestInput = z.input<typeof cartQuoteRequestSchema>;

export const CART_WARNING_CODES = ["STOCK_LOWERED", "OUT_OF_STOCK", "UNAVAILABLE"] as const;
export type CartWarningCode = (typeof CART_WARNING_CODES)[number];

export interface CartQuoteWarning {
  code: CartWarningCode;
  variantId: number;
  productName: string | null;
  requestedQuantity: number;
  availableStock: number;
  adjustedQuantity: number;
  message: string;
}

export interface CartQuoteLine {
  variantId: number;
  productId: number;
  productName: string;
  productSlug: string;
  categorySlug: string;
  categoryName: string;
  variantLabel: string;
  sku: string;
  image: StorefrontProductImage | null;
  listPrice: number;
  unitPrice: number;
  onSale: boolean;
  discountPercent: number;
  requestedQuantity: number;
  quantity: number;
  availableStock: number;
  atMaxStock: boolean;
  lowStock: boolean;
  outOfStock: boolean;
  wasAdjusted: boolean;
  lineTotal: number;
  gstPercent: number;
  lineTax: number;
  codDisabled: boolean;
}

export interface CartQuoteDelivery {
  chargeEnabled: boolean;
  isFree: boolean;
  fee: number;
  pendingCity: boolean;
  label: string;
  message: string;
  freeAboveEnabled: boolean;
  freeAboveAmount: number | null;
  freeDeliveryRemaining: number | null;
}

export interface CartQuoteResult {
  lines: CartQuoteLine[];
  warnings: CartQuoteWarning[];
  removedVariantIds: number[];
  itemCount: number;
  subtotal: number;
  discountTotal: number;
  appliedCoupon: AppliedCoupon | null;
  couponError: string | null;
  deliveryFee: number;
  delivery: CartQuoteDelivery;
  pricesIncludeTax: boolean;
  taxTotal: number;
  grandTotal: number;
  hasCodDisabledItem: boolean;
  canCheckout: boolean;
  lowStockThreshold: number;
  openParcelText: string;
}

// Signed-in customer cart (FR-5.1). Prices still come from POST /api/cart/quote.
export const cartItemPutSchema = z.object({
  quantity: z.number().int().min(1).max(CART_MAX_ITEM_QUANTITY),
});

export const cartMergeSchema = z.object({
  items: z.array(guestCartItemSchema).max(CART_MAX_LINES),
});
export type CartMergeInput = z.output<typeof cartMergeSchema>;

export interface CustomerCartResponse {
  userId: string;
  items: GuestCartItem[];
}
