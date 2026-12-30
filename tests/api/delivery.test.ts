import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { app } from "@/server/app";
import { getDb } from "@/server/db/client";
import { activityLog, cities, orders } from "@/server/db/schema";
import { seedCities } from "@/server/db/seed/cities";
import { seedSettings } from "@/server/db/seed/settings";
import { setQueue } from "@/server/queue";
import { SqliteQueue } from "@/server/queue/sqlite-queue";
import { createProduct } from "@/server/services/products";
import { createCategory } from "@/server/services/taxonomy";
import type { AdminOrderActionResult } from "@/shared/admin-orders";
import type { CartQuoteResult } from "@/shared/cart";
import { productInputSchema } from "@/shared/catalog";
import type { AdminCity } from "@/shared/content";
import type { DeliveryZone, DeliveryZoneDetail } from "@/shared/delivery";
import type { CheckoutQuoteResult, PlaceOrderResult } from "@/shared/orders";
import type { PublicStoreConfig } from "@/shared/settings";
import { authed, createUser, ORIGIN, signIn } from "../setup/auth";
import { makeActor } from "../setup/catalog";

// Phase 13 (FR-S.0–S.3, FR-A6.3, FR-4.5, FR-5.2, D6): zones with fees, cities in zones, and the same
// fee in the cart, at checkout, on the order and after staff edit it.

let adminCookie: string;
let staffCookie: string;
let variantId: number;
let city: (name: string) => number;
let ip = 0;

beforeEach(async () => {
  const db = getDb();
  seedSettings(db);
  seedCities(db);
  setQueue(new SqliteQueue(db));
  const rows = db.select().from(cities).all();
  city = (name) => rows.find((c) => c.name === name)!.id;
  const categoryId = createCategory(db, makeActor(db), { name: "Delivery" }).id;
  variantId = createProduct(
    db,
    makeActor(db),
    productInputSchema.parse({ name: "Delivery Tracksuit", categoryId, price: 200_000, status: "published", variants: [{ sku: "DLV-M", stock: 50 }] }),
  ).variants[0]!.id;
  await createUser("admin");
  await createUser("staff");
  adminCookie = await signIn("admin@zainwear.test");
  staffCookie = await signIn("staff@zainwear.test");
});

async function json<T>(res: Response, status: number): Promise<T> {
  const text = await res.text();
  expect(res.status, text).toBe(status);
  return JSON.parse(text) as T;
}
type Failure = { error: { code: string; message: string; fields?: Record<string, string[]> } };

const admin = (method: string, path: string, body?: unknown, cookie = adminCookie) =>
  app.request(`/api/admin${path}`, authed(cookie, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }));
const addZone = async (body: unknown) => json<DeliveryZoneDetail>(await admin("POST", "/delivery-zones", body), 201);
const zones = async () => (await json<{ zones: DeliveryZone[] }>(await admin("GET", "/delivery-zones"), 200)).zones;
const settings = (body: unknown) => admin("PATCH", "/settings/delivery", body);
const config = async () => json<PublicStoreConfig>(await app.request("/api/store/config"), 200);

function post(path: string, body: unknown) {
  ip += 1;
  return app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN, "x-forwarded-for": `10.13.${Math.floor(ip / 250)}.${(ip % 250) + 1}` },
    body: JSON.stringify(body),
  });
}
const checkoutQuote = async (quantity: number, cityId: number | null, couponCode?: string) =>
  (await json<CheckoutQuoteResult>(await post("/api/checkout/quote", { items: [{ variantId, quantity }], cityId, couponCode }), 200)).quote;

async function placeOrder(cityName: string, quantity = 1, extra: Record<string, unknown> = {}) {
  const placed = await json<PlaceOrderResult>(
    await post("/api/checkout/orders", {
      idempotencyKey: crypto.randomUUID(),
      items: [{ variantId, quantity }],
      customerName: "Ayesha Khan",
      phone: "03001234567",
      cityId: city(cityName),
      area: "Johar Town",
      addressLine: "House 5, Street 9, Johar Town",
      paymentMethod: "cod",
      ...extra,
    }),
    201,
  );
  return getDb().select().from(orders).where(eq(orders.orderNumber, placed.orderNumber)).get()!;
}

/** Karachi Rs. 150, Lahore + Islamabad Rs. 200, everywhere else Rs. 350. */
async function threeZones() {
  const rest = await addZone({ name: "Rest of Pakistan", fee: 35_000 });
  const karachi = await addZone({ name: "Karachi", fee: 15_000, cityIds: [city("Karachi")] });
  const major = await addZone({ name: "Major cities", fee: 20_000, cityIds: [city("Lahore"), city("Islamabad")] });
  return { rest, karachi, major };
}

describe("delivery zones (FR-S.1, FR-A6.3)", () => {
  it("the first zone covers every city; cities move between zones and back", async () => {
    const total = getDb().select().from(cities).all().length;
    const { rest, karachi, major } = await threeZones();
    expect(rest).toMatchObject({ isDefault: true, cityCount: total });
    expect(karachi).toMatchObject({ isDefault: false, cityCount: 1 });
    expect((await zones()).map((z) => [z.name, z.fee, z.isDefault, z.cityCount])).toEqual([
      ["Rest of Pakistan", 35_000, true, total - 3],
      ["Karachi", 15_000, false, 1],
      ["Major cities", 20_000, false, 2],
    ]);

    // Moving Karachi from the city list, then dropping Islamabad from its zone.
    const moved = await json<AdminCity>(await admin("PATCH", `/cities/${city("Karachi")}`, { zoneId: major.id }), 200);
    expect(moved.zoneId).toBe(major.id);
    const edited = await json<DeliveryZoneDetail>(
      await admin("PATCH", `/delivery-zones/${major.id}`, { fee: 25_000, cityIds: [city("Karachi"), city("Lahore")] }),
      200,
    );
    expect(edited).toMatchObject({ fee: 25_000, cityCount: 2 });
    expect((await json<AdminCity>(await admin("PATCH", `/cities/${city("Lahore")}`, { zoneId: null }), 200)).zoneId).toBeNull();

    // Deleting a zone sends its cities back to the default one.
    expect((await admin("DELETE", `/delivery-zones/${major.id}`)).status).toBe(204);
    expect(getDb().select().from(cities).where(eq(cities.id, city("Karachi"))).get()!.zoneId).toBeNull();
    const actions = getDb().select({ a: activityLog.action }).from(activityLog).all().map((r) => r.a);
    expect(actions).toEqual(expect.arrayContaining(["delivery_zone.create", "delivery_zone.update", "delivery_zone.delete", "city.update"]));
  });

  it("needs a zone before charging, and keeps one while charging", async () => {
    const early = await json<Failure>(await settings({ chargeEnabled: true }), 422);
    expect(early.error.fields).toHaveProperty("chargeEnabled");
    const rest = await addZone({ name: "Rest of Pakistan", fee: 35_000 });
    const second = await addZone({ name: "Karachi", fee: 15_000, cityIds: [city("Karachi")] });
    await json(await settings({ chargeEnabled: true }), 200);

    expect((await json<Failure>(await admin("DELETE", `/delivery-zones/${rest.id}`), 409)).error.code).toBe("ZONE_IS_DEFAULT");
    expect((await json<Failure>(await admin("PATCH", `/delivery-zones/${rest.id}`, { isDefault: false }), 422)).error.fields).toHaveProperty("isDefault");
    await json(await admin("PATCH", `/delivery-zones/${second.id}`, { isDefault: true }), 200);
    expect((await admin("DELETE", `/delivery-zones/${rest.id}`)).status).toBe(204);
    expect((await json<Failure>(await admin("DELETE", `/delivery-zones/${second.id}`), 409)).error.code).toBe("ZONE_IN_USE");
    await json(await settings({ chargeEnabled: false }), 200);
    expect((await admin("DELETE", `/delivery-zones/${second.id}`)).status).toBe(204);
    expect(await zones()).toEqual([]);
  });

  it("validates name, fee and cities, and is admin only", async () => {
    await addZone({ name: "Karachi", fee: 15_000 });
    for (const [body, field] of [
      [{ name: "karachi", fee: 100 }, "name"],
      [{ name: "", fee: 100 }, "name"],
      [{ name: "Lahore", fee: -1 }, "fee"],
      [{ name: "Lahore", fee: 1_000_001 }, "fee"],
      [{ name: "Lahore", fee: 100, cityIds: [999_999] }, "cityIds"],
    ] as const) {
      expect((await json<Failure>(await admin("POST", "/delivery-zones", body), 422)).error.fields).toHaveProperty(field);
    }
    expect(await zones()).toHaveLength(1);
    expect((await admin("PATCH", `/cities/${city("Lahore")}`, { zoneId: 999 })).status).toBe(404);
    expect((await admin("GET", "/delivery-zones", undefined, staffCookie)).status).toBe(403);
    expect((await admin("POST", "/delivery-zones", { name: "Sindh", fee: 1 }, staffCookie)).status).toBe(403);
  });
});

describe("what customers pay and see (FR-S.0–S.3, FR-4.5, FR-5.2, D6)", () => {
  it("off: free everywhere, whatever the zones say", async () => {
    await threeZones();
    expect((await checkoutQuote(1, city("Quetta"))).delivery).toMatchObject({ isFree: true, fee: 0 });
    expect((await config()).delivery.message).toBe("Free delivery all over Pakistan");
    expect((await placeOrder("Quetta")).deliveryFee).toBe(0);
  });

  it("on: each city pays its zone's fee in the quote and on the order", async () => {
    await threeZones();
    await json(await settings({ chargeEnabled: true }), 200);
    for (const [name, fee] of [["Karachi", 15_000], ["Lahore", 20_000], ["Quetta", 35_000]] as const) {
      const q = await checkoutQuote(1, city(name));
      expect(q).toMatchObject({ deliveryFee: fee, grandTotal: 200_000 + fee, delivery: { pendingCity: false, isFree: false } });
      expect(await placeOrder(name)).toMatchObject({ deliveryFee: fee, grandTotal: 200_000 + fee });
    }
    // No city yet: the bag shows where fees start and adds nothing.
    const bag = await json<CartQuoteResult>(await post("/api/cart/quote", { items: [{ variantId, quantity: 1 }] }), 200);
    expect(bag).toMatchObject({ deliveryFee: 0, grandTotal: 200_000, delivery: { pendingCity: true, label: "From Rs. 150" } });
    expect((await config()).delivery.message).toBe("Delivery Rs. 150 to Rs. 350 all over Pakistan");
  });

  it("ignores hidden cities in the price range and a fee sent by the client", async () => {
    const { karachi } = await threeZones();
    await json(await settings({ chargeEnabled: true }), 200);
    await json(await admin("PATCH", `/cities/${city("Karachi")}`, { isActive: false }), 200);
    expect((await config()).delivery.message).toBe("Delivery Rs. 200 to Rs. 350 all over Pakistan");
    expect(karachi.fee).toBe(15_000);
    expect((await placeOrder("Quetta", 1, { deliveryFee: 0, grandTotal: 1 })).grandTotal).toBe(235_000);
  });

  it("free above an amount uses the subtotal before the coupon (D6)", async () => {
    await threeZones();
    await json(await settings({ chargeEnabled: true, freeAboveEnabled: true, freeAboveAmount: 600_000 }), 200);
    expect((await config()).delivery.message).toBe("Delivery Rs. 150 to Rs. 350, free over Rs. 6,000");
    await json(await admin("POST", "/coupons", { code: "SAVE20", type: "percent", value: 2000, isActive: true }), 201);

    const under = await checkoutQuote(2, city("Quetta"), "SAVE20");
    expect(under).toMatchObject({ subtotal: 400_000, discountTotal: 80_000, deliveryFee: 35_000, grandTotal: 355_000, delivery: { freeDeliveryRemaining: 200_000 } });
    // Rs. 6,000 before the coupon is free, although the customer pays Rs. 4,800.
    const at = await checkoutQuote(3, city("Quetta"), "SAVE20");
    expect(at).toMatchObject({ subtotal: 600_000, discountTotal: 120_000, deliveryFee: 0, grandTotal: 480_000, delivery: { isFree: true, freeDeliveryRemaining: 0 } });
    expect(await placeOrder("Quetta", 3, { couponCode: "SAVE20" })).toMatchObject({ deliveryFee: 0, grandTotal: 480_000 });
  });

  it("the fee counts towards the COD limit", async () => {
    await threeZones();
    await json(await settings({ chargeEnabled: true, codMaxOrderValue: 220_000 }), 200);
    const cod = async (name: string) =>
      (await json<CheckoutQuoteResult>(await post("/api/checkout/quote", { items: [{ variantId, quantity: 1 }], cityId: city(name) }), 200)).paymentOptions.find((p) => p.method === "cod")!;
    expect((await cod("Lahore")).available).toBe(true); // Rs. 2,200 exactly
    expect((await cod("Quetta")).reasonCode).toBe("COD_MAX_VALUE");
  });
});

describe("staff edits (FR-A3.4)", () => {
  const edit = async (id: number, body: unknown) => (await json<AdminOrderActionResult>(await admin("PATCH", `/orders/${id}`, body), 200)).order;

  it("a new city re-prices delivery; a new phone number doesn't", async () => {
    const { rest } = await threeZones();
    await json(await settings({ chargeEnabled: true }), 200);
    const order = await placeOrder("Karachi");
    expect(await edit(order.id, { cityId: city("Quetta") })).toMatchObject({ deliveryFee: 35_000, grandTotal: 235_000 });

    // The zone gets dearer later: fixing the phone number keeps what the customer agreed to.
    await json(await admin("PATCH", `/delivery-zones/${rest.id}`, { fee: 50_000 }), 200);
    const same = [{ variantId, quantity: 1 }];
    expect(await edit(order.id, { phone: "03011234567", items: same })).toMatchObject({ deliveryFee: 35_000, grandTotal: 235_000 });
    expect(await edit(order.id, { items: [{ variantId, quantity: 2 }] })).toMatchObject({ subtotal: 400_000, deliveryFee: 50_000, grandTotal: 450_000 });
  });

  it("an order that is already paid keeps its fee when only the city changes", async () => {
    await threeZones();
    await json(await settings({ chargeEnabled: true }), 200);
    const order = await placeOrder("Karachi");
    getDb().update(orders).set({ paymentMethod: "jazzcash", paymentStatus: "paid" }).where(eq(orders.id, order.id)).run();
    expect(await edit(order.id, { cityId: city("Quetta") })).toMatchObject({ cityName: "Quetta", deliveryFee: 15_000, grandTotal: 215_000 });
  });
});
