import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

// Static pages, FAQs and contact messages (docs/PLAN.md §1.10; FR-11.1, FR-A6.1).
// Time is unix ms UTC.

const timestamps = {
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
};

export const pages = sqliteTable(
  "pages",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    /** Sanitized on save (server/lib/sanitize.ts). */
    bodyHtml: text("body_html").notNull().default(""),
    metaTitle: text("meta_title"),
    metaDescription: text("meta_description"),
    /** About, Shipping, Returns, Privacy, Terms: can't be deleted, slug fixed (NFR-12). */
    isSystem: integer("is_system", { mode: "boolean" }).notNull().default(false),
    isPublished: integer("is_published", { mode: "boolean" }).notNull().default(true),
    ...timestamps,
  },
  (t) => [uniqueIndex("pages_slug_unique").on(t.slug)],
);

export const faqs = sqliteTable(
  "faqs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    question: text("question").notNull(),
    answer: text("answer").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    ...timestamps,
  },
  (t) => [index("faqs_active_sort_idx").on(t.isActive, t.sortOrder)],
);

export const contactMessages = sqliteTable(
  "contact_messages",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    /** +923XXXXXXXXX */
    phone: text("phone").notNull(),
    email: text("email"),
    message: text("message").notNull(),
    isRead: integer("is_read", { mode: "boolean" }).notNull().default(false),
    ipAddress: text("ip_address"),
    ...timestamps,
  },
  (t) => [index("contact_messages_read_created_idx").on(t.isRead, t.createdAt)],
);
