import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { HOME_SECTION_KEYS } from "@/shared/storefront";

// Home content and marketing (docs/PLAN.md §1.9; FR-1.1, FR-1.2, FR-A5.2).
// Time is unix ms UTC.

const timestamps = {
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
};

export const banners = sqliteTable(
  "banners",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    title: text("title").notNull(),
    linkUrl: text("link_url"),
    imageKey: text("image_key"),
    mobileImageKey: text("mobile_image_key"),
    sortOrder: integer("sort_order").notNull().default(0),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    ...timestamps,
  },
  (t) => [index("banners_active_sort_idx").on(t.isActive, t.sortOrder)],
);

export const homeSections = sqliteTable(
  "home_sections",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    key: text("key", { enum: HOME_SECTION_KEYS }).notNull(),
    title: text("title").notNull(),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    itemLimit: integer("item_limit").notNull().default(8),
    ...timestamps,
  },
  (t) => [uniqueIndex("home_sections_key_unique").on(t.key)],
);
