import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { user } from "./auth";
import { categories, products } from "./catalog";
import { orders } from "./orders";

export const COUPON_TYPES = ["percent", "fixed"] as const;
export type CouponType = (typeof COUPON_TYPES)[number];

export const COUPON_APPLIES_TO = ["all", "products", "categories"] as const;
export type CouponAppliesTo = (typeof COUPON_APPLIES_TO)[number];

export const coupons = sqliteTable(
  "coupons",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    code: text("code").notNull().unique(),
    type: text("type", { enum: COUPON_TYPES }).notNull(),
    // Paisa for fixed; basis points (1..10000, e.g. 1500 = 15%) for percent.
    value: integer("value").notNull(),
    minOrderPaisa: integer("min_order_paisa").notNull().default(0),
    maxDiscountPaisa: integer("max_discount_paisa"),
    usageLimit: integer("usage_limit"),
    perCustomerLimit: integer("per_customer_limit"),
    usedCount: integer("used_count").notNull().default(0),
    appliesTo: text("applies_to", { enum: COUPON_APPLIES_TO }).notNull().default("all"),
    applyPerItem: integer("apply_per_item", { mode: "boolean" }).notNull().default(false),
    startsAt: integer("starts_at"),
    endsAt: integer("ends_at"),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    check("coupons_value_pos", sql`${t.value} > 0`),
    check("coupons_used_nonneg", sql`${t.usedCount} >= 0`),
  ],
);

export const couponProducts = sqliteTable(
  "coupon_products",
  {
    couponId: integer("coupon_id")
      .notNull()
      .references(() => coupons.id, { onDelete: "cascade" }),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.couponId, t.productId] })],
);

export const couponCategories = sqliteTable(
  "coupon_categories",
  {
    couponId: integer("coupon_id")
      .notNull()
      .references(() => coupons.id, { onDelete: "cascade" }),
    categoryId: integer("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.couponId, t.categoryId] })],
);

export const couponRedemptions = sqliteTable(
  "coupon_redemptions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    couponId: integer("coupon_id")
      .notNull()
      .references(() => coupons.id, { onDelete: "restrict" }),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    phone: text("phone").notNull(),
    discountPaisa: integer("discount_paisa").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("coupon_redemptions_coupon_order_unique").on(t.couponId, t.orderId),
    index("coupon_redemptions_coupon_user_idx").on(t.couponId, t.userId),
    index("coupon_redemptions_coupon_phone_idx").on(t.couponId, t.phone),
  ],
);
