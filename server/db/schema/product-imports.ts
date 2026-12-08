import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { PRODUCT_IMPORT_STATUSES, type ImportRowError } from "@/shared/product-import";
import { user } from "./auth";

// Product CSV imports (FR-A2.5). The uploaded file is kept in private storage; the
// products.import job fills in the counts and the per-row error report.
export const productImports = sqliteTable(
  "product_imports",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    fileName: text("file_name").notNull(),
    storageKey: text("storage_key").notNull(),
    status: text("status", { enum: PRODUCT_IMPORT_STATUSES }).notNull().default("pending"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdByName: text("created_by_name").notNull(),
    totalRows: integer("total_rows").notNull().default(0),
    created: integer("created").notNull().default(0),
    updated: integer("updated").notNull().default(0),
    unchanged: integer("unchanged").notNull().default(0),
    errorCount: integer("error_count").notNull().default(0),
    errors: text("errors", { mode: "json" }).$type<ImportRowError[]>().notNull().default([]),
    failureMessage: text("failure_message"),
    startedAt: integer("started_at"),
    finishedAt: integer("finished_at"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [index("product_imports_created_idx").on(t.createdAt)],
);
