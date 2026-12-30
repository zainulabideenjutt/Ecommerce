import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import {
  cityPatchSchema,
  deliverySettingsPatchSchema,
  faqInputSchema,
  pageInputSchema,
  pagePreviewSchema,
  storeSettingsPatchSchema,
} from "@/shared/content";
import { UPLOAD_MAX_BYTES } from "@/shared/images";
import { requireAdmin, requirePermission, requestIp, type AdminEnv } from "../auth/middleware";
import { getDb } from "../db/client";
import { AppError, validationError } from "../lib/errors";
import { validate } from "../lib/validate";
import * as contact from "../services/contact";
import * as faqs from "../services/faqs";
import type { UploadFile } from "../services/images";
import { logActivity } from "../services/activity-log";
import { getMetaCapiStatus, sendMetaCapiTestEvent } from "../services/meta-capi";
import * as pages from "../services/pages";
import { siteUrl } from "../services/seo";
import * as settings from "../services/store-settings";
import * as delivery from "../services/delivery";
import { deliveryZoneSchema, deliveryZoneUpdateSchema } from "@/shared/delivery";

// /api/admin content and settings (FR-11.1, FR-A6.1–A6.3). Mounted inside adminRoutes; Admin only.
const idParam = validate("param", z.object({ id: z.coerce.number().int().positive() }));
const faqPatchSchema = z.object({ ...faqInputSchema.shape, isActive: z.boolean() }).partial();

const uploadLimit = bodyLimit({
  maxSize: UPLOAD_MAX_BYTES + 1024 * 1024,
  onError: () => {
    throw new AppError(413, "UPLOAD_TOO_LARGE", "This photo is too large to upload.");
  },
});

async function readFile(c: Context): Promise<UploadFile> {
  const body = await c.req.parseBody().catch(() => {
    throw validationError({ file: ["Choose a photo to upload."] });
  });
  const file = body.file;
  if (!(file instanceof File)) throw validationError({ file: ["Choose a photo to upload."] });
  return { name: file.name || "logo", data: new Uint8Array(await file.arrayBuffer()) };
}

export const adminContentRoutes = new Hono<AdminEnv>()
  // Pages
  .get("/pages", requirePermission("content.pages"), (c) => c.json({ pages: pages.listPages(getDb()) }, 200))
  .get("/pages/:id", requirePermission("content.pages"), idParam, (c) => c.json(pages.getPage(getDb(), c.req.valid("param").id), 200))
  .post("/pages", requirePermission("content.pages"), validate("json", pageInputSchema), (c) =>
    c.json(pages.createPage(getDb(), c.get("staff"), c.req.valid("json"), { ipAddress: requestIp(c) }), 201),
  )
  // Read-only: cleans a draft for the editor's live preview.
  .post("/pages/preview", requirePermission("content.pages"), validate("json", pagePreviewSchema), (c) =>
    c.json(pages.previewPageBody(c.req.valid("json").bodyHtml), 200),
  )
  .patch("/pages/:id", requirePermission("content.pages"), idParam, validate("json", pageInputSchema), (c) =>
    c.json(pages.updatePage(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("json"), { ipAddress: requestIp(c) }), 200),
  )
  .delete("/pages/:id", requirePermission("content.pages"), idParam, (c) => {
    pages.deletePage(getDb(), c.get("staff"), c.req.valid("param").id, { ipAddress: requestIp(c) });
    return c.body(null, 204);
  })

  // FAQs
  .get("/faqs", requirePermission("content.pages"), (c) => c.json({ faqs: faqs.listFaqs(getDb()) }, 200))
  .patch("/faqs/order", requirePermission("content.pages"), validate("json", z.object({ ids: z.array(z.number().int().positive()).max(500) })), (c) =>
    c.json({ faqs: faqs.reorderFaqs(getDb(), c.get("staff"), c.req.valid("json").ids, { ipAddress: requestIp(c) }) }, 200),
  )
  .get("/faqs/:id", requirePermission("content.pages"), idParam, (c) => c.json(faqs.getFaq(getDb(), c.req.valid("param").id), 200))
  .post("/faqs", requirePermission("content.pages"), validate("json", faqInputSchema), (c) =>
    c.json(faqs.createFaq(getDb(), c.get("staff"), c.req.valid("json"), { ipAddress: requestIp(c) }), 201),
  )
  .patch("/faqs/:id", requirePermission("content.pages"), idParam, validate("json", faqPatchSchema), (c) =>
    c.json(faqs.updateFaq(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("json"), { ipAddress: requestIp(c) }), 200),
  )
  .delete("/faqs/:id", requirePermission("content.pages"), idParam, (c) => {
    faqs.deleteFaq(getDb(), c.get("staff"), c.req.valid("param").id, { ipAddress: requestIp(c) });
    return c.body(null, 204);
  })

  // Contact messages
  .get(
    "/contact-messages",
    requirePermission("content.messages"),
    validate(
      "query",
      z.object({
        unread: z.enum(["1", "true", "0", "false"]).optional(),
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(100).default(20),
      }),
    ),
    (c) => {
      const q = c.req.valid("query");
      return c.json(contact.listContactMessages(getDb(), { unread: q.unread === "1" || q.unread === "true", page: q.page, pageSize: q.pageSize }), 200);
    },
  )
  .patch("/contact-messages/:id", requirePermission("content.messages"), idParam, validate("json", z.object({ isRead: z.boolean() })), (c) =>
    c.json(
      contact.setContactMessageRead(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("json").isRead, { ipAddress: requestIp(c) }),
      200,
    ),
  )
  .delete("/contact-messages/:id", requirePermission("content.messages"), idParam, (c) => {
    contact.deleteContactMessage(getDb(), c.get("staff"), c.req.valid("param").id, { ipAddress: requestIp(c) });
    return c.body(null, 204);
  })

  // Store and delivery settings, cities
  .get("/settings/store", requireAdmin, (c) => c.json(settings.getStoreSettings(getDb()), 200))
  .patch("/settings/store", requireAdmin, validate("json", storeSettingsPatchSchema), (c) =>
    c.json(settings.updateStoreSettings(getDb(), c.get("staff"), c.req.valid("json"), { ipAddress: requestIp(c) }), 200),
  )
  .get("/settings/store/meta-capi-status", requireAdmin, (c) => c.json(getMetaCapiStatus(getDb()), 200))
  .post("/settings/store/meta-capi-test", requireAdmin, async (c) => {
    const db = getDb();
    const ip = requestIp(c);
    const result = await sendMetaCapiTestEvent(db, {
      ipAddress: ip,
      userAgent: c.req.header("user-agent") ?? null,
      eventSourceUrl: siteUrl(),
    });
    logActivity(db, c.get("staff"), {
      action: "settings.meta_capi_test",
      entityType: "settings",
      meta: { ok: result.ok, httpStatus: result.httpStatus, testMode: result.testMode },
      ipAddress: ip,
    });
    return c.json(result, 200);
  })
  .post("/settings/store/logo", requireAdmin, uploadLimit, async (c) => {
    const file = await readFile(c);
    return c.json(await settings.setStoreLogo(getDb(), c.get("staff"), file, { ipAddress: requestIp(c) }), 200);
  })
  .delete("/settings/store/logo", requireAdmin, async (c) =>
    c.json(await settings.removeStoreLogo(getDb(), c.get("staff"), { ipAddress: requestIp(c) }), 200),
  )
  .get("/settings/delivery", requireAdmin, (c) => c.json(settings.getDeliverySettings(getDb()), 200))
  .patch("/settings/delivery", requireAdmin, validate("json", deliverySettingsPatchSchema), (c) =>
    c.json(settings.updateDeliverySettings(getDb(), c.get("staff"), c.req.valid("json"), { ipAddress: requestIp(c) }), 200),
  )
  // Delivery zones (FR-S.1, FR-A6.3)
  .get("/delivery-zones", requireAdmin, (c) => c.json({ zones: delivery.listDeliveryZones(getDb()) }, 200))
  .get("/delivery-zones/:id", requireAdmin, idParam, (c) => c.json(delivery.getDeliveryZone(getDb(), c.req.valid("param").id), 200))
  .post("/delivery-zones", requireAdmin, validate("json", deliveryZoneSchema), (c) =>
    c.json(delivery.createDeliveryZone(getDb(), c.get("staff"), c.req.valid("json"), { ipAddress: requestIp(c) }), 201),
  )
  .patch("/delivery-zones/:id", requireAdmin, idParam, validate("json", deliveryZoneUpdateSchema), (c) =>
    c.json(delivery.updateDeliveryZone(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("json"), { ipAddress: requestIp(c) }), 200),
  )
  .delete("/delivery-zones/:id", requireAdmin, idParam, (c) => {
    delivery.deleteDeliveryZone(getDb(), c.get("staff"), c.req.valid("param").id, { ipAddress: requestIp(c) });
    return c.body(null, 204);
  })
  .get("/cities", requireAdmin, (c) => c.json({ cities: settings.listAdminCities(getDb()) }, 200))
  .patch("/cities/:id", requireAdmin, idParam, validate("json", cityPatchSchema), (c) =>
    c.json(settings.updateCity(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("json"), { ipAddress: requestIp(c) }), 200),
  );
