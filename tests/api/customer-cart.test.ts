import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { app } from "@/server/app";
import { getDb } from "@/server/db/client";
import { cities, productVariants, user } from "@/server/db/schema";
import { seedCities } from "@/server/db/seed/cities";
import { seedSettings } from "@/server/db/seed/settings";
import { createProduct } from "@/server/services/products";
import { createCategory } from "@/server/services/taxonomy";
import type { CustomerCartResponse } from "@/shared/cart";
import { productInputSchema } from "@/shared/catalog";
import { ORIGIN, PASSWORD, authed } from "../setup/auth";
import { makeActor } from "../setup/catalog";

const json = { "content-type": "application/json", origin: ORIGIN };

function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return app.request(path, { method: "POST", headers: { ...json, ...headers }, body: JSON.stringify(body) });
}

async function register(body: Record<string, string>) {
  const res = await post("/api/auth/sign-up/email", { name: "Cart Customer", password: PASSWORD, ...body });
  const data = (await res.json()) as { user: { id: string; email: string } };
  return {
    status: res.status,
    userId: data.user?.id,
    email: data.user?.email,
    cookie: res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; "),
  };
}

function seed() {
  const db = getDb();
  seedSettings(db);
  seedCities(db);
  const actor = makeActor(db);
  const cat = createCategory(db, actor, { name: "Men Tracksuits", sortOrder: 1 });
  const add = (name: string, sku: string, stock: number, status: "published" | "draft" = "published") => {
    createProduct(db, actor, productInputSchema.parse({ categoryId: cat.id, name, price: 200_000, status, variants: [{ sku, stock }] }));
    return db.select().from(productVariants).where(eq(productVariants.sku, sku)).get()!.id;
  };
  return {
    a: add("Alpha Suit", "A-1", 5),
    b: add("Beta Suit", "B-1", 2),
    soldOut: add("Gamma Suit", "G-1", 0),
    draft: add("Draft Suit", "D-1", 4, "draft"),
    lahore: db.select().from(cities).where(eq(cities.name, "Lahore")).get()!.id,
  };
}

const quantities = (body: CustomerCartResponse) =>
  Object.fromEntries(body.items.map((i) => [i.variantId, i.quantity]));
const line = (variantId: number, quantity: number) => ({ variantId, quantity, addedAt: 1 });

async function cartOf(cookie: string) {
  return (await (await app.request("/api/cart", authed(cookie))).json()) as CustomerCartResponse;
}

const orderBody = (variantId: number, phone: string, cityId: number, extra: Record<string, unknown> = {}) => ({
  idempotencyKey: `cart-test-${variantId}-${phone}`,
  items: [{ variantId, quantity: 1 }],
  customerName: "Test Buyer",
  phone,
  cityId,
  area: "Model Town",
  addressLine: "House 1, Street 2, Model Town",
  paymentMethod: "cod",
  ...extra,
});

describe("customer cart (FR-5.1, FR-5.4)", () => {
  it("requires sign-in", async () => {
    expect((await app.request("/api/cart", { headers: json })).status).toBe(401);
    expect((await post("/api/cart/merge", { items: [] })).status).toBe(401);
  });

  it("merges the guest cart: larger quantity wins, stock caps it, unavailable items drop", async () => {
    const v = seed();
    const { cookie } = await register({ email: "merge@zainwear.test" });
    await app.request(`/api/cart/items/${v.a}`, authed(cookie, { method: "PUT", body: JSON.stringify({ quantity: 3 }) }));

    const items = [line(v.a, 1), line(v.b, 9), line(v.draft, 1), line(999_999, 1)];
    const first = (await (await post("/api/cart/merge", { items }, { cookie })).json()) as CustomerCartResponse;
    expect(quantities(first)).toEqual({ [v.a]: 3, [v.b]: 2 });

    // Merging the same guest cart again must not double anything.
    const again = (await (await post("/api/cart/merge", { items }, { cookie })).json()) as CustomerCartResponse;
    expect(quantities(again)).toEqual({ [v.a]: 3, [v.b]: 2 });
  });

  it("caps, rejects sold-out items, removes lines and keeps carts private", async () => {
    const v = seed();
    const mine = await register({ email: "mine@zainwear.test" });
    const other = await register({ email: "other@zainwear.test" });
    const put = (id: number, quantity: number) =>
      app.request(`/api/cart/items/${id}`, authed(mine.cookie, { method: "PUT", body: JSON.stringify({ quantity }) }));

    expect(quantities((await (await put(v.a, 50)).json()) as CustomerCartResponse)).toEqual({ [v.a]: 5 });
    expect((await put(v.soldOut, 1)).status).toBe(409);
    expect((await put(v.draft, 1)).status).toBe(422);
    expect((await cartOf(other.cookie)).items).toEqual([]);

    await app.request(`/api/cart/items/${v.a}`, authed(mine.cookie, { method: "DELETE" }));
    expect((await cartOf(mine.cookie)).items).toEqual([]);
  });

  it("removes ordered lines from the saved cart", async () => {
    const v = seed();
    const { cookie } = await register({ email: "order@zainwear.test" });
    await post("/api/cart/merge", { items: [line(v.a, 1), line(v.b, 1)] }, { cookie });
    const res = await post("/api/checkout/orders", orderBody(v.a, "03001234567", v.lahore), { cookie });
    expect(res.status).toBe(201);
    expect(quantities(await cartOf(cookie))).toEqual({ [v.b]: 1 });
  });
});

describe("blocked customers (FR-A4.2)", () => {
  it("can't order as a guest with the same phone or email", async () => {
    const v = seed();
    const { userId } = await register({ email: "blocked@zainwear.test", phoneNumber: "03007654321" });
    getDb().update(user).set({ banned: true }).where(eq(user.id, userId)).run();

    const byPhone = await post("/api/checkout/orders", orderBody(v.a, "03007654321", v.lahore));
    expect(byPhone.status).toBe(403);
    expect(((await byPhone.json()) as { error: { code: string } }).error.code).toBe("CUSTOMER_BLOCKED");
    const byEmail = await post(
      "/api/checkout/orders",
      orderBody(v.a, "03110000000", v.lahore, { email: "Blocked@zainwear.test" }),
    );
    expect(byEmail.status).toBe(403);
    expect((await post("/api/checkout/orders", orderBody(v.a, "03220000000", v.lahore))).status).toBe(201);
  });
});

describe("phone-only accounts and login protection (FR-7.1, NFR-7)", () => {
  const phoneSignIn = (password: string) =>
    post("/api/auth/sign-in/phone-number", { phoneNumber: "0300 5550000", password }, { "x-forwarded-for": "10.9.9.9" });

  it("signs up with only a mobile number and never exposes the placeholder email", async () => {
    const reg = await register({ phoneNumber: "0300 5550000" });
    expect(reg.status).toBe(200);
    const profile = (await (await app.request("/api/me", authed(reg.cookie))).json()) as { email: string; phoneNumber: string };
    expect(profile).toMatchObject({ email: "", phoneNumber: "+923005550000" });
    expect((await phoneSignIn(PASSWORD)).status).toBe(200);

    const clear = await app.request("/api/me", authed(reg.cookie, { method: "PATCH", body: JSON.stringify({ phoneNumber: "" }) }));
    expect(clear.status).toBe(422);
  });

  it("needs an email or a mobile number, and refuses the reserved domain", async () => {
    expect((await register({})).status).toBe(422);
    expect((await register({ email: "p-x@phone.zainwear.invalid" })).status).toBe(422);
  });

  it("rate-limits phone sign-in", async () => {
    process.env.AUTH_RATE_LIMIT = "on";
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) statuses.push((await phoneSignIn("wrong-password-1")).status);
    expect(statuses.at(-1)).toBe(429);
  });

  it("limits OTP sends per number on the direct endpoint too", async () => {
    const send = (i: number) =>
      post("/api/auth/phone-number/send-otp", { phoneNumber: "03005551111" }, { "x-forwarded-for": `10.1.0.${i}` });
    for (let i = 0; i < 5; i++) expect((await send(i)).status).toBe(200);
    expect((await send(9)).status).toBe(429);
  });

  it("signs out old sessions when the password is reset by WhatsApp code", async () => {
    const reg = await register({ phoneNumber: "03005552222" });
    await post("/api/auth/phone-otp/send", { phoneNumber: "03005552222", purpose: "reset" });
    const { getLastDevOtp } = await import("@/server/services/whatsapp");
    const res = await post("/api/auth/phone-number/reset-password", {
      phoneNumber: "03005552222",
      otp: getLastDevOtp("+923005552222"),
      newPassword: "brand-new-password-1",
    });
    expect(res.status).toBe(200);
    expect((await app.request("/api/me", authed(reg.cookie))).status).toBe(401);
  });
});
