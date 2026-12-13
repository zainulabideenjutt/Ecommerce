import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const PROVINCES = [
  "Punjab",
  "Sindh",
  "Khyber Pakhtunkhwa",
  "Balochistan",
  "Islamabad Capital Territory",
  "Gilgit-Baltistan",
  "Azad Jammu and Kashmir",
] as const;
export type Province = (typeof PROVINCES)[number];

// FR-S.1: one delivery fee (paisa) per zone. The zone in the setting delivery.default_zone_id also covers
// every city without a zone of its own.
export const deliveryZones = sqliteTable(
  "delivery_zones",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    fee: integer("fee").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [uniqueIndex("delivery_zones_name_unique").on(t.name)],
);

export const cities = sqliteTable(
  "cities",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    province: text("province", { enum: PROVINCES }).notNull(),
    codEnabled: integer("cod_enabled", { mode: "boolean" }).notNull().default(true),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    zoneId: integer("zone_id").references(() => deliveryZones.id, { onDelete: "set null" }),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    uniqueIndex("cities_name_province_unique").on(t.name, t.province),
    index("cities_active_sort_idx").on(t.isActive, t.sortOrder, t.name),
    index("cities_zone_idx").on(t.zoneId),
  ],
);
