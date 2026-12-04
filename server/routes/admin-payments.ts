import { Hono } from "hono";
import { paymentSettingsUpdateSchema } from "@/shared/payments";
import { requireAdmin, requestIp, type AdminEnv } from "../auth/middleware";
import { getDb } from "../db/client";
import { validate } from "../lib/validate";
import { getAdminPaymentSettings, updateAdminPaymentSettings } from "../services/payment-settings";

// Mounted at "/" inside adminRoutes. FR-A8.1 / NFR-8: Payment credentials are Admin-only.
export const adminPaymentRoutes = new Hono<AdminEnv>()
  .get("/settings/payments", requireAdmin, (c) => c.json(getAdminPaymentSettings(getDb()), 200))
  .put("/settings/payments", requireAdmin, validate("json", paymentSettingsUpdateSchema), (c) =>
    c.json(
      updateAdminPaymentSettings(getDb(), c.get("staff"), c.req.valid("json"), {
        ipAddress: requestIp(c),
      }),
      200,
    ),
  )
  .patch("/settings/payments", requireAdmin, validate("json", paymentSettingsUpdateSchema), (c) =>
    c.json(
      updateAdminPaymentSettings(getDb(), c.get("staff"), c.req.valid("json"), {
        ipAddress: requestIp(c),
      }),
      200,
    ),
  );
