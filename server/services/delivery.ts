import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { z } from "zod";
import { t } from "@/i18n";
import type { DeliveryZone, DeliveryZoneDetail, deliveryZoneSchema, deliveryZoneUpdateSchema } from "@/shared/delivery";
import { chunk, type Conn, type DB } from "../db/client";
import { cities, deliveryZones } from "../db/schema";
import { conflict, notFound, validationError } from "../lib/errors";
import { logActivity, type Actor } from "./activity-log";
import { getSetting, getSettings, setSettings } from "./settings";
import type { DeliveryRule } from "./store-config";

// Delivery zones and the fee of each city (FR-S.1, FR-A6.3). A city without a zone pays the default
// zone's fee ("Rest of Pakistan"), so every city always has a price while charges are on.

interface Meta {
  ipAddress?: string | null;
}

// ── Fees ────────────────────────────────────────────────────────────────────

const defaultZoneId = (conn: Conn) => getSetting(conn, "delivery.default_zone_id");

const zoneFee = (conn: Conn, id: number | null) =>
  id === null ? null : (conn.select({ fee: deliveryZones.fee }).from(deliveryZones).where(eq(deliveryZones.id, id)).get()?.fee ?? null);

/** What delivery to this city costs, or null when the city is unknown or no zone covers it. */
export function cityDeliveryFee(conn: Conn, cityId: number | null | undefined): number | null {
  if (!cityId) return null;
  const city = conn.select({ zoneId: cities.zoneId }).from(cities).where(eq(cities.id, cityId)).get();
  if (!city) return null;
  return zoneFee(conn, city.zoneId) ?? zoneFee(conn, defaultZoneId(conn));
}

/** The cheapest and dearest fee among the cities customers can choose. Null until a zone covers them. */
function feeRange(conn: Conn): { min: number; max: number } | null {
  const fallback = zoneFee(conn, defaultZoneId(conn));
  const fee = sql`coalesce(${deliveryZones.fee}, ${fallback})`;
  const row = conn
    .select({ min: sql<number | null>`min(${fee})`, max: sql<number | null>`max(${fee})` })
    .from(cities)
    .leftJoin(deliveryZones, eq(deliveryZones.id, cities.zoneId))
    .where(eq(cities.isActive, true))
    .get();
  return row && row.min !== null && row.max !== null ? { min: Number(row.min), max: Number(row.max) } : null;
}

/** The store's delivery rule with its fee range (FR-S.0–S.3). */
export function loadDeliveryRule(conn: Conn): DeliveryRule {
  const s = getSettings(conn, ["delivery.charge_enabled", "delivery.free_above_enabled", "delivery.free_above_amount"]);
  return {
    chargeEnabled: s["delivery.charge_enabled"],
    freeAboveEnabled: s["delivery.free_above_enabled"],
    freeAboveAmount: s["delivery.free_above_amount"],
    fees: s["delivery.charge_enabled"] ? feeRange(conn) : null,
  };
}

// ── Zones (admin) ───────────────────────────────────────────────────────────

export function listDeliveryZones(conn: Conn): DeliveryZone[] {
  const defaultId = defaultZoneId(conn);
  const counts = new Map(
    conn
      .select({ zoneId: cities.zoneId, n: sql<number>`count(*)`.mapWith(Number) })
      .from(cities)
      .groupBy(cities.zoneId)
      .all()
      .map((r) => [r.zoneId, r.n]),
  );
  return conn
    .select()
    .from(deliveryZones)
    .orderBy(asc(deliveryZones.sortOrder), asc(deliveryZones.fee), asc(deliveryZones.name))
    .all()
    .map((z) => {
      const isDefault = z.id === defaultId;
      // Cities with no zone of their own use the default one.
      return { id: z.id, name: z.name, fee: z.fee, isDefault, cityCount: (counts.get(z.id) ?? 0) + (isDefault ? (counts.get(null) ?? 0) : 0) };
    });
}

export function getDeliveryZone(conn: Conn, id: number): DeliveryZoneDetail {
  const zone = listDeliveryZones(conn).find((z) => z.id === id);
  if (!zone) throw notFound(t("delivery.server.zoneNotFound"));
  const cityIds = conn.select({ id: cities.id }).from(cities).where(eq(cities.zoneId, id)).all().map((c) => c.id);
  return { ...zone, cityIds };
}

/** Whether charges may be on: some zone has to cover the cities that aren't in one. */
export const hasDefaultZone = (conn: Conn): boolean => zoneFee(conn, defaultZoneId(conn)) !== null;

/** Current fee of the default delivery zone ("Rest of Pakistan"), or null if no default zone exists yet. */
export const getDefaultZoneFee = (conn: Conn): number | null => zoneFee(conn, defaultZoneId(conn));

/** Updates the default zone's fee, or creates a default "Rest of Pakistan" zone if none exists yet. */
export function setDefaultZoneFee(tx: Conn, fee: number, actorId: string): void {
  const now = Date.now();
  const id = defaultZoneId(tx);
  if (id !== null && zoneFee(tx, id) !== null) {
    tx.update(deliveryZones).set({ fee, updatedAt: now }).where(eq(deliveryZones.id, id)).run();
    return;
  }
  const existing = tx.select({ id: deliveryZones.id }).from(deliveryZones).where(eq(deliveryZones.name, "Rest of Pakistan")).get();
  if (existing) {
    tx.update(deliveryZones).set({ fee, updatedAt: now }).where(eq(deliveryZones.id, existing.id)).run();
    setSettings(tx, { "delivery.default_zone_id": existing.id }, { updatedBy: actorId });
    return;
  }
  const created = tx
    .insert(deliveryZones)
    .values({ name: "Rest of Pakistan", fee, sortOrder: 99, createdAt: now, updatedAt: now })
    .returning({ id: deliveryZones.id })
    .get();
  setSettings(tx, { "delivery.default_zone_id": created.id }, { updatedBy: actorId });
}

function assertNameFree(tx: Conn, name: string, excludeId?: number) {
  const taken = tx
    .select({ id: deliveryZones.id, name: deliveryZones.name })
    .from(deliveryZones)
    .all()
    .some((z) => z.id !== excludeId && z.name.toLowerCase() === name.toLowerCase());
  if (taken) throw validationError({ name: [t("delivery.server.zoneNameTaken")] });
}

/** Puts exactly these cities in the zone; cities taken out go back to the default zone. */
function setZoneCities(tx: Conn, zoneId: number, cityIds: number[], now: number) {
  const wanted = [...new Set(cityIds)];
  let found = 0;
  for (const batch of chunk(wanted, 50)) {
    found += tx.select({ id: cities.id }).from(cities).where(inArray(cities.id, batch)).all().length;
  }
  if (found !== wanted.length) throw validationError({ cityIds: [t("content.server.cityNotFound")] });
  tx.update(cities)
    .set({ zoneId: null, updatedAt: now })
    .where(eq(cities.zoneId, zoneId))
    .run();
  for (const batch of chunk(wanted, 50)) {
    tx.update(cities).set({ zoneId, updatedAt: now }).where(inArray(cities.id, batch)).run();
  }
}

export function createDeliveryZone(db: DB, actor: Actor, input: z.output<typeof deliveryZoneSchema>, meta: Meta = {}): DeliveryZoneDetail {
  return db.transaction((tx) => {
    const now = Date.now();
    assertNameFree(tx, input.name);
    const last = tx.select({ n: sql<number>`coalesce(max(${deliveryZones.sortOrder}), -1)`.mapWith(Number) }).from(deliveryZones).get()?.n ?? -1;
    const zone = tx
      .insert(deliveryZones)
      .values({ name: input.name, fee: input.fee, sortOrder: last + 1, createdAt: now, updatedAt: now })
      .returning()
      .get();
    // The first zone covers the whole country until other zones are added.
    if (input.isDefault || !hasDefaultZone(tx)) setSettings(tx, { "delivery.default_zone_id": zone.id }, { updatedBy: actor.id, now });
    if (input.cityIds) setZoneCities(tx, zone.id, input.cityIds, now);
    logActivity(tx, actor, {
      action: "delivery_zone.create",
      entityType: "delivery_zone",
      entityId: String(zone.id),
      meta: { name: zone.name, fee: zone.fee, cities: input.cityIds?.length ?? 0 },
      ipAddress: meta.ipAddress,
    });
    return getDeliveryZone(tx, zone.id);
  });
}

export function updateDeliveryZone(
  db: DB,
  actor: Actor,
  id: number,
  input: z.output<typeof deliveryZoneUpdateSchema>,
  meta: Meta = {},
): DeliveryZoneDetail {
  return db.transaction((tx) => {
    const now = Date.now();
    const current = getDeliveryZone(tx, id);
    if (input.name !== undefined) assertNameFree(tx, input.name, id);
    if (input.isDefault === false && current.isDefault) throw validationError({ isDefault: [t("delivery.server.defaultRequired")] });
    tx.update(deliveryZones)
      .set({ name: input.name ?? current.name, fee: input.fee ?? current.fee, updatedAt: now })
      .where(eq(deliveryZones.id, id))
      .run();
    if (input.isDefault) setSettings(tx, { "delivery.default_zone_id": id }, { updatedBy: actor.id, now });
    if (input.cityIds) setZoneCities(tx, id, input.cityIds, now);
    logActivity(tx, actor, {
      action: "delivery_zone.update",
      entityType: "delivery_zone",
      entityId: String(id),
      meta: { name: input.name ?? current.name, fee: input.fee ?? current.fee, changes: Object.keys(input) },
      ipAddress: meta.ipAddress,
    });
    return getDeliveryZone(tx, id);
  });
}

/** Its cities go back to the default zone. The default zone itself goes last, and only while charges are off. */
export function deleteDeliveryZone(db: DB, actor: Actor, id: number, meta: Meta = {}): void {
  db.transaction((tx) => {
    const zone = getDeliveryZone(tx, id);
    if (zone.isDefault) {
      const others = tx.select({ id: deliveryZones.id }).from(deliveryZones).all().length - 1;
      if (others > 0) throw conflict("ZONE_IS_DEFAULT", t("delivery.server.deleteDefault"));
      if (getSetting(tx, "delivery.charge_enabled")) throw conflict("ZONE_IN_USE", t("delivery.server.deleteLast"));
      setSettings(tx, { "delivery.default_zone_id": null }, { updatedBy: actor.id });
    }
    tx.update(cities).set({ zoneId: null, updatedAt: Date.now() }).where(eq(cities.zoneId, id)).run();
    tx.delete(deliveryZones).where(eq(deliveryZones.id, id)).run();
    logActivity(tx, actor, {
      action: "delivery_zone.delete",
      entityType: "delivery_zone",
      entityId: String(id),
      meta: { name: zone.name },
      ipAddress: meta.ipAddress,
    });
  });
}
