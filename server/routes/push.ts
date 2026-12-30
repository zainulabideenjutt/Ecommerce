import { Hono } from "hono";
import { base64ToBytes, ICON_192_BASE64, ICON_512_BASE64, ICON_MASKABLE_512_BASE64 } from "@/shared/brand-icons";
import { ORDER_TOKEN_HEADER } from "@/shared/orders";
import { pushSubscribeRequestSchema, pushUnsubscribeRequestSchema } from "@/shared/push";
import { getUserFromHeaders } from "../auth/middleware";
import { getDb } from "../db/client";
import { rateLimit } from "../lib/rate-limit";
import { validate } from "../lib/validate";
import { getOrderForViewer } from "../services/orders";
import { getPublicPushConfig, removePushSubscription, upsertPushSubscription } from "../services/push";

const TEN_MINUTES = 10 * 60 * 1000;
const PUSH_ICON_BYTES = base64ToBytes(ICON_192_BASE64);
const PUSH_ICON_512_BYTES = base64ToBytes(ICON_512_BASE64);
const PUSH_ICON_MASKABLE_512_BYTES = base64ToBytes(ICON_MASKABLE_512_BASE64);

// Mounted at "/push" in server/app.ts: public VAPID config + browser subscription management.
export const pushRoutes = new Hono()
  .get("/icon.png", (c) =>
    c.body(PUSH_ICON_BYTES, 200, {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    }),
  )
  .get("/icon-512.png", (c) =>
    c.body(PUSH_ICON_512_BYTES, 200, {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    }),
  )
  .get("/icon-maskable-512.png", (c) =>
    c.body(PUSH_ICON_MASKABLE_512_BYTES, 200, {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    }),
  )
  .get("/config", async (c) => {
    c.header("Cache-Control", "public, max-age=60");
    return c.json(await getPublicPushConfig(getDb()), 200);
  })
  .post(
    "/subscribe",
    rateLimit({ name: "push-sub", limit: 30, windowMs: TEN_MINUTES }),
    validate("json", pushSubscribeRequestSchema),
    async (c) => {
      const db = getDb();
      const input = c.req.valid("json");
      const user = await getUserFromHeaders(c.req.raw.headers);
      const guestToken = input.orderToken ?? c.req.header(ORDER_TOKEN_HEADER) ?? null;
      const linkedOrder = input.orderNumber
        ? getOrderForViewer(db, input.orderNumber, { token: guestToken, user })
        : null;

      const result = upsertPushSubscription(db, input, {
        userId: user?.id ?? null,
        linkedOrder: linkedOrder ? { id: linkedOrder.id, phone: linkedOrder.phone } : null,
        userAgent: c.req.header("user-agent") ?? null,
      });
      return c.json({ ok: true, id: result.id, linkedOrder: result.linkedOrderId !== null }, 200);
    },
  )
  .post(
    "/unsubscribe",
    rateLimit({ name: "push-unsub", limit: 30, windowMs: TEN_MINUTES }),
    validate("json", pushUnsubscribeRequestSchema),
    (c) => {
      removePushSubscription(getDb(), c.req.valid("json").endpoint);
      return c.json({ unsubscribed: true }, 200);
    },
  );
