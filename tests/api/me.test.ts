import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { app } from "@/server/app";
import { getDb } from "@/server/db/client";
import { cities, orders, user } from "@/server/db/schema";
import { seedCities } from "@/server/db/seed/cities";
import { seedSettings } from "@/server/db/seed/settings";
import { createProduct } from "@/server/services/products";
import { createCategory } from "@/server/services/taxonomy";
import type { AddressDTO, CustomerOrdersResult, CustomerProfileDTO } from "@/shared/account";
import { productInputSchema } from "@/shared/catalog";
import type { OrderDetail, PlaceOrderResult } from "@/shared/orders";
import type { WishlistResponse } from "@/shared/wishlist";
import { ORIGIN, PASSWORD, authed, createUser, signIn, signInRequest } from "../setup/auth";
import { makeActor } from "../setup/catalog";

async function registerCustomer(email: string, phone?: string) {
  const res = await app.request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN },
    body: JSON.stringify({
      name: "Customer Test",
      email,
      password: PASSWORD,
      ...(phone ? { phoneNumber: phone } : {}),
    }),
  });
  const data = await res.json();
  const cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  return { userId: data.user.id as string, cookie };
}

function seedCatalog() {
  const db = getDb();
  seedSettings(db);
  seedCities(db);
  const actor = makeActor(db);
  const cat = createCategory(db, actor, { name: "Men Tracksuits", sortOrder: 1 });
  const pub = createProduct(
    db,
    actor,
    productInputSchema.parse({
      categoryId: cat.id,
      name: "Zain Pro Tracksuit",
      price: 399_900,
      status: "published",
      variants: [{ sku: "ZPT-1", stock: 10 }],
    }),
  );
  const draft = createProduct(
    db,
    actor,
    productInputSchema.parse({
      categoryId: cat.id,
      name: "Draft Tracksuit",
      price: 299_900,
      status: "draft",
      variants: [{ sku: "DRF-1", stock: 5 }],
    }),
  );
  const lahoreId = db.select().from(cities).where(eq(cities.name, "Lahore")).get()!.id;
  const karachiId = db.select().from(cities).where(eq(cities.name, "Karachi")).get()!.id;
  return { pub, draft, lahoreId, karachiId };
}

describe("/api/me customer account, addresses, orders & wishlist", () => {
  it("requires authentication (401 when unauthenticated)", async () => {
    for (const [method, path] of [
      ["GET", "/api/me"],
      ["PATCH", "/api/me"],
      ["POST", "/api/me/password"],
      ["GET", "/api/me/addresses"],
      ["GET", "/api/me/orders"],
      ["GET", "/api/me/wishlist"],
    ] as const) {
      const res = await app.request(path, { method, headers: { origin: ORIGIN } });
      expect(res.status, `${method} ${path}`).toBe(401);
    }
  });

  it("reads & updates profile (resetting phoneNumberVerified on phone change) and changes password", async () => {
    const { userId, cookie } = await registerCustomer("profile@zainwear.test", "03001112233");
    await registerCustomer("other@zainwear.test", "03009998877");

    getDb().update(user).set({ phoneNumberVerified: true }).where(eq(user.id, userId)).run();

    const p1 = await (await app.request("/api/me", authed(cookie))).json() as CustomerProfileDTO;
    expect(p1).toMatchObject({
      name: "Customer Test",
      email: "profile@zainwear.test",
      phoneNumber: "+923001112233",
      phoneNumberVerified: true,
    });

    // Phone conflict returns 409
    const conflictRes = await app.request(
      "/api/me",
      authed(cookie, { method: "PATCH", body: JSON.stringify({ phoneNumber: "0300 9998877" }) }),
    );
    expect(conflictRes.status).toBe(409);

    // Updating name & phone resets phoneNumberVerified
    const updRes = await app.request(
      "/api/me",
      authed(cookie, { method: "PATCH", body: JSON.stringify({ name: "Bilal Updated", phoneNumber: "0321 5556667" }) }),
    );
    expect(updRes.status).toBe(200);
    expect(await updRes.json()).toMatchObject({
      name: "Bilal Updated",
      phoneNumber: "+923215556667",
      phoneNumberVerified: false,
    });

    // Wrong current password rejected
    const badPwd = await app.request(
      "/api/me/password",
      authed(cookie, {
        method: "POST",
        body: JSON.stringify({ currentPassword: "wrong-password", newPassword: "new-valid-password-1" }),
      }),
    );
    expect(badPwd.status).toBe(422);

    // Valid password change works and allows sign-in with new password
    const okPwd = await app.request(
      "/api/me/password",
      authed(cookie, {
        method: "POST",
        body: JSON.stringify({ currentPassword: PASSWORD, newPassword: "new-valid-password-1" }),
      }),
    );
    expect(okPwd.status).toBe(200);
    expect((await signInRequest("profile@zainwear.test", "new-valid-password-1")).status).toBe(200);
  });

  it("manages saved addresses with default exclusivity, city validation, and cross-user isolation", async () => {
    const { lahoreId, karachiId } = seedCatalog();
    const { cookie } = await registerCustomer("addr@zainwear.test");
    const { cookie: otherCookie } = await registerCustomer("other-addr@zainwear.test");

    const create1 = await app.request(
      "/api/me/addresses",
      authed(cookie, {
        method: "POST",
        body: JSON.stringify({
          label: "Home",
          fullName: "Bilal Raza",
          phone: "03001234567",
          cityId: lahoreId,
          addressLine: "House 12, Block A, Gulberg 3",
          isDefault: true,
        }),
      }),
    );
    expect(create1.status).toBe(201);
    const a1 = (await create1.json()).address as AddressDTO;
    expect(a1.isDefault).toBe(true);
    expect(a1.phone).toBe("+923001234567");
    expect(a1.cityName).toBe("Lahore");

    // Second default address clears isDefault on the first
    const create2 = await app.request(
      "/api/me/addresses",
      authed(cookie, {
        method: "POST",
        body: JSON.stringify({
          label: "Office",
          fullName: "Bilal Office",
          phone: "03001234567",
          cityId: karachiId,
          addressLine: "Plot 45, Clifton Block 4",
          isDefault: true,
        }),
      }),
    );
    expect(create2.status).toBe(201);
    const a2 = (await create2.json()).address as AddressDTO;

    const list = (await (await app.request("/api/me/addresses", authed(cookie))).json()).addresses as AddressDTO[];
    expect(list).toHaveLength(2);
    expect(list.find((a) => a.id === a2.id)?.isDefault).toBe(true);
    expect(list.find((a) => a.id === a1.id)?.isDefault).toBe(false);

    // Other user cannot patch or delete my address
    expect(
      (
        await app.request(
          `/api/me/addresses/${a1.id}`,
          authed(otherCookie, { method: "PATCH", body: JSON.stringify({ label: "Hacked" }) }),
        )
      ).status,
    ).toBe(404);
    expect((await app.request(`/api/me/addresses/${a1.id}`, authed(otherCookie, { method: "DELETE" }))).status).toBe(404);

    // Invalid city rejected
    expect(
      (
        await app.request(
          "/api/me/addresses",
          authed(cookie, {
            method: "POST",
            body: JSON.stringify({
              fullName: "Bad City",
              phone: "03001234567",
              cityId: 999999,
              addressLine: "House 1, Street 2, Area 3",
            }),
          }),
        )
      ).status,
    ).toBe(422);

    // Owner delete succeeds
    expect((await app.request(`/api/me/addresses/${a1.id}`, authed(cookie, { method: "DELETE" }))).status).toBe(204);
  });

  it("shows orders by userId or verified phone (never unverified phone) and grants owner access to detail/invoice/cancel", async () => {
    const { pub, lahoreId } = seedCatalog();
    const { userId, cookie } = await registerCustomer("orders-cust@zainwear.test", "03004445566");

    // Guest order placed with the same phone BEFORE user verifies phone
    const guestOrderRes = await app.request("/api/checkout/orders", {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({
        idempotencyKey: "guest-order-idem-key-1",
        items: [{ variantId: pub.variants[0]!.id, quantity: 1 }],
        customerName: "Guest Phone Match",
        phone: "03004445566",
        cityId: lahoreId,
        area: "Model Town",
        addressLine: "House 99, Model Town Lahore",
        paymentMethod: "cod",
      }),
    });
    expect(guestOrderRes.status).toBe(201);
    const guestOrder = (await guestOrderRes.json()) as PlaceOrderResult;

    // While phone is unverified, user does NOT see the guest order
    const unverifiedList = (await (await app.request("/api/me/orders", authed(cookie))).json()) as CustomerOrdersResult;
    expect(unverifiedList.orders).toHaveLength(0);
    expect((await app.request(`/api/orders/${guestOrder.orderNumber}`, authed(cookie))).status).toBe(404);

    // Verify phone -> user now sees the guest order and owns access to detail/invoice/cancel
    getDb().update(user).set({ phoneNumberVerified: true }).where(eq(user.id, userId)).run();
    const verifiedList = (await (await app.request("/api/me/orders", authed(cookie))).json()) as CustomerOrdersResult;
    expect(verifiedList.orders).toHaveLength(1);
    expect(verifiedList.orders[0]!.orderNumber).toBe(guestOrder.orderNumber);

    const detailRes = await app.request(`/api/orders/${guestOrder.orderNumber}`, authed(cookie));
    expect(detailRes.status).toBe(200);
    expect(((await detailRes.json()) as OrderDetail).orderNumber).toBe(guestOrder.orderNumber);

    const pdfRes = await app.request(`/api/orders/${guestOrder.orderNumber}/invoice.pdf`, authed(cookie));
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get("content-type")).toContain("application/pdf");

    const cancelRes = await app.request(
      `/api/orders/${guestOrder.orderNumber}/cancel`,
      authed(cookie, { method: "POST", body: JSON.stringify({ reason: "Changed mind" }) }),
    );
    expect(cancelRes.status).toBe(200);
    expect(((await cancelRes.json()) as { order: OrderDetail }).order.status).toBe("cancelled");
  });

  it("searches, filters, sorts and counts a customer's own orders (FR-8.1)", async () => {
    const { pub, lahoreId } = seedCatalog();
    const { cookie } = await registerCustomer("filters@zainwear.test", "03007778899");
    const place = async (key: string) => {
      const res = await app.request(
        "/api/checkout/orders",
        authed(cookie, {
          method: "POST",
          body: JSON.stringify({
            idempotencyKey: key,
            items: [{ variantId: pub.variants[0]!.id, quantity: 1 }],
            customerName: "Filter Customer",
            phone: "03007778899",
            cityId: lahoreId,
            area: "Model Town",
            addressLine: "House 1, Model Town Lahore",
            paymentMethod: "cod",
          }),
        }),
      );
      expect(res.status).toBe(201);
      return ((await res.json()) as PlaceOrderResult).orderNumber;
    };
    const first = await place("filter-order-key-0001");
    const second = await place("filter-order-key-0002");
    getDb().update(orders).set({ createdAt: Date.now() - 400 * 24 * 60 * 60 * 1000 }).where(eq(orders.orderNumber, first)).run();
    getDb().update(orders).set({ status: "delivered" }).where(eq(orders.orderNumber, first)).run();

    const list = async (query: string) =>
      (await (await app.request(`/api/me/orders${query}`, authed(cookie))).json()) as CustomerOrdersResult;
    const numbers = async (query: string) => (await list(query)).orders.map((o) => o.orderNumber);

    expect(await numbers("")).toEqual([second, first]);
    expect(await numbers("?sort=oldest")).toEqual([first, second]);
    expect(await numbers(`?q=%23${second}`)).toEqual([second]);
    expect(await numbers("?q=pro%20track")).toEqual([second, first]);
    expect(await numbers("?status=delivered")).toEqual([first]);
    expect(await numbers("?period=30d")).toEqual([second]);
    expect(await numbers("?payment=jazzcash")).toEqual([]);
    // "%" is searched for literally, not as a wildcard.
    expect(await numbers("?q=%25")).toEqual([]);

    const delivered = await list("?status=delivered");
    expect(delivered).toMatchObject({ total: 1, allCount: 2, counts: { all: 2, delivered: 1, pending: 1, shipped: 0 } });
    expect((await list("?period=30d")).counts).toMatchObject({ all: 1, delivered: 0, pending: 1 });
    expect((await app.request("/api/me/orders?status=nonsense", authed(cookie))).status).toBe(422);

    // Another customer's search never reaches these orders.
    const other = await registerCustomer("filters-other@zainwear.test", "03001112233");
    const theirs = (await (await app.request(`/api/me/orders?q=${second}`, authed(other.cookie))).json()) as CustomerOrdersResult;
    expect(theirs).toMatchObject({ total: 0, allCount: 0 });
  });

  it("manages wishlist CRUD and merges guest items (ignoring draft/unpublished products)", async () => {
    const { pub, draft } = seedCatalog();
    await createUser("customer", "wl@zainwear.test");
    const cookie = await signIn("wl@zainwear.test");

    const addRes = await app.request(
      "/api/me/wishlist",
      authed(cookie, {
        method: "POST",
        body: JSON.stringify({ productId: pub.id, variantId: pub.variants[0]!.id }),
      }),
    );
    expect(addRes.status).toBe(200);
    const w1 = (await addRes.json()) as WishlistResponse;
    expect(w1.items).toHaveLength(1);
    expect(w1.items[0]!.product?.id).toBe(pub.id);

    // Draft product rejected
    expect(
      (
        await app.request(
          "/api/me/wishlist",
          authed(cookie, { method: "POST", body: JSON.stringify({ productId: draft.id }) }),
        )
      ).status,
    ).toBe(404);

    // Remove
    const delRes = await app.request(`/api/me/wishlist/${pub.id}`, authed(cookie, { method: "DELETE" }));
    expect(delRes.status).toBe(200);
    expect(((await delRes.json()) as WishlistResponse).items).toHaveLength(0);

    // Merge guest items: valid published product kept, draft ignored
    const mergeRes = await app.request(
      "/api/me/wishlist/merge",
      authed(cookie, {
        method: "POST",
        body: JSON.stringify({
          items: [
            { productId: pub.id, variantId: pub.variants[0]!.id, addedAt: 1000 },
            { productId: draft.id, addedAt: 1001 },
          ],
        }),
      }),
    );
    expect(mergeRes.status).toBe(200);
    const merged = (await mergeRes.json()) as WishlistResponse;
    expect(merged.items).toHaveLength(1);
    expect(merged.items[0]!.productId).toBe(pub.id);
    expect(merged.items[0]!.product?.name).toBe("Zain Pro Tracksuit");
  });
});

void orders;
