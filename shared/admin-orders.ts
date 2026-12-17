import { z } from "zod";
import type { AdminOrderReturns } from "./returns";
import type { StorefrontProductImage } from "./storefront";
import { CART_MAX_ITEM_QUANTITY, CART_MAX_LINES } from "./cart";
import type { OrderActorType, OrderStatus, PaymentStatus } from "./orders";
import { ORDER_STATUSES } from "./orders";
import { pkMobileSchema } from "./phone";
import type { PaymentMethod } from "./settings";

// Phase 8 contract: admin order management (FR-A3.1, A3.2, A3.4, C.1–C.3, A4.2 blacklist).
// All routes under /api/admin (requireStaff). Permissions: orders read/update for Staff and Admin;
// blacklist add = Staff or Admin, blacklist remove = Admin only. Money in paisa, times unix ms.

// ── List: GET /api/admin/orders ─────────────────────────────────────────────
export const adminOrderListQuerySchema = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
  /** "pending" = the pending-confirmation queue, oldest first. */
  queue: z.literal("pending").optional(),
  paymentMethod: z.enum(["cod", "jazzcash", "easypaisa"]).optional(),
  cityId: z.coerce.number().int().positive().optional(),
  /** Inclusive day range as YYYY-MM-DD in Asia/Karachi. */
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  /** Order number, customer name or phone (any format: 03…, +92…). */
  q: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type AdminOrderListQuery = z.input<typeof adminOrderListQuerySchema>;

export interface AdminOrderRow {
  id: number;
  orderNumber: string;
  status: OrderStatus;
  statusLabel: string;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  customerName: string;
  phone: string;
  cityName: string;
  itemCount: number;
  grandTotal: number;
  /** Phone is on the blacklist. */
  blacklisted: boolean;
  createdAt: number;
}

export interface AdminOrderListResult {
  orders: AdminOrderRow[];
  total: number;
  page: number;
  pageSize: number;
  /** Count of pending_confirmation orders (sidebar badge, queue tab). */
  pendingCount: number;
}

// ── Detail: GET /api/admin/orders/:id ───────────────────────────────────────
export interface AdminOrderItem {
  id: number;
  productId: number | null;
  variantId: number | null;
  productName: string;
  variantLabel: string;
  sku: string;
  image: StorefrontProductImage | null;
  unitPrice: number;
  listPrice: number;
  quantity: number;
  lineTotal: number;
  gstPercent: number;
  lineTax: number;
  /** Current stock of the variant (null if it no longer exists), to guide edits. */
  currentStock: number | null;
}

export interface AdminOrderHistoryEntry {
  id: number;
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  toStatusLabel: string;
  note: string | null;
  contactMethod: "call" | "whatsapp" | null;
  actorType: OrderActorType;
  /** Staff/admin name, customer name for guests, "System" otherwise. */
  actorName: string;
  createdAt: number;
}

/** FR-C.3: what the store knows about this phone number. */
export interface CustomerStats {
  /** Orders with this phone, excluding this one. */
  pastOrders: number;
  delivered: number;
  cancelled: number;
  returned: number;
  /** The 10 most recent other orders with this phone. */
  recent: Array<Pick<AdminOrderRow, "id" | "orderNumber" | "status" | "statusLabel" | "grandTotal" | "createdAt">>;
}

export interface AdminOrderDetail {
  id: number;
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
  cityId: number | null;
  cityName: string;
  province: string;
  area: string | null;
  addressLine: string;
  landmark: string | null;
  notes: string | null;
  items: AdminOrderItem[];
  subtotal: number;
  discountTotal: number;
  deliveryFee: number;
  taxTotal: number;
  grandTotal: number;
  pricesIncludeTax: boolean;
  confirmedVia: "call" | "whatsapp" | null;
  confirmedAt: number | null;
  cancelledAt: number | null;
  cancelReason: string | null;
  shippedAt: number | null;
  deliveredAt: number | null;
  ipAddress: string | null;
  createdAt: number;
  updatedAt: number;
  history: AdminOrderHistoryEntry[];
  customer: CustomerStats;
  blacklisted: boolean;
  blacklistReason: string | null;
  /** Items/address can be edited (status before shipped). */
  canEdit: boolean;
  canCancel: boolean;
  canConfirm: boolean;
  /** Targets POST /status accepts right now (subset of ADMIN_STATUS_TARGETS). */
  nextStatuses: AdminStatusTarget[];
  /** For the WhatsApp button: https://wa.me/92XXXXXXXXXX */
  whatsappUrl: string;
  /** tel:+92… */
  telUrl: string;
  invoiceUrl: string;
  /** FR-A3.5, FR-R.2–R.5: received back, refunds, return requests, replacement links. */
  returns: AdminOrderReturns;
}

// ── Actions ─────────────────────────────────────────────────────────────────
/** POST /api/admin/orders/:id/confirm — only from pending_confirmation (FR-C.1, FR-A3.2). */
export const confirmOrderSchema = z.object({
  via: z.enum(["call", "whatsapp"], { message: "Choose how you reached the customer." }),
  note: z.string().trim().max(500).optional().nullable(),
});
export type ConfirmOrderInput = z.input<typeof confirmOrderSchema>;

/**
 * POST /api/admin/orders/:id/status — the other manual moves in Stage 1. Shipping is manual until
 * Leopards booking (Stage 3); returned/refunded need received-back/refund flows (Stage 3).
 * Moves not allowed by ORDER_TRANSITIONS → 409 INVALID_TRANSITION.
 */
export const ADMIN_STATUS_TARGETS = ["packed", "shipped", "delivered"] as const;
export type AdminStatusTarget = (typeof ADMIN_STATUS_TARGETS)[number];
export const changeOrderStatusSchema = z.object({
  to: z.enum(ADMIN_STATUS_TARGETS),
  note: z.string().trim().max(500).optional().nullable(),
});
export type ChangeOrderStatusInput = z.input<typeof changeOrderStatusSchema>;

/** POST /api/admin/orders/:id/cancel — before shipped; restores stock. 409 ORDER_NOT_CANCELLABLE after. */
export const adminCancelOrderSchema = z.object({
  reason: z.string().trim().min(3, "Say why the order is cancelled.").max(300),
});
export type AdminCancelOrderInput = z.input<typeof adminCancelOrderSchema>;

/**
 * PATCH /api/admin/orders/:id — edit before shipping (FR-A3.4). 409 ORDER_NOT_EDITABLE after.
 * `items` (when given) is the full new list. Lines whose variant was already on the order keep the
 * unit price the customer was charged; new variants take today's price. Stock moves by the delta
 * per variant in the same transaction (reason "order_edited"); not enough stock → 409
 * STOCK_CHANGED naming the item. Totals, GST and delivery fee are recomputed on the server.
 * Writes an activity-log entry (no status history row, status doesn't change).
 */
export const editOrderSchema = z
  .object({
    items: z
      .array(z.object({ variantId: z.number().int().positive(), quantity: z.number().int().min(1).max(CART_MAX_ITEM_QUANTITY) }))
      .min(1, "An order needs at least one item.")
      .max(CART_MAX_LINES)
      .optional(),
    customerName: z.string().trim().min(2, "Enter the customer's full name.").max(80).optional(),
    phone: pkMobileSchema.optional(),
    email: z.union([z.email("Enter a valid email address.").max(120), z.literal("")]).optional().nullable(),
    cityId: z.number().int().positive().optional(),
    addressLine: z.string().trim().min(10, "Enter the full address (house, street, area).").max(300).optional(),
    deliveryFee: z.number().int().min(0, "Delivery fee cannot be negative.").max(10_000_000).optional(),
    notes: z.string().trim().max(500).optional().nullable(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), "Nothing to update");
export type EditOrderInput = z.input<typeof editOrderSchema>;

/** Every action above returns the fresh detail. */
export interface AdminOrderActionResult {
  order: AdminOrderDetail;
}

/** GET /api/admin/variants/search?q= — variant picker for the edit page (published or not). */
export interface AdminVariantOption {
  variantId: number;
  productId: number;
  productName: string;
  variantLabel: string;
  sku: string;
  price: number;
  stock: number;
  image: StorefrontProductImage | null;
}
export interface AdminVariantSearchResult {
  variants: AdminVariantOption[];
}

// GET /api/admin/orders/:id/invoice.pdf → same invoice as the customer's (FR-A3.3 print, FR-T.2).

// ── Blacklist: /api/admin/blacklist ─────────────────────────────────────────
export interface BlacklistEntry {
  phone: string;
  reason: string | null;
  createdByName: string | null;
  createdAt: number;
  /** Orders with this phone that ended returned or cancelled (refused deliveries signal). */
  refusedOrders: number;
  totalOrders: number;
}
/** GET /api/admin/blacklist?q= */
export interface BlacklistResult {
  entries: BlacklistEntry[];
}
/** POST /api/admin/blacklist (Staff or Admin). 409 ALREADY_BLACKLISTED if present. Returns the entry, 201. */
export const addBlacklistSchema = z.object({
  phone: pkMobileSchema,
  reason: z.string().trim().min(3, "Add a short reason.").max(300),
});
export type AddBlacklistInput = z.input<typeof addBlacklistSchema>;
// DELETE /api/admin/blacklist/:phone (Admin only; phone URL-encoded, any format) → 204.
