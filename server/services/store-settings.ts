import { asc, eq } from "drizzle-orm";
import type { z } from "zod";
import { t } from "@/i18n";
import type {
  AdminCity,
  cityPatchSchema,
  DeliverySettings,
  deliverySettingsPatchSchema,
  StoreSettings,
  storeSettingsPatchSchema,
} from "@/shared/content";
import type { SettingKey, SettingValues } from "@/shared/settings";
import type { Conn, DB } from "../db/client";
import { cities } from "../db/schema";
import { notFound, validationError } from "../lib/errors";
import { logActivity, type Actor } from "./activity-log";
import { getDefaultZoneFee, getDeliveryZone, hasDefaultZone, setDefaultZoneFee } from "./delivery";
import { deleteStoreLogoFiles, uploadStoreLogo, type ImageDeps, type UploadFile } from "./images";
import { getMetaCapiTokenMasked, saveMetaCapiToken } from "./meta-capi";
import { queueWhatsAppTemplates } from "./notifications";
import { getSetting, getSettings, setSettings } from "./settings";
import { logoUrl } from "./store-config";

// Store and delivery settings, COD and zone per city (FR-A6.2, FR-A6.3; zones: ./delivery). Admin only.

interface Meta {
  ipAddress?: string | null;
}

const STORE_KEYS = {
  name: "store.name",
  tagline: "store.tagline",
  phone: "store.phone",
  whatsapp: "store.whatsapp",
  whatsappGreeting: "store.whatsapp_greeting",
  whatsappProductMessage: "store.whatsapp_product_message",
  email: "store.email",
  address: "store.address",
  facebook: "social.facebook",
  instagram: "social.instagram",
  tiktok: "social.tiktok",
  youtube: "social.youtube",
  currencyFormat: "store.currency_format",
  ga4Id: "analytics.ga4_id",
  metaPixelId: "analytics.meta_pixel_id",
  metaCapiTestCode: "analytics.meta_capi_test_code",
  allowBackorders: "inventory.allow_backorders",
  backorderThreshold: "inventory.backorder_threshold",
} as const satisfies Record<Exclude<keyof StoreSettings, "logoUrl" | "metaCapiTokenMasked">, SettingKey>;

const DELIVERY_KEYS = {
  chargeEnabled: "delivery.charge_enabled",
  freeAboveEnabled: "delivery.free_above_enabled",
  freeAboveAmount: "delivery.free_above_amount",
  codEnabled: "payments.cod.enabled",
  codMaxOrderValue: "cod.max_order_value",
  openParcelEnabled: "policy.open_parcel_enabled",
  openParcelText: "policy.open_parcel_text",
  returnWindowDays: "returns.window_days",
} as const satisfies Record<Exclude<keyof DeliverySettings, "standardDeliveryFee">, SettingKey>;

const KEEP_EMPTY_STRING = new Set(["tagline", "whatsappGreeting", "whatsappProductMessage"]);

/** Maps form fields to setting keys; "" becomes null (empty optional fields). */
function toSettingValues(keys: Record<string, SettingKey>, patch: Record<string, unknown>): Partial<SettingValues> {
  const values: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(patch)) {
    if (value === undefined || !(field in keys)) continue;
    values[keys[field]!] = value === "" && !KEEP_EMPTY_STRING.has(field) ? null : value;
  }
  return values as Partial<SettingValues>;
}

// ── Store (FR-A6.2) ─────────────────────────────────────────────────────────

export function getStoreSettings(conn: Conn): StoreSettings {
  const s = getSettings(conn, [...Object.values(STORE_KEYS), "store.logo_key"]);
  return {
    name: s["store.name"],
    tagline: s["store.tagline"],
    logoUrl: logoUrl(s["store.logo_key"]),
    phone: s["store.phone"],
    whatsapp: s["store.whatsapp"],
    whatsappGreeting: s["store.whatsapp_greeting"],
    whatsappProductMessage: s["store.whatsapp_product_message"],
    email: s["store.email"],
    address: s["store.address"],
    facebook: s["social.facebook"],
    instagram: s["social.instagram"],
    tiktok: s["social.tiktok"],
    youtube: s["social.youtube"],
    currencyFormat: s["store.currency_format"],
    ga4Id: s["analytics.ga4_id"],
    metaPixelId: s["analytics.meta_pixel_id"],
    metaCapiTokenMasked: getMetaCapiTokenMasked(conn),
    metaCapiTestCode: s["analytics.meta_capi_test_code"],
    allowBackorders: s["inventory.allow_backorders"],
    backorderThreshold: s["inventory.backorder_threshold"],
  };
}

export function updateStoreSettings(
  db: DB,
  actor: Actor,
  patch: z.output<typeof storeSettingsPatchSchema>,
  meta: Meta = {},
): StoreSettings {
  const values = toSettingValues(STORE_KEYS, patch);
  const now = Date.now();
  db.transaction((tx) => {
    const previousName = getSetting(tx, "store.name");
    setSettings(tx, values, { updatedBy: actor.id, now });
    if (patch.metaCapiToken !== undefined) {
      saveMetaCapiToken(tx, patch.metaCapiToken, actor.id, now);
    }
    // The store name is written into the WhatsApp messages, so they need approval again (FR-10.1).
    if (getSetting(tx, "store.name") !== previousName) queueWhatsAppTemplates(tx);
    logActivity(tx, actor, {
      action: "settings.store",
      entityType: "settings",
      meta: { fields: Object.keys(patch) },
      ipAddress: meta.ipAddress,
    });
  });
  return getStoreSettings(db);
}

/** Stores the original and queues the WebP job; logoUrl changes once the job has run. */
export async function setStoreLogo(db: DB, actor: Actor, file: UploadFile, meta: Meta = {}, deps: ImageDeps = {}): Promise<StoreSettings> {
  await uploadStoreLogo(file, deps);
  logActivity(db, actor, { action: "settings.store_logo_set", entityType: "settings", ipAddress: meta.ipAddress });
  return getStoreSettings(db);
}

export async function removeStoreLogo(db: DB, actor: Actor, meta: Meta = {}, deps: ImageDeps = {}): Promise<StoreSettings> {
  const previous = getSettings(db, ["store.logo_key"])["store.logo_key"];
  if (previous) {
    setSettings(db, { "store.logo_key": null }, { updatedBy: actor.id });
    logActivity(db, actor, { action: "settings.store_logo_remove", entityType: "settings", ipAddress: meta.ipAddress });
    await deleteStoreLogoFiles(previous, deps);
  }
  return getStoreSettings(db);
}

// ── Delivery and COD (FR-A6.3) ──────────────────────────────────────────────

export function getDeliverySettings(conn: Conn): DeliverySettings {
  const s = getSettings(conn, Object.values(DELIVERY_KEYS));
  return {
    chargeEnabled: s["delivery.charge_enabled"],
    standardDeliveryFee: getDefaultZoneFee(conn),
    freeAboveEnabled: s["delivery.free_above_enabled"],
    freeAboveAmount: s["delivery.free_above_amount"],
    codEnabled: s["payments.cod.enabled"],
    codMaxOrderValue: s["cod.max_order_value"],
    openParcelEnabled: s["policy.open_parcel_enabled"],
    openParcelText: s["policy.open_parcel_text"],
    returnWindowDays: s["returns.window_days"],
  };
}

export function updateDeliverySettings(
  db: DB,
  actor: Actor,
  patch: z.output<typeof deliverySettingsPatchSchema>,
  meta: Meta = {},
): DeliverySettings {
  const next = { ...getDeliverySettings(db), ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) };
  if (next.freeAboveEnabled && next.freeAboveAmount === null) {
    throw validationError({ freeAboveAmount: [t("content.server.freeAboveAmountRequired")] });
  }
  // Charging without a zone would let customers order with no delivery fee (FR-S.1).
  if (patch.chargeEnabled && patch.standardDeliveryFee == null && !hasDefaultZone(db)) {
    throw validationError({ chargeEnabled: [t("delivery.server.zoneRequired")] });
  }
  const values = toSettingValues(DELIVERY_KEYS, patch);
  db.transaction((tx) => {
    setSettings(tx, values, { updatedBy: actor.id });
    if (patch.standardDeliveryFee !== undefined && patch.standardDeliveryFee !== null) {
      setDefaultZoneFee(tx, patch.standardDeliveryFee, actor.id);
    }
    logActivity(tx, actor, {
      action: "settings.delivery",
      entityType: "settings",
      meta: { fields: Object.keys(patch) },
      ipAddress: meta.ipAddress,
    });
  });
  return getDeliverySettings(db);
}

// ── Cities: COD and active per city ─────────────────────────────────────────

const citySelect = {
  id: cities.id,
  name: cities.name,
  province: cities.province,
  codEnabled: cities.codEnabled,
  isActive: cities.isActive,
  zoneId: cities.zoneId,
};

export function listAdminCities(conn: Conn): AdminCity[] {
  return conn.select(citySelect).from(cities).orderBy(asc(cities.province), asc(cities.name)).all();
}

export function updateCity(db: DB, actor: Actor, id: number, patch: z.output<typeof cityPatchSchema>, meta: Meta = {}): AdminCity {
  return db.transaction((tx) => {
    if (patch.zoneId) getDeliveryZone(tx, patch.zoneId); // 404 for a zone that was just deleted
    const row = tx
      .update(cities)
      .set({ ...patch, updatedAt: Date.now() })
      .where(eq(cities.id, id))
      .returning(citySelect)
      .get();
    if (!row) throw notFound(t("content.server.cityNotFound"));
    logActivity(tx, actor, {
      action: "city.update",
      entityType: "city",
      entityId: String(id),
      meta: { name: row.name, ...patch },
      ipAddress: meta.ipAddress,
    });
    return row;
  });
}
