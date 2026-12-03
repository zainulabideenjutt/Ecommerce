import { count, desc, eq } from "drizzle-orm";
import type { z } from "zod";
import { t } from "@/i18n";
import type { contactInputSchema, ContactMessageRow } from "@/shared/content";
import type { Conn, DB } from "../db/client";
import { contactMessages } from "../db/schema";
import { notFound } from "../lib/errors";
import { logActivity, type Actor } from "./activity-log";
import { whatsappUrl } from "./store-config";

// Contact form messages (FR-11.1). Public POST is rate-limited in the route (NFR-7).

type ContactInput = z.output<typeof contactInputSchema>;
interface Meta {
  ipAddress?: string | null;
}

const toRow = (m: typeof contactMessages.$inferSelect): ContactMessageRow => ({
  id: m.id,
  name: m.name,
  phone: m.phone,
  email: m.email,
  message: m.message,
  isRead: m.isRead,
  createdAt: m.createdAt,
  whatsappUrl: whatsappUrl(m.phone) ?? "",
  telUrl: `tel:${m.phone}`,
});

const messageNotFound = () => notFound(t("content.server.messageNotFound"));

export function createContactMessage(db: DB, input: ContactInput, meta: Meta = {}, now = Date.now()): ContactMessageRow {
  const row = db
    .insert(contactMessages)
    .values({
      name: input.name,
      phone: input.phone,
      email: input.email ? input.email : null,
      message: input.message,
      ipAddress: meta.ipAddress ?? null,
      createdAt: now,
      updatedAt: now,
    })
    .returning()
    .get();
  return toRow(row);
}

export function countUnreadMessages(conn: Conn): number {
  return conn.select({ n: count() }).from(contactMessages).where(eq(contactMessages.isRead, false)).get()?.n ?? 0;
}

export function listContactMessages(
  conn: Conn,
  { unread = false, page = 1, pageSize = 20 }: { unread?: boolean; page?: number; pageSize?: number } = {},
) {
  const filter = unread ? eq(contactMessages.isRead, false) : undefined;
  const messages = conn
    .select()
    .from(contactMessages)
    .where(filter)
    .orderBy(desc(contactMessages.createdAt), desc(contactMessages.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize)
    .all()
    .map(toRow);
  const total = conn.select({ n: count() }).from(contactMessages).where(filter).get()?.n ?? 0;
  return { messages, total, unread: countUnreadMessages(conn), page, pageSize };
}

export function setContactMessageRead(db: DB, actor: Actor, id: number, isRead: boolean, meta: Meta = {}): ContactMessageRow {
  return db.transaction((tx) => {
    const row = tx
      .update(contactMessages)
      .set({ isRead, updatedAt: Date.now() })
      .where(eq(contactMessages.id, id))
      .returning()
      .get();
    if (!row) throw messageNotFound();
    logActivity(tx, actor, {
      action: isRead ? "contact_message.read" : "contact_message.unread",
      entityType: "contact_message",
      entityId: String(id),
      meta: { name: row.name },
      ipAddress: meta.ipAddress,
    });
    return toRow(row);
  });
}

export function deleteContactMessage(db: DB, actor: Actor, id: number, meta: Meta = {}): void {
  db.transaction((tx) => {
    const row = tx.delete(contactMessages).where(eq(contactMessages.id, id)).returning().get();
    if (!row) throw messageNotFound();
    logActivity(tx, actor, {
      action: "contact_message.delete",
      entityType: "contact_message",
      entityId: String(id),
      meta: { name: row.name },
      ipAddress: meta.ipAddress,
    });
  });
}
