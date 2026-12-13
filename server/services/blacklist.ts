import { desc, eq, sql } from "drizzle-orm";
import type { z } from "zod";
import { t } from "@/i18n";
import type { addBlacklistSchema, BlacklistEntry, BlacklistResult } from "@/shared/admin-orders";
import { normalizePkMobile } from "@/shared/phone";
import { likePattern, type Conn, type DB } from "../db/client";
import { orders, phoneBlacklist, user } from "../db/schema";
import { AppError, conflict, notFound } from "../lib/errors";
import { logActivity, type Actor } from "./activity-log";

// FR-C.2, FR-A4.2, D2: phones that may not use COD. Staff/Admin add; only Admin removes (route).

// Parcels sent out and refused at the door. A cancelled order, or one returned after delivery, isn't a refusal.
const refused = sql<number>`(select count(*) from ${orders} where ${orders.phone} = ${phoneBlacklist.phone} and ${orders.status} in ('returned', 'refunded') and ${orders.deliveredAt} is null)`;
const total = sql<number>`(select count(*) from ${orders} where ${orders.phone} = ${phoneBlacklist.phone})`;

function entries(db: Conn, phone?: string, q?: string): BlacklistEntry[] {
  let query = db
    .select({
      phone: phoneBlacklist.phone,
      reason: phoneBlacklist.reason,
      createdByName: user.name,
      createdAt: phoneBlacklist.createdAt,
      refusedOrders: refused.mapWith(Number),
      totalOrders: total.mapWith(Number),
    })
    .from(phoneBlacklist)
    .leftJoin(user, eq(user.id, phoneBlacklist.createdBy))
    .$dynamic();
  if (phone) query = query.where(eq(phoneBlacklist.phone, phone));
  else if (q) {
    const digits = q.replace(/[\s\-+().]/g, "");
    if (/^\d+$/.test(digits)) {
      const p = digits.startsWith("0092") ? digits.slice(2) : digits.startsWith("0") ? `92${digits.slice(1)}` : digits;
      query = query.where(sql`${phoneBlacklist.phone} like ${likePattern(p, "contains", false)}`);
    } else {
      query = query.where(sql`${phoneBlacklist.reason} like ${likePattern(q)} escape '\\'`);
    }
  }
  return query.orderBy(desc(phoneBlacklist.createdAt)).all();
}

export function listBlacklist(db: Conn, q?: string): BlacklistResult {
  return { entries: entries(db, undefined, q?.trim() || undefined) };
}

export function addToBlacklist(db: DB, actor: Actor, input: z.output<typeof addBlacklistSchema>, meta: { ipAddress?: string | null; now?: number } = {}): BlacklistEntry {
  const now = meta.now ?? Date.now();
  return db.transaction((tx) => {
    const inserted = tx
      .insert(phoneBlacklist)
      .values({ phone: input.phone, reason: input.reason, createdBy: actor.id, createdAt: now })
      .onConflictDoNothing()
      .returning()
      .get();
    if (!inserted) throw conflict("ALREADY_BLACKLISTED", t("adminOrders.server.alreadyBlacklisted"), { phone: [t("adminOrders.server.alreadyBlacklisted")] });
    logActivity(tx, actor, { action: "blacklist.add", entityType: "phone", entityId: input.phone, meta: { phone: input.phone, reason: input.reason }, ipAddress: meta.ipAddress }, now);
    return entries(tx, input.phone)[0]!;
  });
}

export function removeFromBlacklist(db: DB, actor: Actor, phoneInput: string, meta: { ipAddress?: string | null; now?: number } = {}): void {
  const phone = normalizePkMobile(phoneInput);
  if (!phone) throw new AppError(422, "VALIDATION_ERROR", t("adminOrders.server.invalidPhone"), { phone: [t("adminOrders.server.invalidPhone")] });
  db.transaction((tx) => {
    const removed = tx.delete(phoneBlacklist).where(eq(phoneBlacklist.phone, phone)).returning().get();
    if (!removed) throw notFound(t("adminOrders.server.notBlacklisted"));
    logActivity(tx, actor, { action: "blacklist.remove", entityType: "phone", entityId: phone, meta: { phone, reason: removed.reason }, ipAddress: meta.ipAddress }, meta.now);
  });
}
