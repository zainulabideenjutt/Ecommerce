import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { HOME_SECTION_KEYS, HOME_SECTION_MODES } from "@/shared/storefront";
import { products } from "./catalog";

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
    // "auto" fills the section from its rule (featured flag, newest, on sale);
    // "manual" shows the products picked in home_section_products, in order.
    mode: text("mode", { enum: HOME_SECTION_MODES }).notNull().default("auto"),
    ...timestamps,
  },
  (t) => [uniqueIndex("home_sections_key_unique").on(t.key)],
);

// Hand-picked products of a section in "manual" mode (FR-A5.2).
export const homeSectionProducts = sqliteTable(
  "home_section_products",
  {
    sectionId: integer("section_id")
      .notNull()
      .references(() => homeSections.id, { onDelete: "cascade" }),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.sectionId, t.productId] }), index("home_section_products_product_idx").on(t.productId)],
);
