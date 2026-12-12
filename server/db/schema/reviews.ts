import { sql } from "drizzle-orm";
import { check, index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { REVIEW_STATUSES } from "@/shared/reviews";
import { user } from "./auth";
import { products } from "./catalog";
import { orders } from "./orders";

// FR-4.6, FR-9.2, FR-A5.3 (docs/PLAN.md §1.8). One review per customer and product; products.rating_avg
// and rating_count hold the totals of the approved ones.
export const reviews = sqliteTable(
  "reviews",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    // A review stays when its account or order is removed, so ratings don't change on their own.
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    orderId: integer("order_id").references(() => orders.id, { onDelete: "set null" }),
    authorName: text("author_name").notNull(),
    rating: integer("rating").notNull(),
    body: text("body").notNull(),
    /** Private storage key: the original (with extension) until image.process writes the WebP sizes, then their base key. */
    photoStorageKey: text("photo_storage_key"),
    status: text("status", { enum: REVIEW_STATUSES }).notNull().default("pending"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    uniqueIndex("reviews_user_product_unique").on(t.userId, t.productId),
    index("reviews_product_status_created_idx").on(t.productId, t.status, t.createdAt),
    index("reviews_status_created_idx").on(t.status, t.createdAt),
    check("reviews_rating_range", sql`${t.rating} between 1 and 5`),
  ],
);
