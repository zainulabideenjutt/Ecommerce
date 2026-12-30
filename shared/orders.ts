import { z } from "zod";
import { isSafePushEndpoint } from "./push";
import type { StorefrontProductImage } from "./storefront";
import { CART_MAX_ITEM_QUANTITY, CART_MAX_LINES, type CartQuoteResult } from "./cart";
import { pkMobileSchema } from "./phone";
import type { OrderReturnInfo } from "./returns";
import type { PaymentMethod } from "./settings";

// Phase 7 contract: checkout (COD), guest orders, tracking, cancel, invoice.
// Shared by server (Zod validation) and client (types). Money is integer paisa,
// phones are stored +923XXXXXXXXX, times are unix ms UTC.

// ── Status ──────────────────────────────────────────────────────────────────
export const ORDER_STATUSES = [
  "pending_confirmation",
  "confirmed",
  "packed",
  "shipped",
  "delivered",
  "cancelled",
  "returned",
  "refunded",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = ["unpaid", "paid", "failed", "refunded"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const ORDER_ACTOR_TYPES = ["customer", "guest", "staff", "admin", "system", "courier"] as const;
export type OrderActorType = (typeof ORDER_ACTOR_TYPES)[number];

/** Allowed transitions (docs/PLAN.md §1.6). orders.transition() is the only writer of status. */
export const ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending_confirmation: ["confirmed", "cancelled"],
  confirmed: ["packed", "shipped", "cancelled"],
  packed: ["shipped", "cancelled"],
  shipped: ["delivered", "returned"],
  delivered: ["returned"],
  returned: ["refunded"],
  cancelled: [],
  refunded: [],
};

/** Customer / guest may cancel only before shipping (FR-8.3). */
export const CUSTOMER_CANCELLABLE: readonly OrderStatus[] = ["pending_confirmation", "confirmed", "packed"];

/** Paid online, then cancelled: the customer's money has to go back (FR-P.1). Rs. 0 orders owe nothing. */
export const isRefundDue = (o: { status: OrderStatus; paymentStatus: PaymentStatus; grandTotal: number }): boolean =>
  o.status === "cancelled" && o.paymentStatus === "paid" && o.grandTotal > 0;

/** Header carrying the guest order-access token (FR-6.3). Invoice links may use ?token= instead. */
export { ORDER_TOKEN_HEADER } from "./order-token-header";

// ── Checkout ────────────────────────────────────────────────────────────────
const itemsSchema = z
  .array(
    z.object({
      variantId: z.number().int().positive(),
      quantity: z.number().int().min(1).max(CART_MAX_ITEM_QUANTITY),
    }),
  )
  .min(1)
  .max(CART_MAX_LINES);

/**
 * POST /api/checkout/quote — server totals for the checkout summary, plus whether COD is
 * available for this city/phone and why not (D2). Phone is optional (checked once valid).
 */
export const checkoutQuoteRequestSchema = z.object({
  items: itemsSchema,
  cityId: z.number().int().positive().nullable().optional(),
  phone: z.string().trim().max(20).nullable().optional(),
  couponCode: z.string().trim().max(64).nullable().optional(),
});
export type CheckoutQuoteRequestInput = z.input<typeof checkoutQuoteRequestSchema>;

export const COD_BLOCK_REASONS = [
  "COD_DISABLED", // payments.cod.enabled = false
  "COD_MAX_VALUE", // grand total above cod.max_order_value
  "COD_CITY", // cities.cod_enabled = false
  "COD_PRODUCT", // an item has products.cod_disabled
  "COD_PHONE_BLOCKED", // phone in phone_blacklist (D2)
] as const;
export type CodBlockReason = (typeof COD_BLOCK_REASONS)[number];

export interface PaymentOption {
  method: PaymentMethod;
  available: boolean;
  /** Friendly English explanation when not available (shown under the option). */
  reason: string | null;
  reasonCode: CodBlockReason | null;
}

export interface CheckoutQuoteResult {
  quote: CartQuoteResult;
  /** Only COD in Phase 7; JazzCash / Easypaisa arrive in Stage 3. */
  paymentOptions: PaymentOption[];
}

/**
 * POST /api/checkout/orders — create the order. Prices, totals and stock come only from the
 * server (FR-5.5, NFR-15); unknown fields (e.g. client prices) are stripped.
 * `idempotencyKey` is a client UUID kept for one checkout attempt: a retry with the same key
 * returns the same order (and the same token) instead of creating a second one.
 */
export const placeOrderRequestSchema = z
  .object({
    idempotencyKey: z.string().trim().min(16).max(64),
    items: itemsSchema,
    addressId: z.number().int().positive().optional().nullable(),
    customerName: z.string().trim().min(2, "Enter your full name.").max(80).optional(),
    phone: pkMobileSchema.optional(),
    alternatePhone: z.union([pkMobileSchema, z.literal("")]).optional().nullable(),
    email: z.union([z.email("Enter a valid email address.").max(120), z.literal("")]).optional().nullable(),
    cityId: z.number().int().positive({ message: "Choose your city." }).optional(),
    area: z.string().trim().max(120).optional().nullable(),
    addressLine: z.string().trim().min(5, "Enter your street address (house, street, block).").max(300).optional(),
    landmark: z.string().trim().max(160).optional().nullable(),
    notes: z.string().trim().max(500).optional().nullable(),
    couponCode: z.string().trim().max(64).optional().nullable(),
    paymentMethod: z.enum(["cod", "jazzcash", "easypaisa"]),
    pushEndpoint: z.url().max(2000).refine(isSafePushEndpoint, "Invalid push endpoint.").nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.addressId) {
      if (!data.customerName) {
        ctx.addIssue({ code: "custom", path: ["customerName"], message: "Enter your full name." });
      }
      if (!data.phone) {
        ctx.addIssue({
          code: "custom",
          path: ["phone"],
          message: "Enter a valid Pakistani mobile number, e.g. +92 300 1234567",
        });
      }
      if (!data.cityId) {
        ctx.addIssue({ code: "custom", path: ["cityId"], message: "Choose your city." });
      }
      if (!data.area || data.area.trim().length < 2) {
        ctx.addIssue({
          code: "custom",
          path: ["area"],
          message: "Select or enter your area / town.",
        });
      }
      if (!data.addressLine) {
        ctx.addIssue({
          code: "custom",
          path: ["addressLine"],
          message: "Enter your street address (house, street, block).",
        });
      }
    }
  });
export type PlaceOrderRequestInput = z.input<typeof placeOrderRequestSchema>;
export type PlaceOrderRequest = z.output<typeof placeOrderRequestSchema>;

export interface PlaceOrderResult {
  orderNumber: string;
  /** Raw guest access token; only its sha256 is stored. Save it in localStorage (FR-6.3). */
  token: string;
  status: OrderStatus;
  grandTotal: number;
  /** For online methods (Stage 3). Always null for COD. */
  redirectUrl: string | null;
}

/**
 * Error codes POST /api/checkout/orders can return (shape { error: { code, message, fields? } }):
 * 422 VALIDATION_ERROR (fields), 409 STOCK_CHANGED (stock no longer enough; message names the
 * item), 409 ITEM_UNAVAILABLE, 422 PAYMENT_METHOD_UNAVAILABLE (+ one of COD_BLOCK_REASONS in
 * message), 422 CITY_INVALID, 429 RATE_LIMITED.
 */
export const CHECKOUT_ERROR_CODES = [
  "VALIDATION_ERROR",
  "STOCK_CHANGED",
  "ITEM_UNAVAILABLE",
  "PAYMENT_METHOD_UNAVAILABLE",
  "CITY_INVALID",
  "INVALID_COUPON",
  "COUPON_EXHAUSTED",
  "RATE_LIMITED",
] as const;

// ── Cities (GET /api/store/cities) ──────────────────────────────────────────
export interface StoreCity {
  id: number;
  name: string;
  province: string;
  codEnabled: boolean;
}
export interface StoreCitiesResult {
  cities: StoreCity[];
}

// ── Guest orders ────────────────────────────────────────────────────────────
/** What the browser keeps in localStorage key `zw.recentOrders` (newest first, max 20). */
export interface RecentOrderRef {
  number: string;
  token: string;
  placedAt: number;
}

/** POST /api/orders/recent */
export const recentOrdersRequestSchema = z.object({
  orders: z
    .array(z.object({ number: z.string().trim().min(1).max(20), token: z.string().trim().min(16).max(128) }))
    .max(20),
});
export type RecentOrdersRequestInput = z.input<typeof recentOrdersRequestSchema>;

export interface OrderSummary {
  orderNumber: string;
  status: OrderStatus;
  statusLabel: string;
  paymentMethod: PaymentMethod;
  grandTotal: number;
  itemCount: number;
  firstItemName: string;
  firstItemImage: StorefrontProductImage | null;
  createdAt: number;
}
/** Unknown numbers or bad tokens are silently left out. */
export interface RecentOrdersResult {
  orders: OrderSummary[];
}

/** POST /api/orders/lookup (rate-limited) — order number + phone → token (FR-8.4). */
export const orderLookupRequestSchema = z.object({
  orderNumber: z.string().trim().min(1, "Enter your order number.").max(20),
  phone: pkMobileSchema,
});
export type OrderLookupRequestInput = z.input<typeof orderLookupRequestSchema>;
/** 404 ORDER_NOT_FOUND with one generic message when number/phone don't match (no hints). */
export interface OrderLookupResult {
  orderNumber: string;
  token: string;
}

/** GET /api/orders/:number with X-Order-Token. 404 ORDER_NOT_FOUND for unknown or bad token. */
export interface OrderDetailItem {
  id: number;
  productId: number | null;
  variantId: number | null;
  productName: string;
  variantLabel: string;
  sku: string;
  image: StorefrontProductImage | null;
  /** Link back to the product, null if it no longer exists. */
  productUrl: string | null;
  unitPrice: number;
  listPrice: number;
  quantity: number;
  lineTotal: number;
  gstPercent: number;
  lineTax: number;
}

export interface OrderHistoryEntry {
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  toStatusLabel: string;
  note: string | null;
  createdAt: number;
}

export interface OrderDetail {
  orderNumber: string;
  status: OrderStatus;
  statusLabel: string;
  paymentMethod: PaymentMethod;
  paymentMethodLabel: string;
  paymentStatus: PaymentStatus;
  customerName: string;
  phone: string;
  alternatePhone: string | null;
  email: string | null;
  cityName: string;
  province: string;
  area: string | null;
  addressLine: string;
  landmark: string | null;
  notes: string | null;
  items: OrderDetailItem[];
  subtotal: number;
  discountTotal: number;
  couponCode: string | null;
  deliveryFee: number;
  taxTotal: number;
  grandTotal: number;
  pricesIncludeTax: boolean;
  canCancel: boolean;
  /** Leopards tracking arrives in Stage 3; null until then. */
  trackingNumber: string | null;
  trackingUrl: string | null;
  openParcelText: string;
  history: OrderHistoryEntry[];
  createdAt: number;
  cancelledAt: number | null;
  cancelReason: string | null;
  /** The refund already sent for this order, if any. Whether one is still owed: isRefundDue(). */
  refund: { amount: number; sentAt: number } | null;
  deliveredAt: number | null;
  /** FR-R.4: return/exchange window and the newest request. */
  returns: OrderReturnInfo;
  /** Relative URL including ?token=, for a plain download link. */
  invoiceUrl: string;
}

/** POST /api/orders/:number/cancel with X-Order-Token. 409 ORDER_NOT_CANCELLABLE after shipping. */
export const cancelOrderRequestSchema = z.object({
  reason: z.string().trim().max(300).optional().nullable(),
});
export type CancelOrderRequestInput = z.input<typeof cancelOrderRequestSchema>;
export interface CancelOrderResult {
  order: OrderDetail;
}

// GET /api/orders/:number/invoice.pdf?token=… → application/pdf (Content-Disposition attachment,
// filename "zain-wear-invoice-<number>.pdf"), with a per-line GST breakdown (D10, FR-T.2).
