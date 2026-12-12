import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, sqliteTable, text, uniqueIndex, type AnySQLiteColumn } from "drizzle-orm/sqlite-core";
import { ATTRIBUTE_KINDS, IMAGE_STATUSES, PRODUCT_STATUSES, STOCK_MOVEMENT_REASONS, type ProductSpec } from "@/shared/catalog";
import type { SizeGuideRow } from "@/shared/size-guides";
import { user } from "./auth";

// Catalog (docs/PLAN.md §1.2). Money is integer paisa, time is unix ms.
// Every product has at least one variant; stock and SKU always live on the variant.

const timestamps = {
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
};

// FR-4.3, FR-A2.7: size tables in cm. Assigned to categories and (as an override) products.
export const sizeGuides = sqliteTable("size_guides", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  columns: text("columns", { mode: "json" }).$type<string[]>().notNull(),
  rows: text("rows", { mode: "json" }).$type<SizeGuideRow[]>().notNull(),
  fitNote: text("fit_note"),
  howToMeasureHtml: text("how_to_measure_html").notNull().default(""),
  imageKey: text("image_key"),
  ...timestamps,
});

// FR-2.1, FR-A2.6: one level of sub-categories (enforced by the catalog service).
export const categories = sqliteTable(
  "categories",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    parentId: integer("parent_id").references((): AnySQLiteColumn => categories.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    imagePath: text("image_path"),
    sizeGuideId: integer("size_guide_id").references(() => sizeGuides.id, { onDelete: "set null" }),
    sortOrder: integer("sort_order").notNull().default(0),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    metaTitle: text("meta_title"),
    metaDescription: text("meta_description"),
    ...timestamps,
  },
  (t) => [uniqueIndex("categories_slug_unique").on(t.slug), index("categories_parent_sort_idx").on(t.parentId, t.sortOrder)],
);

export const brands = sqliteTable(
  "brands",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    logoPath: text("logo_path"),
    ...timestamps,
  },
  (t) => [uniqueIndex("brands_slug_unique").on(t.slug)],
);

// Size, Colour, … (FR-4.3).
export const attributes = sqliteTable(
  "attributes",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    kind: text("kind", { enum: ATTRIBUTE_KINDS }).notNull().default("other"),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps,
  },
  (t) => [uniqueIndex("attributes_slug_unique").on(t.slug)],
);

export const attributeValues = sqliteTable(
  "attribute_values",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    attributeId: integer("attribute_id")
      .notNull()
      .references(() => attributes.id, { onDelete: "restrict" }),
    value: text("value").notNull(),
    slug: text("slug").notNull(),
    colorHex: text("color_hex"),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps,
  },
  (t) => [uniqueIndex("attribute_values_attr_slug_unique").on(t.attributeId, t.slug)],
);

export const tags = sqliteTable(
  "tags",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    ...timestamps,
  },
  (t) => [uniqueIndex("tags_slug_unique").on(t.slug)],
);

// FR-A2.1, FR-A2.3. Soft delete (deleted_at) because orders will reference products.
export const products = sqliteTable(
  "products",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    descriptionHtml: text("description_html").notNull().default(""),
    specifications: text("specifications", { mode: "json" }).$type<ProductSpec[]>().notNull().default([]),
    categoryId: integer("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "restrict" }),
    brandId: integer("brand_id").references(() => brands.id, { onDelete: "restrict" }),
    sizeGuideId: integer("size_guide_id").references(() => sizeGuides.id, { onDelete: "set null" }),
    price: integer("price").notNull(),
    salePrice: integer("sale_price"),
    saleStartsAt: integer("sale_starts_at"),
    saleEndsAt: integer("sale_ends_at"),
    weightGrams: integer("weight_grams"),
    status: text("status", { enum: PRODUCT_STATUSES }).notNull().default("draft"),
    isFeatured: integer("is_featured", { mode: "boolean" }).notNull().default(false),
    gstPercent: integer("gst_percent"),
    codDisabled: integer("cod_disabled", { mode: "boolean" }).notNull().default(false),
    metaTitle: text("meta_title"),
    metaDescription: text("meta_description"),
    // Denormalized for listings and sorting; kept up to date by the product service.
    minPrice: integer("min_price").notNull().default(0),
    totalStock: integer("total_stock").notNull().default(0),
    soldCount: integer("sold_count").notNull().default(0),
    /** Average of approved reviews × 100 (4.63 → 463); kept by services/reviews.ts. */
    ratingAvg: integer("rating_avg").notNull().default(0),
    ratingCount: integer("rating_count").notNull().default(0),
    deletedAt: integer("deleted_at"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("products_slug_unique").on(t.slug),
    index("products_status_created_idx").on(t.status, t.createdAt),
    index("products_category_status_idx").on(t.categoryId, t.status),
    index("products_brand_idx").on(t.brandId),
    index("products_min_price_idx").on(t.minPrice),
    index("products_sold_count_idx").on(t.soldCount),
    index("products_featured_idx").on(t.isFeatured),
    check("products_price_positive", sql`${t.price} > 0`),
  ],
);

// FR-A2.2, FR-4.3: each variant has its own SKU, optional price override and stock.
export const productVariants = sqliteTable(
  "product_variants",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    sku: text("sku").notNull(),
    price: integer("price"),
    salePrice: integer("sale_price"),
    stock: integer("stock").notNull().default(0),
    weightGrams: integer("weight_grams"),
    isDefault: integer("is_default", { mode: "boolean" }).notNull().default(false),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("product_variants_sku_unique").on(t.sku),
    index("product_variants_product_idx").on(t.productId),
    // Last line of defence for the atomic decrement (UPDATE … WHERE stock >= :q).
    check("product_variants_stock_nonnegative", sql`${t.stock} >= 0`),
  ],
);

export const variantOptionValues = sqliteTable(
  "variant_option_values",
  {
    variantId: integer("variant_id")
      .notNull()
      .references(() => productVariants.id, { onDelete: "cascade" }),
    attributeValueId: integer("attribute_value_id")
      .notNull()
      .references(() => attributeValues.id, { onDelete: "restrict" }),
  },
  (t) => [
    primaryKey({ columns: [t.variantId, t.attributeValueId] }),
    index("variant_option_values_value_idx").on(t.attributeValueId),
  ],
);

export const productTags = sqliteTable(
  "product_tags",
  {
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    tagId: integer("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.productId, t.tagId] }), index("product_tags_tag_idx").on(t.tagId)],
);

// Audit trail for every stock change (FR-5.5, FR-A3.4, FR-A3.5). order_id gets its
// foreign key when the orders table arrives (Phase 7).
export const stockMovements = sqliteTable(
  "stock_movements",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    variantId: integer("variant_id")
      .notNull()
      .references(() => productVariants.id, { onDelete: "restrict" }),
    delta: integer("delta").notNull(),
    stockAfter: integer("stock_after").notNull(),
    reason: text("reason", { enum: STOCK_MOVEMENT_REASONS }).notNull(),
    note: text("note"),
    orderId: integer("order_id"),
    actorUserId: text("actor_user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    index("stock_movements_variant_created_idx").on(t.variantId, t.createdAt),
    index("stock_movements_order_idx").on(t.orderId),
  ],
);

// Product photos (FR-A2.1, NFR-4). The upload is kept under original_key; the image.process
// job writes WebP sizes as `${storage_key}-{width}.webp` and marks the row ready.
export const productImages = sqliteTable(
  "product_images",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    storageKey: text("storage_key").notNull(),
    originalKey: text("original_key").notNull(),
    status: text("status", { enum: IMAGE_STATUSES }).notNull().default("processing"),
    width: integer("width"),
    height: integer("height"),
    alt: text("alt"),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps,
  },
  (t) => [index("product_images_product_sort_idx").on(t.productId, t.sortOrder)],
);
