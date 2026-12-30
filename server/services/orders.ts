import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { and, asc, eq, inArray, isNull, lt, or, sql, sum } from "drizzle-orm";
import { t } from "@/i18n";
import type { CartQuoteResult } from "@/shared/cart";
import { sortStoreCities } from "@/shared/city-order";
import { imageSources } from "@/shared/images";
import { formatPKR } from "@/shared/money";
import {
  CUSTOMER_CANCELLABLE,
  ORDER_TRANSITIONS,
  type CheckoutQuoteRequestInput,
  type CheckoutQuoteResult,
  type CodBlockReason,
  type OrderActorType,
  type OrderDetail,
  type OrderStatus,
  type OrderSummary,
  type PaymentOption,
  type PlaceOrderRequest,
  type PlaceOrderResult,
  type RecentOrdersResult,
} from "@/shared/orders";
import { normalizePkMobile } from "@/shared/phone";
import type { PaymentMethod } from "@/shared/settings";
import type { StorefrontProductImage } from "@/shared/storefront";
import type { AuthenticatedUser } from "../auth/middleware";
import type { Conn, DB } from "../db/client";
import {
  addresses,
  categories,
  cities,
  couponRedemptions,
  coupons,
  orderItems,
  orders,
  orderStatusHistory,
  payments,
  phoneBlacklist,
  productImages,
  products,
  productVariants,
  refunds,
  user,
} from "../db/schema";
import { parseEncryptionKey } from "../lib/crypto";
import { env } from "../lib/env";
import { AppError, conflict, notFound } from "../lib/errors";
import { logActivity } from "./activity-log";
import { removeCartVariants } from "./customer-cart";
import { buildOrderPurchaseCapiPayload, enqueueMetaCapiEvent, getMetaCapiConfig, type MetaCapiJobPayload } from "./meta-capi";
import { notifyOrderStatus } from "./notifications";
import { linkEndpointToOrder } from "./push";
import { getGateway } from "../payments";
import { getQueue } from "../queue";
import { UNPAID_ORDER_TTL_MS } from "@/shared/payments";
import { quoteCart } from "./pricing";
import { orderReturnInfo } from "./returns";
import { getSettings } from "./settings";
import { changeStock, InsufficientStockError } from "./stock";

/** Payload of the `orders.expire_unpaid` job (D1). */
export interface ExpireUnpaidPayload {
  orderId: number;
  /** When the order falls due; the queue never runs the job earlier. */
  dueAt: number;
}

// Orders: COD checkout, guest access, status transitions, cancel (FR-5.5, FR-6.*, FR-8.*, FR-C.1,
// FR-T.1, D2, D10, NFR-15). Prices, stock and COD rules are decided here only.

type Order = typeof orders.$inferSelect;

export const FIRST_ORDER_NUMBER = 10001;

export const statusLabel = (s: OrderStatus) => t(`orders.server.status.${s}`);
export const paymentMethodLabel = (m: PaymentMethod) => t(`orders.server.payment.${m}`);

export const orderNotFound = () => new AppError(404, "ORDER_NOT_FOUND", t("orders.server.notFound"));

// ── Guest access token (FR-6.3) ─────────────────────────────────────────────
function tokenKey(): Buffer {
  // A separate key derived from APP_ENCRYPTION_KEY, so the AES key itself never signs anything.
  return createHmac("sha256", parseEncryptionKey(env().encryptionKey)).update("zw:order-token-key:v1").digest();
}

export function orderToken(orderNumber: string, idempotencyKey: string): string {
  return createHmac("sha256", tokenKey()).update(`order-token:${orderNumber}:${idempotencyKey}`).digest("base64url");
}

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

/** guest_token_hash for an order created with this number and idempotency key. */
export const guestTokenHashFor = (orderNumber: string, idempotencyKey: string) => sha256(orderToken(orderNumber, idempotencyKey));

function tokenMatches(order: Pick<Order, "guestTokenHash">, token: string | null | undefined): boolean {
  if (!token || !order.guestTokenHash) return false;
  const a = Buffer.from(sha256(token), "hex");
  const b = Buffer.from(order.guestTokenHash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

function tokenFor(order: Order): string {
  return order.idempotencyKey ? orderToken(order.orderNumber, order.idempotencyKey) : "";
}

function userOwnsOrder(order: Pick<Order, "userId" | "phone">, user: AuthenticatedUser | null | undefined): boolean {
  if (!user) return false;
  if (order.userId && order.userId === user.id) return true;
  if (user.phoneNumberVerified && user.phoneNumber && order.phone === user.phoneNumber) return true;
  return false;
}

/** Loads an order by number and checks guest token OR authenticated customer ownership. */
export function getOrderForViewer(
  db: Conn,
  orderNumber: string,
  viewer: { token?: string | null; user?: AuthenticatedUser | null },
): Order {
  const order = db.select().from(orders).where(eq(orders.orderNumber, orderNumber)).get();
  if (!order) throw orderNotFound();
  if (tokenMatches(order, viewer.token) || userOwnsOrder(order, viewer.user)) {
    return order;
  }
  throw orderNotFound();
}

/** Loads an order by number and checks the guest token. Unknown number and bad token look the same. */
export function getOrderForGuest(db: Conn, orderNumber: string, token: string | null | undefined): Order {
  return getOrderForViewer(db, orderNumber, { token });
}

// ── COD rules (D2, FR-C.*) ───────────────────────────────────────────────────
type CityRow = typeof cities.$inferSelect;

export function codBlockMessage(reason: CodBlockReason, ctx: { maxValue?: number | null; city?: string } = {}): string {
  if (reason === "COD_MAX_VALUE") return t("orders.server.cod.COD_MAX_VALUE", { amount: formatPKR(ctx.maxValue ?? 0) });
  if (reason === "COD_CITY") return t("orders.server.cod.COD_CITY", { city: ctx.city ?? "" });
  return t(`orders.server.cod.${reason}`);
}

export function codOption(
  db: Conn,
  input: { quote: CartQuoteResult; city: CityRow | null; phone: string | null },
): PaymentOption {
  return codCheck(db, {
    hasCodDisabledItem: input.quote.lines.some((l) => l.codDisabled && l.quantity > 0),
    city: input.city,
    grandTotal: input.quote.grandTotal,
    phone: input.phone,
  });
}

/** COD rules (FR-6.3, D2) from plain facts, so a placed order can be re-checked when switching to COD (FR-P.3). */
export function codCheck(
  db: Conn,
  input: { hasCodDisabledItem: boolean; city: Pick<CityRow, "name" | "codEnabled"> | null; grandTotal: number; phone: string | null },
): PaymentOption {
  const s = getSettings(db, ["payments.cod.enabled", "cod.max_order_value"]);
  const maxValue = s["cod.max_order_value"];
  let reason: CodBlockReason | null = null;
  if (!s["payments.cod.enabled"]) reason = "COD_DISABLED";
  else if (input.hasCodDisabledItem) reason = "COD_PRODUCT";
  else if (input.city && !input.city.codEnabled) reason = "COD_CITY";
  else if (maxValue !== null && input.grandTotal > maxValue) reason = "COD_MAX_VALUE";
  else if (input.phone && db.select({ p: phoneBlacklist.phone }).from(phoneBlacklist).where(eq(phoneBlacklist.phone, input.phone)).get())
    reason = "COD_PHONE_BLOCKED";
  return {
    method: "cod",
    available: reason === null,
    reason: reason ? codBlockMessage(reason, { maxValue, city: input.city?.name }) : null,
    reasonCode: reason,
  };
}

function activeCity(db: Conn, cityId: number | null | undefined): CityRow | null {
  if (!cityId) return null;
  return db.select().from(cities).where(and(eq(cities.id, cityId), eq(cities.isActive, true))).get() ?? null;
}

export function listStoreCities(db: Conn) {
  const rows = db
    .select({ id: cities.id, name: cities.name, province: cities.province, codEnabled: cities.codEnabled })
    .from(cities)
    .where(eq(cities.isActive, true))
    .orderBy(asc(cities.sortOrder), asc(cities.name))
    .all();
  return { cities: sortStoreCities(rows) };
}

/** POST /api/checkout/quote: server totals + payment availability. Unknown city / partial phone are ignored. */
export function checkoutQuote(
  db: DB,
  input: CheckoutQuoteRequestInput,
  now = Date.now(),
  ctx: { userId?: string | null } = {},
): CheckoutQuoteResult {
  const phone = input.phone ? normalizePkMobile(input.phone) : null;
  const quote = quoteCart(
    db,
    { items: input.items, couponCode: input.couponCode, cityId: input.cityId },
    now,
    { userId: ctx.userId, phone },
  );
  const city = activeCity(db, input.cityId);
  const s = getSettings(db, ["payments.jazzcash.enabled", "payments.easypaisa.enabled"]);
  const jazzcashEnabled = Boolean(s["payments.jazzcash.enabled"]) && getGateway(db, "jazzcash") !== null;
  const easypaisaEnabled = Boolean(s["payments.easypaisa.enabled"]) && getGateway(db, "easypaisa") !== null;
  return {
    quote,
    paymentOptions: [
      codOption(db, { quote, city, phone }),
      {
        method: "jazzcash",
        available: jazzcashEnabled,
        reason: jazzcashEnabled ? null : t("orders.server.methodUnavailable", { method: paymentMethodLabel("jazzcash") }),
        reasonCode: null,
      },
      {
        method: "easypaisa",
        available: easypaisaEnabled,
        reason: easypaisaEnabled ? null : t("orders.server.methodUnavailable", { method: paymentMethodLabel("easypaisa") }),
        reasonCode: null,
      },
    ],
  };
}

// ── Place order (FR-5.5, FR-6, FR-6.1–6.3) ──────────────────────────────────
export interface OrderRequestMeta {
  ipAddress?: string | null;
  userAgent?: string | null;
  userId?: string | null;
  fbp?: string | null;
  fbc?: string | null;
  eventSourceUrl?: string | null;
  now?: number;
}

export function nextOrderNumber(tx: Conn): string {
  const row = tx.select({ max: sql<number | null>`max(cast(${orders.orderNumber} as integer))` }).from(orders).get();
  return String(Math.max(FIRST_ORDER_NUMBER - 1, Number(row?.max ?? 0)) + 1);
}

function placed(order: Order): PlaceOrderResult {
  return {
    orderNumber: order.orderNumber,
    token: tokenFor(order),
    status: order.status,
    grandTotal: order.grandTotal,
    redirectUrl: order.paymentMethod === "cod" ? null : `/checkout/pay/${order.orderNumber}`,
  };
}

/** A blocked customer can't order, signed in or as a guest with the same phone / email (FR-A4.2). */
function assertNotBlocked(tx: Conn, who: { userId?: string | null; phone: string; email?: string | null }): void {
  const matches = [eq(user.phoneNumber, who.phone)];
  if (who.userId) matches.push(eq(user.id, who.userId));
  if (who.email) matches.push(eq(user.email, who.email.trim().toLowerCase()));
  const blocked = tx
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.banned, true), or(...matches)))
    .get();
  if (blocked) throw new AppError(403, "CUSTOMER_BLOCKED", t("orders.server.customerBlocked"));
}

export function placeOrder(db: DB, input: PlaceOrderRequest, meta: OrderRequestMeta = {}): PlaceOrderResult {
  // IMMEDIATE: take the write lock before reading stock/prices so a concurrent writer (worker) cannot
  // invalidate the read snapshot (SQLITE_BUSY_SNAPSHOT); busy_timeout then queues instead of failing.
  const now = meta.now ?? Date.now();
  let purchaseCapi: MetaCapiJobPayload | null = null;
  const result = db.transaction((tx) => {
    // Idempotent retry: same key → same order and token ONLY when caller & phone match
    // and never for staff-created replacement orders (prevents IDOR token disclosure).
    const existing = tx.select().from(orders).where(eq(orders.idempotencyKey, input.idempotencyKey)).get();
    if (existing) {
      let savedPhone: string | null = null;
      if (input.addressId && meta.userId) {
        savedPhone =
          tx
            .select({ phone: addresses.phone })
            .from(addresses)
            .where(and(eq(addresses.id, input.addressId), eq(addresses.userId, meta.userId)))
            .get()?.phone ?? null;
      }
      const callerPhone = input.phone ?? savedPhone;
      const ownerMatches = (existing.userId ?? null) === (meta.userId ?? null);
      const phoneMatches = callerPhone !== null && existing.phone === callerPhone;
      if (existing.replacementForOrderId !== null || !ownerMatches || !phoneMatches) {
        throw conflict("IDEMPOTENCY_CONFLICT", t("orders.server.idempotencyConflict"));
      }
      return placed(existing);
    }

    let savedAddr: typeof addresses.$inferSelect | undefined;
    if (input.addressId) {
      if (!meta.userId) {
        throw new AppError(401, "UNAUTHENTICATED", "Please sign in to use a saved address.");
      }
      savedAddr = tx
        .select()
        .from(addresses)
        .where(and(eq(addresses.id, input.addressId), eq(addresses.userId, meta.userId)))
        .get();
      if (!savedAddr) {
        throw notFound("That saved address was not found.");
      }
    }

    const customerName = input.customerName ?? savedAddr?.fullName ?? "";
    const phone = input.phone ?? savedAddr?.phone ?? "";
    const cityId = input.cityId ?? savedAddr?.cityId ?? 0;
    const addressLine = input.addressLine ?? savedAddr?.addressLine ?? "";

    if (input.paymentMethod !== "cod") {
      const s = getSettings(tx, ["payments.jazzcash.enabled", "payments.easypaisa.enabled"]);
      const enabled = s[`payments.${input.paymentMethod}.enabled`] && getGateway(tx, input.paymentMethod) !== null;
      if (!enabled) {
        throw new AppError(422, "PAYMENT_METHOD_UNAVAILABLE", t("orders.server.methodUnavailable", { method: paymentMethodLabel(input.paymentMethod) }), {
          paymentMethod: [t("orders.server.methodUnavailable", { method: paymentMethodLabel(input.paymentMethod) })],
        });
      }
    }

    assertNotBlocked(tx, { userId: meta.userId, phone, email: input.email });

    const city = activeCity(tx, cityId);
    if (!city) throw new AppError(422, "CITY_INVALID", t("orders.server.cityInvalid"), { cityId: [t("orders.server.cityInvalid")] });

    // Re-price from the catalog; client prices never reach this point (FR-5.5, NFR-15).
    const quote = quoteCart(
      tx,
      { items: input.items, couponCode: input.couponCode, cityId: city.id },
      now,
      { userId: meta.userId, phone },
    );
    const unavailable = quote.warnings.find((w) => w.code === "UNAVAILABLE");
    if (unavailable) {
      const name = unavailable.productName ?? "An item";
      throw conflict("ITEM_UNAVAILABLE", t("orders.server.itemUnavailable", { name }));
    }
    const short = quote.lines.find((l) => l.quantity < l.requestedQuantity);
    if (short) throw stockChanged(short.productName, short.availableStock);
    if (quote.itemCount === 0) throw new AppError(422, "VALIDATION_ERROR", t("orders.server.emptyBag"), { items: [t("orders.server.emptyBag")] });

    if (input.couponCode && input.couponCode.trim().length > 0 && (quote.couponError || !quote.appliedCoupon)) {
      const msg = quote.couponError ?? t("cart.coupon.error.invalid");
      throw new AppError(422, "INVALID_COUPON", msg, { couponCode: [msg] });
    }

    if (input.paymentMethod === "cod") {
      const cod = codOption(tx, { quote, city, phone });
      if (!cod.available) {
        throw new AppError(422, "PAYMENT_METHOD_UNAVAILABLE", cod.reason!, { paymentMethod: [cod.reason!] });
      }
    }

    if (quote.appliedCoupon) {
      const incremented = tx
        .update(coupons)
        .set({ usedCount: sql`${coupons.usedCount} + 1`, updatedAt: now })
        .where(
          and(
            eq(coupons.id, quote.appliedCoupon.id),
            eq(coupons.isActive, true),
            or(isNull(coupons.usageLimit), lt(coupons.usedCount, coupons.usageLimit)),
          ),
        )
        .returning({ id: coupons.id })
        .get();
      if (!incremented) {
        throw conflict("COUPON_EXHAUSTED", t("cart.coupon.error.limitReached"));
      }
    }

    const orderNumber = nextOrderNumber(tx);
    const token = orderToken(orderNumber, input.idempotencyKey);
    const order = tx
      .insert(orders)
      .values({
        orderNumber,
        userId: meta.userId ?? null,
        guestTokenHash: sha256(token),
        status: "pending_confirmation",
        paymentMethod: input.paymentMethod,
        paymentStatus: "unpaid",
        customerName,
        phone,
        alternatePhone: input.alternatePhone || null,
        email: input.email || null,
        cityId: city.id,
        cityName: city.name,
        province: city.province,
        area: input.area?.trim() || null,
        addressLine,
        landmark: input.landmark?.trim() || null,
        notes: input.notes || null,
        subtotal: quote.subtotal,
        discountTotal: quote.discountTotal,
        deliveryFee: quote.deliveryFee,
        taxTotal: quote.taxTotal,
        grandTotal: quote.grandTotal,
        pricesIncludeTax: quote.pricesIncludeTax,
        couponId: quote.appliedCoupon?.id ?? null,
        couponCode: quote.appliedCoupon?.code ?? null,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent?.slice(0, 300) ?? null,
        idempotencyKey: input.idempotencyKey,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();

    if (quote.appliedCoupon) {
      tx.insert(couponRedemptions)
        .values({
          couponId: quote.appliedCoupon.id,
          orderId: order.id,
          userId: meta.userId ?? null,
          phone,
          discountPaisa: quote.discountTotal,
          createdAt: now,
        })
        .run();
    }

    tx.insert(payments)
      .values({
        orderId: order.id,
        gateway: input.paymentMethod,
        amount: order.grandTotal,
        status: "initiated",
        gatewayRef: null,
        rawPayload: null,
        verifiedAt: null,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const invSettings = getSettings(tx, ["inventory.allow_backorders", "inventory.backorder_threshold"]);
    const allowBackorders = invSettings["inventory.allow_backorders"];
    const backorderThreshold = invSettings["inventory.backorder_threshold"];
    for (const line of quote.lines) {
      tx.insert(orderItems)
        .values({
          orderId: order.id,
          productId: line.productId,
          variantId: line.variantId,
          productName: line.productName,
          variantLabel: line.variantLabel,
          sku: line.sku,
          imageKey: line.image ? imageKeyOf(tx, line.image.id) : null,
          unitPrice: line.unitPrice,
          listPrice: line.listPrice,
          qty: line.quantity,
          lineTotal: line.lineTotal,
          gstPercent: line.gstPercent,
          lineTax: line.lineTax,
        })
        .run();
      // Atomic reserve; a racing buyer who took the last unit makes this throw (FR-5.5).
      try {
        const variantRow = tx
          .select({ stock: productVariants.stock })
          .from(productVariants)
          .where(eq(productVariants.id, line.variantId))
          .get();
        const allowNegative = allowBackorders && (variantRow?.stock ?? 0) <= backorderThreshold;
        changeStock(tx, {
          variantId: line.variantId,
          delta: -line.quantity,
          reason: "order_reserved",
          orderId: order.id,
          now,
          allowNegative,
        });
      } catch (err) {
        if (err instanceof InsufficientStockError) throw stockChanged(line.productName, 0);
        throw err;
      }
    }

    tx.insert(orderStatusHistory)
      .values({
        orderId: order.id,
        fromStatus: null,
        toStatus: "pending_confirmation",
        actorType: meta.userId ? "customer" : "guest",
        actorUserId: meta.userId ?? null,
        actorName: customerName,
        createdAt: now,
      })
      .run();
    // The ordered lines leave the saved cart even if the browser never comes back (FR-5.1).
    if (meta.userId) removeCartVariants(tx, meta.userId, quote.lines.map((l) => l.variantId));
    if (input.pushEndpoint) {
      linkEndpointToOrder(tx, input.pushEndpoint, order.id, order.phone, meta.userId, now);
    }
    notifyOrderStatus(tx, order, "pending_confirmation");
    // NFR-11: COD orders count as a completed Purchase immediately; online orders fire once verified Paid.
    if (order.paymentMethod === "cod" && getMetaCapiConfig(tx)) {
      purchaseCapi = buildOrderPurchaseCapiPayload(
        order,
        quote.lines.map((line) => ({
          productId: line.productId,
          sku: line.sku,
          unitPrice: line.unitPrice,
          qty: line.quantity,
        })),
        { fbp: meta.fbp, fbc: meta.fbc, eventSourceUrl: meta.eventSourceUrl },
        now,
      );
    }
    // D1: an online order still unpaid after 60 minutes is cancelled and its stock released.
    if (order.paymentMethod !== "cod") {
      void getQueue().enqueue<ExpireUnpaidPayload>("orders.expire_unpaid", { orderId: order.id, dueAt: now + UNPAID_ORDER_TTL_MS }, { runAt: now + UNPAID_ORDER_TTL_MS }).catch(() => {});
    }
    return placed(order);
  });
  if (purchaseCapi) enqueueMetaCapiEvent(db, purchaseCapi);
  return result;
}

function stockChanged(name: string, available: number) {
  const message = available > 0 ? t("orders.server.stockChanged", { name, available }) : t("orders.server.outOfStock", { name });
  return conflict("STOCK_CHANGED", message);
}

function imageKeyOf(tx: Conn, imageId: number): string | null {
  return tx.select({ k: productImages.storageKey }).from(productImages).where(eq(productImages.id, imageId)).get()?.k ?? null;
}

// ── Status transitions (FR-A3.2) ────────────────────────────────────────────
export interface OrderActor {
  type: OrderActorType;
  userId?: string | null;
  name?: string | null;
}

export interface TransitionInput {
  orderId: number;
  to: OrderStatus;
  actor: OrderActor;
  note?: string | null;
  contactMethod?: "call" | "whatsapp" | null;
  ipAddress?: string | null;
  now?: number;
}

/**
 * The only writer of orders.status: checks ORDER_TRANSITIONS, sets the matching timestamps,
 * restores stock on cancel, writes order_status_history, logs staff actions, notifies.
 * Runs in its own transaction (a savepoint when called inside one).
 */
export function transition(db: Conn, input: TransitionInput): Order {
  const now = input.now ?? Date.now();
  return db.transaction((tx) => {
    const order = tx.select().from(orders).where(eq(orders.id, input.orderId)).get();
    if (!order) throw orderNotFound();
    const from = order.status;
    if (!ORDER_TRANSITIONS[from].includes(input.to)) {
      throw conflict(
        "INVALID_TRANSITION",
        t("orders.server.invalidTransition", { from: statusLabel(from), to: statusLabel(input.to) }),
      );
    }

    const patch: Partial<typeof orders.$inferInsert> = { status: input.to, updatedAt: now };
    if (input.to === "confirmed") Object.assign(patch, { confirmedAt: now, confirmedVia: input.contactMethod ?? null });
    if (input.to === "shipped") patch.shippedAt = now;
    if (input.to === "delivered") {
      patch.deliveredAt = now;
      if (order.paymentMethod === "cod") patch.paymentStatus = "paid"; // D3
    }
    if (input.to === "returned") patch.returnedAt = now; // restock happens on "received back" (Stage 3)
    if (input.to === "refunded") Object.assign(patch, { refundedAt: now, paymentStatus: "refunded" });
    if (input.to === "cancelled") {
      Object.assign(patch, { cancelledAt: now, cancelReason: input.note ?? null });
      const items = tx.select().from(orderItems).where(eq(orderItems.orderId, order.id)).all();
      for (const item of items) {
        if (!item.variantId || item.qty <= 0) continue;
        try {
          changeStock(tx, { variantId: item.variantId, delta: item.qty, reason: "order_cancelled", orderId: order.id, actorUserId: input.actor.userId ?? null, now });
        } catch (err) {
          if (!(err instanceof AppError && err.status === 404)) throw err; // variant deleted: nothing to restore
        }
      }
      // A cancelled order gives its coupon use back (total and per customer), like its stock (FR-A5.1).
      const redemption = tx.delete(couponRedemptions).where(eq(couponRedemptions.orderId, order.id)).returning({ couponId: couponRedemptions.couponId }).get();
      if (redemption) {
        tx.update(coupons)
          .set({ usedCount: sql`max(${coupons.usedCount} - 1, 0)`, updatedAt: now })
          .where(eq(coupons.id, redemption.couponId))
          .run();
      }
    }

    const updated = tx.update(orders).set(patch).where(and(eq(orders.id, order.id), eq(orders.status, from))).returning().get();
    if (!updated) throw conflict("INVALID_TRANSITION", t("orders.server.invalidTransition", { from: statusLabel(from), to: statusLabel(input.to) }));

    tx.insert(orderStatusHistory)
      .values({
        orderId: order.id,
        fromStatus: from,
        toStatus: input.to,
        note: input.note ?? null,
        contactMethod: input.contactMethod ?? null,
        actorType: input.actor.type,
        actorUserId: input.actor.userId ?? null,
        actorName: input.actor.name ?? null,
        createdAt: now,
      })
      .run();

    if ((input.actor.type === "staff" || input.actor.type === "admin") && input.actor.userId) {
      logActivity(
        tx,
        { id: input.actor.userId, name: input.actor.name ?? "" },
        { action: `order.${input.to}`, entityType: "order", entityId: order.orderNumber, meta: { from, to: input.to, note: input.note ?? null, via: input.contactMethod ?? null }, ipAddress: input.ipAddress },
        now,
      );
    }
    notifyOrderStatus(tx, updated, input.to);
    return updated;
  });
}

/** FR-8.3: guest or owner cancel before shipping; restores stock via transition(). */
export function cancelOrderForViewer(
  db: DB,
  orderNumber: string,
  viewer: { token?: string | null; user?: AuthenticatedUser | null },
  reason?: string | null,
  meta: OrderRequestMeta = {},
) {
  const order = getOrderForViewer(db, orderNumber, viewer);
  if (!CUSTOMER_CANCELLABLE.includes(order.status)) {
    throw conflict("ORDER_NOT_CANCELLABLE", t("orders.server.notCancellable"));
  }
  transition(db, {
    orderId: order.id,
    to: "cancelled",
    actor: {
      type: viewer.user ? "customer" : "guest",
      userId: viewer.user?.id ?? null,
      name: viewer.user?.name ?? order.customerName,
    },
    note: reason || null,
    ipAddress: meta.ipAddress,
    now: meta.now,
  });
  return { order: orderDetail(db, getOrderForViewer(db, orderNumber, viewer)) };
}

export function cancelOrderAsGuest(
  db: DB,
  orderNumber: string,
  token: string | null | undefined,
  reason?: string | null,
  meta: OrderRequestMeta = {},
) {
  return cancelOrderForViewer(db, orderNumber, { token }, reason, meta);
}

// ── Guest reads (FR-6.3, FR-8.2, FR-8.4) ────────────────────────────────────
/** FR-8.4: order number + phone → token. One generic 404 on any mismatch. */
export function lookupOrder(db: Conn, orderNumber: string, phone: string) {
  const order = db.select().from(orders).where(and(eq(orders.orderNumber, orderNumber), eq(orders.phone, phone))).get();
  if (!order || !order.idempotencyKey) throw orderNotFound();
  return { orderNumber: order.orderNumber, token: tokenFor(order) };
}

export function imagesByKey(db: Conn, keys: string[]): Map<string, StorefrontProductImage> {
  const map = new Map<string, StorefrontProductImage>();
  if (!keys.length) return map;
  const rows = db
    .select({ id: productImages.id, key: productImages.storageKey, width: productImages.width, height: productImages.height, alt: productImages.alt })
    .from(productImages)
    .where(and(inArray(productImages.storageKey, keys), eq(productImages.status, "ready")))
    .all();
  for (const r of rows) map.set(r.key, { id: r.id, ...imageSources(r.key, "product"), width: r.width, height: r.height, alt: r.alt });
  return map;
}

export function recentOrders(db: Conn, refs: { number: string; token: string }[]): RecentOrdersResult {
  const numbers = [...new Set(refs.map((r) => r.number))];
  if (!numbers.length) return { orders: [] };
  const rows = db.select().from(orders).where(inArray(orders.orderNumber, numbers)).all();
  const byNumber = new Map(rows.map((o) => [o.orderNumber, o]));
  const seen = new Set<string>();
  const ok: Order[] = [];
  for (const ref of refs) {
    const o = byNumber.get(ref.number);
    if (!o || seen.has(o.orderNumber) || !tokenMatches(o, ref.token)) continue;
    seen.add(o.orderNumber);
    ok.push(o);
  }
  if (!ok.length) return { orders: [] };
  const items = db.select().from(orderItems).where(inArray(orderItems.orderId, ok.map((o) => o.id))).orderBy(asc(orderItems.id)).all();
  const images = imagesByKey(db, items.flatMap((i) => (i.imageKey ? [i.imageKey] : [])));
  const summaries: OrderSummary[] = ok.map((o) => {
    const mine = items.filter((i) => i.orderId === o.id);
    const first = mine[0];
    return {
      orderNumber: o.orderNumber,
      status: o.status,
      statusLabel: statusLabel(o.status),
      paymentMethod: o.paymentMethod,
      grandTotal: o.grandTotal,
      itemCount: mine.reduce((n, i) => n + i.qty, 0),
      firstItemName: first?.productName ?? "",
      firstItemImage: first?.imageKey ? (images.get(first.imageKey) ?? null) : null,
      createdAt: o.createdAt,
    };
  });
  summaries.sort((a, b) => b.createdAt - a.createdAt);
  return { orders: summaries };
}

function refundSent(db: Conn, order: Order): OrderDetail["refund"] {
  if (!order.refundedAt) return null;
  const amount = Number(db.select({ n: sum(refunds.amount) }).from(refunds).where(eq(refunds.orderId, order.id)).get()?.n ?? 0);
  return amount > 0 ? { amount, sentAt: order.refundedAt } : null;
}

export function orderDetail(db: Conn, order: Order): OrderDetail {
  const items = db.select().from(orderItems).where(eq(orderItems.orderId, order.id)).orderBy(asc(orderItems.id)).all();
  const images = imagesByKey(db, items.flatMap((i) => (i.imageKey ? [i.imageKey] : [])));
  const productIds = [...new Set(items.flatMap((i) => (i.productId ? [i.productId] : [])))];
  const urls = new Map<number, string>();
  if (productIds.length) {
    const live = db
      .select({ id: products.id, slug: products.slug, categorySlug: categories.slug })
      .from(products)
      .innerJoin(categories, eq(categories.id, products.categoryId))
      .where(and(inArray(products.id, productIds), isNull(products.deletedAt), eq(products.status, "published"), eq(categories.isActive, true)))
      .all();
    for (const p of live) urls.set(p.id, `/${p.categorySlug}/${p.slug}`);
  }
  const history = db.select().from(orderStatusHistory).where(eq(orderStatusHistory.orderId, order.id)).orderBy(asc(orderStatusHistory.createdAt), asc(orderStatusHistory.id)).all();
  const openParcelSettings = getSettings(db, ["policy.open_parcel_enabled", "policy.open_parcel_text"]);
  const openParcelText = openParcelSettings["policy.open_parcel_enabled"] ? openParcelSettings["policy.open_parcel_text"] : "";

  return {
    orderNumber: order.orderNumber,
    status: order.status,
    statusLabel: statusLabel(order.status),
    paymentMethod: order.paymentMethod,
    paymentMethodLabel: paymentMethodLabel(order.paymentMethod),
    paymentStatus: order.paymentStatus,
    customerName: order.customerName,
    phone: order.phone,
    alternatePhone: order.alternatePhone ?? null,
    email: order.email,
    cityName: order.cityName,
    province: order.province,
    area: order.area ?? null,
    addressLine: order.addressLine,
    landmark: order.landmark ?? null,
    notes: order.notes,
    items: items.map((i) => ({
      id: i.id,
      productId: i.productId,
      variantId: i.variantId,
      productName: i.productName,
      variantLabel: i.variantLabel,
      sku: i.sku,
      image: i.imageKey ? (images.get(i.imageKey) ?? null) : null,
      productUrl: i.productId ? (urls.get(i.productId) ?? null) : null,
      unitPrice: i.unitPrice,
      listPrice: i.listPrice,
      quantity: i.qty,
      lineTotal: i.lineTotal,
      gstPercent: i.gstPercent,
      lineTax: i.lineTax,
    })),
    subtotal: order.subtotal,
    discountTotal: order.discountTotal,
    couponCode: order.couponCode ?? null,
    deliveryFee: order.deliveryFee,
    taxTotal: order.taxTotal,
    grandTotal: order.grandTotal,
    pricesIncludeTax: order.pricesIncludeTax,
    canCancel: CUSTOMER_CANCELLABLE.includes(order.status),
    trackingNumber: null,
    trackingUrl: null,
    openParcelText,
    history: history.map((h) => ({ fromStatus: h.fromStatus, toStatus: h.toStatus, toStatusLabel: statusLabel(h.toStatus), note: h.note, createdAt: h.createdAt })),
    createdAt: order.createdAt,
    cancelledAt: order.cancelledAt,
    cancelReason: order.cancelReason,
    refund: refundSent(db, order),
    deliveredAt: order.deliveredAt,
    returns: orderReturnInfo(db, order),
    invoiceUrl: `/api/orders/${encodeURIComponent(order.orderNumber)}/invoice.pdf`,
  };
}
