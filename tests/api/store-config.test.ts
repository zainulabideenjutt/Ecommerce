import { asc } from "drizzle-orm";
import { testClient } from "hono/testing";
import { describe, expect, it } from "vitest";
import { app } from "@/server/app";
import { setGatewayFactory } from "@/server/payments";
import type { PaymentGateway } from "@/server/payments/types";
import { getDb } from "@/server/db/client";
import { cities, settings } from "@/server/db/schema";
import { CITY_SEED, seedCities } from "@/server/db/seed/cities";
import { seedSettings } from "@/server/db/seed/settings";
import { getSetting, getSettings, setSettings } from "@/server/services/settings";
import { settingKeys } from "@/shared/settings";

const getConfig = async () => {
  const res = await testClient(app).api.store.config.$get();
  expect(res.status).toBe(200);
  return res.json();
};

describe("GET /api/store/config", () => {
  it("returns launch defaults: free delivery, COD only (FR-S.0, FR-S.3)", async () => {
    seedSettings(getDb());
    const config = await getConfig();
    expect(config.store.name).toBe("Zain Wear");
    expect(config.delivery).toEqual({
      chargeEnabled: false,
      freeAboveEnabled: false,
      freeAboveAmount: null,
      message: "Free delivery all over Pakistan",
    });
    expect(config.paymentMethods).toEqual(["cod"]);
    expect(config.openParcelText).toMatch(/before you pay/);
    expect(config.store.whatsappUrl).toBeNull();
  });

  it("works with an empty settings table (all defaults)", async () => {
    const config = await getConfig();
    expect(config.store.name).toBe("Zain Wear");
    expect(config.delivery.chargeEnabled).toBe(false);
  });

  it("reflects admin changes: contacts, socials, delivery rule, payment methods", async () => {
    setSettings(getDb(), {
      "store.name": "Zain Sports",
      "store.whatsapp": "0300 1234567",
      "store.phone": "042 111 222 333",
      "social.instagram": "https://instagram.com/zain",
      "delivery.charge_enabled": true,
      "delivery.free_above_enabled": true,
      "delivery.free_above_amount": 300000,
      "payments.jazzcash.enabled": true,
    });
    // An online method is offered only when its gateway is configured (Phase 14); stand in for the credentials.
    setGatewayFactory((method) => (method === "jazzcash" ? ({} as PaymentGateway) : null));
    let config: Awaited<ReturnType<typeof getConfig>>;
    try {
      config = await getConfig();
    } finally {
      setGatewayFactory(undefined);
    }
    expect(config.store).toMatchObject({
      name: "Zain Sports",
      whatsapp: "+923001234567",
      whatsappUrl: "https://wa.me/923001234567",
      phone: "042 111 222 333",
    });
    expect(config.social.instagram).toBe("https://instagram.com/zain");
    expect(config.delivery.message).toBe("Free delivery on orders over Rs. 3,000");
    expect(config.paymentMethods).toEqual(["cod", "jazzcash"]);
  });

  it("is cacheable for a minute and never contains secret settings", async () => {
    const res = await app.request("/api/store/config");
    expect(res.headers.get("cache-control")).toBe("public, max-age=60");
    expect(await res.text()).not.toMatch(/secret|password|api_?key/i);
  });
});

describe("settings service", () => {
  it("rejects invalid values and unknown keys", () => {
    const db = getDb();
    expect(() => setSettings(db, { "store.whatsapp": "12345" })).toThrow(/valid Pakistani mobile/);
    expect(() => setSettings(db, { "social.facebook": "not a url" })).toThrow();
    expect(() => setSettings(db, { "nope.key": 1 } as never)).toThrow(/Unknown setting/);
    expect(getSetting(db, "store.whatsapp")).toBeNull();
  });

  it("falls back to the default when a stored value is no longer valid", () => {
    const db = getDb();
    db.insert(settings).values({ key: "delivery.charge_enabled", value: "yes", createdAt: 1, updatedAt: 1 }).run();
    expect(getSetting(db, "delivery.charge_enabled")).toBe(false);
  });

  it("records who changed a setting", () => {
    const db = getDb();
    setSettings(db, { "store.tagline": "Tracksuits and more" }, { updatedBy: "admin-1", now: 42 });
    const row = db.select().from(settings).all().find((r) => r.key === "store.tagline");
    expect(row).toMatchObject({ value: "Tracksuits and more", updatedBy: "admin-1", updatedAt: 42 });
  });
});

describe("seeders", () => {
  it("seed every setting once and never overwrite admin changes", () => {
    const db = getDb();
    seedSettings(db);
    setSettings(db, { "delivery.charge_enabled": true });
    seedSettings(db);
    expect(db.select().from(settings).all()).toHaveLength(settingKeys.length);
    expect(getSettings(db, ["delivery.charge_enabled"])["delivery.charge_enabled"]).toBe(true);
  });

  it("seed Pakistani cities idempotently, major cities first", () => {
    const db = getDb();
    seedCities(db);
    seedCities(db);
    const rows = db.select().from(cities).orderBy(asc(cities.sortOrder), asc(cities.name)).all();
    expect(rows).toHaveLength(CITY_SEED.length);
    expect(rows.length).toBeGreaterThan(100);
    expect(rows.slice(0, 3).map((c) => c.name)).toEqual(["Karachi", "Lahore", "Islamabad"]);
    expect(rows.every((c) => c.isActive && c.codEnabled)).toBe(true);
    expect(new Set(rows.map((c) => c.province)).size).toBe(7);
  });
});
