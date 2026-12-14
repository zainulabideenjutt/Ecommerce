import { index, integer, sqliteTable, text, uniqueIndex, type AnySQLiteColumn } from "drizzle-orm/sqlite-core";
import { ORDER_ACTOR_TYPES, ORDER_STATUSES, PAYMENT_STATUSES } from "@/shared/orders";
import { PAYMENT_METHODS } from "@/shared/settings";
import { user } from "./auth";
import { cities } from "./cities";

// Orders and fraud control (docs/PLAN.md §1.6–1.7). Money is integer paisa, time is unix ms.
// payments / shipments / refunds / return_requests arrive in Stage 3.

export const orders = sqliteTable(
  "orders",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    orderNumber: text("order_number").notNull(),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    guestTokenHash: text("guest_token_hash"),
    status: text("status", { enum: ORDER_STATUSES }).notNull(),
    paymentMethod: text("payment_method", { enum: PAYMENT_METHODS }).notNull(),
    paymentStatus: text("payment_status", { enum: PAYMENT_STATUSES }).notNull().default("unpaid"),
    customerName: text("customer_name").notNull(),
    phone: text("phone").notNull(),
    alternatePhone: text("alternate_phone"),
    email: text("email"),
    cityId: integer("city_id").references(() => cities.id, { onDelete: "set null" }),
    cityName: text("city_name").notNull(),
    province: text("province").notNull(),
    area: text("area"),
    addressLine: text("address_line").notNull(),
    landmark: text("landmark"),
    notes: text("notes"),
    subtotal: integer("subtotal").notNull(),
    discountTotal: integer("discount_total").notNull().default(0),
    deliveryFee: integer("delivery_fee").notNull().default(0),
    taxTotal: integer("tax_total").notNull().default(0),
    grandTotal: integer("grand_total").notNull(),
    pricesIncludeTax: integer("prices_include_tax", { mode: "boolean" }).notNull().default(true),
    couponId: integer("coupon_id"),
    couponCode: text("coupon_code"),
    confirmedVia: text("confirmed_via", { enum: ["call", "whatsapp"] }),
    confirmedAt: integer("confirmed_at"),
    cancelledAt: integer("cancelled_at"),
    cancelReason: text("cancel_reason"),
    shippedAt: integer("shipped_at"),
    deliveredAt: integer("delivered_at"),
    returnedAt: integer("returned_at"),
    refundedAt: integer("refunded_at"),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    idempotencyKey: text("idempotency_key"),
    replacementForOrderId: integer("replacement_for_order_id").references((): AnySQLiteColumn => orders.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    uniqueIndex("orders_order_number_unique").on(t.orderNumber),
    uniqueIndex("orders_idempotency_key_unique").on(t.idempotencyKey),
    index("orders_status_created_idx").on(t.status, t.createdAt),
    index("orders_phone_idx").on(t.phone),
    index("orders_user_created_idx").on(t.userId, t.createdAt),
    index("orders_city_idx").on(t.cityId),
    index("orders_payment_method_idx").on(t.paymentMethod),
    index("orders_created_idx").on(t.createdAt),
  ],
);

export const orderItems = sqliteTable(
  "order_items",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    // Plain ids (no FK): snapshots must outlive deleted products.
    productId: integer("product_id"),
    variantId: integer("variant_id"),
    productName: text("product_name").notNull(),
    variantLabel: text("variant_label").notNull().default(""),
    sku: text("sku").notNull(),
    imageKey: text("image_key"),
    unitPrice: integer("unit_price").notNull(),
    listPrice: integer("list_price").notNull(),
    qty: integer("qty").notNull(),
    lineTotal: integer("line_total").notNull(),
    gstPercent: integer("gst_percent").notNull().default(0),
    lineTax: integer("line_tax").notNull().default(0),
  },
  (t) => [index("order_items_order_idx").on(t.orderId), index("order_items_product_idx").on(t.productId)],
);

export const orderStatusHistory = sqliteTable(
  "order_status_history",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    fromStatus: text("from_status", { enum: ORDER_STATUSES }),
    toStatus: text("to_status", { enum: ORDER_STATUSES }).notNull(),
    note: text("note"),
    contactMethod: text("contact_method", { enum: ["call", "whatsapp"] }),
    actorType: text("actor_type", { enum: ORDER_ACTOR_TYPES }).notNull(),
    actorUserId: text("actor_user_id").references(() => user.id, { onDelete: "set null" }),
    actorName: text("actor_name"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("order_status_history_order_created_idx").on(t.orderId, t.createdAt)],
);

// FR-C.2, D2: phones that may not use COD.
export const phoneBlacklist = sqliteTable("phone_blacklist", {
  phone: text("phone").primaryKey(),
  reason: text("reason"),
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: integer("created_at").notNull(),
});
