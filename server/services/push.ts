import { count, eq } from "drizzle-orm";
import type { AdminPushDTO, PublicPushConfig, PushSubscribeRequest } from "@/shared/push";
import type { Conn, DB } from "../db/client";
import { orderPushSubscriptions, pushSubscriptions, settings } from "../db/schema";
import { decryptSecret, encryptSecret } from "../lib/crypto";
import { conflict, validationError } from "../lib/errors";
import {
  generateVapidKeyPair,
  parseSubscriptionKeys,
  sendWebPush,
  type VapidKeyPair,
  type WebPushMessage,
  type WebPushSubscriptionTarget,
} from "../notify/web-push";
import { logActivity, type Actor } from "./activity-log";
import { getSetting, setSettings } from "./settings";

const PUBLIC_KEY_SETTING = "push.vapid_public_key";
const PRIVATE_KEY_SETTING = "push.vapid_private_jwk";

export interface PushProvider {
  send(
    sub: WebPushSubscriptionTarget,
    msg: WebPushMessage,
    vapid: VapidKeyPair & { subject: string },
  ): Promise<{ ok: true } | { gone: true }>;
}

let customPushProvider: PushProvider | undefined;
let cachedVapid: VapidKeyPair | undefined;

export function setPushProvider(provider: PushProvider | undefined): void {
  customPushProvider = provider;
}

export function resetVapidCache(): void {
  cachedVapid = undefined;
}

function readStoredVapidKeys(conn: Conn): VapidKeyPair | null {
  const pubRow = conn.select().from(settings).where(eq(settings.key, PUBLIC_KEY_SETTING)).get();
  const privRow = conn.select().from(settings).where(eq(settings.key, PRIVATE_KEY_SETTING)).get();
  if (typeof pubRow?.value !== "string" || typeof privRow?.value !== "string") return null;
  try {
    const privateJwk = JSON.parse(decryptSecret(privRow.value)) as JsonWebKey;
    if (!privateJwk || typeof privateJwk !== "object" || privateJwk.kty !== "EC") return null;
    return { publicKey: pubRow.value, privateJwk };
  } catch {
    return null;
  }
}

/** Loads or lazily generates the store's ECDSA P-256 VAPID keypair (private JWK encrypted at rest). */
export async function ensureVapidKeys(conn: Conn, now = Date.now()): Promise<VapidKeyPair> {
  if (cachedVapid) return cachedVapid;
  const existing = readStoredVapidKeys(conn);
  if (existing) {
    cachedVapid = existing;
    return existing;
  }
  const generated = await generateVapidKeyPair();
  const encryptedPrivate = encryptSecret(JSON.stringify(generated.privateJwk));

  conn
    .insert(settings)
    .values({
      key: PUBLIC_KEY_SETTING,
      value: generated.publicKey,
      isSecret: false,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value: generated.publicKey, isSecret: false, updatedAt: now },
    })
    .run();

  conn
    .insert(settings)
    .values({
      key: PRIVATE_KEY_SETTING,
      value: encryptedPrivate,
      isSecret: true,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value: encryptedPrivate, isSecret: true, updatedAt: now },
    })
    .run();

  cachedVapid = generated;
  return generated;
}

export async function getPublicPushConfig(db: DB): Promise<PublicPushConfig> {
  const enabled = getSetting(db, "push.enabled");
  if (!enabled) return { enabled: false, vapidPublicKey: null };
  const keys = await ensureVapidKeys(db);
  return { enabled: true, vapidPublicKey: keys.publicKey };
}

export function upsertPushSubscription(
  db: DB,
  input: PushSubscribeRequest,
  ctx: {
    userId?: string | null;
    linkedOrder?: { id: number; phone: string } | null;
    userAgent?: string | null;
    now?: number;
  } = {},
): { id: number; linkedOrderId: number | null } {
  const { endpoint, keys } = input.subscription;
  try {
    parseSubscriptionKeys(keys.p256dh, keys.auth);
  } catch {
    throw validationError({ subscription: ["Invalid browser push subscription keys."] });
  }

  const now = ctx.now ?? Date.now();
  return db.transaction((tx) => {
    const existing = tx.select().from(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint)).get();
    const nextUserId = ctx.userId ?? existing?.userId ?? null;
    const nextPhone = ctx.linkedOrder?.phone ?? existing?.phone ?? null;
    const nextUa = ctx.userAgent ? ctx.userAgent.slice(0, 300) : (existing?.userAgent ?? null);

    let subId: number;
    if (existing) {
      tx.update(pushSubscriptions)
        .set({
          p256dh: keys.p256dh,
          auth: keys.auth,
          userId: nextUserId,
          phone: nextPhone,
          userAgent: nextUa,
          updatedAt: now,
        })
        .where(eq(pushSubscriptions.id, existing.id))
        .run();
      subId = existing.id;
    } else {
      const inserted = tx
        .insert(pushSubscriptions)
        .values({
          endpoint,
          p256dh: keys.p256dh,
          auth: keys.auth,
          userId: nextUserId,
          phone: nextPhone,
          userAgent: nextUa,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: pushSubscriptions.id })
        .get();
      subId = inserted.id;
    }

    if (ctx.linkedOrder) {
      tx.insert(orderPushSubscriptions)
        .values({ orderId: ctx.linkedOrder.id, subscriptionId: subId, createdAt: now })
        .onConflictDoNothing()
        .run();
    }
    return { id: subId, linkedOrderId: ctx.linkedOrder?.id ?? null };
  });
}

/** Links an existing browser subscription endpoint to a newly placed order inside the checkout transaction. */
export function linkEndpointToOrder(
  conn: Conn,
  endpoint: string,
  orderId: number,
  phone?: string | null,
  userId?: string | null,
  now = Date.now(),
): boolean {
  const sub = conn.select().from(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint)).get();
  if (!sub) return false;
  conn
    .insert(orderPushSubscriptions)
    .values({ orderId, subscriptionId: sub.id, createdAt: now })
    .onConflictDoNothing()
    .run();
  if ((phone && phone !== sub.phone) || (userId && userId !== sub.userId)) {
    conn
      .update(pushSubscriptions)
      .set({
        phone: phone ?? sub.phone,
        userId: userId ?? sub.userId,
        updatedAt: now,
      })
      .where(eq(pushSubscriptions.id, sub.id))
      .run();
  }
  return true;
}

export function removePushSubscription(db: DB, endpoint: string): void {
  db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint)).run();
}

export function findOrderPushSubscriptions(
  conn: Conn,
  order: { id?: number; userId?: string | null },
): Array<{ id: number; endpoint: string; p256dh: string; auth: string }> {
  const byId = new Map<number, { id: number; endpoint: string; p256dh: string; auth: string }>();
  if (order.id) {
    const linked = conn
      .select({
        id: pushSubscriptions.id,
        endpoint: pushSubscriptions.endpoint,
        p256dh: pushSubscriptions.p256dh,
        auth: pushSubscriptions.auth,
      })
      .from(orderPushSubscriptions)
      .innerJoin(pushSubscriptions, eq(pushSubscriptions.id, orderPushSubscriptions.subscriptionId))
      .where(eq(orderPushSubscriptions.orderId, order.id))
      .all();
    for (const row of linked) byId.set(row.id, row);
  }
  if (order.userId) {
    const owned = conn
      .select({
        id: pushSubscriptions.id,
        endpoint: pushSubscriptions.endpoint,
        p256dh: pushSubscriptions.p256dh,
        auth: pushSubscriptions.auth,
      })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, order.userId))
      .all();
    for (const row of owned) byId.set(row.id, row);
  }
  return [...byId.values()];
}

function vapidSubject(db: Conn): string {
  const storeEmail = getSetting(db, "store.email");
  return storeEmail ? `mailto:${storeEmail}` : "mailto:info@totbay.com";
}

export async function sendPushToSubscription(
  db: DB,
  subscriptionId: number,
  msg: WebPushMessage,
): Promise<"sent" | "gone" | "missing"> {
  const sub = db.select().from(pushSubscriptions).where(eq(pushSubscriptions.id, subscriptionId)).get();
  if (!sub) return "missing";
  const keys = await ensureVapidKeys(db);
  const sender = customPushProvider
    ? customPushProvider.send.bind(customPushProvider)
    : sendWebPush;
  const result = await sender(
    { endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth },
    msg,
    { ...keys, subject: vapidSubject(db) },
  );
  if ("gone" in result) {
    db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id)).run();
    return "gone";
  }
  db.update(pushSubscriptions)
    .set({ lastSuccessAt: Date.now() })
    .where(eq(pushSubscriptions.id, sub.id))
    .run();
  return "sent";
}

export async function getAdminPush(db: DB): Promise<AdminPushDTO> {
  const keys = await ensureVapidKeys(db);
  const subscriberCount = Number(db.select({ n: count() }).from(pushSubscriptions).get()?.n ?? 0);
  return {
    enabled: getSetting(db, "push.enabled"),
    configured: Boolean(keys.publicKey),
    subscriberCount,
    vapidPublicKey: keys.publicKey,
  };
}

export async function switchPush(
  db: DB,
  actor: Actor,
  enabled: boolean,
  meta: { ipAddress?: string | null } = {},
): Promise<AdminPushDTO> {
  const now = Date.now();
  db.transaction((tx) => {
    setSettings(tx, { "push.enabled": enabled }, { updatedBy: actor.id, now });
    logActivity(
      tx,
      actor,
      {
        action: "settings.push.switch",
        entityType: "settings",
        entityId: "push",
        meta: { enabled },
        ipAddress: meta.ipAddress,
      },
      now,
    );
  });
  return getAdminPush(db);
}

export async function sendAdminTestPush(
  db: DB,
  actor: Actor,
  endpoint?: string,
  meta: { ipAddress?: string | null } = {},
): Promise<{ sent: number }> {
  const targets = endpoint
    ? db.select().from(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint)).all()
    : db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, actor.id)).all();
  if (targets.length === 0) {
    throw conflict("PUSH_NOT_SUBSCRIBED", "Allow browser notifications on this device first, then send a test.");
  }

  const storeName = getSetting(db, "store.name");
  const msg: WebPushMessage = {
    title: `${storeName} — Test Notification`,
    body: "Browser push notifications are live and working for your store.",
    url: "/admin/settings/notifications",
    tag: "totbay-push-test",
  };

  let sent = 0;
  for (const sub of targets) {
    const outcome = await sendPushToSubscription(db, sub.id, msg);
    if (outcome === "sent") sent += 1;
  }
  if (sent === 0) {
    throw conflict("PUSH_NOT_SUBSCRIBED", "Your browser subscription expired. Allow notifications again and retry.");
  }

  logActivity(db, actor, {
    action: "settings.push.test",
    entityType: "settings",
    entityId: "push",
    meta: { sent },
    ipAddress: meta.ipAddress,
  });
  return { sent };
}
