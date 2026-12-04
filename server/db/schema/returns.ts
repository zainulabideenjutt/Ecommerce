import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { REFUND_METHODS, RETURN_REASONS, RETURN_STATUSES, RETURN_TYPES } from "@/shared/returns";
import { user } from "./auth";
import { orderItems, orders } from "./orders";

// Returns, refunds and exchanges (docs/PLAN.md §1.6, FR-R.2–R.5, FR-A3.5, D5). Money is paisa.

export const returnRequests = sqliteTable(
  "return_requests",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    type: text("type", { enum: RETURN_TYPES }).notNull(),
    reason: text("reason", { enum: RETURN_REASONS }).notNull(),
    details: text("details"),
    /** Private storage key (never under a public path the client is told about). */
    photoStorageKey: text("photo_storage_key"),
    status: text("status", { enum: RETURN_STATUSES }).notNull().default("requested"),
    adminNote: text("admin_note"),
    decidedBy: text("decided_by").references(() => user.id, { onDelete: "set null" }),
    decidedByName: text("decided_by_name"),
    decidedAt: integer("decided_at"),
    /** D5: the Rs. 0 order created for an approved exchange. */
    replacementOrderId: integer("replacement_order_id").references(() => orders.id, { onDelete: "set null" }),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [index("return_requests_order_idx").on(t.orderId), index("return_requests_status_created_idx").on(t.status, t.createdAt)],
);

export const returnRequestItems = sqliteTable(
  "return_request_items",
  {
    returnRequestId: integer("return_request_id")
      .notNull()
      .references(() => returnRequests.id, { onDelete: "cascade" }),
    orderItemId: integer("order_item_id")
      .notNull()
      .references(() => orderItems.id, { onDelete: "cascade" }),
    qty: integer("qty").notNull(),
  },
  (t) => [primaryKey({ columns: [t.returnRequestId, t.orderItemId] })],
);

export const refunds = sqliteTable(
  "refunds",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    amount: integer("amount").notNull(),
    method: text("method", { enum: REFUND_METHODS }).notNull(),
    referenceNumber: text("reference_number").notNull(),
    note: text("note"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdByName: text("created_by_name"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("refunds_order_idx").on(t.orderId)],
);
