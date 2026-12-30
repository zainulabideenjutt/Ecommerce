import { and, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "@/server/app";
import { getDb } from "@/server/db/client";
import { activityLog, cities, orders, phoneBlacklist } from "@/server/db/schema";
import { seedCities } from "@/server/db/seed/cities";
import { seedSettings } from "@/server/db/seed/settings";
import { resetEnvCache } from "@/server/lib/env";
import { createProduct } from "@/server/services/products";
import { createCategory } from "@/server/services/taxonomy";
import type { AdminOrderDetail, AdminOrderListResult, BlacklistEntry, BlacklistResult } from "@/shared/admin-orders";
import { productInputSchema } from "@/shared/catalog";
import type { CheckoutQuoteResult, OrderStatus, PlaceOrderResult } from "@/shared/orders";
import { authed, createUser, ORIGIN, signIn } from "../setup/auth";
import { makeActor } from "../setup/catalog";

// Phase 8: phone blacklist (FR-A4.2 blacklist part, D2). Staff and Admin can add; only Admin can
// remove. Entries show refused / total orders for the phone; orders show the flag.

let staffCookie: string;
let adminCookie: string;
let lahore: number;
let variantId: number;

beforeAll(() => {
  resetEnvCache();
});

beforeEach(async () => {
  const db = getDb();
  seedSettings(db);
  seedCities(db);
  lahore = db.select().from(cities).all().find((c) => c.name === "Lahore")!.id;
  const categoryId = createCategory(db, makeActor(db), { name: "Blacklist" }).id;
  variantId = createProduct(
    db,
    makeActor(db),
    productInputSchema.parse({ name: "Blacklist Tracksuit", categoryId, price: 349_900, status: "published", variants: [{ sku: "BL-1", stock: 100 }] }),
  ).variants[0]!.id;
  await createUser("staff");
  await createUser("admin");
  staffCookie = await signIn("staff@zainwear.test");
  adminCookie = await signIn("admin@zainwear.test");
});

type ErrorBody = { error: { code: string; message: string } };
async function expectJson<T>(res: Response, status: number): Promise<T> {
  const text = await res.text();
  expect(res.status, text).toBe(status);
  return JSON.parse(text) as T;
}
const api = (method: string, path: string, body?: unknown, cookie = staffCookie, headers: Record<string, string> = {}) =>
  app.request(path, authed(cookie, { method, body: body === undefined ? undefined : JSON.stringify(body), headers }));
const add = (phone: string, reason = "Refused three parcels", cookie = staffCookie) => api("POST", "/api/admin/blacklist", { phone, reason }, cookie);
const remove = (phone: string, cookie = adminCookie) => api("DELETE", `/api/admin/blacklist/${encodeURIComponent(phone)}`, undefined, cookie);
const list = async (q?: string) =>
  expectJson<BlacklistResult>(await api("GET", `/api/admin/blacklist${q === undefined ? "" : `?q=${encodeURIComponent(q)}`}`), 200);

let ipSeq = 0;
async function placeOrder(phone: string) {
  ipSeq += 1;
  const res = await app.request("/api/checkout/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, "x-forwarded-for": `10.6.0.${ipSeq}` },
    body: JSON.stringify({
      idempotencyKey: crypto.randomUUID(),
      items: [{ variantId, quantity: 1 }],
      customerName: "Kamran Shah",
      phone,
      cityId: lahore,
      area: "Township",
      addressLine: "House 1, Street 2, Township",
      paymentMethod: "cod",
    }),
  });
  const placed = await expectJson<PlaceOrderResult>(res, 201);
  return getDb().select().from(orders).where(eq(orders.orderNumber, placed.orderNumber)).get()!;
}
const forceStatus = (id: number, status: OrderStatus) => getDb().update(orders).set({ status }).where(eq(orders.id, id)).run();

describe("auth on /api/admin/blacklist", () => {
  it("401s anonymous and 403s customers on every blacklist route", async () => {
    await createUser("customer", "c@zainwear.test");
    const customer = await signIn("c@zainwear.test");
    const routes: Array<[string, string, unknown?]> = [
      ["GET", "/api/admin/blacklist"],
      ["POST", "/api/admin/blacklist", { phone: "03001234567", reason: "Refused parcels" }],
      ["DELETE", "/api/admin/blacklist/03001234567"],
    ];
    for (const [method, path, body] of routes) {
      const anon = await app.request(path, {
        method,
        headers: { "content-type": "application/json", origin: ORIGIN },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      expect(anon.status, `${method} ${path}`).toBe(401);
      expect((await api(method, path, body, customer)).status, `${method} ${path}`).toBe(403);
    }
    expect(getDb().select().from(phoneBlacklist).all()).toHaveLength(0);
  });
});

describe("POST /api/admin/blacklist", () => {
  it("staff can add; the phone is normalized and the add is logged", async () => {
    const res = await api("POST", "/api/admin/blacklist", { phone: "0300 1234567", reason: "Refused three parcels" }, staffCookie, { "x-forwarded-for": "10.5.5.5" });
    const entry = await expectJson<BlacklistEntry>(res, 201);
    expect(entry).toMatchObject({ phone: "+923001234567", reason: "Refused three parcels", createdByName: "Staff User", refusedOrders: 0, totalOrders: 0 });
    expect(entry.createdAt).toBeGreaterThan(0);
    const row = getDb().select().from(phoneBlacklist).get()!;
    expect(row.phone).toBe("+923001234567");
    const log = getDb().select().from(activityLog).where(eq(activityLog.action, "blacklist.add")).get();
    expect(log).toMatchObject({ userName: "Staff User", entityId: "+923001234567", ipAddress: "10.5.5.5" });
  });

  it("409 ALREADY_BLACKLISTED for the same number in any format", async () => {
    await expectJson(await add("03001234567"), 201);
    for (const phone of ["03001234567", "+923001234567", "0300-1234567"]) {
      const body = await expectJson<ErrorBody>(await add(phone, "Again please", adminCookie), 409);
      expect(body.error.code).toBe("ALREADY_BLACKLISTED");
    }
    expect(getDb().select().from(phoneBlacklist).all()).toHaveLength(1);
  });

  it("validates phone and reason (422)", async () => {
    for (const body of [{ phone: "12345", reason: "Refused" }, { phone: "03001234567", reason: "x" }, { phone: "03001234567" }]) {
      const res = await expectJson<ErrorBody>(await api("POST", "/api/admin/blacklist", body), 422);
      expect(res.error.code).toBe("VALIDATION_ERROR");
    }
  });
});

describe("GET /api/admin/blacklist", () => {
  it("counts only parcels refused at the door as refused (not cancelled orders), searchable by phone", async () => {
    const refused = ["cancelled", "returned", "delivered", "pending_confirmation"] as const;
    for (const s of refused) {
      const o = await placeOrder("03001234567");
      if (s !== "pending_confirmation") forceStatus(o.id, s);
    }
    await placeOrder("03217654321");
    await expectJson(await add("03001234567", "Refused two parcels"), 201);
    await expectJson(await add("03217654321", "Fake address"), 201);

    const all = await list();
    expect(all.entries).toHaveLength(2);
    expect(all.entries.find((e) => e.phone === "+923001234567")).toMatchObject({ reason: "Refused two parcels", refusedOrders: 1, totalOrders: 4 });
    expect(all.entries.find((e) => e.phone === "+923217654321")).toMatchObject({ refusedOrders: 0, totalOrders: 1 });

    expect((await list("0321 7654321")).entries.map((e) => e.phone)).toEqual(["+923217654321"]);
    expect((await list("+923001234567")).entries.map((e) => e.phone)).toEqual(["+923001234567"]);
    expect((await list("03001234567")).entries.map((e) => e.phone)).toEqual(["+923001234567"]);
    expect((await list("09999")).entries).toHaveLength(0);
  });
});

describe("DELETE /api/admin/blacklist/:phone", () => {
  it("staff cannot remove (403); admin removes in any format (204) and it is logged", async () => {
    await expectJson(await add("03001234567"), 201);
    const forbidden = await remove("03001234567", staffCookie);
    expect(forbidden.status).toBe(403);
    expect(getDb().select().from(phoneBlacklist).all()).toHaveLength(1);

    const res = await remove("0300 1234567");
    expect(res.status).toBe(204);
    expect(getDb().select().from(phoneBlacklist).all()).toHaveLength(0);
    const log = getDb().select().from(activityLog).where(and(eq(activityLog.action, "blacklist.remove"), eq(activityLog.entityId, "+923001234567"))).get();
    expect(log?.userName).toBe("Admin User");

    expect((await remove("+923001234567")).status).toBe(404);
  });
});

describe("blacklist on orders and checkout (D2)", () => {
  it("flags the orders and detail, and blocks COD at checkout until removed", async () => {
    const o = await placeOrder("03001234567");
    await expectJson(await add("+923001234567", "Refused three parcels"), 201);

    const d = await expectJson<AdminOrderDetail>(await api("GET", `/api/admin/orders/${o.id}`), 200);
    expect(d).toMatchObject({ blacklisted: true, blacklistReason: "Refused three parcels" });
    const l = await expectJson<AdminOrderListResult>(await api("GET", "/api/admin/orders"), 200);
    expect(l.orders.find((r) => r.id === o.id)?.blacklisted).toBe(true);

    const quote = () =>
      app.request("/api/checkout/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: ORIGIN },
        body: JSON.stringify({ items: [{ variantId, quantity: 1 }], cityId: lahore, phone: "03001234567" }),
      });
    const blocked = await expectJson<CheckoutQuoteResult>(await quote(), 200);
    expect(blocked.paymentOptions.find((p) => p.method === "cod")).toMatchObject({ available: false, reasonCode: "COD_PHONE_BLOCKED" });

    expect((await remove("03001234567")).status).toBe(204);
    const open = await expectJson<CheckoutQuoteResult>(await quote(), 200);
    expect(open.paymentOptions.find((p) => p.method === "cod")?.available).toBe(true);
  });
});
