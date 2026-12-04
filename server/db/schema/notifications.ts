import { integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

// Order notification templates, one per event and channel (docs/PLAN.md §1.10; FR-10.1, FR-10.2, FR-A6.5, D7).
// Time is unix ms UTC.
export const notificationTemplates = sqliteTable(
  "notification_templates",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    /** order_received | order_confirmed | order_shipped | order_delivered | refund_processed (shared/notifications.ts). */
    event: text("event").notNull(),
    /** whatsapp | email. No SMS (D7). */
    channel: text("channel").notNull(),
    /** Email subject; empty for WhatsApp. */
    subject: text("subject").notNull().default(""),
    /** Plain text with {{variables}}. */
    body: text("body").notNull(),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    updatedBy: text("updated_by"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [uniqueIndex("notification_templates_event_channel_unique").on(t.event, t.channel)],
);
