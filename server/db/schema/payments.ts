import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { PAYMENT_METHODS } from "@/shared/settings";
import { orders } from "./orders";

export const PAYMENT_TRANSACTION_STATUSES = ["initiated", "paid", "failed", "refunded"] as const;
export type PaymentTransactionStatus = (typeof PAYMENT_TRANSACTION_STATUSES)[number];

export const payments = sqliteTable(
  "payments",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    gateway: text("gateway", { enum: PAYMENT_METHODS }).notNull(),
    amount: integer("amount").notNull(),
    status: text("status", { enum: PAYMENT_TRANSACTION_STATUSES }).notNull(),
    gatewayRef: text("gateway_ref"),
    rawPayload: text("raw_payload", { mode: "json" }).$type<Record<string, unknown> | null>(),
    verifiedAt: integer("verified_at"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    index("payments_order_idx").on(t.orderId),
    uniqueIndex("payments_gateway_ref_unique").on(t.gateway, t.gatewayRef),
  ],
);
