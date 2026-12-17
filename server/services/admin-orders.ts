import { and, asc, count, desc, eq, gte, inArray, isNull, lt, ne, or, sql, type SQL } from "drizzle-orm";
import type { z } from "zod";
import { t } from "@/i18n";
import {
  ADMIN_STATUS_TARGETS,
  type adminOrderListQuerySchema,
  type AdminOrderActionResult,
  type AdminOrderDetail,
  type AdminOrderListResult,
  type AdminOrderRow,
  type AdminVariantSearchResult,
  type CustomerStats,
  type editOrderSchema,
} from "@/shared/admin-orders";
import { CART_MAX_ITEM_QUANTITY } from "@/shared/cart";
import { imageSources } from "@/shared/images";
import { ORDER_TRANSITIONS, type OrderStatus } from "@/shared/orders";
import type { StorefrontProductImage } from "@/shared/storefront";
import type { StaffUser } from "../auth/middleware";
import { likePattern, type Conn, type DB } from "../db/client";
import {
  attributes,
  attributeValues,
  cities,
  orderItems,
  orders,
  orderStatusHistory,
  phoneBlacklist,
  productImages,
  products,
  productVariants,
  variantOptionValues,
} from "../db/schema";
import { AppError, conflict } from "../lib/errors";
import { logActivity } from "./activity-log";
import { cityDeliveryFee, loadDeliveryRule } from "./delivery";
import { computeDeliveryQuote, computeLineTax } from "./pricing";
import { adminOrderReturns } from "./returns";
import { changeStock, InsufficientStockError } from "./stock";
import { computeEffectivePrice } from "./storefront-catalog";
import { imagesByKey, orderDetail, orderNotFound, paymentMethodLabel, statusLabel, transition, type OrderActor } from "./orders";

// Admin order management (FR-A3.1, FR-A3.2, FR-A3.4, FR-C.1, FR-C.3). Status changes go through
// orders.transition() only; edits re-price and move stock in one transaction (NFR-15).

type Order = typeof orders.$inferSelect;
type ListQuery = z.output<typeof adminOrderListQuerySchema>;
type EditInput = z.output<typeof editOrderSchema>;
interface Meta {
  ipAddress?: string | null;
  now?: number;
}

const EDITABLE: readonly OrderStatus[] = ["pending_confirmation", "confirmed", "packed"];
const KARACHI_OFFSET_MS = 5 * 60 * 60 * 1000; // PKT = UTC+5, no DST

export const staffActor = (s: StaffUser): OrderActor => ({ type: s.role === "admin" ? "admin" : "staff", userId: s.id, name: s.name });
const lowerStatus = (s: OrderStatus) => statusLabel(s).toLowerCase();
const likeEsc = (col: SQL | typeof orders.customerName, pattern: string) => sql`${col} like ${pattern} escape '\\'`;

/** Start of a YYYY-MM-DD day in Asia/Karachi, as unix ms. */
function karachiDayStart(day: string): number {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d) - KARACHI_OFFSET_MS;
}

function getOrder(db: Conn, id: number): Order {
  const order = db.select().from(orders).where(eq(orders.id, id)).get();
  if (!order) throw orderNotFound();
  return order;
}

const isBlacklisted = sql<number>`exists(select 1 from ${phoneBlacklist} where ${phoneBlacklist.phone} = ${orders.phone})`;

// ── List (FR-A3.1) ──────────────────────────────────────────────────────────
export function pendingOrderCount(db: Conn): number {
  return db.select({ n: count() }).from(orders).where(eq(orders.status, "pending_confirmation")).get()?.n ?? 0;
}

function searchCondition(q: string): SQL | undefined {
  const compact = q.replace(/[\s\-+().]/g, "");
  if (/^\d+$/.test(compact)) {
    // Phones are stored +923XXXXXXXXX: 03… → 923…, 0092… → 92…
    const phoneDigits = compact.startsWith("0092") ? compact.slice(2) : compact.startsWith("0") ? `92${compact.slice(1)}` : compact;
    return or(likeEsc(sql`${orders.orderNumber}`, likePattern(compact, "prefix")), likeEsc(sql`${orders.phone}`, likePattern(phoneDigits)));
  }
  return likeEsc(orders.customerName, likePattern(q));
}

export function listAdminOrders(db: Conn, query: ListQuery): AdminOrderListResult {
  const where: SQL[] = [];
  if (query.queue === "pending") where.push(eq(orders.status, "pending_confirmation"));
  else if (query.status) where.push(eq(orders.status, query.status));
  if (query.paymentMethod) where.push(eq(orders.paymentMethod, query.paymentMethod));
  if (query.cityId) where.push(eq(orders.cityId, query.cityId));
  if (query.from) where.push(gte(orders.createdAt, karachiDayStart(query.from)));
  if (query.to) where.push(lt(orders.createdAt, karachiDayStart(query.to) + 24 * 60 * 60 * 1000));
  if (query.q) {
    const cond = searchCondition(query.q);
    if (cond) where.push(cond);
  }
  const filter = where.length ? and(...where) : undefined;
  const order = query.queue === "pending" ? [asc(orders.createdAt), asc(orders.id)] : [desc(orders.createdAt), desc(orders.id)];

  const rows = db
    .select({
      id: orders.id,
      orderNumber: orders.orderNumber,
      status: orders.status,
      paymentMethod: orders.paymentMethod,
      paymentStatus: orders.paymentStatus,
      customerName: orders.customerName,
      phone: orders.phone,
      cityName: orders.cityName,
      itemCount: sql<number>`(select coalesce(sum(${orderItems.qty}), 0) from ${orderItems} where ${orderItems.orderId} = ${orders.id})`.mapWith(Number),
      grandTotal: orders.grandTotal,
      blacklisted: isBlacklisted.mapWith(Boolean),
      createdAt: orders.createdAt,
    })
    .from(orders)
    .where(filter)
    .orderBy(...order)
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize)
    .all();
  const total = db.select({ n: count() }).from(orders).where(filter).get()?.n ?? 0;
  const list: AdminOrderRow[] = rows.map((r) => ({ ...r, statusLabel: statusLabel(r.status) }));
  return { orders: list, total, page: query.page, pageSize: query.pageSize, pendingCount: pendingOrderCount(db) };
}

// ── Detail (FR-A3.1, FR-A3.2, FR-C.3) ───────────────────────────────────────
export function customerStats(db: Conn, phone: string, excludeOrderId: number): CustomerStats {
  const mine = and(eq(orders.phone, phone), ne(orders.id, excludeOrderId));
  const byStatus = db.select({ status: orders.status, n: count() }).from(orders).where(mine).groupBy(orders.status).all();
  const n = (...s: OrderStatus[]) => byStatus.filter((r) => s.includes(r.status)).reduce((a, r) => a + r.n, 0);
  const recent = db
    .select({ id: orders.id, orderNumber: orders.orderNumber, status: orders.status, grandTotal: orders.grandTotal, createdAt: orders.createdAt })
    .from(orders)
    .where(mine)
    .orderBy(desc(orders.createdAt), desc(orders.id))
    .limit(10)
    .all();
  return {
    pastOrders: byStatus.reduce((a, r) => a + r.n, 0),
    delivered: n("delivered"),
    cancelled: n("cancelled"),
    returned: n("returned", "refunded"),
    recent: recent.map((r) => ({ ...r, statusLabel: statusLabel(r.status) })),
  };
}

export function adminOrderDetail(db: Conn, orderId: number): AdminOrderDetail {
  const order = getOrder(db, orderId);
  const items = db.select().from(orderItems).where(eq(orderItems.orderId, order.id)).orderBy(asc(orderItems.id)).all();
  const images = imagesByKey(db, items.flatMap((i) => (i.imageKey ? [i.imageKey] : [])));
  const variantIds = items.flatMap((i) => (i.variantId ? [i.variantId] : []));
  const stock = new Map<number, number>();
  if (variantIds.length) {
    for (const v of db.select({ id: productVariants.id, stock: productVariants.stock }).from(productVariants).where(inArray(productVariants.id, variantIds)).all())
      stock.set(v.id, v.stock);
  }
  const history = db
    .select()
    .from(orderStatusHistory)
    .where(eq(orderStatusHistory.orderId, order.id))
    .orderBy(asc(orderStatusHistory.createdAt), asc(orderStatusHistory.id))
    .all();
  const blacklist = db.select().from(phoneBlacklist).where(eq(phoneBlacklist.phone, order.phone)).get();
  const open = EDITABLE.includes(order.status);

  return {
    id: order.id,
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
    cityId: order.cityId,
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
      unitPrice: i.unitPrice,
      listPrice: i.listPrice,
      quantity: i.qty,
      lineTotal: i.lineTotal,
      gstPercent: i.gstPercent,
      lineTax: i.lineTax,
      currentStock: i.variantId ? (stock.get(i.variantId) ?? null) : null,
    })),
    subtotal: order.subtotal,
    discountTotal: order.discountTotal,
    deliveryFee: order.deliveryFee,
    taxTotal: order.taxTotal,
    grandTotal: order.grandTotal,
    pricesIncludeTax: order.pricesIncludeTax,
    confirmedVia: order.confirmedVia,
    confirmedAt: order.confirmedAt,
    cancelledAt: order.cancelledAt,
    cancelReason: order.cancelReason,
    shippedAt: order.shippedAt,
    deliveredAt: order.deliveredAt,
    ipAddress: order.ipAddress,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    history: history.map((h) => ({
      id: h.id,
      fromStatus: h.fromStatus,
      toStatus: h.toStatus,
      toStatusLabel: statusLabel(h.toStatus),
      note: h.note,
      contactMethod: h.contactMethod,
      actorType: h.actorType,
      actorName: h.actorName || t("adminOrders.server.system"),
      createdAt: h.createdAt,
    })),
    customer: customerStats(db, order.phone, order.id),
    blacklisted: !!blacklist,
    blacklistReason: blacklist?.reason ?? null,
    canEdit: open,
    canCancel: ORDER_TRANSITIONS[order.status].includes("cancelled"),
    canConfirm: order.status === "pending_confirmation",
    nextStatuses: ADMIN_STATUS_TARGETS.filter((s) => ORDER_TRANSITIONS[order.status].includes(s)),
    whatsappUrl: `https://wa.me/${order.phone.replace(/^\+/, "")}`,
    telUrl: `tel:${order.phone}`,
    invoiceUrl: `/api/admin/orders/${order.id}/invoice.pdf`,
    returns: adminOrderReturns(db, order),
  };
}

/** The customer's invoice data for an order, by id (FR-A3.3 print). */
export const invoiceOrder = (db: Conn, orderId: number) => orderDetail(db, getOrder(db, orderId));

// ── Status actions (FR-C.1, FR-A3.2) ────────────────────────────────────────
const result = (db: Conn, orderId: number): AdminOrderActionResult => ({ order: adminOrderDetail(db, orderId) });

export function confirmOrder(db: DB, actor: StaffUser, orderId: number, input: { via: "call" | "whatsapp"; note?: string | null }, meta: Meta = {}) {
  getOrder(db, orderId);
  transition(db, { orderId, to: "confirmed", actor: staffActor(actor), contactMethod: input.via, note: input.note || null, ipAddress: meta.ipAddress, now: meta.now });
  return result(db, orderId);
}

export function changeOrderStatus(db: DB, actor: StaffUser, orderId: number, input: { to: (typeof ADMIN_STATUS_TARGETS)[number]; note?: string | null }, meta: Meta = {}) {
  transition(db, { orderId, to: input.to, actor: staffActor(actor), note: input.note || null, ipAddress: meta.ipAddress, now: meta.now });
  return result(db, orderId);
}

export function cancelOrderAsStaff(db: DB, actor: StaffUser, orderId: number, input: { reason: string }, meta: Meta = {}) {
  const order = getOrder(db, orderId);
  if (!ORDER_TRANSITIONS[order.status].includes("cancelled")) {
    throw conflict("ORDER_NOT_CANCELLABLE", t("adminOrders.server.notCancellable", { status: lowerStatus(order.status) }));
  }
  transition(db, { orderId, to: "cancelled", actor: staffActor(actor), note: input.reason, ipAddress: meta.ipAddress, now: meta.now });
  return result(db, orderId);
}

// ── Variants (edit page picker + new order lines) ───────────────────────────
export interface VariantSnapshot {
  variantId: number;
  productId: number;
  productName: string;
  variantLabel: string;
  sku: string;
  listPrice: number;
  unitPrice: number;
  gstPercent: number;
  stock: number;
  /** Active variant of a product that isn't deleted. */
  available: boolean;
  imageKey: string | null;
  image: StorefrontProductImage | null;
}

export function variantSnapshots(db: Conn, variantIds: number[], now: number): Map<number, VariantSnapshot> {
  const out = new Map<number, VariantSnapshot>();
  if (!variantIds.length) return out;
  const rows = db
    .select({
      variantId: productVariants.id,
      productId: products.id,
      productName: products.name,
      sku: productVariants.sku,
      variantPrice: productVariants.price,
      variantSalePrice: productVariants.salePrice,
      productPrice: products.price,
      productSalePrice: products.salePrice,
      saleStartsAt: products.saleStartsAt,
      saleEndsAt: products.saleEndsAt,
      gstPercent: products.gstPercent,
      stock: productVariants.stock,
      isActive: productVariants.isActive,
      deletedAt: products.deletedAt,
    })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .where(inArray(productVariants.id, variantIds))
    .all();
  if (!rows.length) return out;

  const labels = new Map<number, string[]>();
  const opts = db
    .select({ variantId: variantOptionValues.variantId, name: attributes.name, value: attributeValues.value })
    .from(variantOptionValues)
    .innerJoin(attributeValues, eq(attributeValues.id, variantOptionValues.attributeValueId))
    .innerJoin(attributes, eq(attributes.id, attributeValues.attributeId))
    .where(inArray(variantOptionValues.variantId, variantIds))
    .orderBy(asc(attributes.sortOrder), asc(attributes.id), asc(attributeValues.sortOrder), asc(attributeValues.id))
    .all();
  for (const o of opts) labels.set(o.variantId, [...(labels.get(o.variantId) ?? []), `${o.name}: ${o.value}`]);

  const productIds = [...new Set(rows.map((r) => r.productId))];
  const firstImage = new Map<number, { key: string; image: StorefrontProductImage }>();
  const imgs = db
    .select({ id: productImages.id, productId: productImages.productId, key: productImages.storageKey, width: productImages.width, height: productImages.height, alt: productImages.alt })
    .from(productImages)
    .where(and(inArray(productImages.productId, productIds), eq(productImages.status, "ready")))
    .orderBy(asc(productImages.sortOrder), asc(productImages.id))
    .all();
  for (const i of imgs) {
    if (!firstImage.has(i.productId))
      firstImage.set(i.productId, { key: i.key, image: { id: i.id, ...imageSources(i.key, "product"), width: i.width, height: i.height, alt: i.alt } });
  }

  for (const r of rows) {
    const price = computeEffectivePrice(
      { price: r.variantPrice ?? r.productPrice, salePrice: r.variantSalePrice ?? r.productSalePrice, saleStartsAt: r.saleStartsAt, saleEndsAt: r.saleEndsAt },
      now,
    );
    const img = firstImage.get(r.productId);
    out.set(r.variantId, {
      variantId: r.variantId,
      productId: r.productId,
      productName: r.productName,
      variantLabel: (labels.get(r.variantId) ?? []).join(" · "),
      sku: r.sku,
      listPrice: price.listPrice,
      unitPrice: price.effectivePrice,
      gstPercent: r.gstPercent ?? 0,
      stock: r.stock,
      available: r.isActive && r.deletedAt === null,
      imageKey: img?.key ?? null,
      image: img?.image ?? null,
    });
  }
  return out;
}

/** GET /api/admin/variants/search: active variants of non-deleted products (published or not). */
export function searchVariants(db: Conn, q: string, limit = 20, now = Date.now()): AdminVariantSearchResult {
  const term = q.trim();
  if (!term) return { variants: [] };
  const pattern = likePattern(term);
  const ids = db
    .select({ id: productVariants.id })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .where(
      and(
        eq(productVariants.isActive, true),
        isNull(products.deletedAt),
        or(likeEsc(sql`${products.name}`, pattern), likeEsc(sql`${productVariants.sku}`, pattern)),
      ),
    )
    .orderBy(asc(products.name), asc(productVariants.sortOrder), asc(productVariants.id))
    .limit(limit)
    .all()
    .map((r) => r.id);
  const snaps = variantSnapshots(db, ids, now);
  return {
    variants: ids.flatMap((id) => {
      const s = snaps.get(id);
      return s
        ? [{ variantId: s.variantId, productId: s.productId, productName: s.productName, variantLabel: s.variantLabel, sku: s.sku, price: s.unitPrice, stock: s.stock, image: s.image }]
        : [];
    }),
  };
}

// ── Edit (FR-A3.4) ──────────────────────────────────────────────────────────
export function editOrder(db: DB, actor: StaffUser, orderId: number, input: EditInput, meta: Meta = {}) {
  const now = meta.now ?? Date.now();
  db.transaction((tx) => {
    const order = getOrder(tx, orderId);
    if (!EDITABLE.includes(order.status)) {
      throw conflict("ORDER_NOT_EDITABLE", t("adminOrders.server.notEditable", { status: lowerStatus(order.status) }));
    }
    const patch: Partial<typeof orders.$inferInsert> = { updatedAt: now };
    const fields: string[] = [];
    const set = <K extends keyof typeof orders.$inferInsert>(key: K, value: (typeof orders.$inferInsert)[K]) => {
      if (order[key as keyof Order] !== value) {
        patch[key] = value;
        fields.push(key);
      }
    };
    if (input.customerName !== undefined) set("customerName", input.customerName);
    if (input.phone !== undefined) set("phone", input.phone);
    if (input.email !== undefined) set("email", input.email || null);
    if (input.addressLine !== undefined) set("addressLine", input.addressLine);
    if (input.notes !== undefined) set("notes", input.notes || null);
    if (input.cityId !== undefined) {
      const city = tx.select().from(cities).where(and(eq(cities.id, input.cityId), eq(cities.isActive, true))).get();
      if (!city) throw new AppError(422, "CITY_INVALID", t("orders.server.cityInvalid"), { cityId: [t("orders.server.cityInvalid")] });
      set("cityId", city.id);
      set("cityName", city.name);
      set("province", city.province);
    }

    const itemChanges: Array<{ sku: string; from: number; to: number }> = [];
    if (input.items) {
      const current = tx.select().from(orderItems).where(eq(orderItems.orderId, order.id)).all();
      const want = new Map<number, number>();
      for (const i of input.items) want.set(i.variantId, Math.min(CART_MAX_ITEM_QUANTITY, (want.get(i.variantId) ?? 0) + i.quantity));
      const existing = new Map(current.flatMap((i) => (i.variantId ? [[i.variantId, i] as const] : [])));
      const newIds = [...want.keys()].filter((id) => !existing.has(id));
      const snaps = variantSnapshots(tx, newIds, now);
      for (const id of newIds) {
        const s = snaps.get(id);
        if (!s?.available) {
          throw conflict("ITEM_UNAVAILABLE", t("adminOrders.server.itemUnavailable", { name: s?.productName ?? `#${id}` }));
        }
      }

      // Stock delta per variant: restores first, then takes; a shortfall rolls everything back.
      const deltas = [...new Set([...existing.keys(), ...want.keys()])]
        .map((id) => {
          const line = existing.get(id);
          return { id, name: line?.productName ?? snaps.get(id)!.productName, sku: line?.sku ?? snaps.get(id)!.sku, from: line?.qty ?? 0, to: want.get(id) ?? 0 };
        })
        .filter((d) => d.from !== d.to)
        .sort((a, b) => b.from - b.to - (a.from - a.to));
      for (const d of deltas) {
        const delta = d.from - d.to;
        itemChanges.push({ sku: d.sku, from: d.from, to: d.to });
        try {
          changeStock(tx, { variantId: d.id, delta, reason: "order_edited", orderId: order.id, actorUserId: actor.id, now });
        } catch (err) {
          if (err instanceof InsufficientStockError) {
            const left = tx.select({ s: productVariants.stock }).from(productVariants).where(eq(productVariants.id, d.id)).get()?.s ?? 0;
            const message =
              left > 0 ? t("adminOrders.server.stockShort", { name: d.name, available: left }) : t("adminOrders.server.outOfStock", { name: d.name });
            throw conflict("STOCK_CHANGED", message);
          }
          if (err instanceof AppError && err.status === 404) {
            if (delta > 0) continue; // variant deleted: nothing to restore
            throw conflict("ITEM_UNAVAILABLE", t("adminOrders.server.itemUnavailable", { name: d.name }));
          }
          throw err;
        }
      }

      for (const line of current) {
        if (!line.variantId) continue;
        const qty = want.get(line.variantId);
        if (qty === undefined) tx.delete(orderItems).where(eq(orderItems.id, line.id)).run();
        else if (qty !== line.qty) {
          const lineTotal = line.unitPrice * qty;
          tx.update(orderItems)
            .set({ qty, lineTotal, lineTax: computeLineTax(lineTotal, line.gstPercent, order.pricesIncludeTax) })
            .where(eq(orderItems.id, line.id))
            .run();
        }
      }
      for (const id of newIds) {
        const s = snaps.get(id)!;
        const qty = want.get(id)!;
        const lineTotal = s.unitPrice * qty;
        tx.insert(orderItems)
          .values({
            orderId: order.id,
            productId: s.productId,
            variantId: s.variantId,
            productName: s.productName,
            variantLabel: s.variantLabel,
            sku: s.sku,
            imageKey: s.imageKey,
            unitPrice: s.unitPrice,
            listPrice: s.listPrice,
            qty,
            lineTotal,
            gstPercent: s.gstPercent,
            lineTax: computeLineTax(lineTotal, s.gstPercent, order.pricesIncludeTax),
          })
          .run();
      }

      if (itemChanges.length) fields.push("items");
    }

    // A new city, new items, or a custom delivery fee change the totals; fixing a name or phone number never does.
    // An order that is already paid keeps its delivery fee when only the city changes (unless admin overrides deliveryFee).
    const cityChanged = fields.includes("cityId");
    const customFeeChanged = input.deliveryFee !== undefined && input.deliveryFee !== order.deliveryFee;
    if (customFeeChanged) fields.push("deliveryFee");
    if (itemChanges.length || customFeeChanged || (cityChanged && order.paymentStatus !== "paid")) {
      // Totals from the stored lines (D6: free delivery uses the subtotal before coupon).
      const lines = tx.select({ lineTotal: orderItems.lineTotal, lineTax: orderItems.lineTax }).from(orderItems).where(eq(orderItems.orderId, order.id)).all();
      const subtotal = lines.reduce((a, l) => a + l.lineTotal, 0);
      const taxTotal = lines.reduce((a, l) => a + l.lineTax, 0);
      // Replacement orders are always delivered free (D5) unless admin explicitly sets a fee.
      const deliveryFee =
        input.deliveryFee !== undefined
          ? input.deliveryFee
          : order.replacementForOrderId
            ? 0
            : computeDeliveryQuote(subtotal, loadDeliveryRule(tx), cityDeliveryFee(tx, input.cityId ?? order.cityId)).fee;
      const grandTotal = Math.max(0, subtotal - order.discountTotal + deliveryFee + (order.pricesIncludeTax ? 0 : taxTotal));
      Object.assign(patch, { subtotal, taxTotal, deliveryFee, grandTotal });
    }

    tx.update(orders).set(patch).where(eq(orders.id, order.id)).run();
    logActivity(
      tx,
      actor,
      { action: "order.edit", entityType: "order", entityId: order.orderNumber, meta: { fields, items: itemChanges }, ipAddress: meta.ipAddress },
      now,
    );
  });
  return result(db, orderId);
}
