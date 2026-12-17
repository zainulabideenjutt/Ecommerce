import { Hono } from "hono";
import { ORDER_TOKEN_HEADER } from "@/shared/orders";
import { pushSubscribeRequestSchema, pushUnsubscribeRequestSchema } from "@/shared/push";
import { getUserFromHeaders } from "../auth/middleware";
import { getDb } from "../db/client";
import { rateLimit } from "../lib/rate-limit";
import { validate } from "../lib/validate";
import { getOrderForViewer } from "../services/orders";
import { getPublicPushConfig, removePushSubscription, upsertPushSubscription } from "../services/push";

const TEN_MINUTES = 10 * 60 * 1000;
const ICON_PNG_BASE64 = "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";
const PUSH_ICON_BYTES = Uint8Array.from(atob(ICON_PNG_BASE64), (c) => c.charCodeAt(0));

// Mounted at "/push" in server/app.ts: public VAPID config + browser subscription management.
export const pushRoutes = new Hono()
  .get("/icon.png", (c) =>
    c.body(new Uint8Array(PUSH_ICON_BYTES), 200, {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=86400",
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
