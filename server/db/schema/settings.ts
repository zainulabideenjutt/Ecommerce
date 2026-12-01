import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

// Key/value store settings. Secret values are AES-GCM encrypted (server/lib/crypto.ts).
export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value", { mode: "json" }),
  isSecret: integer("is_secret", { mode: "boolean" }).notNull().default(false),
  updatedBy: text("updated_by"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});
