import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "@/server/app";
import { getDb } from "@/server/db/client";
import { cities, orders, orderStatusHistory, productVariants, stockMovements } from "@/server/db/schema";
import { seedCities } from "@/server/db/seed/cities";
import { seedSettings } from "@/server/db/seed/settings";
import { resetEnvCache } from "@/server/lib/env";
import { createProduct } from "@/server/services/products";
import { createCategory } from "@/server/services/taxonomy";
import { productInputSchema } from "@/shared/catalog";
import type {
  CancelOrderResult,
  OrderDetail,
  OrderLookupResult,
  OrderStatus,
  PlaceOrderResult,
  RecentOrdersResult,
} from "@/shared/orders";
import { makeActor } from "../setup/catalog";

// Phase 7: guest order access (FR-6.3), detail + status (FR-8.2, FR-C.1), cancel (FR-8.3),
// lookup by number + phone (FR-8.4), invoice PDF with GST (FR-T.2, D10), NFR-7.

const ORIGIN = "http://localhost:3000";
let lahore: number;
let categoryId: number;
let seq = 0;

beforeAll(() => {
  resetEnvCache();
});

beforeEach(() => {
  const db = getDb();
  seedSettings(db);
  seedCities(db);
  categoryId = createCategory(db, makeActor(db), { name: "Orders" }).id;
  lahore = db.select().from(cities).all().find((c) => c.name === "Lahore")!.id;
});

const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  app.request(path, {
    method,
    headers: { "Content-Type": "application/json", Origin: ORIGIN, "x-forwarded-for": "10.2.0.1", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

async function expectJson<T>(res: Response, status: number): Promise<T> {
  const text = await res.text();
  expect(res.status, text).toBe(status);
  return JSON.parse(text) as T;
}
type ErrorBody = { error: { code: string; message: string } };

function seedProduct(stock: number, extra: Record<string, unknown> = {}) {
  const db = getDb();
  seq += 1;
  const p = createProduct(
    db,
    makeActor(db),
    productInputSchema.parse({
      name: `Order Tracksuit ${seq}`,
      categoryId,
      price: 349_900,
      status: "published",
      variants: [{ sku: `OR-${seq}`, stock }],
      ...extra,
    }),
  );
  return { productId: p.id, variantId: p.variants[0]!.id, name: p.name };
}
const stockOf = (variantId: number) =>
  getDb().select({ s: productVariants.stock }).from(productVariants).where(eq(productVariants.id, variantId)).get()!.s;

async function placeOrder(variantId: number, quantity = 2, phone = "03001234567") {
  return expectJson<PlaceOrderResult>(
    await call("POST", "/api/checkout/orders", {
      idempotencyKey: crypto.randomUUID(),
      items: [{ variantId, quantity }],
      customerName: "Bilal Ahmed",
      phone,
      email: "",
      cityId: lahore,
      area: "Gulberg III",
      addressLine: "Flat 3, Block B, Gulberg III",
      paymentMethod: "cod",
    }),
    201,
  );
}

// Test setup only: move an order along without the admin UI (Phase 8 adds staff routes).
function forceStatus(orderNumber: string, status: OrderStatus) {
  getDb().update(orders).set({ status }).where(eq(orders.orderNumber, orderNumber)).run();
}

const detail = (n: string, token?: string) => call("GET", `/api/orders/${n}`, undefined, token ? { "X-Order-Token": token } : {});
const cancel = (n: string, token: string, reason?: string) =>
  call("POST", `/api/orders/${n}/cancel`, reason === undefined ? {} : { reason }, { "X-Order-Token": token });
const lookup = (orderNumber: string, phone: string, ip = "10.2.0.1") =>
  call("POST", "/api/orders/lookup", { orderNumber, phone }, { "x-forwarded-for": ip });

describe("GET /api/orders/:number", () => {
  it("returns the order with a valid token: lines, totals, timeline, cancel allowed", async () => {
    const { variantId, name } = seedProduct(5, { gstPercent: 18 });
    const o = await placeOrder(variantId);
    const d = await expectJson<OrderDetail>(await detail(o.orderNumber, o.token), 200);
    expect(d).toMatchObject({
      orderNumber: o.orderNumber,
      status: "pending_confirmation",
      paymentMethod: "cod",
      paymentStatus: "unpaid",
      customerName: "Bilal Ahmed",
      phone: "+923001234567",
      email: null,
      cityName: "Lahore",
      subtotal: 699_800,
      grandTotal: 699_800,
      deliveryFee: 0,
      pricesIncludeTax: true,
      canCancel: true,
      trackingNumber: null,
      cancelledAt: null,
    });
    expect(d.statusLabel).toBeTruthy();
    expect(d.paymentMethodLabel).toMatch(/cash on delivery/i);
    expect(d.openParcelText).toBeTruthy();
    expect(d.items).toEqual([
      expect.objectContaining({ productName: name, quantity: 2, unitPrice: 349_900, lineTotal: 699_800, gstPercent: 18, lineTax: 106_749 }),
    ]);
    expect(d.taxTotal).toBe(106_749);
    expect(d.history).toEqual([expect.objectContaining({ fromStatus: null, toStatus: "pending_confirmation" })]);
    expect(d.invoiceUrl).toBe(`/api/orders/${o.orderNumber}/invoice.pdf`);
  });

  it("404s a bad, missing or other order's token and an unknown number (same message)", async () => {
    const { variantId } = seedProduct(5);
    const a = await placeOrder(variantId, 1);
    const b = await placeOrder(variantId, 1, "03007654321");
    const msgs: string[] = [];
    for (const res of [
      await detail(a.orderNumber),
      await detail(a.orderNumber, "x".repeat(43)),
      await detail(a.orderNumber, b.token),
      await detail("99999", a.token),
    ]) {
      const e = await expectJson<ErrorBody>(res, 404);
      expect(e.error.code).toBe("ORDER_NOT_FOUND");
      msgs.push(e.error.message);
    }
    expect(new Set(msgs).size).toBe(1);
  });
});

describe("POST /api/orders/recent", () => {
  it("returns summaries for valid number + token pairs and silently drops the rest", async () => {
    const { variantId, name } = seedProduct(10);
    const a = await placeOrder(variantId, 1);
    const b = await placeOrder(variantId, 3);
    const r = await expectJson<RecentOrdersResult>(
      await call("POST", "/api/orders/recent", {
        orders: [
          { number: b.orderNumber, token: b.token },
          { number: a.orderNumber, token: a.token },
          { number: a.orderNumber, token: b.token },
          { number: "99999", token: a.token },
        ],
      }),
      200,
    );
    expect(r.orders.map((o) => o.orderNumber)).toEqual([b.orderNumber, a.orderNumber]);
    expect(r.orders[0]).toMatchObject({ status: "pending_confirmation", paymentMethod: "cod", grandTotal: 1_049_700, itemCount: 3, firstItemName: name });
  });

  it("validates the body", async () => {
    const res = await call("POST", "/api/orders/recent", { orders: Array.from({ length: 21 }, () => ({ number: "1", token: "x".repeat(20) })) });
    expect(res.status).toBe(422);
  });
});

describe("POST /api/orders/lookup (FR-8.4)", () => {
  it("returns the token for the right number + phone (any phone format)", async () => {
    const { variantId } = seedProduct(5);
    const o = await placeOrder(variantId, 1);
    for (const phone of ["03001234567", "+923001234567", "0300-1234567"]) {
      const r = await expectJson<OrderLookupResult>(await lookup(o.orderNumber, phone), 200);
      expect(r).toEqual({ orderNumber: o.orderNumber, token: o.token });
    }
    await expectJson(await detail(o.orderNumber, o.token), 200);
  });

  it("doesn't leak: wrong phone and unknown number give the same 404", async () => {
    const { variantId } = seedProduct(5);
    const o = await placeOrder(variantId, 1);
    const wrongPhone = await expectJson<ErrorBody>(await lookup(o.orderNumber, "03009999999"), 404);
    const unknown = await expectJson<ErrorBody>(await lookup("99999", "03001234567"), 404);
    expect(wrongPhone).toEqual(unknown);
    expect(wrongPhone.error.code).toBe("ORDER_NOT_FOUND");
    expect(JSON.stringify(wrongPhone)).not.toContain("Bilal");
  });

  it("is rate-limited to 10 per 10 minutes per IP (NFR-7)", async () => {
    for (let i = 0; i < 10; i++) expect((await lookup("99999", "03001234567", "10.8.8.8")).status).toBe(404);
    const limited = await expectJson<ErrorBody>(await lookup("99999", "03001234567", "10.8.8.8"), 429);
    expect(limited.error.code).toBe("RATE_LIMITED");
    expect((await lookup("99999", "03001234567", "10.8.8.9")).status).toBe(404);
  });
});

describe("POST /api/orders/:number/cancel (FR-8.3)", () => {
  it("cancels before shipping, restores stock, records history and the reason", async () => {
    const db = getDb();
    const { variantId } = seedProduct(5);
    const o = await placeOrder(variantId, 2);
    expect(stockOf(variantId)).toBe(3);
    const r = await expectJson<CancelOrderResult>(await cancel(o.orderNumber, o.token, "Ordered the wrong size"), 200);
    expect(r.order).toMatchObject({ status: "cancelled", canCancel: false, cancelReason: "Ordered the wrong size" });
    expect(r.order.cancelledAt).toBeGreaterThan(0);
    expect(r.order.history.map((h) => h.toStatus)).toEqual(["pending_confirmation", "cancelled"]);
    expect(stockOf(variantId)).toBe(5);

    const order = db.select().from(orders).where(eq(orders.orderNumber, o.orderNumber)).get()!;
    const restore = db.select().from(stockMovements).where(eq(stockMovements.variantId, variantId)).all().find((m) => m.reason === "order_cancelled");
    expect(restore).toMatchObject({ delta: 2, orderId: order.id });
    const last = db.select().from(orderStatusHistory).where(eq(orderStatusHistory.orderId, order.id)).all().at(-1);
    expect(last).toMatchObject({ fromStatus: "pending_confirmation", toStatus: "cancelled", actorType: "guest" });

    // A second cancel can't restore stock twice.
    const again = await expectJson<ErrorBody>(await cancel(o.orderNumber, o.token), 409);
    expect(again.error.code).toBe("ORDER_NOT_CANCELLABLE");
    expect(stockOf(variantId)).toBe(5);
  });

  it("allows cancel while confirmed or packed", async () => {
    const { variantId } = seedProduct(5);
    for (const status of ["confirmed", "packed"] as const) {
      const o = await placeOrder(variantId, 1);
      forceStatus(o.orderNumber, status);
      const r = await expectJson<CancelOrderResult>(await cancel(o.orderNumber, o.token), 200);
      expect(r.order.status).toBe("cancelled");
    }
    expect(stockOf(variantId)).toBe(5);
  });

  it("409s after shipping and keeps stock reserved", async () => {
    const { variantId } = seedProduct(5);
    const o = await placeOrder(variantId, 2);
    forceStatus(o.orderNumber, "shipped");
    expect((await expectJson<OrderDetail>(await detail(o.orderNumber, o.token), 200)).canCancel).toBe(false);
    const e = await expectJson<ErrorBody>(await cancel(o.orderNumber, o.token), 409);
    expect(e.error.code).toBe("ORDER_NOT_CANCELLABLE");
    expect(stockOf(variantId)).toBe(3);
  });

  it("404s with a bad token and changes nothing", async () => {
    const { variantId } = seedProduct(5);
    const o = await placeOrder(variantId, 1);
    const e = await expectJson<ErrorBody>(await cancel(o.orderNumber, "y".repeat(43)), 404);
    expect(e.error.code).toBe("ORDER_NOT_FOUND");
    expect(stockOf(variantId)).toBe(4);
  });
});

describe("GET /api/orders/:number/invoice.pdf (FR-T.2, D10)", () => {
  it("returns a PDF attachment with a valid token header", async () => {
    const { variantId } = seedProduct(5, { gstPercent: 18 });
    const o = await placeOrder(variantId, 1);
    const res = await app.request(`/api/orders/${o.orderNumber}/invoice.pdf`, {
      headers: { "X-Order-Token": o.token },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/pdf");
    expect(res.headers.get("content-disposition")).toContain(`totbay-invoice-${o.orderNumber}.pdf`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(new TextDecoder().decode(bytes.subarray(0, 5))).toBe("%PDF-");
    expect(bytes.length).toBeGreaterThan(500);
  });

  it("404s without, with a query token, or with a bad token", async () => {
    const { variantId } = seedProduct(5);
    const o = await placeOrder(variantId, 1);
    expect((await app.request(`/api/orders/${o.orderNumber}/invoice.pdf`)).status).toBe(404);
    expect((await app.request(`/api/orders/${o.orderNumber}/invoice.pdf?token=${encodeURIComponent(o.token)}`)).status).toBe(404);
    expect((await app.request(`/api/orders/${o.orderNumber}/invoice.pdf`, { headers: { "X-Order-Token": "z".repeat(43) } })).status).toBe(404);
  });
});
