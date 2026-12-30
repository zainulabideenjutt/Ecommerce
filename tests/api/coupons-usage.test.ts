import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { app } from "@/server/app";
import { getDb } from "@/server/db/client";
import { cities, couponRedemptions, coupons } from "@/server/db/schema";
import { seedCities } from "@/server/db/seed/cities";
import { seedSettings } from "@/server/db/seed/settings";
import { createProduct } from "@/server/services/products";
import { createCategory } from "@/server/services/taxonomy";
import { productInputSchema } from "@/shared/catalog";
import { ORDER_TOKEN_HEADER, type PlaceOrderResult } from "@/shared/orders";
import { authed, createUser, ORIGIN, signIn } from "../setup/auth";
import { makeActor } from "../setup/catalog";

// Phase 12 (FR-5.3, FR-A5.1): clear invalid/expired messages, the per-customer limit counted by
// account OR phone, and usage counted only for placed orders (released again on cancel).

let lahore: number;
let variantId: number;
let ip = 0;

beforeEach(() => {
  const db = getDb();
  seedSettings(db);
  seedCities(db);
  lahore = db.select().from(cities).all().find((c) => c.name === "Lahore")!.id;
  const categoryId = createCategory(db, makeActor(db), { name: "Coupons" }).id;
  variantId = createProduct(
    db,
    makeActor(db),
    productInputSchema.parse({ name: "Coupon Tracksuit", categoryId, price: 400_000, status: "published", variants: [{ sku: "CPN-1", stock: 3 }] }),
  ).variants[0]!.id;
  const now = Date.now();
  db.insert(coupons)
    .values([
      { code: "ONCE", type: "fixed", value: 50_000, perCustomerLimit: 1, isActive: true, createdAt: now, updatedAt: now },
      { code: "OLD", type: "percent", value: 1000, endsAt: now - 1000, isActive: true, createdAt: now, updatedAt: now },
    ])
    .run();
});

const used = () => getDb().select().from(coupons).where(eq(coupons.code, "ONCE")).get()!.usedCount;

function orderBody(phone: string, quantity = 1, couponCode = "ONCE") {
  return JSON.stringify({
    idempotencyKey: crypto.randomUUID(),
    items: [{ variantId, quantity }],
    couponCode,
    customerName: "Bilal Ahmed",
    phone,
    cityId: lahore,
    area: "Gulberg",
    addressLine: "House 9, Street 3, Gulberg",
    paymentMethod: "cod",
  });
}
async function place(phone: string, init: RequestInit = {}, quantity = 1) {
  ip += 1;
  return app.request("/api/checkout/orders", {
    method: "POST",
    ...init,
    headers: { "content-type": "application/json", origin: ORIGIN, "x-forwarded-for": `10.31.0.${ip}`, ...init.headers },
    body: orderBody(phone, quantity),
  });
}
const quote = (couponCode: string, cookie?: string) =>
  app.request("/api/cart/quote", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, ...(cookie ? { cookie } : {}) },
    body: JSON.stringify({ items: [{ variantId, quantity: 1 }], couponCode }),
  });

describe("coupon messages (FR-5.3)", () => {
  it("explains unknown and expired codes", async () => {
    const bad = (await (await quote("NOPE")).json()) as { couponError: string; discountTotal: number };
    expect(bad).toMatchObject({ discountTotal: 0 });
    expect(bad.couponError).toMatch(/isn't valid|not valid|invalid/i);
    const old = (await (await quote("OLD")).json()) as { couponError: string };
    expect(old.couponError).toMatch(/expired/i);
  });
});

describe("usage (FR-A5.1)", () => {
  it("counts only placed orders: quotes and failed checkouts don't use the coupon; cancel gives it back", async () => {
    for (let i = 0; i < 3; i++) await quote("ONCE");
    expect(used()).toBe(0);

    // Stock is 3: asking for 5 fails, and the coupon is not used.
    const short = await place("03001112233", {}, 5);
    expect(short.status).toBe(409);
    expect(used()).toBe(0);
    expect(getDb().select().from(couponRedemptions).all()).toHaveLength(0);

    const placed = (await (await place("03001112233")).json()) as PlaceOrderResult;
    expect(used()).toBe(1);
    expect((await place("03001112233")).status).toBe(422); // per-customer limit by phone

    const cancel = await app.request(`/api/orders/${placed.orderNumber}/cancel`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, [ORDER_TOKEN_HEADER]: placed.token },
      body: JSON.stringify({ reason: "Changed my mind" }),
    });
    expect(cancel.status).toBe(200);
    expect(used()).toBe(0);
    expect((await place("03001112233")).status).toBe(201);
  });

  it("per-customer limit matches the account OR the phone", async () => {
    await createUser("customer");
    const cookie = await signIn("customer@zainwear.test");
    const first = await place("03004445566", authed(cookie));
    expect(first.status, await first.clone().text()).toBe(201);

    // Same account, different phone: refused (account match).
    const sameUser = await place("03007778899", authed(cookie));
    expect(sameUser.status).toBe(422);
    expect(((await sameUser.json()) as { error: { message: string } }).error.message).toMatch(/already used/i);

    // Guest with the phone that used it: refused (phone match). A new phone as guest: fine.
    expect((await place("03004445566")).status).toBe(422);
    expect((await place("03009990000")).status).toBe(201);
    expect(used()).toBe(2);
  });
});
