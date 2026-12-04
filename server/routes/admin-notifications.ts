import { Hono } from "hono";
import { z } from "zod";
import { notificationTemplateUpdateSchema } from "@/shared/notifications";
import { requireAdmin, requestIp, type AdminEnv } from "../auth/middleware";
import { getDb } from "../db/client";
import { validate } from "../lib/validate";
import {
  getNotificationTemplate,
  listNotificationTemplates,
  updateNotificationTemplate,
} from "../services/notifications";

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
  );
