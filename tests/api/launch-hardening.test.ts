import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { app } from "@/server/app";
import { getDb } from "@/server/db/client";
import { cities, orders, user } from "@/server/db/schema";
import { seedCities } from "@/server/db/seed/cities";
import { seedSettings } from "@/server/db/seed/settings";
import { env, resetEnvCache } from "@/server/lib/env";
import { stripImageMetadata } from "@/server/lib/image-bytes";
import { createProduct } from "@/server/services/products";
import { breadcrumbJsonLd, faqJsonLd, productJsonLd, serializeJsonLd } from "@/server/services/seo";
import { setStaffPermissions } from "@/server/services/staff-permissions";
import { createCategory } from "@/server/services/taxonomy";
import { serveUpload } from "@/server/storage";
import { MemoryStorage } from "@/server/storage/do-kv";
import { productInputSchema } from "@/shared/catalog";
import type { PlaceOrderResult } from "@/shared/orders";
import { authed, createUser, ORIGIN, signIn } from "../setup/auth";
import { makeActor } from "../setup/catalog";

describe("Pre-launch hardening regressions", () => {
  let lahore: number;
  let variantId: number;
  let productId: number;

  beforeEach(() => {
    const db = getDb();
    seedSettings(db);
    seedCities(db);
    const admin = makeActor(db);
    const cat = createCategory(db, admin, { name: "Hardening Cat" });
    const p = createProduct(
      db,
      admin,
      productInputSchema.parse({
        name: "Glow LED Board",
        categoryId: cat.id,
        price: 299900,
        status: "published",
        variants: [{ sku: "GLB-1", stock: 10 }],
      }),
    );
    productId = p.id;
    variantId = p.variants[0]!.id;
    lahore = db.select().from(cities).all().find((c) => c.name === "Lahore")!.id;
  });

  it("reads explicit NODE_ENV in env()", () => {
    const prev = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = "production";
      resetEnvCache();
      expect(env().nodeEnv).toBe("production");
    } finally {
      process.env.NODE_ENV = prev;
      resetEnvCache();
    }
  });

  it("rejects oversized multipart POST on payment callbacks (DoS cap)", async () => {
    const big = new Uint8Array(300 * 1024).fill(65);
    const form = new FormData();
    form.set("blob", new File([big], "big.bin"));
    const res = await app.request("/api/payments/jazzcash/callback", {
      method: "POST",
      body: form,
    });
    expect(res.status).toBe(413);
  });

  it("refuses idempotencyKey token disclosure when caller phone mismatches", async () => {
    const key = "idem-shared-key-00001";
    const first = await app.request("/api/checkout/orders", {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, "x-forwarded-for": "10.50.0.1" },
      body: JSON.stringify({
        idempotencyKey: key,
        items: [{ variantId, quantity: 1 }],
        customerName: "First Buyer",
        phone: "03001112233",
        cityId: lahore,
        area: "Model Town",
        addressLine: "House 1, Street 2, Lahore",
        paymentMethod: "cod",
      }),
    });
    expect(first.status).toBe(201);
    const placed = (await first.json()) as PlaceOrderResult;

    const hijack = await app.request("/api/checkout/orders", {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, "x-forwarded-for": "10.50.0.2" },
      body: JSON.stringify({
        idempotencyKey: key,
        items: [{ variantId, quantity: 1 }],
        customerName: "Attacker",
        phone: "03009998877",
        cityId: lahore,
        area: "Model Town",
        addressLine: "House 9, Street 9, Lahore",
        paymentMethod: "cod",
      }),
    });
    expect(hijack.status).toBe(409);

    // Same caller retry still works and returns the same orderNumber & token
    const retry = await app.request("/api/checkout/orders", {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, "x-forwarded-for": "10.50.0.3" },
      body: JSON.stringify({
        idempotencyKey: key,
        items: [{ variantId, quantity: 1 }],
        customerName: "First Buyer",
        phone: "03001112233",
        cityId: lahore,
        area: "Model Town",
        addressLine: "House 1, Street 2, Lahore",
        paymentMethod: "cod",
      }),
    });
    expect(retry.status).toBe(201);
    expect(((await retry.json()) as PlaceOrderResult).orderNumber).toBe(placed.orderNumber);

    // Replacement orders never disclose guest tokens via placeOrder()
    const row = getDb().select().from(orders).where(eq(orders.orderNumber, placed.orderNumber)).get()!;
    getDb().update(orders).set({ replacementForOrderId: row.id }).where(eq(orders.id, row.id)).run();
    const replAttempt = await app.request("/api/checkout/orders", {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, "x-forwarded-for": "10.50.0.4" },
      body: JSON.stringify({
        idempotencyKey: key,
        items: [{ variantId, quantity: 1 }],
        customerName: "First Buyer",
        phone: "03001112233",
        cityId: lahore,
        area: "Model Town",
        addressLine: "House 1, Street 2, Lahore",
        paymentMethod: "cod",
      }),
    });
    expect(replAttempt.status).toBe(409);
  });

  it("enforces blacklist permissions & allows permitted staff to ban customers", async () => {
    await createUser("admin", "adm-h@totbay.test");
    const staff = await createUser("staff", "stf-h@totbay.test");
    const customer = await createUser("customer", "cus-h@totbay.test");
    getDb().update(user).set({ phoneNumber: "+923001234567" }).where(eq(user.id, customer.id)).run();
    setStaffPermissions(getDb(), staff.id, ["customers.view", "customers.edit"]);
    const staffCookie = await signIn("stf-h@totbay.test");

    // Without blacklist.add, codBlocked=true must return 403
    const denied = await app.request(
      `/api/admin/customers/${customer.id}`,
      authed(staffCookie, { method: "PATCH", body: JSON.stringify({ codBlocked: true }) }),
    );
    expect(denied.status).toBe(403);

    // With customers.edit, banning a customer succeeds directly
    const banned = await app.request(
      `/api/admin/customers/${customer.id}`,
      authed(staffCookie, { method: "PATCH", body: JSON.stringify({ banned: true, banReason: "Spam" }) }),
    );
    expect(banned.status).toBe(200);
    expect(getDb().select().from(user).where(eq(user.id, customer.id)).get()?.banned).toBe(true);
  });

  it("serves SVG uploads strictly as sandboxed attachments", async () => {
    const storage = new MemoryStorage();
    await storage.put("bad.svg", new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>"));
    const res = await serveUpload("bad.svg", storage);
    expect(res.headers.get("content-type")).toBe("application/octet-stream");
    expect(res.headers.get("content-disposition")).toBe("attachment");
    expect(res.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
  });

  it("strips JPEG APP1 EXIF metadata chunks cleanly", () => {
    // Minimal JPEG with SOI + APP1 (EXIF) + SOS
    const jpeg = new Uint8Array([
      0xff, 0xd8, // SOI
      0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, // APP1 Exif
      0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9, // SOS + data + EOI
    ]);
    const clean = stripImageMetadata(jpeg);
    expect(clean.byteLength).toBeLessThan(jpeg.byteLength);
    expect(clean[0]).toBe(0xff);
    expect(clean[1]).toBe(0xd8);
    expect(clean[2]).toBe(0xff);
    expect(clean[3]).toBe(0xda);
  });

  it("supports batch GET /api/products?ids=...", async () => {
    const res = await app.request(`/api/products?ids=${productId}&limit=1`);
    expect(res.status).toBe(200);
    const data = (await res.json()) as { items: Array<{ id: number; name: string }> };
    expect(data.items).toHaveLength(1);
    expect(data.items[0]!.id).toBe(productId);
  });

  it("serializes Product, BreadcrumbList, and FAQPage JSON-LD safely", () => {
    const crumbs = breadcrumbJsonLd([{ name: "Home", path: "/" }, { name: "Toys" }]);
    expect(crumbs["@type"]).toBe("BreadcrumbList");
    const faqs = faqJsonLd([{ question: "COD?</script>", answer: "Yes" }]);
    expect(faqs["@type"]).toBe("FAQPage");
    expect(serializeJsonLd(faqs)).not.toContain("</script>");
    expect(serializeJsonLd(faqs)).toContain("\\u003c/script>");
    const prod = productJsonLd(
      {
        id: 1,
        name: "LED Board",
        slug: "led-board",
        category: { id: 1, name: "Lamps", slug: "lamps", parent: null },
        brand: { id: 1, name: "TotBay", slug: "totbay" },
        descriptionHtml: "<p>Glow board</p>",
        metaDescription: null,
        effectivePrice: 199900,
        listPrice: 199900,
        onSale: false,
        inStock: true,
        images: [],
        variants: [{ id: 1, sku: "LB-1" }],
        ratingAvg: 4.8,
        ratingCount: 5,
      } as never,
      "TotBay",
    );
    expect(prod["@type"]).toBe("Product");
    expect(prod.offers.priceCurrency).toBe("PKR");
    expect(prod.offers.price).toBe("1999.00");
    expect(prod.aggregateRating).toEqual({ "@type": "AggregateRating", ratingValue: 4.8, reviewCount: 5 });
  });
});
