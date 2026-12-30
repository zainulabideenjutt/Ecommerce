import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { app } from "@/server/app";
import { getDb } from "@/server/db/client";
import { cities, jobs, orderItems, orders, payments, productVariants, returnRequests, stockMovements } from "@/server/db/schema";
import { seedCities } from "@/server/db/seed/cities";
import { seedSettings } from "@/server/db/seed/settings";
import { setQueue } from "@/server/queue";
import { jobHandlers } from "@/server/queue/handlers";
import { SqliteQueue } from "@/server/queue/sqlite-queue";
import { createProduct } from "@/server/services/products";
import { createCategory } from "@/server/services/taxonomy";
import type { AdminOrderActionResult } from "@/shared/admin-orders";
import { productInputSchema } from "@/shared/catalog";
import type { DashboardResult } from "@/shared/content";
import { isRefundDue, ORDER_TOKEN_HEADER, type OrderDetail, type PlaceOrderResult } from "@/shared/orders";
import type { CityReport, PaymentMethodReport, SalesReport, TopProductsReport } from "@/shared/reports";
import type { AdminReturnDetail, AdminReturnListResult, ReplacementOrderResult } from "@/shared/returns";
import { authed, createUser, ORIGIN, signIn } from "../setup/auth";
import { makeActor } from "../setup/catalog";

// Phase 16 (FR-R.2–R.5, FR-A3.5, D3, D5): no refund before the parcel is back, stock restored once
// only, the return window, and Rs. 0 replacement orders that reserve stock and link back.

const DAY = 86_400_000;
// 2×2 PNG.
const TINY_PNG = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGMQMgkDIgYIBQAQDgJxg37E2gAAAABJRU5ErkJggg==";
let lahore: number;
let variantA: number;
let variantB: number;
let adminCookie: string;
let ip = 0;

beforeEach(async () => {
  const db = getDb();
  seedSettings(db);
  seedCities(db);
  lahore = db.select().from(cities).all().find((c) => c.name === "Lahore")!.id;
  const categoryId = createCategory(db, makeActor(db), { name: "Returns" }).id;
  const make = (name: string, sku: string) =>
    createProduct(db, makeActor(db), productInputSchema.parse({ name, categoryId, price: 300_000, status: "published", variants: [{ sku, stock: 10 }] })).variants[0]!.id;
  variantA = make("Return Tracksuit M", "RET-M");
  variantB = make("Return Tracksuit L", "RET-L");
  setQueue(new SqliteQueue(db));
  await createUser("admin");
  adminCookie = await signIn("admin@zainwear.test");
});

async function json<T>(res: Response, status: number): Promise<T> {
  const text = await res.text();
  expect(res.status, text).toBe(status);
  return JSON.parse(text) as T;
}

const stock = (id: number) => getDb().select().from(productVariants).where(eq(productVariants.id, id)).get()!.stock;
const orderRow = (number: string) => getDb().select().from(orders).where(eq(orders.orderNumber, number)).get()!;
const admin = (path: string, body?: unknown, method = "POST") =>
  app.request(`/api/admin${path}`, authed(adminCookie, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }));

async function placeCod(items: Array<{ variantId: number; quantity: number }>) {
  ip += 1;
  const res = await app.request("/api/checkout/orders", {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN, "x-forwarded-for": `10.16.0.${ip}` },
    body: JSON.stringify({
      idempotencyKey: crypto.randomUUID(),
      items,
      customerName: "Ayesha Khan",
      phone: "03001234567",
      cityId: lahore,
      area: "Johar Town",
      addressLine: "House 5, Street 9, Johar Town",
      paymentMethod: "cod",
    }),
  });
  const placed = await json<PlaceOrderResult>(res, 201);
  return { ...placed, id: orderRow(placed.orderNumber).id };
}

async function moveTo(id: number, ...steps: Array<"confirmed" | "shipped" | "delivered">) {
  for (const to of steps) {
    const res = to === "confirmed" ? await admin(`/orders/${id}/confirm`, { via: "call" }) : await admin(`/orders/${id}/status`, { to });
    await json(res, 200);
  }
}

function requestReturn(order: { orderNumber: string; token: string }, data: unknown, photo?: Uint8Array, token = order.token) {
  const form = new FormData();
  form.set("data", JSON.stringify(data));
  if (photo) form.set("photo", new File([photo as BlobPart], "photo.png", { type: "image/png" }));
  ip += 1;
  return app.request(`/api/orders/${order.orderNumber}/returns`, {
    method: "POST",
    headers: { origin: ORIGIN, [ORDER_TOKEN_HEADER]: token, "x-forwarded-for": `10.16.1.${ip}` },
    body: form,
  });
}

const firstItem = async (orderId: number) => getDb().select().from(orderItems).where(eq(orderItems.orderId, orderId)).orderBy(orderItems.id).get();

describe("refused COD parcel (FR-R.2)", () => {
  it("received back → Returned, all stock back once, nothing to refund", async () => {
    const order = await placeCod([{ variantId: variantA, quantity: 2 }]);
    expect(stock(variantA)).toBe(8);
    await moveTo(order.id, "confirmed", "shipped");

    // No refund before the parcel is received back.
    const early = await json<{ error: { code: string } }>(await admin(`/orders/${order.id}/refunds`, { amount: 100, method: "cash", referenceNumber: "REF-1" }), 409);
    expect(early.error.code).toBe("REFUND_NOT_ALLOWED");

    const back = await json<AdminOrderActionResult>(await admin(`/orders/${order.id}/received-back`, {}), 200);
    expect(back.order).toMatchObject({ status: "returned", paymentStatus: "unpaid" });
    expect(back.order.returns).toMatchObject({ canReceiveBack: false, canRefund: false, receivedBackBy: "Admin User" });
    expect(stock(variantA)).toBe(10);

    // A second "received back" is refused and doesn't restock again.
    expect((await admin(`/orders/${order.id}/received-back`, {})).status).toBe(409);
    expect(stock(variantA)).toBe(10);
    const restocks = getDb().select().from(stockMovements).where(eq(stockMovements.reason, "return_restocked")).all();
    expect(restocks).toHaveLength(1);

    const unpaid = await json<{ error: { message: string } }>(await admin(`/orders/${order.id}/refunds`, { amount: 100, method: "cash", referenceNumber: "REF-1" }), 409);
    expect(unpaid.error.message).toMatch(/wasn't paid/);
  });

  it("can't be received back before shipping", async () => {
    const order = await placeCod([{ variantId: variantA, quantity: 1 }]);
    expect((await admin(`/orders/${order.id}/received-back`, {})).status).toBe(409);
    expect(stock(variantA)).toBe(9);
  });
});

describe("online refund (FR-R.3, FR-A3.5)", () => {
  it("paid order handed back: refund only after received back, capped, then Refunded + customer notified", async () => {
    const order = await placeCod([{ variantId: variantA, quantity: 1 }]);
    const db = getDb();
    // Stand-in for a verified JazzCash payment (Phase 14 covers verification).
    db.update(orders).set({ paymentMethod: "jazzcash", paymentStatus: "paid" }).where(eq(orders.id, order.id)).run();
    db.update(payments).set({ gateway: "jazzcash", status: "paid", gatewayRef: "T1" }).where(eq(payments.orderId, order.id)).run();
    await moveTo(order.id, "confirmed", "shipped");

    expect((await admin(`/orders/${order.id}/refunds`, { amount: 300_000, method: "jazzcash", referenceNumber: "260412345678" })).status).toBe(409);
    await json(await admin(`/orders/${order.id}/received-back`, {}), 200);

    const tooMuch = await json<{ error: { fields: Record<string, string[]> } }>(
      await admin(`/orders/${order.id}/refunds`, { amount: 300_001, method: "jazzcash", referenceNumber: "260412345678" }),
      422,
    );
    expect(tooMuch.error.fields.amount?.[0]).toMatch(/up to Rs\. 3,000/);

    const queued = db.select().from(jobs).all().length;
    const done = await json<AdminOrderActionResult>(
      await admin(`/orders/${order.id}/refunds`, { amount: 300_000, method: "jazzcash", referenceNumber: "260412345678", note: "Customer refused" }),
      201,
    );
    expect(done.order).toMatchObject({ status: "refunded", paymentStatus: "refunded" });
    expect(done.order.returns.refunds).toEqual([
      expect.objectContaining({ amount: 300_000, method: "jazzcash", methodLabel: "JazzCash", referenceNumber: "260412345678", createdByName: "Admin User" }),
    ]);
    expect(done.order.returns).toMatchObject({ canRefund: false, refundable: 0 });
    expect(db.select().from(payments).where(eq(payments.orderId, order.id)).get()!.status).toBe("refunded");
    const notify = db.select().from(jobs).all().slice(queued).filter((j) => j.type === "notify.send");
    expect(notify.length).toBeGreaterThan(0);
    expect(JSON.stringify(notify.map((j) => j.payload))).toContain("refund_processed");

    // Refunded is final.
    expect((await admin(`/orders/${order.id}/refunds`, { amount: 1, method: "cash", referenceNumber: "REF-2" })).status).toBe(409);
  });
});

describe("customer return request (FR-R.4, FR-R.5, D3)", () => {
  it("enforces the window, ownership, quantities and one open request", async () => {
    const order = await placeCod([{ variantId: variantA, quantity: 2 }]);
    const item = (await firstItem(order.id))!;
    const body = { type: "return", items: [{ orderItemId: item.id, quantity: 1 }], reason: "wrong_size", details: "Too small, need L" };

    // Not delivered yet → window closed.
    expect((await requestReturn(order, body)).status).toBe(409);
    await moveTo(order.id, "confirmed", "shipped", "delivered");
    expect(orderRow(order.orderNumber).paymentStatus).toBe("paid"); // D3

    expect((await requestReturn(order, body, undefined, "wrong-token")).status).toBe(404);
    expect((await requestReturn(order, { ...body, items: [{ orderItemId: item.id, quantity: 3 }] })).status).toBe(422);

    // Past the window (default 7 days).
    getDb().update(orders).set({ deliveredAt: Date.now() - 8 * DAY }).where(eq(orders.id, order.id)).run();
    const late = await json<{ error: { code: string; message: string } }>(await requestReturn(order, body), 409);
    expect(late.error).toMatchObject({ code: "RETURN_WINDOW_CLOSED" });
    expect(late.error.message).toContain("7 days");

    // Admin widens the window to 10 days → allowed.
    await json(await admin("/settings/delivery", { returnWindowDays: 10 }, "PATCH"), 200);
    const photo = Buffer.from(TINY_PNG, "base64");
    const ok = await json<{ order: OrderDetail }>(await requestReturn(order, body, new Uint8Array(photo)), 201);
    expect(ok.order.returns).toMatchObject({ windowDays: 10, canRequest: false, request: { type: "return", status: "requested", statusLabel: "Requested" } });
    expect((await requestReturn(order, body)).status).toBe(409); // one open request

    // The photo is private: staff can open it, /uploads can't.
    const req = getDb().select().from(returnRequests).where(eq(returnRequests.orderId, order.id)).get()!;
    expect(req.photoStorageKey).toMatch(/^private\/returns\//);
    expect((await app.request(`/uploads/${req.photoStorageKey}`)).status).not.toBe(200);
    const detail = await json<AdminReturnDetail>(await admin(`/returns/${req.id}`, undefined, "GET"), 200);
    expect(detail).toMatchObject({ type: "return", status: "requested", reason: "wrong_size", reasonLabel: "Wrong size", details: "Too small, need L", itemCount: 1, canDecide: true });
    const img = await admin(`/returns/${req.id}/photo`, undefined, "GET");
    expect(img.status).toBe(200);
    expect(img.headers.get("content-type")).toBe("image/png");
    expect((await app.request(`/api/admin/returns/${req.id}/photo`)).status).toBe(401);

    // The processed job replaces the original key; Content-Type reflects real image bytes.
    await getQueueProcess();
    const processed = getDb().select().from(returnRequests).where(eq(returnRequests.id, req.id)).get()!;
    expect(processed.photoStorageKey).toMatch(/-1280\.webp$/);
    expect((await admin(`/returns/${req.id}/photo`, undefined, "GET")).headers.get("content-type")).toBe("image/png");
  });

  it("reject lets the customer ask again; approve → received back restores only the returned quantity; COD refund after delivery (D3)", async () => {
    const order = await placeCod([
      { variantId: variantA, quantity: 2 },
      { variantId: variantB, quantity: 1 },
    ]);
    await moveTo(order.id, "confirmed", "shipped", "delivered");
    const item = (await firstItem(order.id))!;
    const body = { type: "return", items: [{ orderItemId: item.id, quantity: 1 }], reason: "damaged" };

    await json(await requestReturn(order, body), 201);
    const list = await json<AdminReturnListResult>(await admin("/returns?tab=requested", undefined, "GET"), 200);
    expect(list).toMatchObject({ total: 1, counts: { requested: 1, approved: 0 }, windowDays: 7 });
    const first = list.rows[0]!;

    // Delivered order without an approved request can't be received back.
    const blocked = await json<AdminOrderActionResult["order"]>(await admin(`/orders/${order.id}`, undefined, "GET"), 200);
    expect(blocked.returns).toMatchObject({ canReceiveBack: false, receiveBackBlockedReason: expect.stringMatching(/approved return/) });
    expect((await admin(`/orders/${order.id}/received-back`, {})).status).toBe(409);

    const rejected = await json<AdminReturnDetail>(await admin(`/returns/${first.id}/reject`, { note: "Worn item" }), 200);
    expect(rejected).toMatchObject({ status: "rejected", adminNote: "Worn item", decidedByName: "Admin User", canDecide: false });
    expect((await admin(`/returns/${first.id}/approve`, {})).status).toBe(409);

    const again = await json<{ order: OrderDetail }>(await requestReturn(order, body), 201);
    expect(again.order.returns.request?.status).toBe("requested");
    const second = (await json<AdminReturnListResult>(await admin("/returns?tab=requested", undefined, "GET"), 200)).rows[0]!;
    await json(await admin(`/returns/${second.id}/approve`, {}), 200);

    const stockA = stock(variantA);
    const stockB = stock(variantB);
    const back = await json<AdminOrderActionResult>(await admin(`/orders/${order.id}/received-back`, {}), 200);
    expect(back.order.status).toBe("returned");
    expect(stock(variantA)).toBe(stockA + 1);
    expect(stock(variantB)).toBe(stockB);
    expect(back.order.returns).toMatchObject({ canRefund: true, amountPaid: 900_000, refundable: 900_000 });

    await json(await admin(`/orders/${order.id}/refunds`, { amount: 300_000, method: "easypaisa", referenceNumber: "EP-99812" }), 201);
    const done = await json<AdminReturnDetail>(await admin(`/returns/${second.id}`, undefined, "GET"), 200);
    expect(done.status).toBe("completed");
  });
});

describe("exchange (D5)", () => {
  it("approved exchange → Rs. 0 replacement order that reserves stock and links back; no refund", async () => {
    const order = await placeCod([{ variantId: variantA, quantity: 1 }]);
    await moveTo(order.id, "confirmed", "shipped", "delivered");
    const item = (await firstItem(order.id))!;
    await json(await requestReturn(order, { type: "exchange", items: [{ orderItemId: item.id, quantity: 1 }], reason: "wrong_size" }), 201);
    const req = getDb().select().from(returnRequests).where(eq(returnRequests.orderId, order.id)).get()!;

    // Not before approval.
    expect((await admin(`/returns/${req.id}/replacement-order`, { items: [{ variantId: variantB, quantity: 1 }] })).status).toBe(409);
    await json(await admin(`/returns/${req.id}/approve`, { note: "Sending size L" }), 200);

    const short = await json<{ error: { code: string } }>(await admin(`/returns/${req.id}/replacement-order`, { items: [{ variantId: variantB, quantity: 11 }] }), 409);
    expect(short.error.code).toBe("STOCK_CHANGED");
    expect(stock(variantB)).toBe(10);

    const created = await json<ReplacementOrderResult>(await admin(`/returns/${req.id}/replacement-order`, { items: [{ variantId: variantB, quantity: 1 }] }), 201);
    expect(stock(variantB)).toBe(9);
    const replacement = orderRow(created.orderNumber);
    expect(replacement).toMatchObject({
      status: "pending_confirmation",
      grandTotal: 0,
      subtotal: 0,
      deliveryFee: 0,
      paymentMethod: "cod",
      replacementForOrderId: order.id,
      customerName: "Ayesha Khan",
      addressLine: "House 5, Street 9, Johar Town",
    });
    expect((await admin(`/returns/${req.id}/replacement-order`, { items: [{ variantId: variantB, quantity: 1 }] })).status).toBe(409);

    const replacementDetail = await json<AdminOrderActionResult["order"]>(await admin(`/orders/${replacement.id}`, undefined, "GET"), 200);
    expect(replacementDetail.returns.replacementFor).toEqual({ id: order.id, orderNumber: order.orderNumber });
    expect(replacementDetail.items[0]).toMatchObject({ unitPrice: 0, lineTotal: 0, quantity: 1 });
    // The replacement goes through the normal flow.
    await moveTo(replacement.id, "confirmed");

    const back = await json<AdminOrderActionResult>(await admin(`/orders/${order.id}/received-back`, {}), 200);
    expect(back.order.returns.replacementOrders).toEqual([{ id: replacement.id, orderNumber: created.orderNumber }]);
    expect(back.order.returns.canRefund).toBe(false);
    expect(stock(variantA)).toBe(10);
    const exchange = await json<AdminReturnDetail>(await admin(`/returns/${req.id}`, undefined, "GET"), 200);
    expect(exchange).toMatchObject({ status: "completed", replacementOrder: { id: replacement.id, orderNumber: created.orderNumber } });
    expect((await admin(`/orders/${order.id}/refunds`, { amount: 100, method: "cash", referenceNumber: "REF-9" })).status).toBe(409);
  });
});

describe("refund of a cancelled paid order (FR-8.3, FR-P.1)", () => {
  it("customer cancels after paying → refund due, staff refund it once, order stays Cancelled", async () => {
    const order = await placeCod([{ variantId: variantA, quantity: 2 }]);
    const db = getDb();
    db.update(orders).set({ paymentMethod: "jazzcash", paymentStatus: "paid" }).where(eq(orders.id, order.id)).run();
    db.update(payments).set({ gateway: "jazzcash", status: "paid", gatewayRef: "T9" }).where(eq(payments.orderId, order.id)).run();

    const cancelled = await json<{ order: OrderDetail }>(
      await app.request(`/api/orders/${order.orderNumber}/cancel`, {
        method: "POST",
        headers: { origin: ORIGIN, "content-type": "application/json", [ORDER_TOKEN_HEADER]: order.token, "x-forwarded-for": "10.16.2.1" },
        body: JSON.stringify({ reason: "Changed my mind" }),
      }),
      200,
    );
    expect(cancelled.order).toMatchObject({ status: "cancelled", paymentStatus: "paid", refund: null });
    expect(isRefundDue(cancelled.order)).toBe(true);
    expect(stock(variantA)).toBe(10);

    const detail = await json<AdminOrderActionResult["order"]>(await admin(`/orders/${order.id}`, undefined, "GET"), 200);
    expect(detail.returns).toMatchObject({ canRefund: true, amountPaid: 600_000, refundable: 600_000, suggestedRefund: 600_000 });

    const queued = db.select().from(jobs).all().length;
    const refunded = await json<AdminOrderActionResult>(
      await admin(`/orders/${order.id}/refunds`, { amount: 600_000, method: "jazzcash", referenceNumber: "REV-778899" }),
      201,
    );
    expect(refunded.order).toMatchObject({ status: "cancelled", paymentStatus: "refunded" });
    expect(refunded.order.returns).toMatchObject({ canRefund: false, refundable: 0 });
    expect(refunded.order.returns.refunds).toHaveLength(1);
    expect(isRefundDue(refunded.order)).toBe(false);
    expect(db.select().from(payments).where(eq(payments.orderId, order.id)).get()!.status).toBe("refunded");
    expect(stock(variantA)).toBe(10); // the cancel already put the stock back
    const notify = db.select().from(jobs).all().slice(queued).filter((j) => j.type === "notify.send");
    expect(JSON.stringify(notify.map((j) => j.payload))).toContain("refund_processed");
    const customerView = await json<OrderDetail>(
      await app.request(`/api/orders/${order.orderNumber}`, { headers: { [ORDER_TOKEN_HEADER]: order.token, "x-forwarded-for": "10.16.2.2" } }),
      200,
    );
    expect(customerView.refund).toMatchObject({ amount: 600_000 });

    expect((await admin(`/orders/${order.id}/refunds`, { amount: 100, method: "cash", referenceNumber: "REF-3" })).status).toBe(409);
  });

  it("an unpaid cancelled order has nothing to refund", async () => {
    const order = await placeCod([{ variantId: variantA, quantity: 1 }]);
    await json(await admin(`/orders/${order.id}/cancel`, { reason: "Customer changed their mind" }), 200);
    const detail = await json<AdminOrderActionResult["order"]>(await admin(`/orders/${order.id}`, undefined, "GET"), 200);
    expect(isRefundDue(detail)).toBe(false);
    expect(detail.returns.canRefund).toBe(false);
    expect((await admin(`/orders/${order.id}/refunds`, { amount: 100, method: "cash", referenceNumber: "REF-3" })).status).toBe(409);
  });
});

describe("sales after a return (FR-A1.1, FR-A7.1)", () => {
  const sales = async () => {
    const get = async <T>(path: string) => json<T>(await admin(path, undefined, "GET"), 200);
    const [report, top, city, method, dashboard] = await Promise.all([
      get<SalesReport>("/reports/sales"),
      get<TopProductsReport>("/reports/top-products"),
      get<CityReport>("/reports/by-city"),
      get<PaymentMethodReport>("/reports/by-payment-method"),
      get<DashboardResult>("/dashboard"),
    ]);
    // Every report must agree on the same money.
    expect(city.totals).toEqual({ orders: report.totals.orders, netSales: report.totals.netSales });
    expect(method.totals).toEqual(city.totals);
    expect(dashboard.sales!.today).toBe(report.totals.netSales);
    const t = report.totals;
    expect(t.subtotal - t.discounts + t.delivery).toBe(t.netSales);
    return { totals: t, top };
  };

  async function returnOne(order: Awaited<ReturnType<typeof placeCod>>, type: "return" | "exchange") {
    await moveTo(order.id, "confirmed", "shipped", "delivered");
    const item = (await firstItem(order.id))!;
    await json(await requestReturn(order, { type, items: [{ orderItemId: item.id, quantity: 1 }], reason: "wrong_size" }), 201);
    const req = getDb().select().from(returnRequests).where(eq(returnRequests.orderId, order.id)).get()!;
    await json(await admin(`/returns/${req.id}/approve`, {}), 200);
    return { req, back: await json<AdminOrderActionResult>(await admin(`/orders/${order.id}/received-back`, {}), 200) };
  }

  it("a partial return takes off only the returned piece, then the amount really refunded", async () => {
    const order = await placeCod([
      { variantId: variantA, quantity: 2 },
      { variantId: variantB, quantity: 1 },
    ]);
    const { back } = await returnOne(order, "return");
    // Received back, refund not sent yet: one of three Rs. 3,000 pieces is off.
    expect(back.order.returns).toMatchObject({ refundable: 900_000, suggestedRefund: 300_000 });
    expect((await sales()).totals).toMatchObject({ orders: 1, items: 2, netSales: 600_000, averageOrder: 600_000 });

    // The store keeps Rs. 200 for delivery costs.
    await json(await admin(`/orders/${order.id}/refunds`, { amount: 280_000, method: "easypaisa", referenceNumber: "EP-1" }), 201);
    const after = await sales();
    expect(after.totals).toMatchObject({ orders: 1, items: 2, netSales: 620_000 });
    expect(after.top.rows.map((r) => [r.sku, r.units, r.revenue])).toEqual(
      expect.arrayContaining([
        ["RET-M", 1, 300_000],
        ["RET-L", 1, 300_000],
      ]),
    );
  });

  it("a full return and refund isn't a sale", async () => {
    const order = await placeCod([{ variantId: variantA, quantity: 1 }]);
    const { back } = await returnOne(order, "return");
    expect(back.order.returns.suggestedRefund).toBe(300_000);
    expect((await sales()).totals).toMatchObject({ orders: 0, items: 0, netSales: 0 });
    await json(await admin(`/orders/${order.id}/refunds`, { amount: 300_000, method: "cash", referenceNumber: "CASH-1" }), 201);
    expect((await sales()).totals).toMatchObject({ orders: 0, netSales: 0 });
  });

  it("an exchange keeps the whole sale, and its Rs. 0 replacement isn't a second order", async () => {
    const order = await placeCod([{ variantId: variantA, quantity: 3 }]);
    const { req } = await returnOne(order, "exchange");
    await json(await admin(`/returns/${req.id}/replacement-order`, { items: [{ variantId: variantB, quantity: 1 }] }), 201);
    const { totals, top } = await sales();
    expect(totals).toMatchObject({ orders: 1, items: 3, netSales: 900_000, averageOrder: 900_000 });
    expect(top.totals).toEqual({ units: 3, revenue: 900_000 });
  });

  it("takes the coupon share off the returned piece", async () => {
    const order = await placeCod([
      { variantId: variantA, quantity: 1 },
      { variantId: variantB, quantity: 1 },
    ]);
    getDb().update(orders).set({ discountTotal: 60_000, grandTotal: 540_000 }).where(eq(orders.id, order.id)).run();
    const { back } = await returnOne(order, "return");
    expect(back.order.returns.suggestedRefund).toBe(270_000); // Rs. 3,000 − 10%
    expect((await sales()).totals).toMatchObject({ orders: 1, netSales: 270_000 });
  });
});

async function getQueueProcess() {
  const { getQueue } = await import("@/server/queue");
  while ((await getQueue().process(jobHandlers, { limit: 5, workerId: "test" })).claimed > 0);
}
