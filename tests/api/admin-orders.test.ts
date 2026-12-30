import { and, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "@/server/app";
import { getDb } from "@/server/db/client";
import { activityLog, cities, orderItems, orders, productVariants, products, stockMovements } from "@/server/db/schema";
import { seedCities } from "@/server/db/seed/cities";
import { seedSettings } from "@/server/db/seed/settings";
import { resetEnvCache } from "@/server/lib/env";
import { computeLineTax } from "@/server/services/pricing";
import { createProduct } from "@/server/services/products";
import { createCategory } from "@/server/services/taxonomy";
import type {
  AdminOrderActionResult,
  AdminOrderDetail,
  AdminOrderListResult,
  AdminStatusTarget,
  AdminVariantSearchResult,
} from "@/shared/admin-orders";
import { productInputSchema } from "@/shared/catalog";
import { ORDER_STATUSES, ORDER_TRANSITIONS, type OrderStatus, type PlaceOrderResult } from "@/shared/orders";
import { authed, createUser, ORIGIN, signIn } from "../setup/auth";
import { makeActor } from "../setup/catalog";

// Phase 8: admin order management API — list/filters/search/queue (FR-A3.1), state machine with
// history + activity log (FR-A3.2, FR-A8.2), edit before shipping (FR-A3.4), customer
// confirmation + stats (FR-C.1, FR-C.2, FR-C.3), staff can do every order action, auth (NFR-7).

let lahore: number;
let karachi: number;
let categoryId: number;
let seq = 0;
let staffCookie: string;
let staffName: string;

beforeAll(() => {
  resetEnvCache();
});

beforeEach(async () => {
  const db = getDb();
  seedSettings(db);
  seedCities(db);
  categoryId = createCategory(db, makeActor(db), { name: "Admin Orders" }).id;
  const all = db.select().from(cities).all();
  lahore = all.find((c) => c.name === "Lahore")!.id;
  karachi = all.find((c) => c.name === "Karachi")!.id;
  const staff = await createUser("staff");
  staffName = staff.name;
  staffCookie = await signIn(staff.email);
});

type ErrorBody = { error: { code: string; message: string; fields?: Record<string, string[]> } };

async function expectJson<T>(res: Response, status: number): Promise<T> {
  const text = await res.text();
  expect(res.status, text).toBe(status);
  return JSON.parse(text) as T;
}

const api = (method: string, path: string, body?: unknown, cookie = staffCookie) =>
  app.request(path, authed(cookie, { method, body: body === undefined ? undefined : JSON.stringify(body) }));

function seedProduct(stock: number, extra: Record<string, unknown> = {}) {
  const db = getDb();
  seq += 1;
  const p = createProduct(
    db,
    makeActor(db),
    productInputSchema.parse({
      name: `Admin Order Tracksuit ${seq}`,
      categoryId,
      price: 349_900,
      status: "published",
      variants: [{ sku: `AO-${seq}`, stock }],
      ...extra,
    }),
  );
  return { productId: p.id, variantId: p.variants[0]!.id, sku: `AO-${seq}`, name: p.name };
}
const stockOf = (variantId: number) =>
  getDb().select({ s: productVariants.stock }).from(productVariants).where(eq(productVariants.id, variantId)).get()!.s;

let ipSeq = 0;
async function placeOrder(
  items: { variantId: number; quantity: number }[],
  opts: { phone?: string; name?: string; cityId?: number } = {},
) {
  ipSeq += 1;
  const res = await app.request("/api/checkout/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, "x-forwarded-for": `10.8.${Math.floor(ipSeq / 250)}.${ipSeq % 250}` },
    body: JSON.stringify({
      idempotencyKey: crypto.randomUUID(),
      items,
      customerName: opts.name ?? "Bilal Ahmed",
      phone: opts.phone ?? "03001234567",
      email: "",
      cityId: opts.cityId ?? lahore,
      area: "Gulberg III",
      addressLine: "Flat 3, Block B, Gulberg III",
      paymentMethod: "cod",
    }),
  });
  const placed = await expectJson<PlaceOrderResult>(res, 201);
  const row = getDb().select().from(orders).where(eq(orders.orderNumber, placed.orderNumber)).get()!;
  return { ...placed, id: row.id };
}

/** Test setup only: put an order in a state without going through the API. */
function forceStatus(id: number, status: OrderStatus, extra: Partial<typeof orders.$inferInsert> = {}) {
  getDb().update(orders).set({ status, ...extra }).where(eq(orders.id, id)).run();
}

const detail = async (id: number) => (await expectJson<AdminOrderDetail>(await api("GET", `/api/admin/orders/${id}`), 200));
const list = async (qs = "") => expectJson<AdminOrderListResult>(await api("GET", `/api/admin/orders${qs}`), 200);
const confirm = (id: number, body: unknown = { via: "whatsapp", note: "Customer said yes" }, cookie?: string) =>
  api("POST", `/api/admin/orders/${id}/confirm`, body, cookie);
const setStatus = (id: number, to: AdminStatusTarget, note?: string, cookie?: string) =>
  api("POST", `/api/admin/orders/${id}/status`, { to, note }, cookie);
const cancel = (id: number, reason = "Customer changed their mind", cookie?: string) =>
  api("POST", `/api/admin/orders/${id}/cancel`, { reason }, cookie);
const edit = (id: number, body: unknown, cookie?: string) => api("PATCH", `/api/admin/orders/${id}`, body, cookie);

// ── Auth ────────────────────────────────────────────────────────────────────
describe("auth on /api/admin/orders", () => {
  it("401s without a session and 403s a customer on every order route", async () => {
    const { variantId } = seedProduct(5);
    const o = await placeOrder([{ variantId, quantity: 1 }]);
    await createUser("customer", "shopper@zainwear.test");
    const customer = await signIn("shopper@zainwear.test");
    const routes: Array<[string, string, unknown?]> = [
      ["GET", "/api/admin/orders"],
      ["GET", "/api/admin/orders?queue=pending"],
      ["GET", `/api/admin/orders/${o.id}`],
      ["GET", `/api/admin/orders/${o.id}/invoice.pdf`],
      ["GET", "/api/admin/variants/search?q=AO"],
      ["POST", `/api/admin/orders/${o.id}/confirm`, { via: "call" }],
      ["POST", `/api/admin/orders/${o.id}/status`, { to: "packed" }],
      ["POST", `/api/admin/orders/${o.id}/cancel`, { reason: "Nope nope" }],
      ["PATCH", `/api/admin/orders/${o.id}`, { notes: "x" }],
    ];
    for (const [method, path, body] of routes) {
      const anon = await app.request(path, {
        method,
        headers: { "content-type": "application/json", origin: ORIGIN },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      expect(anon.status, `${method} ${path} anon`).toBe(401);
      expect((await api(method, path, body, customer)).status, `${method} ${path} customer`).toBe(403);
    }
    const row = getDb().select().from(orders).where(eq(orders.id, o.id)).get()!;
    expect(row.status).toBe("pending_confirmation");
    expect(row.notes).toBeNull();
  });

  it("404s an unknown order id", async () => {
    const body = await expectJson<ErrorBody>(await api("GET", "/api/admin/orders/999999"), 404);
    expect(body.error.code).toBe("ORDER_NOT_FOUND");
    expect((await confirm(999999)).status).toBe(404);
  });
});

// ── State machine ───────────────────────────────────────────────────────────
describe("state machine through the admin API (FR-A3.2)", () => {
  type Action = { name: string; to: OrderStatus; run: (id: number) => Response | Promise<Response> };
  const actions: Action[] = [
    { name: "confirm", to: "confirmed", run: (id) => confirm(id, { via: "call" }) },
    { name: "status packed", to: "packed", run: (id) => setStatus(id, "packed") },
    { name: "status shipped", to: "shipped", run: (id) => setStatus(id, "shipped") },
    { name: "status delivered", to: "delivered", run: (id) => setStatus(id, "delivered") },
    { name: "cancel", to: "cancelled", run: (id) => cancel(id) },
  ];

  it("allows exactly the ORDER_TRANSITIONS moves from every status, as Staff", async () => {
    const { variantId } = seedProduct(1000);
    const checked: string[] = [];
    for (const from of ORDER_STATUSES) {
      for (const action of actions) {
        const o = await placeOrder([{ variantId, quantity: 1 }]);
        if (from !== "pending_confirmation") forceStatus(o.id, from);
        const allowed = ORDER_TRANSITIONS[from].includes(action.to);
        const res = await action.run(o.id);
        const label = `${action.name} from ${from}`;
        if (allowed) {
          const body = await expectJson<AdminOrderActionResult>(res, 200);
          expect(body.order.status, label).toBe(action.to);
        } else {
          const text = await res.text();
          expect(res.status, `${label}: ${text}`).toBe(409);
          const code = (JSON.parse(text) as ErrorBody).error.code;
          if (action.name === "cancel") expect(["ORDER_NOT_CANCELLABLE", "INVALID_TRANSITION"], label).toContain(code);
          else expect(code, label).toBe("INVALID_TRANSITION");
          const row = getDb().select().from(orders).where(eq(orders.id, o.id)).get()!;
          expect(row.status, label).toBe(from);
        }
        checked.push(label);
      }
    }
    expect(checked).toHaveLength(ORDER_STATUSES.length * actions.length);
  });

  it("cancel after shipping is ORDER_NOT_CANCELLABLE", async () => {
    const { variantId } = seedProduct(10);
    for (const s of ["shipped", "delivered"] as const) {
      const o = await placeOrder([{ variantId, quantity: 1 }]);
      forceStatus(o.id, s);
      const body = await expectJson<ErrorBody>(await cancel(o.id), 409);
      expect(body.error.code).toBe("ORDER_NOT_CANCELLABLE");
    }
  });

  it("detail exposes the allowed actions per status (canConfirm, canCancel, canEdit, nextStatuses)", async () => {
    const { variantId } = seedProduct(100);
    const expected: Record<OrderStatus, { confirm: boolean; cancel: boolean; edit: boolean; next: AdminStatusTarget[] }> = {
      pending_confirmation: { confirm: true, cancel: true, edit: true, next: [] },
      confirmed: { confirm: false, cancel: true, edit: true, next: ["packed", "shipped"] },
      packed: { confirm: false, cancel: true, edit: true, next: ["shipped"] },
      shipped: { confirm: false, cancel: false, edit: false, next: ["delivered"] },
      delivered: { confirm: false, cancel: false, edit: false, next: [] },
      cancelled: { confirm: false, cancel: false, edit: false, next: [] },
      returned: { confirm: false, cancel: false, edit: false, next: [] },
      refunded: { confirm: false, cancel: false, edit: false, next: [] },
    };
    for (const s of ORDER_STATUSES) {
      const o = await placeOrder([{ variantId, quantity: 1 }]);
      if (s !== "pending_confirmation") forceStatus(o.id, s);
      const d = await detail(o.id);
      expect({ confirm: d.canConfirm, cancel: d.canCancel, edit: d.canEdit, next: [...d.nextStatuses].sort() }, s).toEqual({
        ...expected[s],
        next: [...expected[s].next].sort(),
      });
    }
  });

  it("staff runs pending → confirmed (WhatsApp) → packed → shipped → delivered with history and activity log", async () => {
    const { variantId } = seedProduct(5);
    const o = await placeOrder([{ variantId, quantity: 2 }]);
    const ip = { "x-forwarded-for": "10.7.7.7" };
    const call = (path: string, body: unknown) => app.request(path, authed(staffCookie, { method: "POST", body: JSON.stringify(body), headers: ip }));

    const c = await expectJson<AdminOrderActionResult>(await call(`/api/admin/orders/${o.id}/confirm`, { via: "whatsapp", note: "Confirmed on WhatsApp" }), 200);
    expect(c.order).toMatchObject({ status: "confirmed", confirmedVia: "whatsapp", canConfirm: false });
    expect(c.order.confirmedAt).toBeGreaterThan(0);
    await expectJson(await call(`/api/admin/orders/${o.id}/status`, { to: "packed", note: "Bagged" }), 200);
    const s = await expectJson<AdminOrderActionResult>(await call(`/api/admin/orders/${o.id}/status`, { to: "shipped" }), 200);
    expect(s.order.shippedAt).toBeGreaterThan(0);
    expect(s.order.canEdit).toBe(false);
    const d = await expectJson<AdminOrderActionResult>(await call(`/api/admin/orders/${o.id}/status`, { to: "delivered" }), 200);
    expect(d.order).toMatchObject({ status: "delivered", paymentStatus: "paid", nextStatuses: [] });
    expect(d.order.deliveredAt).toBeGreaterThan(0);

    // Timeline: placed by the guest, then four staff moves with the staff name.
    expect(d.order.history.map((h) => h.toStatus)).toEqual(["pending_confirmation", "confirmed", "packed", "shipped", "delivered"]);
    const staffMoves = d.order.history.slice(1);
    for (const h of staffMoves) {
      expect(h.actorType).toBe("staff");
      expect(h.actorName).toBe(staffName);
      expect(h.createdAt).toBeGreaterThan(0);
      expect(h.toStatusLabel).toBeTruthy();
    }
    expect(staffMoves[0]).toMatchObject({ fromStatus: "pending_confirmation", contactMethod: "whatsapp", note: "Confirmed on WhatsApp" });
    expect(staffMoves[1]).toMatchObject({ fromStatus: "confirmed", note: "Bagged" });

    const logs = getDb().select().from(activityLog).where(eq(activityLog.entityId, o.orderNumber)).all();
    expect(logs.map((l) => l.action).sort()).toEqual(["order.confirmed", "order.delivered", "order.packed", "order.shipped"]);
    for (const l of logs) {
      expect(l.userName).toBe(staffName);
      expect(l.entityType).toBe("order");
      expect(l.ipAddress).toBe("10.7.7.7");
    }
    expect(logs.find((l) => l.action === "order.confirmed")!.meta).toMatchObject({ from: "pending_confirmation", to: "confirmed" });
  });

  it("an admin's moves are recorded as admin", async () => {
    await createUser("admin");
    const adminCookie = await signIn("admin@zainwear.test");
    const { variantId } = seedProduct(5);
    const o = await placeOrder([{ variantId, quantity: 1 }]);
    const c = await expectJson<AdminOrderActionResult>(await confirm(o.id, { via: "call" }, adminCookie), 200);
    expect(c.order.history.at(-1)).toMatchObject({ actorType: "admin", actorName: "Admin User", contactMethod: "call" });
  });

  it("validates confirm, status and cancel bodies (422)", async () => {
    const { variantId } = seedProduct(5);
    const o = await placeOrder([{ variantId, quantity: 1 }]);
    for (const res of [
      await confirm(o.id, {}),
      await confirm(o.id, { via: "sms" }),
      await api("POST", `/api/admin/orders/${o.id}/status`, { to: "returned" }),
      await api("POST", `/api/admin/orders/${o.id}/status`, { to: "cancelled" }),
      await api("POST", `/api/admin/orders/${o.id}/cancel`, { reason: "x" }),
      await api("POST", `/api/admin/orders/${o.id}/cancel`, {}),
    ]) {
      const body = await expectJson<ErrorBody>(res, 422);
      expect(body.error.code).toBe("VALIDATION_ERROR");
    }
    expect((await detail(o.id)).status).toBe("pending_confirmation");
  });
});

// ── Cancel ──────────────────────────────────────────────────────────────────
describe("POST /api/admin/orders/:id/cancel", () => {
  it("restores stock for every line, saves the reason and logs the staff member", async () => {
    const a = seedProduct(10);
    const b = seedProduct(4);
    const o = await placeOrder([
      { variantId: a.variantId, quantity: 3 },
      { variantId: b.variantId, quantity: 2 },
    ]);
    expect([stockOf(a.variantId), stockOf(b.variantId)]).toEqual([7, 2]);
    forceStatus(o.id, "packed");
    const res = await expectJson<AdminOrderActionResult>(await cancel(o.id, "Customer refused on the phone"), 200);
    expect(res.order).toMatchObject({ status: "cancelled", cancelReason: "Customer refused on the phone", canCancel: false, canEdit: false });
    expect(res.order.cancelledAt).toBeGreaterThan(0);
    expect([stockOf(a.variantId), stockOf(b.variantId)]).toEqual([10, 4]);
    const moves = getDb().select().from(stockMovements).where(and(eq(stockMovements.orderId, o.id), eq(stockMovements.reason, "order_cancelled"))).all();
    expect(moves.map((m) => m.delta).sort()).toEqual([2, 3]);
    expect(res.order.history.at(-1)).toMatchObject({ toStatus: "cancelled", actorType: "staff", actorName: staffName, note: "Customer refused on the phone" });
    const log = getDb().select().from(activityLog).where(and(eq(activityLog.entityId, o.orderNumber), eq(activityLog.action, "order.cancelled"))).get();
    expect(log?.userName).toBe(staffName);

    // Cancelling twice does not restore stock twice.
    expect((await cancel(o.id)).status).toBe(409);
    expect([stockOf(a.variantId), stockOf(b.variantId)]).toEqual([10, 4]);
  });
});

// ── Edit ────────────────────────────────────────────────────────────────────
describe("PATCH /api/admin/orders/:id (FR-A3.4)", () => {
  const items = (d: AdminOrderDetail) =>
    Object.fromEntries(d.items.map((i) => [i.variantId, { qty: i.quantity, unit: i.unitPrice, line: i.lineTotal }]));

  it("increase and decrease quantities move stock by the delta and recompute totals", async () => {
    const a = seedProduct(10, { gstPercent: 18 });
    const b = seedProduct(10);
    const o = await placeOrder([
      { variantId: a.variantId, quantity: 2 },
      { variantId: b.variantId, quantity: 3 },
    ]);
    expect([stockOf(a.variantId), stockOf(b.variantId)]).toEqual([8, 7]);

    const res = await expectJson<AdminOrderActionResult>(
      await edit(o.id, { items: [{ variantId: a.variantId, quantity: 5 }, { variantId: b.variantId, quantity: 1 }] }),
      200,
    );
    expect([stockOf(a.variantId), stockOf(b.variantId)]).toEqual([5, 9]);
    expect(items(res.order)).toEqual({
      [a.variantId]: { qty: 5, unit: 349_900, line: 1_749_500 },
      [b.variantId]: { qty: 1, unit: 349_900, line: 349_900 },
    });
    expect(res.order.subtotal).toBe(2_099_400);
    expect(res.order.taxTotal).toBe(computeLineTax(1_749_500, 18, true));
    expect(res.order.deliveryFee).toBe(0);
    expect(res.order.grandTotal).toBe(2_099_400);
    expect(res.order.status).toBe("pending_confirmation");

    const moves = getDb().select().from(stockMovements).where(and(eq(stockMovements.orderId, o.id), eq(stockMovements.reason, "order_edited"))).all();
    expect(Object.fromEntries(moves.map((m) => [m.variantId, m.delta]))).toEqual({ [a.variantId]: -3, [b.variantId]: 2 });

    // Edits don't add a status history row but do write the activity log.
    expect(res.order.history).toHaveLength(1);
    const log = getDb().select().from(activityLog).where(and(eq(activityLog.entityId, o.orderNumber), eq(activityLog.action, "order.edit"))).get();
    expect(log?.userName).toBe(staffName);
    expect(log?.entityType).toBe("order");
  });

  it("removing a line returns its stock; adding a line takes stock at today's price", async () => {
    const a = seedProduct(10);
    const b = seedProduct(10);
    const c = seedProduct(10, { price: 199_900 });
    const o = await placeOrder([
      { variantId: a.variantId, quantity: 2 },
      { variantId: b.variantId, quantity: 2 },
    ]);
    const res = await expectJson<AdminOrderActionResult>(
      await edit(o.id, { items: [{ variantId: a.variantId, quantity: 2 }, { variantId: c.variantId, quantity: 3 }] }),
      200,
    );
    expect([stockOf(a.variantId), stockOf(b.variantId), stockOf(c.variantId)]).toEqual([8, 10, 7]);
    expect(items(res.order)).toEqual({
      [a.variantId]: { qty: 2, unit: 349_900, line: 699_800 },
      [c.variantId]: { qty: 3, unit: 199_900, line: 599_700 },
    });
    expect(res.order.subtotal).toBe(1_299_500);
    expect(res.order.grandTotal).toBe(1_299_500);
    expect(getDb().select().from(orderItems).where(eq(orderItems.orderId, o.id)).all()).toHaveLength(2);
  });

  it("keeps the charged unit price for existing lines; new variants take today's (sale) price", async () => {
    const a = seedProduct(10);
    const b = seedProduct(10);
    const o = await placeOrder([{ variantId: a.variantId, quantity: 1 }]);
    // Prices change after the order was placed.
    getDb().update(products).set({ price: 999_900, minPrice: 999_900 }).where(eq(products.id, a.productId)).run();
    getDb().update(productVariants).set({ price: 999_900 }).where(eq(productVariants.id, a.variantId)).run();
    getDb().update(productVariants).set({ price: 249_900 }).where(eq(productVariants.id, b.variantId)).run();

    const res = await expectJson<AdminOrderActionResult>(
      await edit(o.id, { items: [{ variantId: a.variantId, quantity: 2 }, { variantId: b.variantId, quantity: 1 }] }),
      200,
    );
    expect(items(res.order)).toEqual({
      [a.variantId]: { qty: 2, unit: 349_900, line: 699_800 },
      [b.variantId]: { qty: 1, unit: 249_900, line: 249_900 },
    });
    expect(res.order.subtotal).toBe(949_700);
  });

  it("a stock shortfall rolls the whole edit back with 409 STOCK_CHANGED", async () => {
    const a = seedProduct(10);
    const b = seedProduct(2);
    const o = await placeOrder([
      { variantId: a.variantId, quantity: 2 },
      { variantId: b.variantId, quantity: 1 },
    ]);
    const before = await detail(o.id);
    const body = await expectJson<ErrorBody>(
      await edit(o.id, {
        items: [{ variantId: a.variantId, quantity: 5 }, { variantId: b.variantId, quantity: 5 }],
        addressLine: "House 99, Street 1, DHA Phase 5",
      }),
      409,
    );
    expect(body.error.code).toBe("STOCK_CHANGED");
    expect(body.error.message).toContain(b.name);
    expect([stockOf(a.variantId), stockOf(b.variantId)]).toEqual([8, 1]);
    const after = await detail(o.id);
    expect(after.items).toEqual(before.items.map((i) => ({ ...i, currentStock: i.variantId === a.variantId ? 8 : 1 })));
    expect(after.addressLine).toBe(before.addressLine);
    expect(after.grandTotal).toBe(before.grandTotal);
    expect(getDb().select().from(stockMovements).where(eq(stockMovements.reason, "order_edited")).all()).toHaveLength(0);
  });

  it("is not editable once shipped (or later), 409 ORDER_NOT_EDITABLE", async () => {
    const { variantId } = seedProduct(10);
    for (const s of ["shipped", "delivered", "cancelled", "returned", "refunded"] as const) {
      const o = await placeOrder([{ variantId, quantity: 1 }]);
      forceStatus(o.id, s);
      const stock = stockOf(variantId);
      const body = await expectJson<ErrorBody>(await edit(o.id, { items: [{ variantId, quantity: 3 }] }), 409);
      expect(body.error.code, s).toBe("ORDER_NOT_EDITABLE");
      expect(stockOf(variantId)).toBe(stock);
    }
    for (const s of ["confirmed", "packed"] as const) {
      const o = await placeOrder([{ variantId, quantity: 1 }]);
      forceStatus(o.id, s);
      await expectJson(await edit(o.id, { notes: "Gift wrap please" }), 200);
    }
  });

  it("edits address and contact fields and re-snapshots the city", async () => {
    const { variantId } = seedProduct(10);
    const o = await placeOrder([{ variantId, quantity: 1 }]);
    const res = await expectJson<AdminOrderActionResult>(
      await edit(o.id, {
        customerName: "Bilal A. Khan",
        phone: "0321 7654321",
        email: "bilal@example.com",
        cityId: karachi,
        addressLine: "House 4, Street 2, Clifton Block 5",
        notes: "Deliver after 5pm",
      }),
      200,
    );
    expect(res.order).toMatchObject({
      customerName: "Bilal A. Khan",
      phone: "+923217654321",
      email: "bilal@example.com",
      cityId: karachi,
      cityName: "Karachi",
      province: "Sindh",
      addressLine: "House 4, Street 2, Clifton Block 5",
      notes: "Deliver after 5pm",
    });
    expect(stockOf(variantId)).toBe(9);
  });

  it("rejects bad edits: empty body, empty items, bad phone, unknown city", async () => {
    const { variantId } = seedProduct(10);
    const o = await placeOrder([{ variantId, quantity: 1 }]);
    for (const body of [{}, { items: [] }, { phone: "12345" }, { addressLine: "short" }]) {
      const res = await expectJson<ErrorBody>(await edit(o.id, body), 422);
      expect(res.error.code).toBe("VALIDATION_ERROR");
    }
    const city = await expectJson<ErrorBody>(await edit(o.id, { cityId: 999_999 }), 422);
    expect(city.error.code).toBe("CITY_INVALID");
    const missing = await edit(o.id, { items: [{ variantId: 999_999, quantity: 1 }] });
    expect([404, 409, 422]).toContain(missing.status);
    expect(stockOf(variantId)).toBe(9);
  });
});

// ── List, filters, search, queue ────────────────────────────────────────────
describe("GET /api/admin/orders (FR-A3.1)", () => {
  async function fixture() {
    const { variantId } = seedProduct(100);
    const day = (iso: string) => new Date(iso).getTime();
    const a = await placeOrder([{ variantId, quantity: 1 }], { name: "Ayesha Khan", phone: "03001110001" });
    const b = await placeOrder([{ variantId, quantity: 2 }], { name: "Usman Tariq", phone: "03211110002", cityId: karachi });
    const c = await placeOrder([{ variantId, quantity: 3 }], { name: "Sana 100% Mir", phone: "03331110003" });
    // created_at: a = 1 Jan 2026 23:30 PKT (18:30 UTC), b = 2 Jan 2026 00:30 PKT (1 Jan 19:30 UTC), c = 5 Jan.
    getDb().update(orders).set({ createdAt: day("2026-01-01T18:30:00Z") }).where(eq(orders.id, a.id)).run();
    getDb().update(orders).set({ createdAt: day("2026-01-01T19:30:00Z") }).where(eq(orders.id, b.id)).run();
    getDb().update(orders).set({ createdAt: day("2026-01-05T09:00:00Z") }).where(eq(orders.id, c.id)).run();
    return { a, b, c };
  }
  const numbers = (r: AdminOrderListResult) => r.orders.map((o) => o.orderNumber);

  it("lists newest first with row fields and the pending count", async () => {
    const { a, b, c } = await fixture();
    forceStatus(b.id, "confirmed");
    const r = await list();
    expect(numbers(r)).toEqual([c.orderNumber, b.orderNumber, a.orderNumber]);
    expect(r).toMatchObject({ total: 3, page: 1, pageSize: 25, pendingCount: 2 });
    expect(r.orders.find((o) => o.id === b.id)).toMatchObject({
      status: "confirmed",
      paymentMethod: "cod",
      paymentStatus: "unpaid",
      customerName: "Usman Tariq",
      phone: "+923211110002",
      cityName: "Karachi",
      itemCount: 2,
      grandTotal: 699_800,
      blacklisted: false,
    });
    expect(r.orders[0]!.statusLabel).toBeTruthy();
  });

  it("pending queue is pending_confirmation only, oldest first", async () => {
    const { a, b, c } = await fixture();
    forceStatus(b.id, "confirmed");
    const r = await list("?queue=pending");
    expect(numbers(r)).toEqual([a.orderNumber, c.orderNumber]);
    expect(r.total).toBe(2);
    expect(r.pendingCount).toBe(2);
  });

  it("filters by status, payment method, city and Asia/Karachi date range", async () => {
    const { a, b, c } = await fixture();
    forceStatus(c.id, "packed");
    expect(numbers(await list("?status=packed"))).toEqual([c.orderNumber]);
    expect(numbers(await list("?status=pending_confirmation"))).toEqual([b.orderNumber, a.orderNumber]);
    expect((await list("?paymentMethod=cod")).total).toBe(3);
    expect((await list("?paymentMethod=jazzcash")).total).toBe(0);
    expect(numbers(await list(`?cityId=${karachi}`))).toEqual([b.orderNumber]);
    // Karachi days: a is 1 Jan, b is 2 Jan (though both are 1 Jan in UTC).
    expect(numbers(await list("?from=2026-01-01&to=2026-01-01"))).toEqual([a.orderNumber]);
    expect(numbers(await list("?from=2026-01-02&to=2026-01-02"))).toEqual([b.orderNumber]);
    expect(numbers(await list("?from=2026-01-02"))).toEqual([c.orderNumber, b.orderNumber]);
    expect(numbers(await list("?to=2026-01-04"))).toEqual([b.orderNumber, a.orderNumber]);
    expect(numbers(await list(`?status=pending_confirmation&cityId=${lahore}`))).toEqual([a.orderNumber]);
  });

  it("searches by order number, customer name and phone in 03…, +92… and spaced form", async () => {
    const { a, b, c } = await fixture();
    expect(numbers(await list(`?q=${encodeURIComponent(a.orderNumber)}`))).toEqual([a.orderNumber]);
    const digits = a.orderNumber.replace(/\D/g, "");
    expect(numbers(await list(`?q=${digits}`))).toContain(a.orderNumber);
    expect(numbers(await list("?q=usman"))).toEqual([b.orderNumber]);
    expect(numbers(await list("?q=Khan"))).toEqual([a.orderNumber]);
    expect(numbers(await list("?q=03211110002"))).toEqual([b.orderNumber]);
    expect(numbers(await list(`?q=${encodeURIComponent("+923211110002")}`))).toEqual([b.orderNumber]);
    expect(numbers(await list(`?q=${encodeURIComponent("0333 1110003")}`))).toEqual([c.orderNumber]);
    // LIKE wildcards are escaped.
    expect(numbers(await list(`?q=${encodeURIComponent("100%")}`))).toEqual([c.orderNumber]);
    expect((await list(`?q=${encodeURIComponent("%")}`)).total).toBe(1);
    expect((await list(`?q=${encodeURIComponent("_")}`)).total).toBe(0);
    expect((await list("?q=nobody")).total).toBe(0);
  });

  it("paginates and validates the query", async () => {
    await fixture();
    const p1 = await list("?pageSize=2&page=1");
    const p2 = await list("?pageSize=2&page=2");
    expect(p1.orders).toHaveLength(2);
    expect(p2.orders).toHaveLength(1);
    expect(p1.total).toBe(3);
    expect(new Set([...numbers(p1), ...numbers(p2)]).size).toBe(3);
    for (const qs of ["?status=lost", "?from=01-01-2026", "?pageSize=500", "?paymentMethod=card"]) {
      expect((await api("GET", `/api/admin/orders${qs}`)).status, qs).toBe(422);
    }
  });
});

// ── Detail + customer stats ─────────────────────────────────────────────────
describe("GET /api/admin/orders/:id (FR-C.2, FR-C.3)", () => {
  it("returns items, totals, links and customer stats for the phone (excluding this order)", async () => {
    const { variantId, sku } = seedProduct(50, { gstPercent: 18 });
    const phone = "03451234567";
    const past = [];
    for (const s of ["delivered", "delivered", "cancelled", "returned", "confirmed"] as const) {
      const o = await placeOrder([{ variantId, quantity: 1 }], { phone });
      forceStatus(o.id, s);
      past.push(o);
    }
    await placeOrder([{ variantId, quantity: 1 }], { phone: "03009999999" }); // another customer
    const o = await placeOrder([{ variantId, quantity: 2 }], { phone: "0345 1234567" });

    const d = await detail(o.id);
    expect(d).toMatchObject({
      orderNumber: o.orderNumber,
      status: "pending_confirmation",
      paymentMethod: "cod",
      phone: "+923451234567",
      cityName: "Lahore",
      province: "Punjab",
      subtotal: 699_800,
      taxTotal: computeLineTax(699_800, 18, true),
      grandTotal: 699_800,
      blacklisted: false,
      blacklistReason: null,
      whatsappUrl: "https://wa.me/923451234567",
      telUrl: "tel:+923451234567",
    });
    expect(d.paymentMethodLabel).toMatch(/cash on delivery/i);
    expect(d.invoiceUrl).toContain(String(o.id));
    expect(d.items).toEqual([expect.objectContaining({ variantId, sku, quantity: 2, unitPrice: 349_900, lineTotal: 699_800, currentStock: 50 - 8 })]);
    expect(d.customer).toMatchObject({ pastOrders: 5, delivered: 2, cancelled: 1, returned: 1 });
    expect(d.customer.recent).toHaveLength(5);
    expect(d.customer.recent.map((r) => r.id)).not.toContain(o.id);
    expect(d.customer.recent.map((r) => r.id).sort()).toEqual(past.map((p) => p.id).sort());

    // A first-time customer has zero stats.
    const fresh = await placeOrder([{ variantId, quantity: 1 }], { phone: "03120000001" });
    expect((await detail(fresh.id)).customer).toEqual({ pastOrders: 0, delivered: 0, cancelled: 0, returned: 0, recent: [] });
  });

  it("caps recent orders at 10", async () => {
    const { variantId } = seedProduct(50);
    for (let i = 0; i < 12; i++) await placeOrder([{ variantId, quantity: 1 }], { phone: "03007770000" });
    const o = await placeOrder([{ variantId, quantity: 1 }], { phone: "03007770000" });
    const d = await detail(o.id);
    expect(d.customer.pastOrders).toBe(12);
    expect(d.customer.recent).toHaveLength(10);
  });

  it("serves the invoice PDF to staff", async () => {
    const { variantId } = seedProduct(5);
    const o = await placeOrder([{ variantId, quantity: 1 }]);
    const res = await api("GET", `/api/admin/orders/${o.id}/invoice.pdf`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/pdf");
    expect(Buffer.from(await res.arrayBuffer()).subarray(0, 4).toString()).toBe("%PDF");
  });
});

// ── Variant picker ──────────────────────────────────────────────────────────
describe("GET /api/admin/variants/search", () => {
  it("finds variants by product name or SKU, published or draft, with price and stock", async () => {
    const pub = seedProduct(7);
    const draft = seedProduct(3, { status: "draft", price: 129_900 });
    const bySku = await expectJson<AdminVariantSearchResult>(await api("GET", `/api/admin/variants/search?q=${draft.sku}`), 200);
    expect(bySku.variants).toEqual([
      expect.objectContaining({ variantId: draft.variantId, productId: draft.productId, sku: draft.sku, price: 129_900, stock: 3 }),
    ]);
    const byName = await expectJson<AdminVariantSearchResult>(await api("GET", `/api/admin/variants/search?q=${encodeURIComponent("Admin Order Tracksuit")}`), 200);
    expect(byName.variants.map((v) => v.variantId)).toEqual(expect.arrayContaining([pub.variantId, draft.variantId]));
  });
});
