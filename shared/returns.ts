import { z } from "zod";
import { CART_MAX_ITEM_QUANTITY, CART_MAX_LINES } from "./cart";
import type { OrderStatus, PaymentStatus } from "./orders";
import type { StorefrontProductImage } from "./storefront";

// Phase 16 contract: returns, refunds and exchanges (FR-R.2–R.5, FR-A3.5, D3, D5).
// Money is integer paisa, times are unix ms UTC.

export const RETURN_TYPES = ["return", "exchange"] as const;
export type ReturnType = (typeof RETURN_TYPES)[number];

/**
 * requested → approved | rejected. An approved request becomes "received" when its parcel is marked
 * received back on the order, and "completed" once settled (refund saved for a return, replacement
 * order created for an exchange).
 */
export const RETURN_STATUSES = ["requested", "approved", "rejected", "received", "completed"] as const;
export type ReturnStatus = (typeof RETURN_STATUSES)[number];

export const RETURN_REASONS = ["wrong_size", "damaged", "not_as_described", "changed_mind", "other"] as const;
export type ReturnReason = (typeof RETURN_REASONS)[number];

export const REFUND_METHODS = ["jazzcash", "easypaisa", "bank_transfer", "cash"] as const;
export type RefundMethod = (typeof REFUND_METHODS)[number];

/** Default return window in days (admin-set, setting "returns.window_days"). */
export const DEFAULT_RETURN_WINDOW_DAYS = 7;
export const RETURN_PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const DAY_MS = 86_400_000;

// ── Customer (FR-R.4) ───────────────────────────────────────────────────────

/** The newest request on the order, as the customer sees it. */
export interface CustomerReturnRequest {
  id: number;
  type: ReturnType;
  status: ReturnStatus;
  statusLabel: string;
  adminNote: string | null;
  createdAt: number;
}

/** Part of OrderDetail: whether the customer can still ask, and the newest request. */
export interface OrderReturnInfo {
  windowDays: number;
  /** Last moment a request is accepted (deliveredAt + window), null before delivery. */
  deadline: number | null;
  /** Delivered, inside the window, no open or approved request. */
  canRequest: boolean;
  request: CustomerReturnRequest | null;
}

/**
 * POST /api/orders/:number/returns (multipart; X-Order-Token or the owner's session).
 * Field "data" is JSON matching this schema; optional field "photo" is a JPG/PNG/WebP up to 5 MB.
 * 409 RETURN_WINDOW_CLOSED after the window or before delivery, 409 RETURN_ALREADY_REQUESTED when an
 * open or approved request exists. Returns { order: OrderDetail } with 201.
 */
export const returnRequestSchema = z.object({
  type: z.enum(RETURN_TYPES),
  items: z
    .array(z.object({ orderItemId: z.number().int().positive(), quantity: z.number().int().min(1).max(CART_MAX_ITEM_QUANTITY) }))
    .min(1, "Choose at least one item.")
    .max(CART_MAX_LINES),
  reason: z.enum(RETURN_REASONS, { message: "Choose a reason." }),
  details: z.string().trim().max(1000).optional().nullable(),
});
export type ReturnRequestInput = z.input<typeof returnRequestSchema>;

// ── Admin (FR-R.5, FR-A3.5, D5) ─────────────────────────────────────────────

export interface AdminReturnRow {
  id: number;
  orderId: number;
  orderNumber: string;
  customerName: string;
  phone: string;
  type: ReturnType;
  status: ReturnStatus;
  statusLabel: string;
  reason: ReturnReason;
  reasonLabel: string;
  itemCount: number;
  createdAt: number;
}

export const ADMIN_RETURN_TABS = ["requested", "approved", "rejected", "completed", "all"] as const;
export type AdminReturnTab = (typeof ADMIN_RETURN_TABS)[number];

/** GET /api/admin/returns?tab=&q=&page= ("approved" tab includes received). */
export const adminReturnListQuerySchema = z.object({
  tab: z.enum(ADMIN_RETURN_TABS).default("requested"),
  q: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
});
export type AdminReturnListQuery = z.input<typeof adminReturnListQuerySchema>;

export interface AdminReturnListResult {
  rows: AdminReturnRow[];
  total: number;
  page: number;
  pageSize: number;
  counts: { requested: number; approved: number };
  windowDays: number;
}

export interface AdminReturnItem {
  orderItemId: number;
  productName: string;
  variantLabel: string;
  sku: string;
  image: StorefrontProductImage | null;
  unitPrice: number;
  quantity: number;
  orderedQuantity: number;
}

export interface AdminReturnDetail extends AdminReturnRow {
  details: string | null;
  items: AdminReturnItem[];
  /** GET URL for the customer's photo (staff only), null if none. */
  photoUrl: string | null;
  adminNote: string | null;
  decidedByName: string | null;
  decidedAt: number | null;
  orderStatus: OrderStatus;
  orderStatusLabel: string;
  paymentMethodLabel: string;
  paymentStatus: PaymentStatus;
  grandTotal: number;
  deliveredAt: number | null;
  canDecide: boolean;
  /** Approved/received exchange without a replacement order yet. */
  canCreateReplacement: boolean;
  replacementOrder: { id: number; orderNumber: string } | null;
}

/** POST /api/admin/returns/:id/approve | /reject → AdminReturnDetail. 409 RETURN_ALREADY_DECIDED. */
export const returnDecisionSchema = z.object({
  note: z.string().trim().max(500).optional().nullable(),
});
export type ReturnDecisionInput = z.input<typeof returnDecisionSchema>;

/**
 * POST /api/admin/returns/:id/replacement-order (D5) → { orderId, orderNumber } 201.
 * Copies customer and address, Rs. 0 lines, reserves stock, links back via replacement_for_order_id.
 * 409 REPLACEMENT_NOT_ALLOWED (not an approved exchange, or one exists), 409 STOCK_CHANGED.
 */
export const replacementOrderSchema = z.object({
  items: z
    .array(z.object({ variantId: z.number().int().positive(), quantity: z.number().int().min(1).max(CART_MAX_ITEM_QUANTITY) }))
    .min(1, "Add at least one replacement item.")
    .max(CART_MAX_LINES),
});
export type ReplacementOrderInput = z.input<typeof replacementOrderSchema>;
export interface ReplacementOrderResult {
  orderId: number;
  orderNumber: string;
}

/** POST /api/admin/orders/:id/received-back (FR-R.2, FR-A3.5): shipped/delivered → returned, restock once. */
export const receivedBackSchema = z.object({
  note: z.string().trim().max(500).optional().nullable(),
});
export type ReceivedBackInput = z.input<typeof receivedBackSchema>;

/**
 * POST /api/admin/orders/:id/refunds (FR-R.3, FR-A3.5): a paid order that is Returned, or was cancelled
 * before it shipped. Amount 1…refundable. Returned → Refunded; a cancelled order stays Cancelled and its
 * payment becomes Refunded. The customer is notified either way. 409 REFUND_NOT_ALLOWED otherwise.
 */
export const refundSchema = z.object({
  amount: z.number({ message: "Enter the refund amount." }).int().positive("Enter the refund amount."),
  method: z.enum(REFUND_METHODS, { message: "Choose how the money was sent." }),
  referenceNumber: z.string().trim().min(3, "Enter the transaction or reference number.").max(80),
  note: z.string().trim().max(500).optional().nullable(),
});
export type RefundInput = z.input<typeof refundSchema>;

export interface AdminRefund {
  id: number;
  amount: number;
  method: RefundMethod;
  methodLabel: string;
  referenceNumber: string;
  note: string | null;
  createdByName: string | null;
  createdAt: number;
}

/** Added to AdminOrderDetail. */
export interface AdminOrderReturns {
  returnedAt: number | null;
  refundedAt: number | null;
  /** Who marked it received back (from the status history). */
  receivedBackBy: string | null;
  canReceiveBack: boolean;
  /** Why "received back" isn't offered on a delivered order without an approved request. */
  receiveBackBlockedReason: string | null;
  canRefund: boolean;
  amountPaid: number;
  refundable: number;
  /** Amount that matches the returned pieces; the refund form starts with it. */
  suggestedRefund: number;
  refunds: AdminRefund[];
  requests: Array<{ id: number; type: ReturnType; status: ReturnStatus; statusLabel: string; typeLabel: string }>;
  replacementOrders: Array<{ id: number; orderNumber: string }>;
  replacementFor: { id: number; orderNumber: string } | null;
}
