import Database from "better-sqlite3";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "@/server/app";
import { setDb, type DB } from "@/server/db/client";
import { categories, cities, jobs, products, productVariants, user } from "@/server/db/schema";
import { seedSettings } from "@/server/db/seed/settings";
import { resetEnvCache } from "@/server/lib/env";
import { setQueue } from "@/server/queue";
import { SqliteQueue } from "@/server/queue/sqlite-queue";
import { PermanentJobError } from "@/server/queue/types";
import { placeOrder } from "@/server/services/orders";
import { placeholderEmail } from "@/shared/placeholder-email";
import {
  buildOrderPurchaseCapiPayload,
  extractMetaCookies,
  getMetaCapiConfig,
  getMetaCapiStatus,
  getMetaCapiTokenMasked,
  normalizeEmailForMeta,
  normalizePhoneForMeta,
  processMetaCapiJob,
  saveMetaCapiToken,
  sendMetaCapiTestEvent,
  sha256Hex,
  splitNameForMeta,
  type MetaCapiJobPayload,
} from "@/server/services/meta-capi";
import { setSettings } from "@/server/services/settings";
import { getPublicStoreConfig } from "@/server/services/store-config";
import { getStoreSettings, updateStoreSettings } from "@/server/services/store-settings";

function openInMemoryDb(): { sqlite: Database.Database; db: DB } {
  const sqlite = new Database(":memory:");
  const db = drizzle(sqlite) as unknown as DB;
  migrate(db as unknown as Parameters<typeof migrate>[0], {
    migrationsFolder: path.resolve(process.cwd(), "server/db/migrations"),
  });
  return { sqlite, db };
}

describe("Meta CAPI normalization & payload", () => {
  it("normalizes Pakistani phones, emails, names and Meta cookies", () => {
    expect(normalizePhoneForMeta("+923261628244")).toBe("923261628244");
    expect(normalizePhoneForMeta("0326-1628244")).toBe("923261628244");
    expect(normalizePhoneForMeta("00923261628244")).toBe("923261628244");
    expect(normalizePhoneForMeta("123")).toBeNull();

    expect(normalizeEmailForMeta("  Zain@Example.COM ")).toBe("zain@example.com");
    expect(normalizeEmailForMeta(placeholderEmail("abc123"))).toBeNull();

    expect(splitNameForMeta("Muhammad Ali Khan")).toEqual({ fn: "muhammad", ln: "khan" });
    expect(splitNameForMeta("Ayesha")).toEqual({ fn: "ayesha", ln: null });

    expect(
      extractMetaCookies("session=abc; _fbp=fb.1.1700000000000.1234567890; _fbc=fb.1.1700000000000.IwAR0CaseSensitive_1"),
    ).toEqual({
      fbp: "fb.1.1700000000000.1234567890",
      fbc: "fb.1.1700000000000.IwAR0CaseSensitive_1",
    });
    expect(extractMetaCookies("_fbp=bad; _fbc=javascript:alert(1)")).toEqual({ fbp: null, fbc: null });
  });

  it("builds a server-side Purchase payload matching Pixel eventID and SHA-256 PII", () => {
    const payload = buildOrderPurchaseCapiPayload(
      {
        orderNumber: "10042",
        grandTotal: 149_900,
        customerName: "Ayesha Tariq",
        phone: "+923261628244",
        email: "Ayesha@Example.com",
        cityName: "Dera Ghazi Khan",
        province: "Punjab",
        userId: null,
        ipAddress: "203.0.113.10",
        userAgent: "Mozilla/5.0",
      },
      [{ productId: 12, sku: "DIY3020-LED-KIT", unitPrice: 149_900, qty: 1 }],
      { fbp: "fb.1.1700000000000.111", fbc: "fb.1.1700000000000.Click123" },
      1_700_000_000_000,
    );

    expect(payload.event_name).toBe("Purchase");
    expect(payload.event_id).toBe("10042");
    expect(payload.event_time).toBe(1_700_000_000);
    expect(payload.action_source).toBe("website");
    expect(payload.user_data).toEqual({
      em: [sha256Hex("ayesha@example.com")],
      ph: [sha256Hex("923261628244")],
      fn: [sha256Hex("ayesha")],
      ln: [sha256Hex("tariq")],
      ct: [sha256Hex("deraghazikhan")],
      st: [sha256Hex("punjab")],
      country: [sha256Hex("pk")],
      external_id: [sha256Hex("923261628244")],
      fbp: "fb.1.1700000000000.111",
      fbc: "fb.1.1700000000000.Click123",
      client_ip_address: "203.0.113.10",
      client_user_agent: "Mozilla/5.0",
    });
    expect(payload.custom_data).toEqual({
      currency: "PKR",
      value: 1499,
      content_type: "product",
      content_ids: ["12"],
      contents: [{ id: "12", quantity: 1, item_price: 1499 }],
      num_items: 1,
      order_id: "10042",
    });

    // Never send non-IP placeholders like "unknown" as client_ip_address.
    const badIpPayload = buildOrderPurchaseCapiPayload(
      {
        orderNumber: "10043",
        grandTotal: 149_900,
        customerName: "Ayesha Tariq",
        phone: "+923261628244",
        email: null,
        cityName: "Lahore",
        province: "Punjab",
        userId: null,
        ipAddress: "unknown",
        userAgent: "Mozilla/5.0",
      },
      [{ productId: 12, sku: "DIY3020-LED-KIT", unitPrice: 149_900, qty: 1 }],
    );
    expect(badIpPayload.user_data.client_ip_address).toBeUndefined();
  });
});

describe("Meta CAPI settings, delivery & funnel relay", () => {
  let sqlite: Database.Database;
  let db: DB;

  beforeEach(() => {
    process.env.APP_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
    resetEnvCache();
    ({ sqlite, db } = openInMemoryDb());
    seedSettings(db);
    db.insert(user)
      .values({ id: "admin-1", name: "Admin", email: "admin@totbay.test", emailVerified: true, role: "admin", createdAt: new Date(), updatedAt: new Date() })
      .run();
    setDb(db);
    setQueue(new SqliteQueue(db));
  });

  afterEach(() => {
    setQueue(undefined);
    setDb(undefined);
    sqlite.close();
  });

  const samplePayload = buildOrderPurchaseCapiPayload(
    {
      orderNumber: "10099",
      grandTotal: 149_900,
      customerName: "Zain Ali",
      phone: "+923001234567",
      email: null,
      cityName: "Lahore",
      province: "Punjab",
      userId: "u-1",
      ipAddress: "198.51.100.5",
      userAgent: "TestAgent",
    },
    [{ productId: 5, sku: "LED-1", unitPrice: 149_900, qty: 1 }],
    {},
    1_700_000_000_000,
  );

  it("encrypts the access token, sends to Graph API with test_event_code, and classifies errors", async () => {
    setSettings(db, { "analytics.meta_pixel_id": "123456789012345", "analytics.meta_capi_test_code": "TEST999" });
    expect(getMetaCapiConfig(db)).toBeNull();

    db.transaction((tx) => saveMetaCapiToken(tx, "EAA_SUPER_SECRET_TOKEN_1234567890", "admin-1"));
    expect(getMetaCapiTokenMasked(db)).toBe("****7890");
    expect(getMetaCapiConfig(db)).toEqual({
      pixelId: "123456789012345",
      accessToken: "EAA_SUPER_SECRET_TOKEN_1234567890",
      testEventCode: "TEST999",
    });

    const okFetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ events_received: 1 }), { status: 200 }));
    await processMetaCapiJob(db, samplePayload, { fetchFn: okFetch as unknown as typeof fetch });
    expect(okFetch).toHaveBeenCalledTimes(1);
    const [url, init] = okFetch.mock.calls[0]!;
    expect(url).toBe("https://graph.facebook.com/v27.0/123456789012345/events");
    const sentBody = JSON.parse(String((init as RequestInit).body)) as Record<string, unknown>;
    expect(sentBody.access_token).toBe("EAA_SUPER_SECRET_TOKEN_1234567890");
    expect(sentBody.test_event_code).toBe("TEST999");
    expect((sentBody.data as unknown[])[0]).toEqual(samplePayload);

    // 400 non-transient error -> PermanentJobError (no wasted retries)
    const badFetch = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ error: { message: "Invalid OAuth access token", code: 190 } }), { status: 400 }));
    await expect(processMetaCapiJob(db, samplePayload, { fetchFn: badFetch as unknown as typeof fetch })).rejects.toBeInstanceOf(
      PermanentJobError,
    );

    // 500 error -> retryable Error (NOT PermanentJobError)
    const retryFetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { message: "Server busy" } }), { status: 500 }));
    await expect(processMetaCapiJob(db, samplePayload, { fetchFn: retryFetch as unknown as typeof fetch })).rejects.toThrow("Server busy");

    // Clearing the token makes the job a quiet no-op
    db.transaction((tx) => saveMetaCapiToken(tx, null, "admin-1"));
    expect(getMetaCapiTokenMasked(db)).toBeNull();
    const unusedFetch = vi.fn();
    await processMetaCapiJob(db, samplePayload, { fetchFn: unusedFetch as unknown as typeof fetch });
    expect(unusedFetch).not.toHaveBeenCalled();
  });

  it("stores masked token via store settings, never leaks publicly, and relays Contact while blocking Purchase", async () => {
    const token = "EAAB_META_CAPI_TEST_TOKEN_9876543210";
    const actor = { id: "admin-1", name: "Admin" };
    const saved = updateStoreSettings(db, actor, {
      metaPixelId: "123456789012345",
      metaCapiToken: token,
      metaCapiTestCode: "TEST12345",
    });
    expect(saved.metaCapiTokenMasked).toBe("****3210");
    expect(saved.metaCapiTestCode).toBe("TEST12345");
    expect((saved as unknown as Record<string, unknown>).metaCapiToken).toBeUndefined();

    // Public storefront config must never expose the token or test code.
    const pub = getPublicStoreConfig(db);
    expect(pub.analytics).toEqual({ ga4Id: null, metaPixelId: "123456789012345" });
    expect(JSON.stringify(pub)).not.toContain(token);
    expect(JSON.stringify(pub)).not.toContain("TEST12345");

    // Saving another setting leaves the encrypted token intact.
    updateStoreSettings(db, actor, { tagline: "Updated tagline" });
    expect(getStoreSettings(db).metaCapiTokenMasked).toBe("****3210");

    // POST /api/store/meta-capi relays Contact with _fbp/_fbc cookies and maps legacy source -> content_category.
    const origin = process.env.APP_URL || "http://localhost:3000";
    const relay = await app.request("/api/store/meta-capi", {
      method: "POST",
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        Cookie: "_fbp=fb.1.1700000000000.555; _fbc=fb.1.1700000000000.ClickAbC",
        "User-Agent": "VitestBrowser/1.0",
      },
      body: JSON.stringify({
        eventName: "Contact",
        eventId: "wa_test_1",
        contentName: "DIY3020 LED Board",
        contentIds: ["42"],
        value: 1499,
        currency: "PKR",
        source: "product_page",
      }),
    });
    expect(relay.status).toBe(204);

    // Empty user_data (no cookies, no valid IP, no User-Agent, no signed-in user) is skipped instead of sending invalid CAPI payload.
    const emptyUser = await app.request("/api/store/meta-capi", {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ eventName: "ViewContent", eventId: "vc_empty_1" }),
    });
    expect(emptyUser.status).toBe(204);

    // POST /api/store/meta-capi also relays PageView with deduplication eventId.
    const pageViewRelay = await app.request("/api/store/meta-capi", {
      method: "POST",
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        "User-Agent": "VitestBrowser/1.0",
      },
      body: JSON.stringify({ eventName: "PageView", eventId: "pv_test_1", eventSourceUrl: "https://totbay.com/" }),
    });
    expect(pageViewRelay.status).toBe(204);

    // Client cannot forge Purchase events through /api/store/meta-capi (NFR-15).
    const forged = await app.request("/api/store/meta-capi", {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ eventName: "Purchase", eventId: "fake_1", value: 1499, currency: "PKR" }),
    });
    expect(forged.status).toBe(422);

    await new Promise((r) => setTimeout(r, 20));
    const queued = db.select().from(jobs).where(eq(jobs.type, "meta.capi")).all();
    expect(queued).toHaveLength(2);
    const payload = queued[0]!.payload as MetaCapiJobPayload;
    expect(queued[1]!.payload as MetaCapiJobPayload).toMatchObject({
      event_name: "PageView",
      event_id: "pv_test_1",
      event_source_url: "https://totbay.com/",
    });
    expect(payload).toMatchObject({
      event_name: "Contact",
      event_id: "wa_test_1",
      event_source_url: origin,
      user_data: {
        fbp: "fb.1.1700000000000.555",
        fbc: "fb.1.1700000000000.ClickAbC",
        client_user_agent: "VitestBrowser/1.0",
      },
      custom_data: {
        content_name: "DIY3020 LED Board",
        content_category: "product_page",
        content_ids: ["42"],
        value: 1499,
        currency: "PKR",
      },
    });
    expect(payload.user_data.client_ip_address).toBeUndefined();
    expect(payload.user_data.country).toBeUndefined();
    expect((payload.custom_data as Record<string, unknown>).source).toBeUndefined();

    // Clearing removes the token cleanly.
    const cleared = updateStoreSettings(db, actor, { metaCapiToken: null, metaCapiTestCode: null });
    expect(cleared.metaCapiTokenMasked).toBeNull();
    expect(cleared.metaCapiTestCode).toBeNull();
  });

  it("enqueues a server-side Purchase CAPI job with matching orderNumber event_id when placing a COD order", async () => {
    const actor = { id: "admin-1", name: "Admin" };
    updateStoreSettings(db, actor, {
      metaPixelId: "123456789012345",
      metaCapiToken: "EAAB_COD_ORDER_TEST_TOKEN_1234567890",
    });

    const now = Date.now();
    const city = db
      .insert(cities)
      .values({ name: "Lahore", province: "Punjab", codEnabled: true, isActive: true, sortOrder: 1, createdAt: now, updatedAt: now })
      .returning()
      .get();
    const cat = db
      .insert(categories)
      .values({ name: "LED Boards", slug: "led-boards", isVisible: true, sortOrder: 1, createdAt: now, updatedAt: now })
      .returning()
      .get();
    const product = db
      .insert(products)
      .values({
        name: "DIY3020 LED Board",
        slug: "diy3020-led-board",
        categoryId: cat.id,
        price: 249_900,
        salePrice: 149_900,
        minPrice: 149_900,
        totalStock: 10,
        status: "published",
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();
    const variant = db
      .insert(productVariants)
      .values({
        productId: product.id,
        sku: "DIY3020-LED-KIT",
        stock: 10,
        isDefault: true,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();

    const placed = placeOrder(
      db,
      {
        idempotencyKey: "idem-meta-capi-1",
        items: [{ variantId: variant.id, quantity: 1 }],
        paymentMethod: "cod",
        customerName: "Ayesha Khan",
        phone: "+923261628244",
        email: "ayesha@example.com",
        cityId: city.id,
        addressLine: "House 12, Johar Town",
      },
      {
        ipAddress: "203.0.113.55",
        userAgent: "Mozilla/5.0 Mobile",
        fbp: "fb.1.1700000000000.999",
        fbc: "fb.1.1700000000000.ClickXYZ",
        eventSourceUrl: "https://totbay.com/checkout",
      },
    );

    await new Promise((r) => setTimeout(r, 20));
    const queued = db.select().from(jobs).where(eq(jobs.type, "meta.capi")).all();
    expect(queued).toHaveLength(1);
    const payload = queued[0]!.payload as MetaCapiJobPayload;
    expect(payload).toMatchObject({
      event_name: "Purchase",
      event_id: placed.orderNumber,
      event_source_url: "https://totbay.com/checkout",
      user_data: {
        ph: [sha256Hex("923261628244")],
        em: [sha256Hex("ayesha@example.com")],
        ct: [sha256Hex("lahore")],
        country: [sha256Hex("pk")],
        fbp: "fb.1.1700000000000.999",
        fbc: "fb.1.1700000000000.ClickXYZ",
        client_ip_address: "203.0.113.55",
      },
      custom_data: {
        currency: "PKR",
        value: 1499,
        order_id: placed.orderNumber,
        content_ids: [String(product.id)],
      },
    });
  });

  it("reports recent CAPI delivery/failure status and sends direct diagnostic test events", async () => {
    await expect(sendMetaCapiTestEvent(db)).rejects.toThrow();

    const actor = { id: "admin-1", name: "Admin" };
    updateStoreSettings(db, actor, {
      metaPixelId: "1535955627109233",
      metaCapiToken: "EAAB_DIAGNOSTIC_TEST_TOKEN_1234567890",
      metaCapiTestCode: "TEST42",
    });

    const now = Date.now();
    db.insert(jobs)
      .values([
        { type: "meta.capi", payload: { event_name: "Purchase", event_id: "10004" }, status: "done", runAt: now, completedAt: now - 5000, createdAt: now - 6000, updatedAt: now - 5000 },
        { type: "meta.capi", payload: { event_name: "ViewContent", event_id: "vc_9" }, status: "failed", lastError: "Invalid OAuth access token (code 190)", runAt: now, createdAt: now - 3000, updatedAt: now - 2000 },
      ])
      .run();

    const status = getMetaCapiStatus(db, now);
    expect(status).toMatchObject({
      configured: true,
      testMode: true,
      sentCount: 1,
      pendingCount: 0,
      failedCount: 1,
      lastSentAt: now - 5000,
    });
    expect(status.recentFailures).toHaveLength(1);
    expect(status.recentFailures[0]).toMatchObject({
      eventName: "ViewContent",
      eventId: "vc_9",
      reason: "Invalid OAuth access token (code 190)",
    });

    const okFetch = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ events_received: 1, fbtrace_id: "TraceOK1" }), { status: 200 }));
    const okRes = await sendMetaCapiTestEvent(
      db,
      { ipAddress: "203.0.113.1", userAgent: "AdminBrowser/1.0", eventSourceUrl: "https://totbay.com" },
      { fetchFn: okFetch as unknown as typeof fetch },
      now,
    );
    expect(okRes).toMatchObject({
      ok: true,
      pixelId: "1535955627109233",
      testMode: true,
      testEventCode: "TEST42",
      eventsReceived: 1,
      fbtraceId: "TraceOK1",
      httpStatus: 200,
      errorMessage: null,
    });

    const errFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { message: "Invalid OAuth access token", code: 190, error_subcode: 463, fbtrace_id: "TraceErr1" },
        }),
        { status: 400 },
      ),
    );
    const errRes = await sendMetaCapiTestEvent(
      db,
      { ipAddress: "203.0.113.1", userAgent: "AdminBrowser/1.0" },
      { fetchFn: errFetch as unknown as typeof fetch },
      now,
    );
    expect(errRes).toMatchObject({
      ok: false,
      httpStatus: 400,
      errorCode: 190,
      errorSubcode: 463,
      fbtraceId: "TraceErr1",
    });
    expect(errRes.errorMessage).toContain("code 190, subcode 463");
  });
});
