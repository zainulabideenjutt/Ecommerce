import { randomBytes } from "node:crypto";
import { and, asc, count, desc, eq, inArray, or, sql, sum, type SQL } from "drizzle-orm";
import { t } from "@/i18n";
import type { AdminOrderActionResult } from "@/shared/admin-orders";
import type { OrderStatus } from "@/shared/orders";
import {
  DAY_MS,
  RETURN_PHOTO_MAX_BYTES,
  type AdminOrderReturns,
  type AdminReturnDetail,
  type AdminReturnListResult,
  type AdminReturnRow,
  type OrderReturnInfo,
  type RefundMethod,
  type ReturnReason,
  type ReturnStatus,
  type ReturnType,
  type adminReturnListQuerySchema,
  type refundSchema,
  type replacementOrderSchema,
  type returnRequestSchema,
} from "@/shared/returns";
import type { z } from "zod";
import type { AuthenticatedUser, StaffUser } from "../auth/middleware";
import { likePattern, type Conn, type DB } from "../db/client";
import { orderItems, orders, orderStatusHistory, payments, refunds, returnRequestItems, returnRequests } from "../db/schema";
import { AppError, conflict, notFound, validationError } from "../lib/errors";
import { getQueue, type Queue } from "../queue";
import { drainSoon } from "../queue/drain";
import { getStorage, type Storage } from "../storage";
import { logActivity } from "./activity-log";
import { adminOrderDetail, staffActor, variantSnapshots } from "./admin-orders";
import { imageContentType } from "../lib/image-bytes";
import { detectImageType, type UploadFile } from "./images";
import {
  getOrderForViewer,
  guestTokenHashFor,
  imagesByKey,
  nextOrderNumber,
  orderDetail,
  orderNotFound,
  paymentMethodLabel,
  statusLabel,
  transition,
} from "./orders";
import { notifyOrderStatus } from "./notifications";
import { suggestedRefund } from "./sales";
import { getSetting } from "./settings";
import { changeStock, InsufficientStockError } from "./stock";

// Returns, refunds and exchanges (FR-R.2–R.5, FR-A3.5, D3, D5). Status moves go through
// orders.transition(); stock comes back once, inside the same transaction as the move to Returned.

type Order = typeof orders.$inferSelect;
type ReturnRow = typeof returnRequests.$inferSelect;
interface Meta {
  ipAddress?: string | null;
  now?: number;
}
export interface ReturnDeps {
  storage?: Storage;
  queue?: Queue;
}

const PAGE_SIZE = 20;
/** Requests that block a new one (a rejected request doesn't). */
const ACTIVE: readonly ReturnStatus[] = ["requested", "approved", "received", "completed"];

export const returnStatusLabel = (s: ReturnStatus) => t(`returns.status.${s}`);
export const returnTypeLabel = (s: ReturnType) => t(`returns.type.${s}`);
export const returnReasonLabel = (s: ReturnReason) => t(`returns.reason.${s}`);
export const refundMethodLabel = (m: RefundMethod) => t(`returns.refundMethod.${m}`);

export const returnWindowDays = (conn: Conn) => getSetting(conn, "returns.window_days");

function latestRequest(conn: Conn, orderId: number): ReturnRow | undefined {
  return conn.select().from(returnRequests).where(eq(returnRequests.orderId, orderId)).orderBy(desc(returnRequests.id)).limit(1).get();
}

// ── Customer (FR-R.4) ───────────────────────────────────────────────────────

/** Part of the customer's OrderDetail. */
export function orderReturnInfo(conn: Conn, order: Order, now = Date.now()): OrderReturnInfo {
  const windowDays = returnWindowDays(conn);
  const deadline = order.status === "delivered" && order.deliveredAt ? order.deliveredAt + windowDays * DAY_MS : null;
  const latest = latestRequest(conn, order.id);
  const open = conn
    .select({ id: returnRequests.id })
    .from(returnRequests)
    .where(and(eq(returnRequests.orderId, order.id), inArray(returnRequests.status, ACTIVE)))
    .get();
  return {
    windowDays,
    deadline,
    canRequest: deadline !== null && now <= deadline && !open,
    request: latest
      ? {
          id: latest.id,
          type: latest.type,
          status: latest.status,
          statusLabel: returnStatusLabel(latest.status),
          adminNote: latest.adminNote,
          createdAt: latest.createdAt,
        }
      : null,
  };
}

function checkPhoto(photo: UploadFile): "jpg" | "png" | "webp" | "avif" {
  if (photo.data.byteLength > RETURN_PHOTO_MAX_BYTES) throw validationError({ photo: [t("returns.server.photoTooLarge")] });
  const ext = detectImageType(photo.data);
  if (!ext) throw validationError({ photo: [t("returns.server.photoType")] });
  return ext;
}

/**
 * Customer or guest asks for a return/exchange within the window. The photo is stored under a
 * private key first; the job turns it into a WebP and removes the original.
 */
export async function createReturnRequest(
  db: DB,
  orderNumber: string,
  viewer: { token?: string | null; user?: AuthenticatedUser | null },
  input: z.output<typeof returnRequestSchema>,
  photo: UploadFile | null,
  meta: Meta = {},
  deps: ReturnDeps = {},
) {
  const now = meta.now ?? Date.now();
  const order = getOrderForViewer(db, orderNumber, viewer);
  const ext = photo ? checkPhoto(photo) : null;
  assertCanRequest(db, order, now);
  const items = checkItems(db, order.id, input.items);

  const storage = deps.storage ?? getStorage();
  const name = randomBytes(8).toString("hex");
  const originalKey = ext ? `private/returns/${order.id}/${name}.${ext}` : null;
  if (photo && originalKey) await storage.put(originalKey, photo.data);

  let requestId: number;
  try {
    requestId = db.transaction(
      (tx) => {
        const fresh = tx.select().from(orders).where(eq(orders.id, order.id)).get()!;
        assertCanRequest(tx, fresh, now); // a double submit can't make two requests
        const row = tx
          .insert(returnRequests)
          .values({
            orderId: order.id,
            userId: viewer.user?.id ?? null,
            type: input.type,
            reason: input.reason,
            details: input.details || null,
            photoStorageKey: originalKey,
            status: "requested",
            createdAt: now,
            updatedAt: now,
          })
          .returning({ id: returnRequests.id })
          .get();
        for (const item of items) tx.insert(returnRequestItems).values({ returnRequestId: row.id, orderItemId: item.orderItemId, qty: item.quantity }).run();
        return row.id;
      },
    );
  } catch (err) {
    if (originalKey) await storage.delete(originalKey);
    throw err;
  }

  if (originalKey) {
    await (deps.queue ?? getQueue()).enqueue<ReturnPhotoJobPayload>("image.process", {
      target: "returnPhoto",
      id: requestId,
      originalKey,
      storageKey: `private/returns/${order.id}/${name}`,
    });
    drainSoon();
  }
  return { order: orderDetail(db, getOrderForViewer(db, orderNumber, viewer)) };
}

export interface ReturnPhotoJobPayload {
  target: "returnPhoto";
  id: number;
  originalKey: string;
  storageKey: string;
}

function assertCanRequest(conn: Conn, order: Order, now: number) {
  const info = orderReturnInfo(conn, order, now);
  if (info.deadline === null || now > info.deadline) {
    throw conflict("RETURN_WINDOW_CLOSED", t("returns.server.windowClosed", { days: info.windowDays }));
  }
  if (!info.canRequest) throw conflict("RETURN_ALREADY_REQUESTED", t("returns.server.alreadyRequested"));
}

function checkItems(conn: Conn, orderId: number, requested: Array<{ orderItemId: number; quantity: number }>) {
  const lines = new Map(conn.select().from(orderItems).where(eq(orderItems.orderId, orderId)).all().map((i) => [i.id, i]));
  const merged = new Map<number, number>();
  for (const r of requested) merged.set(r.orderItemId, (merged.get(r.orderItemId) ?? 0) + r.quantity);
  const out: Array<{ orderItemId: number; quantity: number }> = [];
  for (const [orderItemId, quantity] of merged) {
    const line = lines.get(orderItemId);
    if (!line) throw validationError({ items: [t("returns.server.itemNotOnOrder")] });
    if (quantity > line.qty) throw validationError({ items: [t("returns.server.tooMany", { name: line.productName, qty: line.qty })] });
    out.push({ orderItemId, quantity });
  }
  return out;
}

// ── Admin: list and detail (FR-R.5) ─────────────────────────────────────────

const itemCount = sql<number>`(select coalesce(sum(${returnRequestItems.qty}), 0) from ${returnRequestItems} where ${returnRequestItems.returnRequestId} = ${returnRequests.id})`;

function tabCondition(tab: z.output<typeof adminReturnListQuerySchema>["tab"]): SQL | undefined {
  if (tab === "all") return undefined;
  if (tab === "approved") return inArray(returnRequests.status, ["approved", "received"]);
  return eq(returnRequests.status, tab);
}

function toRow(r: { req: ReturnRow; orderNumber: string; customerName: string; phone: string; items: number }): AdminReturnRow {
  return {
    id: r.req.id,
    orderId: r.req.orderId,
    orderNumber: r.orderNumber,
    customerName: r.customerName,
    phone: r.phone,
    type: r.req.type,
    status: r.req.status,
    statusLabel: returnStatusLabel(r.req.status),
    reason: r.req.reason,
    reasonLabel: returnReasonLabel(r.req.reason),
    itemCount: Number(r.items),
    createdAt: r.req.createdAt,
  };
}

export function listAdminReturns(db: Conn, query: z.output<typeof adminReturnListQuerySchema>): AdminReturnListResult {
  const { tab, page } = query;
  const conds: SQL[] = [];
  const tc = tabCondition(tab);
  if (tc) conds.push(tc);
  const q = query.q?.trim().replace(/^#/, "");
  if (q) {
    const digits = q.replace(/\D/g, "");
    const pattern = likePattern(q);
    const phone = digits.length >= 4 ? likePattern(digits.replace(/^0/, ""), "contains", false) : null;
    conds.push(
      or(
        sql`${orders.orderNumber} like ${pattern} escape '\\'`,
        sql`${orders.customerName} like ${pattern} escape '\\'`,
        ...(phone ? [sql`${orders.phone} like ${phone}`] : []),
      )!,
    );
  }
  const where = conds.length ? and(...conds) : undefined;
  const total = db.select({ n: count() }).from(returnRequests).innerJoin(orders, eq(orders.id, returnRequests.orderId)).where(where).get()?.n ?? 0;
  const rows = db
    .select({ req: returnRequests, orderNumber: orders.orderNumber, customerName: orders.customerName, phone: orders.phone, items: itemCount })
    .from(returnRequests)
    .innerJoin(orders, eq(orders.id, returnRequests.orderId))
    .where(where)
    .orderBy(desc(returnRequests.createdAt), desc(returnRequests.id))
    .limit(PAGE_SIZE)
    .offset((page - 1) * PAGE_SIZE)
    .all();
  const countOf = (statuses: ReturnStatus[]) =>
    db.select({ n: count() }).from(returnRequests).where(inArray(returnRequests.status, statuses)).get()?.n ?? 0;
  return {
    rows: rows.map(toRow),
    total,
    page,
    pageSize: PAGE_SIZE,
    counts: { requested: countOf(["requested"]), approved: countOf(["approved", "received"]) },
    windowDays: returnWindowDays(db),
  };
}

function getRequest(conn: Conn, id: number): ReturnRow {
  const row = conn.select().from(returnRequests).where(eq(returnRequests.id, id)).get();
  if (!row) throw notFound(t("returns.server.notFound"));
  return row;
}

export function adminReturnDetail(db: Conn, id: number): AdminReturnDetail {
  const req = getRequest(db, id);
  const order = db.select().from(orders).where(eq(orders.id, req.orderId)).get();
  if (!order) throw orderNotFound();
  const lines = db
    .select({ item: orderItems, qty: returnRequestItems.qty })
    .from(returnRequestItems)
    .innerJoin(orderItems, eq(orderItems.id, returnRequestItems.orderItemId))
    .where(eq(returnRequestItems.returnRequestId, id))
    .orderBy(asc(orderItems.id))
    .all();
  const images = imagesByKey(db, lines.flatMap((l) => (l.item.imageKey ? [l.item.imageKey] : [])));
  const replacement = req.replacementOrderId
    ? (db.select({ id: orders.id, orderNumber: orders.orderNumber }).from(orders).where(eq(orders.id, req.replacementOrderId)).get() ?? null)
    : null;
  return {
    ...toRow({ req, orderNumber: order.orderNumber, customerName: order.customerName, phone: order.phone, items: lines.reduce((n, l) => n + l.qty, 0) }),
    details: req.details,
    items: lines.map((l) => ({
      orderItemId: l.item.id,
      productName: l.item.productName,
      variantLabel: l.item.variantLabel,
      sku: l.item.sku,
      image: l.item.imageKey ? (images.get(l.item.imageKey) ?? null) : null,
      unitPrice: l.item.unitPrice,
      quantity: l.qty,
      orderedQuantity: l.item.qty,
    })),
    photoUrl: req.photoStorageKey ? `/api/admin/returns/${req.id}/photo?v=${encodeURIComponent(req.photoStorageKey.split("/").pop() ?? "")}` : null,
    adminNote: req.adminNote,
    decidedByName: req.decidedByName,
    decidedAt: req.decidedAt,
    orderStatus: order.status,
    orderStatusLabel: statusLabel(order.status),
    paymentMethodLabel: paymentMethodLabel(order.paymentMethod),
    paymentStatus: order.paymentStatus,
    grandTotal: order.grandTotal,
    deliveredAt: order.deliveredAt,
    canDecide: req.status === "requested",
    canCreateReplacement: req.type === "exchange" && (req.status === "approved" || req.status === "received") && !req.replacementOrderId,
    replacementOrder: replacement,
  };
}

// Real image MIME type is sniffed from bytes in returnPhoto().

/** The customer's photo, for staff only (never served from /uploads). */
export async function returnPhoto(db: Conn, id: number, deps: ReturnDeps = {}): Promise<{ data: Uint8Array; contentType: string } | null> {
  const key = getRequest(db, id).photoStorageKey;
  if (!key) return null;
  const data = await (deps.storage ?? getStorage()).get(key);
  if (!data) return null;
  const sniffed = detectImageType(data);
  return { data, contentType: sniffed ? imageContentType(sniffed) : "application/octet-stream" };
}

export function decideReturn(db: DB, actor: StaffUser, id: number, decision: "approved" | "rejected", note: string | null | undefined, meta: Meta = {}) {
  const now = meta.now ?? Date.now();
  db.transaction(
    (tx) => {
      const req = getRequest(tx, id);
      if (req.status !== "requested") throw conflict("RETURN_ALREADY_DECIDED", t("returns.server.alreadyDecided", { status: returnStatusLabel(req.status).toLowerCase() }));
      tx.update(returnRequests)
        .set({ status: decision, adminNote: note || null, decidedBy: actor.id, decidedByName: actor.name, decidedAt: now, updatedAt: now })
        .where(and(eq(returnRequests.id, id), eq(returnRequests.status, "requested")))
        .run();
      const order = tx.select({ orderNumber: orders.orderNumber }).from(orders).where(eq(orders.id, req.orderId)).get();
      logActivity(
        tx,
        actor,
        { action: `return.${decision === "approved" ? "approve" : "reject"}`, entityType: "return", entityId: String(id), meta: { order: order?.orderNumber, type: req.type, note: note || null }, ipAddress: meta.ipAddress },
        now,
      );
    },
  );
  return adminReturnDetail(db, id);
}

// ── Received back (FR-R.2, FR-R.5, FR-A3.5) ────────────────────────────────

/** The approved request a delivered order's parcel belongs to. */
function approvedRequest(conn: Conn, orderId: number): ReturnRow | undefined {
  return conn
    .select()
    .from(returnRequests)
    .where(and(eq(returnRequests.orderId, orderId), eq(returnRequests.status, "approved")))
    .orderBy(desc(returnRequests.id))
    .get();
}

/**
 * shipped (refused at the door) or delivered (approved return) → Returned. Stock comes back in the
 * same transaction: every line for a refused parcel, only the requested quantities for a return.
 * transition() refuses a second move, so stock is restored once only.
 */
export function receiveBack(db: DB, actor: StaffUser, orderId: number, input: { note?: string | null }, meta: Meta = {}): AdminOrderActionResult {
  const now = meta.now ?? Date.now();
  db.transaction(
    (tx) => {
      const order = tx.select().from(orders).where(eq(orders.id, orderId)).get();
      if (!order) throw orderNotFound();
      const blocked = receiveBackBlock(tx, order);
      if (blocked) throw conflict("RECEIVE_BACK_NOT_ALLOWED", blocked);

      let lines: Array<{ variantId: number | null; qty: number }>;
      const req = order.status === "delivered" ? approvedRequest(tx, order.id)! : undefined;
      if (req) {
        lines = tx
          .select({ variantId: orderItems.variantId, qty: returnRequestItems.qty })
          .from(returnRequestItems)
          .innerJoin(orderItems, eq(orderItems.id, returnRequestItems.orderItemId))
          .where(eq(returnRequestItems.returnRequestId, req.id))
          .all();
        tx.update(returnRequests)
          .set({ status: req.type === "exchange" && req.replacementOrderId ? "completed" : "received", updatedAt: now })
          .where(eq(returnRequests.id, req.id))
          .run();
      } else {
        lines = tx.select({ variantId: orderItems.variantId, qty: orderItems.qty }).from(orderItems).where(eq(orderItems.orderId, order.id)).all();
      }

      transition(tx, {
        orderId,
        to: "returned",
        actor: staffActor(actor),
        note: input.note || (req ? t("returns.server.receivedNoteRequest", { id: req.id }) : t("returns.server.receivedNoteRefused")),
        ipAddress: meta.ipAddress,
        now,
      });
      for (const line of lines) {
        if (!line.variantId || line.qty <= 0) continue;
        try {
          changeStock(tx, { variantId: line.variantId, delta: line.qty, reason: "return_restocked", orderId, actorUserId: actor.id, now });
        } catch (err) {
          if (!(err instanceof AppError && err.status === 404)) throw err; // variant deleted: nothing to restock
        }
      }
    },
  );
  return { order: adminOrderDetail(db, orderId) };
}

function receiveBackBlock(conn: Conn, order: Order): string | null {
  if (order.status === "shipped") return null;
  if (order.status === "delivered") return approvedRequest(conn, order.id) ? null : t("returns.server.needsApprovedRequest");
  return t("returns.server.cantReceiveBack", { status: statusLabel(order.status).toLowerCase() });
}

// ── Refunds (FR-R.3, D3) ────────────────────────────────────────────────────

function refundedSoFar(conn: Conn, orderId: number): number {
  return Number(conn.select({ n: sum(refunds.amount) }).from(refunds).where(eq(refunds.orderId, orderId)).get()?.n ?? 0);
}

/** An exchange's parcel isn't refunded: the customer gets the replacement instead. */
function isExchangeReturn(conn: Conn, orderId: number): boolean {
  return !!conn
    .select({ id: returnRequests.id })
    .from(returnRequests)
    .where(and(eq(returnRequests.orderId, orderId), eq(returnRequests.type, "exchange"), inArray(returnRequests.status, ["received", "completed"])))
    .get();
}

/**
 * Why this order can't be refunded, or null. Money goes back once a paid parcel is received back
 * (FR-R.3), or straight away when a paid order was cancelled before it shipped (FR-8.3, FR-P.1).
 */
function refundBlock(conn: Conn, order: Order): string | null {
  if (order.status !== "returned" && order.status !== "cancelled") return t("returns.server.refundBeforeReceived");
  if (order.paymentStatus !== "paid") return t("returns.server.refundUnpaid");
  if (isExchangeReturn(conn, order.id)) return t("returns.server.refundExchange");
  if (order.grandTotal - refundedSoFar(conn, order.id) <= 0) return t("returns.server.refundNothing");
  return null;
}

export function createRefund(db: DB, actor: StaffUser, orderId: number, input: z.output<typeof refundSchema>, meta: Meta = {}): AdminOrderActionResult {
  const now = meta.now ?? Date.now();
  db.transaction(
    (tx) => {
      const order = tx.select().from(orders).where(eq(orders.id, orderId)).get();
      if (!order) throw orderNotFound();
      const blocked = refundBlock(tx, order);
      if (blocked) throw conflict("REFUND_NOT_ALLOWED", blocked);
      const refundable = order.grandTotal - refundedSoFar(tx, order.id);
      if (input.amount > refundable) throw validationError({ amount: [t("returns.server.refundTooMuch", { max: formatRs(refundable) })] });

      tx.insert(refunds)
        .values({
          orderId,
          amount: input.amount,
          method: input.method,
          referenceNumber: input.referenceNumber,
          note: input.note || null,
          createdBy: actor.id,
          createdByName: actor.name,
          createdAt: now,
        })
        .run();
      tx.update(payments)
        .set({ status: "refunded", updatedAt: now })
        .where(and(eq(payments.orderId, orderId), eq(payments.status, "paid")))
        .run();
      tx.update(returnRequests)
        .set({ status: "completed", updatedAt: now })
        .where(and(eq(returnRequests.orderId, orderId), eq(returnRequests.type, "return"), eq(returnRequests.status, "received")))
        .run();
      if (order.status === "cancelled") {
        // Nothing was sent, so the order stays Cancelled; only its payment becomes Refunded.
        const updated = tx
          .update(orders)
          .set({ paymentStatus: "refunded", refundedAt: now, updatedAt: now })
          .where(and(eq(orders.id, orderId), eq(orders.paymentStatus, "paid")))
          .returning()
          .get();
        if (!updated) throw conflict("REFUND_NOT_ALLOWED", t("returns.server.refundNothing"));
        logActivity(
          tx,
          actor,
          { action: "order.refunded", entityType: "order", entityId: order.orderNumber, meta: { amount: input.amount, method: input.method, reference: input.referenceNumber }, ipAddress: meta.ipAddress },
          now,
        );
        notifyOrderStatus(tx, updated, "refunded");
        return;
      }
      // Refunded + paymentStatus refunded + the customer's refund_processed message.
      transition(tx, {
        orderId,
        to: "refunded",
        actor: staffActor(actor),
        note: t("returns.server.refundNote", { amount: formatRs(input.amount), method: refundMethodLabel(input.method), ref: input.referenceNumber }),
        ipAddress: meta.ipAddress,
        now,
      });
    },
  );
  return { order: adminOrderDetail(db, orderId) };
}

const formatRs = (paisa: number) => `Rs. ${Math.round(paisa / 100).toLocaleString("en-PK")}`;

// ── Exchanges: Rs. 0 replacement order (D5) ─────────────────────────────────

export function createReplacementOrder(
  db: DB,
  actor: StaffUser,
  returnId: number,
  input: z.output<typeof replacementOrderSchema>,
  meta: Meta = {},
): { orderId: number; orderNumber: string } {
  const now = meta.now ?? Date.now();
  return db.transaction(
    (tx) => {
      const req = getRequest(tx, returnId);
      if (req.type !== "exchange" || !(req.status === "approved" || req.status === "received") || req.replacementOrderId) {
        throw conflict("REPLACEMENT_NOT_ALLOWED", t("returns.server.replacementNotAllowed"));
      }
      const original = tx.select().from(orders).where(eq(orders.id, req.orderId)).get();
      if (!original) throw orderNotFound();

      const qty = new Map<number, number>();
      for (const i of input.items) qty.set(i.variantId, (qty.get(i.variantId) ?? 0) + i.quantity);
      const snaps = variantSnapshots(tx, [...qty.keys()], now);
      for (const variantId of qty.keys()) {
        const s = snaps.get(variantId);
        if (!s || !s.available) throw validationError({ items: [t("returns.server.variantUnavailable")] });
      }

      const orderNumber = nextOrderNumber(tx);
      const idempotencyKey = `replacement-${req.id}-${randomBytes(12).toString("hex")}`;
      const order = tx
        .insert(orders)
        .values({
          orderNumber,
          userId: original.userId,
          guestTokenHash: guestTokenHashFor(orderNumber, idempotencyKey),
          status: "pending_confirmation",
          paymentMethod: "cod",
          paymentStatus: "paid", // nothing to collect (D5)
          customerName: original.customerName,
          phone: original.phone,
          email: original.email,
          cityId: original.cityId,
          cityName: original.cityName,
          province: original.province,
          addressLine: original.addressLine,
          notes: t("returns.server.replacementNote", { number: original.orderNumber }),
          subtotal: 0,
          discountTotal: 0,
          deliveryFee: 0,
          taxTotal: 0,
          grandTotal: 0,
          pricesIncludeTax: original.pricesIncludeTax,
          idempotencyKey,
          replacementForOrderId: original.id,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();

      for (const [variantId, quantity] of qty) {
        const s = snaps.get(variantId)!;
        tx.insert(orderItems)
          .values({
            orderId: order.id,
            productId: s.productId,
            variantId,
            productName: s.productName,
            variantLabel: s.variantLabel,
            sku: s.sku,
            imageKey: s.imageKey,
            unitPrice: 0,
            listPrice: s.listPrice,
            qty: quantity,
            lineTotal: 0,
            gstPercent: s.gstPercent,
            lineTax: 0,
          })
          .run();
        try {
          changeStock(tx, { variantId, delta: -quantity, reason: "order_reserved", orderId: order.id, actorUserId: actor.id, now });
        } catch (err) {
          if (err instanceof InsufficientStockError) {
            throw conflict("STOCK_CHANGED", t("returns.server.notEnoughStock", { name: `${s.productName}${s.variantLabel ? ` (${s.variantLabel})` : ""}`, stock: s.stock }));
          }
          throw err;
        }
      }

      tx.insert(orderStatusHistory)
        .values({
          orderId: order.id,
          fromStatus: null,
          toStatus: "pending_confirmation",
          note: t("returns.server.replacementNote", { number: original.orderNumber }),
          actorType: staffActor(actor).type,
          actorUserId: actor.id,
          actorName: actor.name,
          createdAt: now,
        })
        .run();
      tx.update(returnRequests)
        .set({ replacementOrderId: order.id, status: req.status === "received" ? "completed" : req.status, updatedAt: now })
        .where(eq(returnRequests.id, req.id))
        .run();
      logActivity(
        tx,
        actor,
        { action: "return.replacement_order", entityType: "order", entityId: orderNumber, meta: { returnId: req.id, original: original.orderNumber }, ipAddress: meta.ipAddress },
        now,
      );
      notifyOrderStatus(tx, order, "pending_confirmation");
      return { orderId: order.id, orderNumber };
    },
  );
}

// ── Admin order page (FR-A3.5) ──────────────────────────────────────────────

export function adminOrderReturns(conn: Conn, order: Order): AdminOrderReturns {
  const refundRows = conn.select().from(refunds).where(eq(refunds.orderId, order.id)).orderBy(asc(refunds.createdAt)).all();
  const refunded = refundRows.reduce((n, r) => n + r.amount, 0);
  const amountPaid = order.paymentStatus === "paid" || order.paymentStatus === "refunded" ? order.grandTotal : 0;
  const received = conn
    .select({ actorName: orderStatusHistory.actorName })
    .from(orderStatusHistory)
    .where(and(eq(orderStatusHistory.orderId, order.id), eq(orderStatusHistory.toStatus, "returned" as OrderStatus)))
    .orderBy(desc(orderStatusHistory.id))
    .get();
  const requests = conn.select().from(returnRequests).where(eq(returnRequests.orderId, order.id)).orderBy(asc(returnRequests.id)).all();
  const replacementIds = requests.flatMap((r) => (r.replacementOrderId ? [r.replacementOrderId] : []));
  const replacementOrders = replacementIds.length
    ? conn.select({ id: orders.id, orderNumber: orders.orderNumber }).from(orders).where(inArray(orders.id, replacementIds)).all()
    : [];
  const replacementFor = order.replacementForOrderId
    ? (conn.select({ id: orders.id, orderNumber: orders.orderNumber }).from(orders).where(eq(orders.id, order.replacementForOrderId)).get() ?? null)
    : null;
  const receiveBlocked = receiveBackBlock(conn, order);
  const refundable = Math.max(0, amountPaid - refunded);
  return {
    returnedAt: order.returnedAt,
    refundedAt: order.refundedAt,
    receivedBackBy: received?.actorName ?? null,
    canReceiveBack: receiveBlocked === null,
    receiveBackBlockedReason: order.status === "delivered" ? receiveBlocked : null,
    canRefund: refundBlock(conn, order) === null,
    amountPaid,
    refundable,
    suggestedRefund: suggestedRefund(conn, order.id, refundable),
    refunds: refundRows.map((r) => ({
      id: r.id,
      amount: r.amount,
      method: r.method,
      methodLabel: refundMethodLabel(r.method),
      referenceNumber: r.referenceNumber,
      note: r.note,
      createdByName: r.createdByName,
      createdAt: r.createdAt,
    })),
    requests: requests.map((r) => ({ id: r.id, type: r.type, status: r.status, statusLabel: returnStatusLabel(r.status), typeLabel: returnTypeLabel(r.type) })),
    replacementOrders,
    replacementFor,
  };
}
