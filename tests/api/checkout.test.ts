import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "@/server/app";
import { getDb } from "@/server/db/client";
import { cities, orderItems, orders, orderStatusHistory, phoneBlacklist, productVariants, stockMovements } from "@/server/db/schema";
import { seedCities } from "@/server/db/seed/cities";
import { seedSettings } from "@/server/db/seed/settings";
import { resetEnvCache } from "@/server/lib/env";
import { createProduct } from "@/server/services/products";
import { setSettings } from "@/server/services/settings";
import { createCategory } from "@/server/services/taxonomy";
import { productInputSchema } from "@/shared/catalog";
import type { CheckoutQuoteResult, PlaceOrderRequestInput, PlaceOrderResult, StoreCitiesResult } from "@/shared/orders";
import { makeActor } from "../setup/catalog";

// Phase 7: GET /api/store/cities, POST /api/checkout/quote, POST /api/checkout/orders
// (FR-6, FR-6.1, FR-6.2, FR-5.5, FR-C.1, FR-T.1, D2, D10, NFR-7, NFR-15).

const ORIGIN = "http://localhost:3000";
let lahore: number;
let karachi: number;
let categoryId: number;
let seq = 0;

beforeAll(() => {
  resetEnvCache();
});

beforeEach(() => {
  const db = getDb();
  seedSettings(db);
  seedCities(db);
  const actor = makeActor(db);
  categoryId = createCategory(db, actor, { name: "Checkout" }).id;
  const all = db.select().from(cities).all();
  lahore = all.find((c) => c.name === "Lahore")!.id;
  karachi = all.find((c) => c.name === "Karachi")!.id;
});

function seedProduct(stock: number, extra: Record<string, unknown> = {}) {
  const db = getDb();
  seq += 1;
  const p = createProduct(
    db,
    makeActor(db),
    productInputSchema.parse({
      name: `Checkout Tracksuit ${seq}`,
      categoryId,
      price: 349_900,
      status: "published",
      variants: [{ sku: `CK-${seq}`, stock }],
      ...extra,
    }),
  );
  return { productId: p.id, variantId: p.variants[0]!.id, name: p.name };
}

const stockOf = (variantId: number) =>
  getDb().select({ s: productVariants.stock }).from(productVariants).where(eq(productVariants.id, variantId)).get()!.s;

const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  app.request(path, {
    method,
    headers: { "Content-Type": "application/json", Origin: ORIGIN, "x-forwarded-for": "10.1.0.1", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

async function expectJson<T>(res: Response, status: number): Promise<T> {
  const text = await res.text();
  expect(res.status, text).toBe(status);
  return JSON.parse(text) as T;
}
type ErrorBody = { error: { code: string; message: string; fields?: Record<string, string[]> } };

const uuid = () => crypto.randomUUID();
function orderBody(variantId: number, extra: Partial<PlaceOrderRequestInput> = {}): PlaceOrderRequestInput {
  return {
    idempotencyKey: uuid(),
    items: [{ variantId, quantity: 1 }],
    customerName: "Ayesha Khan",
    phone: "0300 1234567",
    email: "ayesha@example.com",
    cityId: lahore,
    area: "Model Town",
    addressLine: "House 12, Street 4, Model Town",
    notes: "Call before delivery",
    paymentMethod: "cod",
    ...extra,
  };
}
const place = (body: unknown, ip = "10.1.0.1") => call("POST", "/api/checkout/orders", body, { "x-forwarded-for": ip });
const quote = (body: unknown) => call("POST", "/api/checkout/quote", body);

describe("GET /api/store/cities", () => {
  it("lists active cities, major cities first, without inactive ones", async () => {
    getDb().update(cities).set({ isActive: false }).where(eq(cities.id, karachi)).run();
    const { cities: list } = await expectJson<StoreCitiesResult>(await call("GET", "/api/store/cities"), 200);
    expect(list.length).toBeGreaterThan(50);
    expect(list.find((c) => c.id === karachi)).toBeUndefined();
    expect(list[0]).toMatchObject({ name: "Lahore", province: "Punjab", codEnabled: true });
  });
});

describe("POST /api/checkout/quote", () => {
  it("returns server totals and COD available by default", async () => {
    const { variantId } = seedProduct(5);
    const q = await expectJson<CheckoutQuoteResult>(await quote({ items: [{ variantId, quantity: 2, price: 1 }], cityId: lahore }), 200);
    expect(q.quote.grandTotal).toBe(699_800);
    expect(q.paymentOptions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ method: "cod", available: true, reason: null, reasonCode: null }),
        expect.objectContaining({ method: "jazzcash", available: false }),
        expect.objectContaining({ method: "easypaisa", available: false }),
      ]),
    );
  });

  it("explains why COD is blocked: max value, city, product, blacklisted phone, disabled", async () => {
    const db = getDb();
    const { variantId } = seedProduct(5);
    const { variantId: noCod } = seedProduct(5, { codDisabled: true });
    const reason = async (body: Record<string, unknown>) =>
      (await expectJson<CheckoutQuoteResult>(await quote({ items: [{ variantId, quantity: 1 }], cityId: lahore, ...body }), 200))
        .paymentOptions.find((o) => o.method === "cod")!;

    expect((await reason({ items: [{ variantId: noCod, quantity: 1 }] })).reasonCode).toBe("COD_PRODUCT");

    db.update(cities).set({ codEnabled: false }).where(eq(cities.id, karachi)).run();
    expect((await reason({ cityId: karachi })).reasonCode).toBe("COD_CITY");

    db.insert(phoneBlacklist).values({ phone: "+923001112222", reason: "Refused 3 parcels", createdAt: Date.now() }).run();
    const blocked = await reason({ phone: "03001112222" });
    expect(blocked).toMatchObject({ available: false, reasonCode: "COD_PHONE_BLOCKED" });
    expect(blocked.reason).toBeTruthy();
    expect(blocked.reason).not.toContain("Refused 3 parcels"); // internal note never shown

    setSettings(db, { "cod.max_order_value": 300_000 });
    expect((await reason({})).reasonCode).toBe("COD_MAX_VALUE");
    setSettings(db, { "cod.max_order_value": null, "payments.cod.enabled": false });
    expect((await reason({})).reasonCode).toBe("COD_DISABLED");
  });
});

describe("POST /api/checkout/orders", () => {
  it("creates a pending COD order, reserves stock, snapshots lines and GST, ignores client prices (FR-5.5)", async () => {
    const db = getDb();
    const { variantId, name } = seedProduct(5, { gstPercent: 18 });
    const body = {
      ...orderBody(variantId, { items: [{ variantId, quantity: 2 }] }),
      // Client-sent prices and totals must be ignored.
      grandTotal: 100,
      subtotal: 100,
      items: [{ variantId, quantity: 2, unitPrice: 1, price: 1 }],
      status: "confirmed",
      paymentStatus: "paid",
    };
    const res = await expectJson<PlaceOrderResult>(await place(body), 201);
    expect(res.orderNumber).toBe("10001");
    expect(res).toMatchObject({ status: "pending_confirmation", grandTotal: 699_800, redirectUrl: null });
    expect(res.token.length).toBeGreaterThanOrEqual(16);

    const order = db.select().from(orders).where(eq(orders.orderNumber, res.orderNumber)).get()!;
    expect(order).toMatchObject({
      status: "pending_confirmation",
      paymentStatus: "unpaid",
      paymentMethod: "cod",
      phone: "+923001234567",
      cityName: "Lahore",
      province: "Punjab",
      subtotal: 699_800,
      grandTotal: 699_800,
      pricesIncludeTax: true,
    });
    // Only the hash of the token is stored.
    expect(order.guestTokenHash).toBeTruthy();
    expect(order.guestTokenHash).not.toBe(res.token);

    const [item] = db.select().from(orderItems).where(eq(orderItems.orderId, order.id)).all();
    expect(item).toMatchObject({ productName: name, unitPrice: 349_900, qty: 2, lineTotal: 699_800, gstPercent: 18 });
    expect(item!.lineTax).toBe(Math.round((699_800 * 18) / 118));
    expect(order.taxTotal).toBe(item!.lineTax);

    expect(stockOf(variantId)).toBe(3);
    const moves = db.select().from(stockMovements).where(eq(stockMovements.variantId, variantId)).all();
    expect(moves.find((m) => m.reason === "order_reserved")).toMatchObject({ delta: -2, orderId: order.id });

    const history = db.select().from(orderStatusHistory).where(eq(orderStatusHistory.orderId, order.id)).all();
    expect(history).toEqual([expect.objectContaining({ fromStatus: null, toStatus: "pending_confirmation", actorType: "guest" })]);
  });

  it("numbers orders sequentially from 10001", async () => {
    const { variantId } = seedProduct(10);
    const a = await expectJson<PlaceOrderResult>(await place(orderBody(variantId)), 201);
    const b = await expectJson<PlaceOrderResult>(await place(orderBody(variantId)), 201);
    expect([a.orderNumber, b.orderNumber]).toEqual(["10001", "10002"]);
  });

  it("an idempotent retry with the same key returns the same order and token, one order only", async () => {
    const { variantId } = seedProduct(5);
    const body = orderBody(variantId);
    const first = await expectJson<PlaceOrderResult>(await place(body), 201);
    const retry = await place(body);
    expect([200, 201]).toContain(retry.status);
    const second = (await retry.json()) as PlaceOrderResult;
    expect(second.orderNumber).toBe(first.orderNumber);
    expect(second.token).toBe(first.token);
    expect(getDb().select().from(orders).all()).toHaveLength(1);
    expect(stockOf(variantId)).toBe(4);
  });

  it("two buyers racing for the last item: only one wins, the other gets STOCK_CHANGED", async () => {
    const { variantId, name } = seedProduct(1);
    const [a, b] = await Promise.all([
      place(orderBody(variantId, { phone: "03001111111" }), "10.1.0.2"),
      place(orderBody(variantId, { phone: "03002222222" }), "10.1.0.3"),
    ]);
    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([201, 409]);
    const loser = (await (a.status === 409 ? a : b).json()) as ErrorBody;
    expect(loser.error.code).toBe("STOCK_CHANGED");
    expect(loser.error.message).toContain(name);
    expect(stockOf(variantId)).toBe(0);
    expect(getDb().select().from(orders).all()).toHaveLength(1);
  });

  it("rejects quantities above stock with STOCK_CHANGED and writes nothing", async () => {
    const { variantId, name } = seedProduct(2);
    const e = await expectJson<ErrorBody>(await place(orderBody(variantId, { items: [{ variantId, quantity: 3 }] })), 409);
    expect(e.error.code).toBe("STOCK_CHANGED");
    expect(e.error.message).toContain(name);
    expect(stockOf(variantId)).toBe(2);
    expect(getDb().select().from(orders).all()).toHaveLength(0);
    expect(getDb().select().from(stockMovements).where(eq(stockMovements.reason, "order_reserved")).all()).toHaveLength(0);
  });

  it("rolls back every reservation when a later line fails", async () => {
    const ok = seedProduct(5);
    const short = seedProduct(1);
    const e = await expectJson<ErrorBody>(
      await place(orderBody(ok.variantId, { items: [{ variantId: ok.variantId, quantity: 2 }, { variantId: short.variantId, quantity: 2 }] })),
      409,
    );
    expect(e.error.code).toBe("STOCK_CHANGED");
    expect(stockOf(ok.variantId)).toBe(5);
    expect(stockOf(short.variantId)).toBe(1);
  });

  it("rejects unavailable items with ITEM_UNAVAILABLE", async () => {
    const { variantId } = seedProduct(5, { status: "draft" });
    const e = await expectJson<ErrorBody>(await place(orderBody(variantId)), 409);
    expect(e.error.code).toBe("ITEM_UNAVAILABLE");
  });

  it("enforces COD rules (D2): max value, city, product, blacklist, disabled", async () => {
    const db = getDb();
    const { variantId } = seedProduct(10);
    const codError = async (body: PlaceOrderRequestInput, reasonCode: string) => {
      const e = await expectJson<ErrorBody>(await place(body), 422);
      expect(e.error.code).toBe("PAYMENT_METHOD_UNAVAILABLE");
      expect(e.error.message, reasonCode).toBeTruthy();
    };

    setSettings(db, { "cod.max_order_value": 500_000 });
    await codError(orderBody(variantId, { items: [{ variantId, quantity: 2 }] }), "COD_MAX_VALUE");
    await expectJson(await place(orderBody(variantId)), 201); // 3,499 ≤ 5,000 is fine
    setSettings(db, { "cod.max_order_value": null });

    db.update(cities).set({ codEnabled: false }).where(eq(cities.id, karachi)).run();
    await codError(orderBody(variantId, { cityId: karachi }), "COD_CITY");

    const noCod = seedProduct(5, { codDisabled: true });
    await codError(orderBody(noCod.variantId), "COD_PRODUCT");

    db.insert(phoneBlacklist).values({ phone: "+923009998888", createdAt: Date.now() }).run();
    await codError(orderBody(variantId, { phone: "03009998888" }), "COD_PHONE_BLOCKED");

    setSettings(db, { "payments.cod.enabled": false });
    await codError(orderBody(variantId), "COD_DISABLED");

    // Nothing reserved by the refused attempts: only the one successful order.
    expect(db.select().from(orders).all()).toHaveLength(1);
    expect(stockOf(variantId)).toBe(9);
    expect(stockOf(noCod.variantId)).toBe(5);
  });

  it("refuses JazzCash / Easypaisa in Phase 7", async () => {
    const { variantId } = seedProduct(5);
    for (const paymentMethod of ["jazzcash", "easypaisa"] as const) {
      const e = await expectJson<ErrorBody>(await place(orderBody(variantId, { paymentMethod })), 422);
      expect(e.error.code).toBe("PAYMENT_METHOD_UNAVAILABLE");
    }
    expect(stockOf(variantId)).toBe(5);
  });

  it("validates fields with friendly messages and rejects unknown or inactive cities", async () => {
    const { variantId } = seedProduct(5);
    const bad = await expectJson<ErrorBody>(
      await place(orderBody(variantId, { customerName: "A", phone: "12345", addressLine: "no", email: "nope" })),
      422,
    );
    expect(bad.error.code).toBe("VALIDATION_ERROR");
    expect(Object.keys(bad.error.fields ?? {})).toEqual(expect.arrayContaining(["customerName", "phone", "addressLine", "email"]));
    expect(bad.error.fields!.addressLine![0]).toContain("street address");

    const unknown = await expectJson<ErrorBody>(await place(orderBody(variantId, { cityId: 999_999 })), 422);
    expect(unknown.error.code).toBe("CITY_INVALID");
    getDb().update(cities).set({ isActive: false }).where(eq(cities.id, karachi)).run();
    const inactive = await expectJson<ErrorBody>(await place(orderBody(variantId, { cityId: karachi })), 422);
    expect(inactive.error.code).toBe("CITY_INVALID");
    expect(stockOf(variantId)).toBe(5);
  });

  it("is rate-limited to 10 per 10 minutes per IP (NFR-7)", async () => {
    const ip = "10.9.9.9";
    for (let i = 0; i < 10; i++) {
      const res = await place({ idempotencyKey: "x" }, ip); // invalid bodies still count
      expect(res.status).not.toBe(429);
    }
    const limited = await expectJson<ErrorBody>(await place({ idempotencyKey: "x" }, ip), 429);
    expect(limited.error.code).toBe("RATE_LIMITED");
    expect((await place({ idempotencyKey: "x" }, "10.9.9.10")).status).not.toBe(429);
  });

});
