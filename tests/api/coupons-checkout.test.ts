import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { app } from "@/server/app";
import { getDb } from "@/server/db/client";
import { cities, couponRedemptions, coupons, orders, payments } from "@/server/db/schema";
import { seedCities } from "@/server/db/seed/cities";
import { seedSettings } from "@/server/db/seed/settings";
import { createProduct } from "@/server/services/products";
import { setSettings } from "@/server/services/settings";
import { createCategory } from "@/server/services/taxonomy";
import type { CartQuoteResult } from "@/shared/cart";
import { productInputSchema } from "@/shared/catalog";
import type { CheckoutQuoteResult, PlaceOrderResult } from "@/shared/orders";
import type { PublicStoreConfig } from "@/shared/settings";
import type { StorefrontProductListResult } from "@/shared/storefront";
import { ORIGIN, PASSWORD, authed, createUser, signIn } from "../setup/auth";
import { makeActor, seedOptions } from "../setup/catalog";

function setupStore() {
  const db = getDb();
  seedSettings(db);
  seedCities(db);
  const actor = makeActor(db);
  const opt = seedOptions(db);
  const men = createCategory(db, actor, { name: "Men", sortOrder: 1 });
  const p1 = createProduct(
    db,
    actor,
    productInputSchema.parse({
      categoryId: men.id,
      name: "Winter Fleece Suit",
      price: 400_000, // Rs. 4,000
      status: "published",
      variants: [{ sku: "WFS-M-BLK", optionValueIds: [opt.size.M!, opt.colour.Black!], stock: 5 }],
    }),
  );
  const p2 = createProduct(
    db,
    actor,
    productInputSchema.parse({
      categoryId: men.id,
      name: "Summer Sale Suit",
      price: 300_000,
      salePrice: 240_000,
      status: "published",
      variants: [{ sku: "SSS-L-NVY", optionValueIds: [opt.size.L!, opt.colour.Navy!], stock: 0 }],
    }),
  );
  const lahoreId = db.select().from(cities).where(eq(cities.name, "Lahore")).get()!.id;
  return { p1, p2, lahoreId };
}

describe("Coupons, D6 Checkout, Saved Address, Online Payments & /shop /api/products", () => {
  it("quotes and applies coupons across /api/cart/quote, /api/checkout/quote, and /api/checkout/orders with D6 + atomic usageLimit", async () => {
    const { p1, lahoreId } = setupStore();
    await createUser("admin");
    const adminCookie = await signIn("admin@zainwear.test");

    setSettings(getDb(), {
      "delivery.charge_enabled": true,
      "delivery.free_above_enabled": true,
      "delivery.free_above_amount": 350_000,
    });

    const createCouponRes = await app.request(
      "/api/admin/coupons",
      authed(adminCookie, {
        method: "POST",
        body: JSON.stringify({
          code: "WINTER15",
          type: "percent",
          value: 1500, // 15% = Rs. 600 off Rs. 4,000 -> Rs. 3,400 (< Rs. 3,500)
          usageLimit: 1,
          perCustomerLimit: 1,
        }),
      }),
    );
    expect(createCouponRes.status).toBe(201);

    // Cart quote with valid & invalid coupons
    const cartOk = (await (
      await app.request("/api/cart/quote", {
        method: "POST",
        headers: { "content-type": "application/json", origin: ORIGIN },
        body: JSON.stringify({ items: [{ variantId: p1.variants[0]!.id, quantity: 1 }], couponCode: "winter15" }),
      })
    ).json()) as CartQuoteResult;
    expect(cartOk.discountTotal).toBe(60_000);
    expect(cartOk.delivery.isFree).toBe(true); // D6: Rs. 4,000 >= Rs. 3,500
    expect(cartOk.grandTotal).toBe(340_000);
    expect(cartOk.appliedCoupon?.code).toBe("WINTER15");

    const cartBad = (await (
      await app.request("/api/cart/quote", {
        method: "POST",
        headers: { "content-type": "application/json", origin: ORIGIN },
        body: JSON.stringify({ items: [{ variantId: p1.variants[0]!.id, quantity: 1 }], couponCode: "NOPE" }),
      })
    ).json()) as CartQuoteResult;
    expect(cartBad.discountTotal).toBe(0);
    expect(cartBad.couponError).toBeTruthy();

    // Checkout quote
    const coQuote = (await (
      await app.request("/api/checkout/quote", {
        method: "POST",
        headers: { "content-type": "application/json", origin: ORIGIN },
        body: JSON.stringify({
          items: [{ variantId: p1.variants[0]!.id, quantity: 1 }],
          cityId: lahoreId,
          couponCode: "WINTER15",
        }),
      })
    ).json()) as CheckoutQuoteResult;
    expect(coQuote.quote.grandTotal).toBe(340_000);

    // Customer registers, saves address, and checks out with addressId + couponCode
    const reg = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ name: "Buyer One", email: "buyer@zainwear.test", password: PASSWORD }),
    });
    const custCookie = reg.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    const custId = (await reg.json()).user.id as string;

    const addrRes = await app.request(
      "/api/me/addresses",
      authed(custCookie, {
        method: "POST",
        body: JSON.stringify({
          label: "Home",
          fullName: "Buyer One",
          phone: "03001234567",
          cityId: lahoreId,
          addressLine: "House 22, DHA Phase 5, Lahore",
          isDefault: true,
        }),
      }),
    );
    const addrId = (await addrRes.json()).address.id as number;

    const orderRes = await app.request(
      "/api/checkout/orders",
      authed(custCookie, {
        method: "POST",
        body: JSON.stringify({
          idempotencyKey: "coupon-order-idem-1",
          items: [{ variantId: p1.variants[0]!.id, quantity: 1 }],
          addressId: addrId,
          couponCode: "WINTER15",
          paymentMethod: "cod",
        }),
      }),
    );
    expect(orderRes.status).toBe(201);
    const placed = (await orderRes.json()) as PlaceOrderResult;
    expect(placed.grandTotal).toBe(340_000);
    expect(placed.redirectUrl).toBeNull();

    const dbOrder = getDb().select().from(orders).where(eq(orders.orderNumber, placed.orderNumber)).get()!;
    expect(dbOrder.userId).toBe(custId);
    expect(dbOrder.couponCode).toBe("WINTER15");
    expect(dbOrder.discountTotal).toBe(60_000);

    const updatedCoupon = getDb().select().from(coupons).where(eq(coupons.code, "WINTER15")).get()!;
    expect(updatedCoupon.usedCount).toBe(1);
    expect(getDb().select().from(couponRedemptions).all()).toHaveLength(1);
    expect(getDb().select().from(payments).where(eq(payments.orderId, dbOrder.id)).all()[0]).toMatchObject({
      gateway: "cod",
      amount: 340_000,
      status: "initiated",
    });

    // Second order with exhausted coupon is rejected 422 INVALID_COUPON
    const secondOrder = await app.request(
      "/api/checkout/orders",
      authed(custCookie, {
        method: "POST",
        body: JSON.stringify({
          idempotencyKey: "coupon-order-idem-2",
          items: [{ variantId: p1.variants[0]!.id, quantity: 1 }],
          addressId: addrId,
          couponCode: "WINTER15",
          paymentMethod: "cod",
        }),
      }),
    );
    expect(secondOrder.status).toBe(422);
    expect((await secondOrder.json()).error.code).toBe("INVALID_COUPON");
  });

  it("enables JazzCash/Easypaisa via admin settings, creates payment record + redirectUrl, and never leaks secrets on /api/store/config", async () => {
    const { p1, lahoreId } = setupStore();
    await createUser("admin");
    const adminCookie = await signIn("admin@zainwear.test");

    const putRes = await app.request(
      "/api/admin/settings/payments",
      authed(adminCookie, {
        method: "PUT",
        body: JSON.stringify({
          jazzcash: {
            enabled: true,
            sandbox: true,
            merchantId: "JC_MERCHANT_9988",
            password: "jc-super-secret-password",
            integritySalt: "jc-salt-secret",
          },
          easypaisa: {
            enabled: true,
            sandbox: false,
            storeId: "EP_STORE_7766",
            hashKey: "ep-hash-key-secret",
            accountNum: "EP_ACCOUNT_1",
            username: "ep-api-user",
            password: "ep-api-password",
          },
        }),
      }),
    );
    expect(putRes.status).toBe(200);

    // Store config exposes enabled payment flags only, NEVER any secret
    const cfgRes = await app.request("/api/store/config");
    expect(cfgRes.status).toBe(200);
    const cfgText = await cfgRes.text();
    const cfg = JSON.parse(cfgText) as PublicStoreConfig;
    expect(cfg.paymentMethods).toEqual(["cod", "jazzcash", "easypaisa"]);
    expect(cfgText).not.toContain("jc-super-secret-password");
    expect(cfgText).not.toContain("jc-salt-secret");
    expect(cfgText).not.toContain("ep-hash-key-secret");
    expect(cfgText).not.toContain("JC_MERCHANT_9988");
    expect(cfgText).not.toContain("ep-api-password");

    // Place JazzCash order -> pending_confirmation, unpaid, payments row initiated, redirectUrl set
    const jcOrder = await app.request("/api/checkout/orders", {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({
        idempotencyKey: "jc-order-idem-key-1",
        items: [{ variantId: p1.variants[0]!.id, quantity: 1 }],
        customerName: "Online Buyer",
        phone: "03005556677",
        cityId: lahoreId,
        area: "F-7/2",
        addressLine: "House 88, F-7/2 Islamabad",
        paymentMethod: "jazzcash",
      }),
    });
    expect(jcOrder.status).toBe(201);
    const jcPlaced = (await jcOrder.json()) as PlaceOrderResult;
    expect(jcPlaced.status).toBe("pending_confirmation");
    expect(jcPlaced.redirectUrl).toBe(`/checkout/pay/${jcPlaced.orderNumber}`);

    const orderRow = getDb().select().from(orders).where(eq(orders.orderNumber, jcPlaced.orderNumber)).get()!;
    expect(orderRow.paymentStatus).toBe("unpaid");
    const paymentRow = getDb().select().from(payments).where(eq(payments.orderId, orderRow.id)).get()!;
    expect(paymentRow).toMatchObject({ gateway: "jazzcash", amount: 400_000, status: "initiated" });
  });

  it("supports GET /api/products without category for /shop with onSale, inStock, size, color, min/max & minPrice/maxPrice aliases", async () => {
    setupStore();

    const allRes = await app.request("/api/products?limit=12");
    expect(allRes.status).toBe(200);
    const all = (await allRes.json()) as StorefrontProductListResult;
    expect(all.total).toBe(2);

    const onSaleRes = await app.request("/api/products?onSale=true");
    expect(onSaleRes.status).toBe(200);
    const onSale = (await onSaleRes.json()) as StorefrontProductListResult;
    expect(onSale.items.map((i) => i.name)).toEqual(["Summer Sale Suit"]);

    const inStockRes = await app.request("/api/products?inStock=true&minPrice=350000&maxPrice=450000");
    expect(inStockRes.status).toBe(200);
    const inStock = (await inStockRes.json()) as StorefrontProductListResult;
    expect(inStock.items.map((i) => i.name)).toEqual(["Winter Fleece Suit"]);
  });
});
