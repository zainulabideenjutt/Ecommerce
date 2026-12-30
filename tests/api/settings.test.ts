import { eq } from "drizzle-orm";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "@/server/app";
import { getDb } from "@/server/db/client";
import { activityLog, cities } from "@/server/db/schema";
import { seedCities } from "@/server/db/seed/cities";
import { seedSettings } from "@/server/db/seed/settings";
import { resetEnvCache } from "@/server/lib/env";
import { getQueue } from "@/server/queue";
import { jobHandlers } from "@/server/queue/handlers";
import { createProduct } from "@/server/services/products";
import { createCategory } from "@/server/services/taxonomy";
import { setStorage } from "@/server/storage";
import { productInputSchema } from "@/shared/catalog";
import type { AdminCity, DeliverySettings, StoreSettings } from "@/shared/content";
import { formatPKR, setCurrencyFormat } from "@/shared/money";
import type { CheckoutQuoteResult, StoreCitiesResult } from "@/shared/orders";
import type { PublicStoreConfig } from "@/shared/settings";
import { authed, createUser, ORIGIN, signIn } from "../setup/auth";
import { makeActor } from "../setup/catalog";
import { photo, tempStorage } from "../setup/images";

// Phase 9: store settings (FR-A6.1, FR-A6.2: name, contacts, socials, logo, currency format) and
// delivery settings (FR-A6.3 partial: charge/free-above toggles, COD on/off + max value, open parcel,
// per-city COD + active). Admin only; every change is logged (FR-A8.2).

type ErrorBody = { error: { code: string; message: string; fields?: Record<string, string[]> } };

let admin: string;
let staff: string;
let lahore: number;
let karachi: number;
let categoryId: number;

beforeAll(() => resetEnvCache());

beforeEach(async () => {
  const db = getDb();
  seedSettings(db);
  seedCities(db);
  categoryId = createCategory(db, makeActor(db), { name: "Settings" }).id;
  const all = db.select().from(cities).all();
  lahore = all.find((c) => c.name === "Lahore")!.id;
  karachi = all.find((c) => c.name === "Karachi")!.id;
  await createUser("admin");
  await createUser("staff");
  admin = await signIn("admin@zainwear.test");
  staff = await signIn("staff@zainwear.test");
});
// formatPKR's prefix is module state; never leak a test's format into other tests.
afterEach(() => setCurrencyFormat("Rs."));

async function expectJson<T>(res: Response, status: number): Promise<T> {
  const text = await res.text();
  expect(res.status, text).toBe(status);
  return (text ? JSON.parse(text) : null) as T;
}
const api = (method: string, path: string, body?: unknown, cookie = admin) =>
  app.request(path, authed(cookie, { method, body: body === undefined ? undefined : JSON.stringify(body) }));
const pub = (method: string, path: string, body?: unknown) =>
  app.request(path, {
    method,
    headers: { "Content-Type": "application/json", Origin: ORIGIN, "x-forwarded-for": "10.50.0.1" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const config = async () => expectJson<PublicStoreConfig & { store: { logoUrl: string | null; currencyFormat: string } }>(await pub("GET", "/api/store/config"), 200);
const actions = () => getDb().select().from(activityLog).all().map((l) => l.action);

// ── Store settings ───────────────────────────────────────────────────────────
describe("store settings", () => {
  it("returns defaults and saves a partial patch, normalising WhatsApp", async () => {
    const before = await expectJson<StoreSettings>(await api("GET", "/api/admin/settings/store"), 200);
    expect(before).toMatchObject({ name: "TotBay", logoUrl: null, currencyFormat: "Rs.", whatsapp: null, facebook: null });
    const saved = await expectJson<StoreSettings>(
      await api("PATCH", "/api/admin/settings/store", {
        name: "Zain Wear Lahore",
        whatsapp: "0300 1234567",
        email: "hello@zainwear.pk",
        instagram: "https://instagram.com/zainwear",
        address: "Shop 4, Liberty Market, Lahore",
      }),
      200,
    );
    expect(saved).toMatchObject({
      name: "Zain Wear Lahore",
      tagline: before.tagline, // untouched
      whatsapp: "+923001234567",
      email: "hello@zainwear.pk",
      instagram: "https://instagram.com/zainwear",
      address: "Shop 4, Liberty Market, Lahore",
      currencyFormat: "Rs.",
    });
    expect(await expectJson<StoreSettings>(await api("GET", "/api/admin/settings/store"), 200)).toEqual(saved);
    const cleared = await expectJson<StoreSettings>(await api("PATCH", "/api/admin/settings/store", { instagram: null, email: null }), 200);
    expect(cleared).toMatchObject({ instagram: null, email: null, name: "Zain Wear Lahore" });
    expect(actions()).toContain("settings.store");
  });

  it("the storefront config reflects name, WhatsApp and currency format; formatPKR follows it", async () => {
    await expectJson(await api("PATCH", "/api/admin/settings/store", { name: "ZW Test", whatsapp: "03211234567", currencyFormat: "PKR" }), 200);
    await expectJson(await api("POST", "/api/admin/delivery-zones", { name: "Rest of Pakistan", fee: 25_000 }), 201);
    await expectJson(await api("PATCH", "/api/admin/settings/delivery", { chargeEnabled: true, freeAboveEnabled: true, freeAboveAmount: 500_000 }), 200);
    const c = await config();
    expect(c.store).toMatchObject({ name: "ZW Test", whatsapp: "+923211234567", currencyFormat: "PKR", logoUrl: null });
    expect(c.store.whatsappUrl).toMatch(/^https:\/\/wa\.me\/923211234567/);
    expect(formatPKR(149_900)).toBe("PKR 1,499");
    expect(c.delivery.message).toContain("PKR 5,000");

    await expectJson(await api("PATCH", "/api/admin/settings/store", { currencyFormat: "₨" }), 200);
    expect(formatPKR(149_900)).toBe("₨ 1,499");
    expect((await config()).store.currencyFormat).toBe("₨");
    await expectJson(await api("PATCH", "/api/admin/settings/store", { currencyFormat: "Rs." }), 200);
    expect(formatPKR(149_900)).toBe("Rs. 1,499");
  });

  it("validates each field with friendly messages", async () => {
    const bad = await expectJson<ErrorBody>(
      await api("PATCH", "/api/admin/settings/store", { name: "", whatsapp: "12345", email: "nope", facebook: "facebook.com/x", currencyFormat: "USD" }),
      422,
    );
    expect(bad.error.code).toBe("VALIDATION_ERROR");
    expect(Object.keys(bad.error.fields ?? {}).sort()).toEqual(["currencyFormat", "email", "facebook", "name", "whatsapp"]);
    expect(bad.error.fields!.facebook![0]).toMatch(/https:\/\//);
    expect((await expectJson<StoreSettings>(await api("GET", "/api/admin/settings/store"), 200)).name).toBe("TotBay");
  });

  it("uploads and removes the store logo through the image pipeline", async () => {
    const temp = tempStorage();
    setStorage(temp.storage);
    try {
      const form = new FormData();
      form.append("file", new File([(await photo(600, 200, "png")) as BlobPart], "logo.png", { type: "image/png" }));
      const res = await app.request("/api/admin/settings/store/logo", { method: "POST", body: form, headers: { cookie: admin, origin: ORIGIN } });
      expect([200, 201, 202], await res.clone().text()).toContain(res.status);
      await getQueue().process(jobHandlers);
      const withLogo = await expectJson<StoreSettings>(await api("GET", "/api/admin/settings/store"), 200);
      expect(withLogo.logoUrl).toEqual(expect.any(String));
      expect((await config()).store.logoUrl).toBe(withLogo.logoUrl);

      const evil = new FormData();
      evil.append("file", new File([new TextEncoder().encode("<script>alert(1)</script>")], "logo.png", { type: "image/png" }));
      expect((await app.request("/api/admin/settings/store/logo", { method: "POST", body: evil, headers: { cookie: admin, origin: ORIGIN } })).status).toBe(422);
      const staffForm = new FormData();
      staffForm.append("file", new File([(await photo(60, 20, "png")) as BlobPart], "l.png", { type: "image/png" }));
      expect((await app.request("/api/admin/settings/store/logo", { method: "POST", body: staffForm, headers: { cookie: staff, origin: ORIGIN } })).status).toBe(403);

      const removed = await expectJson<StoreSettings>(await api("DELETE", "/api/admin/settings/store/logo"), 200);
      expect(removed.logoUrl).toBeNull();
      expect((await config()).store.logoUrl).toBeNull();
      expect(actions()).toEqual(expect.arrayContaining(["settings.store_logo_set", "settings.store_logo_remove"]));
    } finally {
      setStorage(undefined);
      temp.cleanup();
    }
  });
});

// ── Delivery settings + cities ───────────────────────────────────────────────
describe("delivery settings and cities", () => {
  let variantId: number;
  beforeEach(() => {
    const db = getDb();
    const p = createProduct(
      db,
      makeActor(db),
      productInputSchema.parse({ name: "Settings Tracksuit", categoryId, price: 349_900, status: "published", variants: [{ sku: "ST-1", stock: 10 }] }),
    );
    variantId = p.variants[0]!.id;
  });
  const cod = async (cityId = lahore) =>
    (await expectJson<CheckoutQuoteResult>(await pub("POST", "/api/checkout/quote", { items: [{ variantId, quantity: 1 }], cityId }), 200)).paymentOptions.find(
      (o) => o.method === "cod",
    )!;

  it("returns defaults and saves changes, logging settings.delivery", async () => {
    expect(await expectJson<DeliverySettings>(await api("GET", "/api/admin/settings/delivery"), 200)).toEqual({
      chargeEnabled: false,
      standardDeliveryFee: null,
      freeAboveEnabled: false,
      freeAboveAmount: null,
      codEnabled: true,
      codMaxOrderValue: null,
      openParcelEnabled: true,
      openParcelText: "Open your parcel and check it before you pay the rider.",
      returnWindowDays: 7,
    });
    await expectJson(await api("POST", "/api/admin/delivery-zones", { name: "Rest of Pakistan", fee: 25_000 }), 201);
    const saved = await expectJson<DeliverySettings>(
      await api("PATCH", "/api/admin/settings/delivery", { chargeEnabled: true, openParcelText: "Check the parcel before paying." }),
      200,
    );
    expect(saved).toMatchObject({ chargeEnabled: true, openParcelText: "Check the parcel before paying.", codEnabled: true });
    const c = await config();
    expect(c.openParcelText).toBe("Check the parcel before paying.");
    expect(c.delivery.chargeEnabled).toBe(true);
    expect(actions()).toContain("settings.delivery");
  });

  it("validates delivery settings", async () => {
    const bad = await expectJson<ErrorBody>(
      await api("PATCH", "/api/admin/settings/delivery", { codMaxOrderValue: 0, freeAboveAmount: 10.5, openParcelText: " " }),
      422,
    );
    expect(Object.keys(bad.error.fields ?? {}).sort()).toEqual(["codMaxOrderValue", "freeAboveAmount", "openParcelText"]);
    const noAmount = await expectJson<ErrorBody>(await api("PATCH", "/api/admin/settings/delivery", { freeAboveEnabled: true }), 422);
    expect(noAmount.error.fields?.freeAboveAmount).toBeDefined();
  });

  it("COD max order value and COD on/off change the checkout quote", async () => {
    expect(await cod()).toMatchObject({ available: true });
    await expectJson(await api("PATCH", "/api/admin/settings/delivery", { codMaxOrderValue: 300_000 }), 200);
    expect((await cod()).reasonCode).toBe("COD_MAX_VALUE");
    expect((await config()).cod.maxOrderValue).toBe(300_000);
    await expectJson(await api("PATCH", "/api/admin/settings/delivery", { codMaxOrderValue: null }), 200);
    expect(await cod()).toMatchObject({ available: true });
    await expectJson(await api("PATCH", "/api/admin/settings/delivery", { codEnabled: false }), 200);
    expect((await cod()).reasonCode).toBe("COD_DISABLED");
  });

  it("lists all cities (inactive too), toggles COD and Active per city, and checkout follows", async () => {
    const { cities: list } = await expectJson<{ cities: AdminCity[] }>(await api("GET", "/api/admin/cities"), 200);
    expect(list.length).toBeGreaterThan(50);
    expect(list.find((c) => c.id === karachi)).toEqual({ id: karachi, name: "Karachi", province: "Sindh", codEnabled: true, isActive: true, zoneId: null });

    const off = await expectJson<AdminCity>(await api("PATCH", `/api/admin/cities/${karachi}`, { codEnabled: false }), 200);
    expect(off).toMatchObject({ codEnabled: false, isActive: true });
    expect((await cod(karachi)).reasonCode).toBe("COD_CITY");
    expect(await cod(lahore)).toMatchObject({ available: true });

    await expectJson(await api("PATCH", `/api/admin/cities/${karachi}`, { isActive: false }), 200);
    const store = await expectJson<StoreCitiesResult>(await pub("GET", "/api/store/cities"), 200);
    expect(store.cities.find((c) => c.id === karachi)).toBeUndefined();
    const admins = await expectJson<{ cities: AdminCity[] }>(await api("GET", "/api/admin/cities"), 200);
    expect(admins.cities.find((c) => c.id === karachi)).toMatchObject({ isActive: false, codEnabled: false });
    expect(getDb().select().from(cities).where(eq(cities.id, karachi)).get()).toMatchObject({ isActive: false, codEnabled: false });

    expect((await api("PATCH", `/api/admin/cities/${karachi}`, {})).status).toBe(422);
    expect((await api("PATCH", "/api/admin/cities/999999", { codEnabled: true })).status).toBe(404);
    expect(actions()).toContain("city.update");
  });
});

// ── Permissions ──────────────────────────────────────────────────────────────
describe("settings are Admin only", () => {
  it("403s Staff and 401s anonymous on every settings route", async () => {
    const routes: Array<[string, string, unknown?]> = [
      ["GET", "/api/admin/settings/store"],
      ["PATCH", "/api/admin/settings/store", { name: "Staff Store" }],
      ["DELETE", "/api/admin/settings/store/logo"],
      ["GET", "/api/admin/settings/delivery"],
      ["PATCH", "/api/admin/settings/delivery", { codEnabled: false }],
      ["GET", "/api/admin/cities"],
      ["PATCH", `/api/admin/cities/${lahore}`, { codEnabled: false }],
    ];
    for (const [method, path, body] of routes) {
      expect((await api(method, path, body, staff)).status, `${method} ${path} staff`).toBe(403);
      const anon = await app.request(path, { method, headers: { origin: ORIGIN, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
      expect(anon.status, `${method} ${path} anon`).toBe(401);
    }
    expect((await expectJson<StoreSettings>(await api("GET", "/api/admin/settings/store"), 200)).name).toBe("TotBay");
    expect((await expectJson<DeliverySettings>(await api("GET", "/api/admin/settings/delivery"), 200)).codEnabled).toBe(true);
  });
});
