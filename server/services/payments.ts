import { randomBytes } from "node:crypto";
import { and, desc, eq, inArray, lt, ne } from "drizzle-orm";
import { t } from "@/i18n";
import type { OrderDetail } from "@/shared/orders";
import {
  ONLINE_PAYMENT_METHODS,
  UNPAID_ORDER_TTL_MS,
  type OnlinePaymentMethod,
  type PaymentAttemptResult,
  type PaymentMethodChoice,
  type PaymentPageState,
  type PayOrderRequestInput,
  type PayOrderResult,
} from "@/shared/payments";
import type { AuthenticatedUser } from "../auth/middleware";
import type { Conn, DB } from "../db/client";
import { cities, orderItems, orders, payments, products } from "../db/schema";
import { env } from "../lib/env";
import { AppError, conflict } from "../lib/errors";
import { getGateway, type GatewayVerdict } from "../payments";
import { buildOrderPurchaseCapiPayload, enqueueMetaCapiEvent, getMetaCapiConfig, type MetaCapiJobPayload } from "./meta-capi";
import { codCheck, getOrderForViewer, orderDetail, paymentMethodLabel, transition } from "./orders";
import { getSettings } from "./settings";

// Online payments (FR-P.1–P.4, D1, D8). Gateways only build forms and verify responses
// (server/payments); this service owns every database change. An order becomes Paid only from a
// verified gateway verdict whose amount matches what we asked for (FR-P.2).

type Order = typeof orders.$inferSelect;
type Viewer = { token?: string | null; user?: AuthenticatedUser | null };

const isOnline = (m: string): m is OnlinePaymentMethod => (ONLINE_PAYMENT_METHODS as readonly string[]).includes(m);

function canPay(order: Order): boolean {
  return isOnline(order.paymentMethod) && order.paymentStatus !== "paid" && order.paymentStatus !== "refunded" && order.status === "pending_confirmation";
}

function codChoiceFor(db: Conn, order: Order): PaymentMethodChoice {
  const city = order.cityId ? (db.select().from(cities).where(eq(cities.id, order.cityId)).get() ?? null) : null;
  const hasCodDisabledItem = !!db
    .select({ id: products.id })
    .from(orderItems)
    .innerJoin(products, eq(products.id, orderItems.productId))
    .where(and(eq(orderItems.orderId, order.id), eq(products.codDisabled, true)))
    .get();
  const cod = codCheck(db, { hasCodDisabledItem, city, grandTotal: order.grandTotal, phone: order.phone });
  return { method: "cod", available: cod.available, reason: cod.reason };
}

function onlineChoice(db: Conn, method: OnlinePaymentMethod): PaymentMethodChoice {
  const enabled = getSettings(db, [`payments.${method}.enabled`])[`payments.${method}.enabled`] && getGateway(db, method) !== null;
  return { method, available: enabled, reason: enabled ? null : t("orders.server.methodUnavailable", { method: paymentMethodLabel(method) }) };
}

function lastAttempt(db: Conn, orderId: number): { result: PaymentAttemptResult; message: string | null } {
  const row = db
    .select()
    .from(payments)
    .where(and(eq(payments.orderId, orderId), inArray(payments.gateway, [...ONLINE_PAYMENT_METHODS])))
    .orderBy(desc(payments.id))
    .get();
  if (!row) return { result: "none", message: null };
  const raw = (row.rawPayload ?? {}) as Record<string, unknown>;
  if (row.status === "paid") return { result: "paid", message: null };
  if (row.status === "failed") return { result: "failed", message: typeof raw.gatewayMessage === "string" ? raw.gatewayMessage : null };
  return { result: raw.verdict === "pending" ? "pending" : "none", message: null };
}

export function paymentPageState(db: Conn, order: Order): PaymentPageState {
  const payable = canPay(order);
  const attempt = lastAttempt(db, order.id);
  return {
    canPay: payable,
    expiresAt: payable ? order.createdAt + UNPAID_ORDER_TTL_MS : null,
    lastAttempt: attempt.result,
    expired: order.status === "cancelled" && order.cancelReason === t("payments.server.expiredNote"),
    lastAttemptMessage: attempt.message,
    choices: payable ? [onlineChoice(db, "jazzcash"), onlineChoice(db, "easypaisa"), codChoiceFor(db, order)] : [],
  };
}

/** GET /api/checkout/orders/:number/pay */
export function getPaymentPage(db: DB, orderNumber: string, viewer: Viewer): { order: OrderDetail; payment: PaymentPageState } {
  const order = getOrderForViewer(db, orderNumber, viewer);
  return { order: orderDetail(db, order), payment: paymentPageState(db, order) };
}

/** Unique per attempt, letters and digits, ≤ 20 characters (JazzCash pp_TxnRefNo limit). */
export function newPaymentRef(orderNumber: string, now: number): string {
  const rand = randomBytes(3).toString("hex");
  const prefix = `T${orderNumber}${now.toString(36)}`.slice(0, 20 - rand.length);
  return `${prefix}${rand}`.toUpperCase();
}

export const gatewayReturnUrl = (method: OnlinePaymentMethod) => `${env().appUrl.replace(/\/$/, "")}/api/payments/${method}/return`;

/** POST /api/checkout/orders/:number/pay: pay online (or again, FR-P.3) or switch to COD. */
export function payOrder(
  db: DB,
  orderNumber: string,
  viewer: Viewer,
  input: PayOrderRequestInput,
  meta: { now?: number; ipAddress?: string | null; userAgent?: string | null; fbp?: string | null; fbc?: string | null; eventSourceUrl?: string | null } = {},
): PayOrderResult {
  const now = meta.now ?? Date.now();
  let purchaseCapi: MetaCapiJobPayload | null = null;
  const result = db.transaction((tx) => {
    const order = getOrderForViewer(tx, orderNumber, viewer);
    if (order.paymentStatus === "paid") throw conflict("ALREADY_PAID", t("payments.server.alreadyPaid"));
    if (!canPay(order)) throw conflict("ORDER_NOT_PAYABLE", t("payments.server.notPayable"));

    if (input.method === "cod") {
      const cod = codChoiceFor(tx, order);
      if (!cod.available) throw new AppError(422, "PAYMENT_METHOD_UNAVAILABLE", cod.reason!, { method: [cod.reason!] });
      tx.update(orders).set({ paymentMethod: "cod", paymentStatus: "unpaid", updatedAt: now }).where(eq(orders.id, order.id)).run();
      tx.insert(payments)
        .values({ orderId: order.id, gateway: "cod", amount: order.grandTotal, status: "initiated", createdAt: now, updatedAt: now })
        .run();
      if (getMetaCapiConfig(tx)) {
        const items = tx
          .select({ productId: orderItems.productId, sku: orderItems.sku, unitPrice: orderItems.unitPrice, qty: orderItems.qty })
          .from(orderItems)
          .where(eq(orderItems.orderId, order.id))
          .all();
        purchaseCapi = buildOrderPurchaseCapiPayload(
          order,
          items,
          { fbp: meta.fbp, fbc: meta.fbc, eventSourceUrl: meta.eventSourceUrl, ipAddress: meta.ipAddress, userAgent: meta.userAgent },
          now,
        );
      }
      return { kind: "cod" } as const;
    }

    const choice = onlineChoice(tx, input.method);
    const gateway = choice.available ? getGateway(tx, input.method) : null;
    if (!gateway) throw new AppError(422, "PAYMENT_METHOD_UNAVAILABLE", choice.reason!, { method: [choice.reason!] });

    const ref = newPaymentRef(order.orderNumber, now);
    if (order.paymentMethod !== input.method) {
      tx.update(orders).set({ paymentMethod: input.method, updatedAt: now }).where(eq(orders.id, order.id)).run();
    }
    tx.insert(payments)
      .values({ orderId: order.id, gateway: input.method, amount: order.grandTotal, status: "initiated", gatewayRef: ref, createdAt: now, updatedAt: now })
      .run();
    const form = gateway.createCheckout({
      ref,
      amountPaisa: order.grandTotal,
      orderNumber: order.orderNumber,
      description: t("payments.server.description", { number: order.orderNumber }),
      phone: order.phone,
      email: order.email,
      returnUrl: gatewayReturnUrl(input.method),
      now,
      expiresAt: order.createdAt + UNPAID_ORDER_TTL_MS,
    });
    return { kind: "redirect", form } as const;
  });
  if (purchaseCapi) enqueueMetaCapiEvent(db, purchaseCapi);
  return result;
}

export interface AppliedVerdict {
  orderNumber: string;
  result: "paid" | "failed" | "pending";
}

/**
 * Records a verified gateway verdict. Idempotent: a duplicate or late callback for a payment that is
 * already Paid changes nothing. Paid only when the charged amount equals the amount we asked for.
 * Returns null when the reference is not one of ours.
 */
export function applyVerdict(db: DB, gateway: OnlinePaymentMethod, verdict: GatewayVerdict, now = Date.now()): AppliedVerdict | null {
  let purchaseCapi: MetaCapiJobPayload | null = null;
  const result = db.transaction((tx) => {
    const payment = tx.select().from(payments).where(and(eq(payments.gateway, gateway), eq(payments.gatewayRef, verdict.ref))).get();
    if (!payment) return null;
    const order = tx.select().from(orders).where(eq(orders.id, payment.orderId)).get();
    if (!order) return null;
    if (payment.status === "paid") return { orderNumber: order.orderNumber, result: "paid" as const };

    let status = verdict.status;
    let message = verdict.gatewayMessage;
    if (status === "paid" && verdict.amountPaisa !== payment.amount) {
      status = "failed";
      message = t("payments.server.amountMismatch");
    }
    const raw = { ...verdict.raw, verdict: status, gatewayMessage: message };

    if (status === "pending") {
      tx.update(payments).set({ rawPayload: raw, updatedAt: now }).where(eq(payments.id, payment.id)).run();
      return { orderNumber: order.orderNumber, result: "pending" as const };
    }
    if (status === "paid") {
      const wasPaid = order.paymentStatus === "paid";
      tx.update(payments).set({ status: "paid", rawPayload: raw, verifiedAt: now, updatedAt: now }).where(eq(payments.id, payment.id)).run();
      // Money that arrives after the 60-minute expiry still marks the order Paid, so staff can see it and refund.
      tx.update(orders).set({ paymentStatus: "paid", paymentMethod: gateway, updatedAt: now }).where(eq(orders.id, order.id)).run();
      if (!wasPaid && getMetaCapiConfig(tx)) {
        const items = tx
          .select({ productId: orderItems.productId, sku: orderItems.sku, unitPrice: orderItems.unitPrice, qty: orderItems.qty })
          .from(orderItems)
          .where(eq(orderItems.orderId, order.id))
          .all();
        purchaseCapi = buildOrderPurchaseCapiPayload(order, items, {}, now);
      }
      return { orderNumber: order.orderNumber, result: "paid" as const };
    }
    tx.update(payments).set({ status: "failed", rawPayload: raw, verifiedAt: now, updatedAt: now }).where(eq(payments.id, payment.id)).run();
    tx.update(orders)
      .set({ paymentStatus: "failed", updatedAt: now })
      .where(and(eq(orders.id, order.id), ne(orders.paymentStatus, "paid")))
      .run();
    return { orderNumber: order.orderNumber, result: "failed" as const };
  });
  if (purchaseCapi) enqueueMetaCapiEvent(db, purchaseCapi);
  return result;
}

/** The order a gateway reference belongs to (for redirecting the browser), or null. */
export function orderNumberForRef(db: Conn, gateway: OnlinePaymentMethod, ref: string | null): string | null {
  if (!ref) return null;
  const row = db
    .select({ number: orders.orderNumber })
    .from(payments)
    .innerJoin(orders, eq(orders.id, payments.orderId))
    .where(and(eq(payments.gateway, gateway), eq(payments.gatewayRef, ref)))
    .get();
  return row?.number ?? null;
}

/**
 * D1: cancels online orders still unpaid 60 minutes after they were placed; transition() puts the
 * stock and any coupon use back. Runs from the `orders.expire_unpaid` job; also sweeps anything overdue.
 */
export function expireUnpaidOrders(db: DB, now = Date.now()): number {
  const overdue = db
    .select({ id: orders.id })
    .from(orders)
    .where(
      and(
        eq(orders.status, "pending_confirmation"),
        inArray(orders.paymentMethod, [...ONLINE_PAYMENT_METHODS]),
        inArray(orders.paymentStatus, ["unpaid", "failed"]),
        lt(orders.createdAt, now - UNPAID_ORDER_TTL_MS + 1),
      ),
    )
    .all();
  let cancelled = 0;
  for (const { id } of overdue) {
    // Re-checked under the write lock: a payment verified a moment ago must win over the expiry.
    const done = db.transaction((tx) => {
      const o = tx.select().from(orders).where(eq(orders.id, id)).get();
      if (!o || o.status !== "pending_confirmation" || !isOnline(o.paymentMethod) || o.paymentStatus === "paid" || o.paymentStatus === "refunded") return false;
      transition(tx, { orderId: id, to: "cancelled", actor: { type: "system", name: "System" }, note: t("payments.server.expiredNote"), now });
      return true;
    });
    if (done) cancelled += 1;
  }
  return cancelled;
}
