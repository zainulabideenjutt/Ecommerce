import { asc, eq, max } from "drizzle-orm";
import type { z } from "zod";
import { t } from "@/i18n";
import type { faqInputSchema, FaqRow } from "@/shared/content";
import type { Conn, DB } from "../db/client";
import { faqs } from "../db/schema";
import { AppError, notFound } from "../lib/errors";
import { logActivity, type Actor } from "./activity-log";

// FAQs (FR-11.1, FR-A6.1). Answers are plain text; the storefront escapes them.

type FaqInput = z.output<typeof faqInputSchema>;
interface Meta {
  ipAddress?: string | null;
}

const toRow = (f: typeof faqs.$inferSelect): FaqRow => ({
  id: f.id,
  question: f.question,
  answer: f.answer,
  isActive: f.isActive,
  sortOrder: f.sortOrder,
  updatedAt: f.updatedAt,
});

const faqNotFound = () => notFound(t("content.server.faqNotFound"));

export function listFaqs(conn: Conn): FaqRow[] {
  return conn.select().from(faqs).orderBy(asc(faqs.sortOrder), asc(faqs.id)).all().map(toRow);
}

export function listPublicFaqs(conn: Conn): Array<Pick<FaqRow, "id" | "question" | "answer">> {
  return conn
    .select({ id: faqs.id, question: faqs.question, answer: faqs.answer })
    .from(faqs)
    .where(eq(faqs.isActive, true))
    .orderBy(asc(faqs.sortOrder), asc(faqs.id))
    .all();
}

export function findFaq(conn: Conn, id: number): FaqRow | null {
  const row = conn.select().from(faqs).where(eq(faqs.id, id)).get();
  return row ? toRow(row) : null;
}

export function getFaq(conn: Conn, id: number): FaqRow {
  const faq = findFaq(conn, id);
  if (!faq) throw faqNotFound();
  return faq;
}

export function createFaq(db: DB, actor: Actor, input: FaqInput, meta: Meta = {}): FaqRow {
  return db.transaction((tx) => {
    const now = Date.now();
    const sortOrder = (tx.select({ m: max(faqs.sortOrder) }).from(faqs).get()?.m ?? -1) + 1;
    const row = tx
      .insert(faqs)
      .values({ ...input, sortOrder, createdAt: now, updatedAt: now })
      .returning()
      .get();
    logActivity(tx, actor, {
      action: "faq.create",
      entityType: "faq",
      entityId: String(row.id),
      meta: { question: row.question },
      ipAddress: meta.ipAddress,
    });
    return toRow(row);
  });
}

export function updateFaq(db: DB, actor: Actor, id: number, input: Partial<FaqInput>, meta: Meta = {}): FaqRow {
  return db.transaction((tx) => {
    const row = tx
      .update(faqs)
      .set({ ...input, updatedAt: Date.now() })
      .where(eq(faqs.id, id))
      .returning()
      .get();
    if (!row) throw faqNotFound();
    logActivity(tx, actor, {
      action: "faq.update",
      entityType: "faq",
      entityId: String(id),
      meta: { question: row.question },
      ipAddress: meta.ipAddress,
    });
    return toRow(row);
  });
}

export function deleteFaq(db: DB, actor: Actor, id: number, meta: Meta = {}): void {
  db.transaction((tx) => {
    const row = tx.delete(faqs).where(eq(faqs.id, id)).returning().get();
    if (!row) throw faqNotFound();
    logActivity(tx, actor, {
      action: "faq.delete",
      entityType: "faq",
      entityId: String(id),
      meta: { question: row.question },
      ipAddress: meta.ipAddress,
    });
  });
}

/** `ids` must list every FAQ exactly once, in the new order. */
export function reorderFaqs(db: DB, actor: Actor, ids: number[], meta: Meta = {}): FaqRow[] {
  return db.transaction((tx) => {
    const current = tx.select({ id: faqs.id }).from(faqs).all();
    const same = current.length === ids.length && new Set(ids).size === ids.length && current.every((c) => ids.includes(c.id));
    if (!same) throw new AppError(422, "FAQ_ORDER_MISMATCH", t("content.server.faqOrderMismatch"));
    const now = Date.now();
    ids.forEach((faqId, sortOrder) => {
      tx.update(faqs).set({ sortOrder, updatedAt: now }).where(eq(faqs.id, faqId)).run();
    });
    logActivity(tx, actor, { action: "faq.reorder", entityType: "faq", meta: { ids }, ipAddress: meta.ipAddress });
    return listFaqs(tx);
  });
}
