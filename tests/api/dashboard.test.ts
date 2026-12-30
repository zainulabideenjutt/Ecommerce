import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "@/server/app";
import { getDb } from "@/server/db/client";
import { cities, orders } from "@/server/db/schema";
import { seedCities } from "@/server/db/seed/cities";
import { seedSettings } from "@/server/db/seed/settings";
import { resetEnvCache } from "@/server/lib/env";
import { createProduct } from "@/server/services/products";
import { setSettings } from "@/server/services/settings";
import { createCategory } from "@/server/services/taxonomy";
import { productInputSchema } from "@/shared/catalog";
import type { DashboardResult } from "@/shared/content";
import type { OrderStatus, PlaceOrderResult } from "@/shared/orders";
import { authed, createUser, ORIGIN, signIn } from "../setup/auth";
import { makeActor } from "../setup/catalog";

// Phase 9: GET /api/admin/dashboard (FR-A1.1, FR-A1.2). Numbers must match the seeded orders:
// Asia/Karachi day boundaries, sales exclude cancelled/returned/refunded, Staff gets null sales.

const D = 86_400_000;
const PKT = 5 * 3_600_000;
const karachiDay = (ms: number) => new Date(ms + PKT).toISOString().slice(0, 10);
const karachiMidnight = (ms: number) => Date.parse(`${karachiDay(ms)}T00:00:00+05:00`);

let lahore: number;
let categoryId: number;
let admin: string;
let staff: string;
let seq = 0;

beforeAll(() => resetEnvCache());

beforeEach(async () => {
  const db = getDb();
  seedSettings(db);
  seedCities(db);
  categoryId = createCategory(db, makeActor(db), { name: "Dashboard" }).id;
  lahore = db.select().from(cities).all().find((c) => c.name === "Lahore")!.id;
  await createUser("admin");
  await createUser("staff");
  admin = await signIn("admin@zainwear.test");
  staff = await signIn("staff@zainwear.test");
});

async function expectJson<T>(res: Response, status: number): Promise<T> {
  const text = await res.text();
  expect(res.status, text).toBe(status);
  return JSON.parse(text) as T;
}
const dashboard = async (cookie: string) => expectJson<DashboardResult>(await app.request("/api/admin/dashboard", authed(cookie)), 200);

function seedProduct(stock: number) {
  const db = getDb();
  seq += 1;
  const p = createProduct(
    db,
    makeActor(db),
    productInputSchema.parse({ name: `Dash Tracksuit ${seq}`, categoryId, price: 200_000, status: "published", variants: [{ sku: `DB-${seq}`, stock }] }),
  );
  return p.variants[0]!.id;
}

async function placeOrder(variantId: number, quantity = 1) {
  seq += 1;
  const res = await app.request("/api/checkout/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, "x-forwarded-for": `10.30.0.${seq % 250}` },
    body: JSON.stringify({
      idempotencyKey: crypto.randomUUID(),
      items: [{ variantId, quantity }],
      customerName: "Bilal Ahmed",
      phone: "03001234567",
      email: "",
      cityId: lahore,
      area: "Gulberg III",
      addressLine: "Flat 3, Block B, Gulberg III",
      paymentMethod: "cod",
    }),
  });
  const placed = await expectJson<PlaceOrderResult>(res, 201);
  const row = getDb().select().from(orders).where(eq(orders.orderNumber, placed.orderNumber)).get()!;
  return { id: row.id, grandTotal: row.grandTotal, orderNumber: row.orderNumber };
}
/** Test setup only: move an order in time / status without going through the API. */
const force = (id: number, set: { createdAt?: number; status?: OrderStatus }) => getDb().update(orders).set(set).where(eq(orders.id, id)).run();

describe("GET /api/admin/dashboard", () => {
  it("401s without a session and 403s a customer", async () => {
    expect((await app.request("/api/admin/dashboard", { headers: { origin: ORIGIN } })).status).toBe(401);
    await createUser("customer", "shopper@zainwear.test");
    const customer = await signIn("shopper@zainwear.test");
    expect((await app.request("/api/admin/dashboard", authed(customer))).status).toBe(403);
  });

  it("matches seeded orders: today vs month vs 30-day chart on Karachi days, sales exclude cancelled/returned/refunded", async () => {
    const variantId = seedProduct(100);
    const now = Date.now();
    const midnight = karachiMidnight(now);
    const monthStart = Date.parse(`${karachiDay(now).slice(0, 8)}01T00:00:00+05:00`);

    const todayA = await placeOrder(variantId, 1); // now
    const todayB = await placeOrder(variantId, 2);
    force(todayB.id, { createdAt: midnight + 60_000, status: "delivered" }); // first minute of the Karachi day
    const todayCancelled = await placeOrder(variantId, 3);
    force(todayCancelled.id, { status: "cancelled" });
    const yesterday = await placeOrder(variantId, 1);
    force(yesterday.id, { createdAt: midnight - 60_000, status: "confirmed" }); // last minute of yesterday
    const returned = await placeOrder(variantId, 1);
    force(returned.id, { createdAt: midnight - 3 * D, status: "returned" });
    const refunded = await placeOrder(variantId, 1);
    force(refunded.id, { createdAt: midnight - 5 * D, status: "refunded" });
    const oldest = await placeOrder(variantId, 1);
    force(oldest.id, { createdAt: midnight - 29 * D + 3_600_000, status: "delivered" }); // first chart day
    const outside = await placeOrder(variantId, 1);
    force(outside.id, { createdAt: midnight - 30 * D + 3_600_000, status: "delivered" }); // just before the chart

    const all = [todayA, todayB, todayCancelled, yesterday, returned, refunded, oldest, outside];
    const at = (o: { id: number }) => getDb().select().from(orders).where(eq(orders.id, o.id)).get()!;
    const counted = (o: { id: number }) => !["cancelled", "returned", "refunded"].includes(at(o).status);
    const inMonth = all.filter((o) => at(o).createdAt >= monthStart);

    const d = await dashboard(admin);
    expect(d.orders).toEqual({ today: 3, month: inMonth.length });
    expect(d.sales).toEqual({
      today: todayA.grandTotal + todayB.grandTotal,
      month: inMonth.filter(counted).reduce((n, o) => n + o.grandTotal, 0),
    });
    expect(d.pendingConfirmation).toBe(1); // only todayA is still pending

    expect(d.chart).toHaveLength(30);
    expect(d.chart.at(-1)).toEqual({ day: karachiDay(now), orders: 3, sales: todayA.grandTotal + todayB.grandTotal });
    expect(d.chart[0]).toEqual({ day: karachiDay(midnight - 29 * D), orders: 1, sales: oldest.grandTotal });
    const byDay = Object.fromEntries(d.chart.map((p) => [p.day, p]));
    expect(byDay[karachiDay(midnight - 1)]).toEqual({ day: karachiDay(midnight - 1), orders: 1, sales: yesterday.grandTotal });
    expect(byDay[karachiDay(midnight - 3 * D)]).toMatchObject({ orders: 1, sales: 0 });
    expect(byDay[karachiDay(midnight - 5 * D)]).toMatchObject({ orders: 1, sales: 0 });
    expect(d.chart.reduce((n, p) => n + p.orders, 0)).toBe(7);
    for (let i = 1; i < 30; i++) expect(d.chart[i]!.day > d.chart[i - 1]!.day).toBe(true);

    expect(d.latestOrders.map((o) => o.orderNumber)).toEqual(
      [...all].sort((a, b) => at(b).createdAt - at(a).createdAt || b.id - a.id).map((o) => o.orderNumber),
    );
    expect(d.latestOrders[0]).toMatchObject({ customerName: "Bilal Ahmed", cityName: "Lahore", paymentMethod: "cod" });
  });

  it("caps latest orders at 10 and counts active low-stock variants at the threshold", async () => {
    setSettings(getDb(), { "inventory.low_stock_threshold": 3 });
    const plenty = seedProduct(100);
    seedProduct(3); // at the threshold → low
    seedProduct(0); // out of stock → low
    seedProduct(4); // above
    for (let i = 0; i < 11; i++) await placeOrder(plenty);
    const d = await dashboard(admin);
    expect(d.latestOrders).toHaveLength(10);
    expect(d.lowStock).toBe(2);
    expect(d.pendingConfirmation).toBe(11);
  });

  it("gives Staff order numbers but never sales (FR-A8.1)", async () => {
    const variantId = seedProduct(10);
    await placeOrder(variantId, 2);
    const d = await dashboard(staff);
    expect(d.sales).toBeNull();
    expect(d.orders).toEqual({ today: 1, month: 1 });
    expect(d.chart).toHaveLength(30);
    expect(d.chart.every((p) => p.sales === null)).toBe(true);
    expect(d.chart.at(-1)!.orders).toBe(1);
    expect(d.latestOrders).toHaveLength(1);
  });
});
