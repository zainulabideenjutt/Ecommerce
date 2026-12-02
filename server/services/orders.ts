import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { t } from "@/i18n";
import type { CartQuoteResult } from "@/shared/cart";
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
import type { Conn, DB } from "../db/client";
import {
  categories,
  cities,
  orderItems,
  orders,
  orderStatusHistory,
  phoneBlacklist,
  productImages,
  products,
} from "../db/schema";
import { parseEncryptionKey } from "../lib/crypto";
import { env } from "../lib/env";
import { AppError, conflict } from "../lib/errors";
import { logActivity } from "./activity-log";
import { quoteCart } from "./pricing";
import { getSettings } from "./settings";
import { changeStock, InsufficientStockError } from "./stock";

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

function tokenMatches(order: Pick<Order, "guestTokenHash">, token: string | null | undefined): boolean {
  if (!token || !order.guestTokenHash) return false;
  const a = Buffer.from(sha256(token), "hex");
  const b = Buffer.from(order.guestTokenHash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

function tokenFor(order: Order): string {
  return order.idempotencyKey ? orderToken(order.orderNumber, order.idempotencyKey) : "";
}

/** Loads an order by number and checks the guest token. Unknown number and bad token look the same. */
export function getOrderForGuest(db: Conn, orderNumber: string, token: string | null | undefined): Order {
  const order = db.select().from(orders).where(eq(orders.orderNumber, orderNumber)).get();
  if (!order || !tokenMatches(order, token)) throw orderNotFound();
  return order;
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
  const s = getSettings(db, ["payments.cod.enabled", "cod.max_order_value"]);
  const maxValue = s["cod.max_order_value"];
  let reason: CodBlockReason | null = null;
  if (!s["payments.cod.enabled"]) reason = "COD_DISABLED";
  else if (input.quote.lines.some((l) => l.codDisabled && l.quantity > 0)) reason = "COD_PRODUCT";
  else if (input.city && !input.city.codEnabled) reason = "COD_CITY";
  else if (maxValue !== null && input.quote.grandTotal > maxValue) reason = "COD_MAX_VALUE";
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
  return { cities: rows };
}

/** POST /api/checkout/quote: server totals + COD availability. Unknown city / partial phone are ignored. */
export function checkoutQuote(db: DB, input: CheckoutQuoteRequestInput, now = Date.now()): CheckoutQuoteResult {
  const quote = quoteCart(db, { items: input.items }, now);
  const city = activeCity(db, input.cityId);
  const phone = input.phone ? normalizePkMobile(input.phone) : null;
  return { quote, paymentOptions: [codOption(db, { quote, city, phone })] };
}

// ── Place order (FR-5.5, FR-6, FR-6.1–6.3) ──────────────────────────────────
export interface OrderRequestMeta {
  ipAddress?: string | null;
  userAgent?: string | null;
  now?: number;
}

function nextOrderNumber(tx: Conn): string {
  const row = tx.select({ max: sql<number | null>`max(cast(${orders.orderNumber} as integer))` }).from(orders).get();
  return String(Math.max(FIRST_ORDER_NUMBER - 1, Number(row?.max ?? 0)) + 1);
}

function placed(order: Order): PlaceOrderResult {
  return { orderNumber: order.orderNumber, token: tokenFor(order), status: order.status, grandTotal: order.grandTotal, redirectUrl: null };
}

export function placeOrder(db: DB, input: PlaceOrderRequest, meta: OrderRequestMeta = {}): PlaceOrderResult {
  const now = meta.now ?? Date.now();
  return db.transaction((tx) => {
    // Idempotent retry: same key → same order and token.
    const existing = tx.select().from(orders).where(eq(orders.idempotencyKey, input.idempotencyKey)).get();
    if (existing) return placed(existing);

    if (input.paymentMethod !== "cod") {
      throw new AppError(422, "PAYMENT_METHOD_UNAVAILABLE", t("orders.server.methodUnavailable", { method: paymentMethodLabel(input.paymentMethod) }), {
        paymentMethod: [t("orders.server.methodUnavailable", { method: paymentMethodLabel(input.paymentMethod) })],
      });
    }
    const city = activeCity(tx, input.cityId);
    if (!city) throw new AppError(422, "CITY_INVALID", t("orders.server.cityInvalid"), { cityId: [t("orders.server.cityInvalid")] });

    // Re-price from the catalog; client prices never reach this point (FR-5.5, NFR-15).
    const quote = quoteCart(tx, { items: input.items }, now);
    const unavailable = quote.warnings.find((w) => w.code === "UNAVAILABLE");
    if (unavailable) {
      const name = unavailable.productName ?? "An item";
      throw conflict("ITEM_UNAVAILABLE", t("orders.server.itemUnavailable", { name }));
    }
    const short = quote.lines.find((l) => l.quantity < l.requestedQuantity);
    if (short) throw stockChanged(short.productName, short.availableStock);
    if (quote.itemCount === 0) throw new AppError(422, "VALIDATION_ERROR", t("orders.server.emptyBag"), { items: [t("orders.server.emptyBag")] });

    const cod = codOption(tx, { quote, city, phone: input.phone });
    if (!cod.available) {
      throw new AppError(422, "PAYMENT_METHOD_UNAVAILABLE", cod.reason!, { paymentMethod: [cod.reason!] });
    }

    const orderNumber = nextOrderNumber(tx);
    const token = orderToken(orderNumber, input.idempotencyKey);
    const order = tx
      .insert(orders)
      .values({
        orderNumber,
        guestTokenHash: sha256(token),
        status: "pending_confirmation",
        paymentMethod: "cod",
        paymentStatus: "unpaid",
        customerName: input.customerName,
        phone: input.phone,
        email: input.email || null,
        cityId: city.id,
        cityName: city.name,
        province: city.province,
        addressLine: input.addressLine,
        notes: input.notes || null,
        subtotal: quote.subtotal,
        discountTotal: quote.discountTotal,
        deliveryFee: quote.deliveryFee,
        taxTotal: quote.taxTotal,
        grandTotal: quote.grandTotal,
        pricesIncludeTax: quote.pricesIncludeTax,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent?.slice(0, 300) ?? null,
        idempotencyKey: input.idempotencyKey,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();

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
        changeStock(tx, { variantId: line.variantId, delta: -line.quantity, reason: "order_reserved", orderId: order.id, now });
      } catch (err) {
        if (err instanceof InsufficientStockError) throw stockChanged(line.productName, 0);
        throw err;
      }
    }

    tx.insert(orderStatusHistory)
      .values({ orderId: order.id, fromStatus: null, toStatus: "pending_confirmation", actorType: "guest", actorName: input.customerName, createdAt: now })
      .run();
    notifyOrderStatus(order, "pending_confirmation");
    return { orderNumber, token, status: order.status, grandTotal: order.grandTotal, redirectUrl: null };
  });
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

/** No-op until Phase 11 (WhatsApp + email via Queue). */
export function notifyOrderStatus(_order: Pick<Order, "id" | "orderNumber">, _status: OrderStatus): void {}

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
    notifyOrderStatus(updated, input.to);
    return updated;
  });
}

/** FR-8.3: guest cancel before shipping; restores stock via transition(). */
export function cancelOrderAsGuest(db: DB, orderNumber: string, token: string | null | undefined, reason?: string | null, meta: OrderRequestMeta = {}) {
  const order = getOrderForGuest(db, orderNumber, token);
  if (!CUSTOMER_CANCELLABLE.includes(order.status)) {
    throw conflict("ORDER_NOT_CANCELLABLE", t("orders.server.notCancellable"));
  }
  transition(db, { orderId: order.id, to: "cancelled", actor: { type: "guest", name: order.customerName }, note: reason || null, ipAddress: meta.ipAddress, now: meta.now });
  return { order: orderDetail(db, getOrderForGuest(db, orderNumber, token)) };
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
  const openParcelText = getSettings(db, ["policy.open_parcel_text"])["policy.open_parcel_text"];

  return {
    orderNumber: order.orderNumber,
    status: order.status,
    statusLabel: statusLabel(order.status),
    paymentMethod: order.paymentMethod,
    paymentMethodLabel: paymentMethodLabel(order.paymentMethod),
    paymentStatus: order.paymentStatus,
    customerName: order.customerName,
    phone: order.phone,
    email: order.email,
    cityName: order.cityName,
    province: order.province,
    addressLine: order.addressLine,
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
    invoiceUrl: `/api/orders/${encodeURIComponent(order.orderNumber)}/invoice.pdf?token=${encodeURIComponent(tokenFor(order))}`,
  };
}
