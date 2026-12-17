import { Hono } from "hono";
import { z } from "zod";
import { notificationTemplateUpdateSchema } from "@/shared/notifications";
import { pushSwitchSchema, pushTestRequestSchema } from "@/shared/push";
import { whatsappConnectionSchema, whatsappSwitchSchema, whatsappTestSchema } from "@/shared/whatsapp";
import { requireAdmin, requestIp, type AdminEnv } from "../auth/middleware";
import { getDb } from "../db/client";
import { rateLimit } from "../lib/rate-limit";
import { validate } from "../lib/validate";
import {
  getNotificationTemplate,
  listNotificationTemplates,
  updateNotificationTemplate,
} from "../services/notifications";
import { getAdminPush, sendAdminTestPush, switchPush } from "../services/push";
import {
  connectWhatsApp,
  getAdminWhatsApp,
  getTestMessage,
  refreshTemplates,
  sendTestMessage,
  submitTemplates,
  switchWhatsApp,
} from "../services/whatsapp-settings";

const idParam = z.object({ id: z.coerce.number().int().positive() });

// Mounted at "/" inside adminRoutes. FR-A6.5: order message templates, Admin only (docs/PLAN.md).
export const adminNotificationRoutes = new Hono<AdminEnv>()
  .get("/notification-templates", requireAdmin, (c) => c.json({ templates: listNotificationTemplates(getDb()) }, 200))
  .get("/notification-templates/:id", requireAdmin, validate("param", idParam), (c) =>
    c.json({ template: getNotificationTemplate(getDb(), c.req.valid("param").id) }, 200),
  )
  .patch(
    "/notification-templates/:id",
    requireAdmin,
    validate("param", idParam),
    validate("json", notificationTemplateUpdateSchema),
    (c) =>
      c.json(
        {
          template: updateNotificationTemplate(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("json"), {
            ipAddress: requestIp(c),
          }),
        },
        200,
      ),
  )

  // FR-10.1, D7: the WhatsApp Business connection. The access token is write-only.
  .get("/whatsapp", requireAdmin, (c) => c.json(getAdminWhatsApp(getDb()), 200))
  .patch("/whatsapp", requireAdmin, validate("json", whatsappSwitchSchema), (c) =>
    c.json(switchWhatsApp(getDb(), c.get("staff"), c.req.valid("json").enabled, { ipAddress: requestIp(c) }), 200),
  )
  .put("/whatsapp/connection", requireAdmin, validate("json", whatsappConnectionSchema), async (c) =>
    c.json(await connectWhatsApp(getDb(), c.get("staff"), c.req.valid("json"), { ipAddress: requestIp(c) }), 200),
  )
  .post("/whatsapp/templates", requireAdmin, async (c) =>
    c.json(await submitTemplates(getDb(), c.get("staff"), { ipAddress: requestIp(c) }), 200),
  )
  .post("/whatsapp/templates/refresh", requireAdmin, async (c) => c.json(await refreshTemplates(getDb()), 200))
  .post(
    "/whatsapp/test",
    requireAdmin,
    rateLimit({ name: "whatsapp-test", limit: 10, windowMs: 10 * 60 * 1000 }),
    validate("json", whatsappTestSchema),
    async (c) =>
      c.json({ id: await sendTestMessage(getDb(), c.get("staff"), c.req.valid("json").phone, { ipAddress: requestIp(c) }) }, 202),
  )
  .get("/whatsapp/test/:id", requireAdmin, validate("param", idParam), (c) =>
    c.json(getTestMessage(getDb(), c.req.valid("param").id), 200),
  )

  // Native Web Push controls + live browser test.
  .get("/push", requireAdmin, async (c) => c.json(await getAdminPush(getDb()), 200))
  .patch("/push", requireAdmin, validate("json", pushSwitchSchema), async (c) =>
    c.json(await switchPush(getDb(), c.get("staff"), c.req.valid("json").enabled, { ipAddress: requestIp(c) }), 200),
  )
  .post(
    "/push/test",
    requireAdmin,
    rateLimit({ name: "push-test", limit: 10, windowMs: 10 * 60 * 1000 }),
    validate("json", pushTestRequestSchema),
    async (c) =>
      c.json(
        await sendAdminTestPush(getDb(), c.get("staff"), c.req.valid("json").endpoint, { ipAddress: requestIp(c) }),
        200,
      ),
  );
