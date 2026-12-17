import { and, asc, eq } from "drizzle-orm";
import { formatPKR } from "@/shared/money";
import {
  DEFAULT_TEMPLATES,
  NOTIFICATION_CHANNELS,
  NOTIFICATION_EVENTS,
  STATUS_EVENT,
  renderTemplate,
  type NotificationChannel,
  type NotificationEvent,
  type NotificationTemplateDTO,
  type NotificationTemplateUpdateInput,
  type NotificationVars,
} from "@/shared/notifications";
import type { OrderStatus } from "@/shared/orders";
import { rowsChanged, type Conn, type DB } from "../db/client";
import { notificationTemplates } from "../db/schema";
import { env } from "../lib/env";
import { notFound, validationError } from "../lib/errors";
import { getQueue } from "../queue";
import { drainSoon } from "../queue/drain";
import { logActivity, type Actor } from "./activity-log";
import { findOrderPushSubscriptions } from "./push";
import { getSetting } from "./settings";
import type { NotifySendPayload } from "./whatsapp";

// FR-10.1, FR-10.2, FR-A6.5, D7: order notifications from editable templates, sent through the queue.

type TemplateRow = typeof notificationTemplates.$inferSelect;

const ORDER: Record<string, number> = Object.fromEntries(
  NOTIFICATION_EVENTS.flatMap((e, i) => NOTIFICATION_CHANNELS.map((c, j) => [`${e}:${c}`, i * 10 + j])),
);

function toDTO(row: TemplateRow): NotificationTemplateDTO {
  return {
    id: row.id,
    event: row.event as NotificationEvent,
    channel: row.channel as NotificationChannel,
    subject: row.subject,
    body: row.body,
    isActive: row.isActive,
    updatedAt: row.updatedAt,
  };
}

/** Adds any missing event/channel rows with the default text. Existing rows (admin edits) are kept. */
export function ensureNotificationTemplates(conn: Conn, now = Date.now()): number {
  let created = 0;
  for (const event of NOTIFICATION_EVENTS) {
    for (const channel of NOTIFICATION_CHANNELS) {
      const { subject, body } = DEFAULT_TEMPLATES[event][channel];
      const res = conn
        .insert(notificationTemplates)
        .values({ event, channel, subject, body, isActive: true, createdAt: now, updatedAt: now })
        .onConflictDoNothing()
        .run();
      created += rowsChanged(res);
    }
  }
  return created;
}

export function listNotificationTemplates(db: DB): NotificationTemplateDTO[] {
  ensureNotificationTemplates(db);
  return db
    .select()
    .from(notificationTemplates)
    .orderBy(asc(notificationTemplates.id))
    .all()
    .map(toDTO)
    .sort((a, b) => (ORDER[`${a.event}:${a.channel}`] ?? 999) - (ORDER[`${b.event}:${b.channel}`] ?? 999));
}

export function getNotificationTemplate(db: DB, id: number): NotificationTemplateDTO {
  const row = db.select().from(notificationTemplates).where(eq(notificationTemplates.id, id)).get();
  if (!row) throw notFound("That message template was not found.");
  return toDTO(row);
}

export function updateNotificationTemplate(
  db: DB,
  actor: Actor,
  id: number,
  input: NotificationTemplateUpdateInput,
  meta: { ipAddress?: string | null; now?: number } = {},
): NotificationTemplateDTO {
  const now = meta.now ?? Date.now();
  return db.transaction((tx) => {
    const row = tx.select().from(notificationTemplates).where(eq(notificationTemplates.id, id)).get();
    if (!row) throw notFound("That message template was not found.");
    const hasSubject = row.channel === "email" || row.channel === "push";
    const subject = hasSubject ? (input.subject ?? row.subject) : "";
    if (hasSubject && !subject.trim()) {
      throw validationError({
        subject: [row.channel === "push" ? "Write a title for the notification." : "Write a subject for the email."],
      });
    }

    const updated = tx
      .update(notificationTemplates)
      .set({
        subject,
        body: input.body ?? row.body,
        isActive: input.isActive ?? row.isActive,
        updatedBy: actor.id,
        updatedAt: now,
      })
      .where(eq(notificationTemplates.id, id))
      .returning()
      .get();
    if (!updated) throw notFound("That message template was not found.");

    logActivity(
      tx,
      actor,
      {
        action: "notification_template.update",
        entityType: "notification_template",
        entityId: `${row.event}:${row.channel}`,
        meta: { changed: Object.keys(input), isActive: updated.isActive },
        ipAddress: meta.ipAddress,
      },
      now,
    );
    if (row.channel === "whatsapp") queueWhatsAppTemplates(tx);
    return toDTO(updated);
  });
}

/** The saved template, or the default when its row is missing (e.g. an unseeded database). */
export function resolveTemplate(conn: Conn, event: NotificationEvent, channel: NotificationChannel) {
  const row = conn
    .select()
    .from(notificationTemplates)
    .where(and(eq(notificationTemplates.event, event), eq(notificationTemplates.channel, channel)))
    .get();
  return row ? { subject: row.subject, body: row.body, isActive: row.isActive } : { ...DEFAULT_TEMPLATES[event][channel], isActive: true };
}

/** New wording has to be approved by WhatsApp before it can be used, so it is sent there at once. */
export function queueWhatsAppTemplates(conn: Conn): void {
  if (!getSetting(conn, "whatsapp.enabled")) return;
  void getQueue().enqueue("whatsapp.create_templates", {}).catch(() => {});
  drainSoon();
}

export interface NotifiableOrder {
  id?: number;
  userId?: string | null;
  orderNumber: string;
  customerName: string;
  phone: string;
  email: string | null;
  grandTotal: number;
}

export function orderVars(conn: Conn, order: NotifiableOrder): NotificationVars {
  return {
    customer_name: order.customerName,
    order_number: order.orderNumber,
    order_total: formatPKR(order.grandTotal),
    order_url: `${env().appUrl.replace(/\/$/, "")}/orders/track?number=${encodeURIComponent(order.orderNumber)}`,
    store_name: getSetting(conn, "store.name"),
  };
}

/**
 * Queues one message per active channel for the event a status sends (WhatsApp always, email when the
 * order has an address, and browser push for any subscribed browser linked to the order/customer).
 * Call inside the transaction that changes the status: the job rows commit or roll back with it.
 */
export function notifyOrderStatus(conn: Conn, order: NotifiableOrder, status: OrderStatus): number {
  const event = STATUS_EVENT[status];
  if (!event) return 0;
  const vars = orderVars(conn, order);
  const queue = getQueue();
  let queued = 0;

  for (const channel of NOTIFICATION_CHANNELS) {
    if (channel === "push") {
      if (!getSetting(conn, "push.enabled")) continue;
      const template = resolveTemplate(conn, event, "push");
      if (!template.isActive) continue;
      const subs = findOrderPushSubscriptions(conn, { id: order.id, userId: order.userId });
      if (subs.length === 0) continue;
      const title = renderTemplate(template.subject, vars).replace(/[\r\n]+/g, " ").trim();
      const body = renderTemplate(template.body, vars);
      const url = `/orders/${encodeURIComponent(order.orderNumber)}`;
      for (const sub of subs) {
        const payload: NotifySendPayload = {
          channel: "push",
          event,
          to: String(sub.id),
          subscriptionId: sub.id,
          subject: title,
          body,
          url,
          template: event,
          params: vars,
        };
        void queue.enqueue<NotifySendPayload>("notify.send", payload).catch(() => {});
        queued += 1;
      }
      continue;
    }

    const to = channel === "whatsapp" ? order.phone : order.email;
    if (!to) continue;
    const template = resolveTemplate(conn, event, channel);
    if (!template.isActive) continue;
    const payload: NotifySendPayload = {
      channel,
      event,
      to,
      body: renderTemplate(template.body, vars),
      ...(channel === "email" ? { subject: renderTemplate(template.subject, vars).replace(/[\r\n]+/g, " ").trim() } : {}),
      template: event,
      params: vars,
    };
    // SqliteQueue.enqueue inserts synchronously, so the row belongs to the caller's transaction.
    void queue.enqueue<NotifySendPayload>("notify.send", payload).catch(() => {});
    queued += 1;
  }
  if (queued) drainSoon();
  return queued;
}
