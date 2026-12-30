import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { UPLOAD_MAX_BYTES } from "@/shared/images";
import {
  bannerImageSlotQuerySchema,
  bannerInputSchema,
  bannerOrderSchema,
  bannerUpdateSchema,
  homeSectionsUpdateSchema,
} from "@/shared/storefront";
import { requestIp, requirePermission, type AdminEnv } from "../auth/middleware";
import { getDb } from "../db/client";
import { AppError, validationError } from "../lib/errors";
import { validate } from "../lib/validate";
import * as home from "../services/home";
import * as images from "../services/images";

// /api/admin home content routes (FR-A5.2). Mounted inside adminRoutes, so a
// signed-in Admin/Staff is already required. FR-A8.3: needs "Banners & home sections".
const canRead = requirePermission("marketing.storefront");
const canEdit = requirePermission("marketing.storefront");
const idParam = validate("param", z.object({ id: z.coerce.number().int().positive() }));
const slotQuery = validate("query", bannerImageSlotQuerySchema);

const uploadLimit = bodyLimit({
  maxSize: UPLOAD_MAX_BYTES + 1024 * 1024,
  onError: () => {
    throw new AppError(413, "UPLOAD_TOO_LARGE", "This photo is too large to upload.");
  },
});

async function readSingleFile(c: Context): Promise<images.UploadFile> {
  const body = await c.req.parseBody({ all: true }).catch(() => {
    throw validationError({ file: ["Choose a photo to upload."] });
  });
  const raw = body.file;
  const list = (Array.isArray(raw) ? raw : raw === undefined ? [] : [raw]).filter((v): v is File => typeof v !== "string");
  const file = list[0];
  if (!file) throw validationError({ file: ["Choose a photo to upload."] });
  const variants: Record<number, Uint8Array> = {};
  for (const [key, val] of Object.entries(body)) {
    const m = /^variant_(\d+)$/.exec(key);
    if (!m) continue;
    const width = Number(m[1]);
    const vFile = (Array.isArray(val) ? val[0] : val) as File | string | undefined;
    if (vFile && typeof vFile !== "string" && Number.isInteger(width) && width > 0) {
      variants[width] = new Uint8Array(await vFile.arrayBuffer());
    }
  }
  return {
    name: file.name || "banner",
    data: new Uint8Array(await file.arrayBuffer()),
    ...(Object.keys(variants).length > 0 ? { variants } : {}),
  };
}

export const adminHomeRoutes = new Hono<AdminEnv>()
  // Banners
  .get("/banners", canRead, (c) => c.json({ banners: home.listBanners(getDb()) }, 200))
  .post("/banners", canEdit, validate("json", bannerInputSchema), (c) =>
    c.json(home.createBanner(getDb(), c.get("staff"), c.req.valid("json"), { ipAddress: requestIp(c) }), 201),
  )
  .patch("/banners/order", canEdit, validate("json", bannerOrderSchema), (c) =>
    c.json({ banners: home.reorderBanners(getDb(), c.get("staff"), c.req.valid("json").ids, { ipAddress: requestIp(c) }) }, 200),
  )
  .get("/banners/:id", canRead, idParam, (c) => c.json(home.getBanner(getDb(), c.req.valid("param").id), 200))
  .patch("/banners/:id", canEdit, idParam, validate("json", bannerUpdateSchema), (c) =>
    c.json(
      home.updateBanner(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("json"), { ipAddress: requestIp(c) }),
      200,
    ),
  )
  .delete("/banners/:id", canEdit, idParam, async (c) => {
    await home.deleteBanner(getDb(), c.get("staff"), c.req.valid("param").id, { ipAddress: requestIp(c) });
    return c.body(null, 204);
  })
  .post("/banners/:id/image", canEdit, idParam, slotQuery, uploadLimit, async (c) => {
    const file = await readSingleFile(c);
    await images.setBannerImage(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("query").slot, file, {
      ipAddress: requestIp(c),
    });
    return c.json({ status: "processing" as const }, 202);
  })
  .delete("/banners/:id/image", canEdit, idParam, slotQuery, async (c) => {
    await images.removeBannerImage(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("query").slot, {
      ipAddress: requestIp(c),
    });
    return c.body(null, 204);
  })

  // Home page sections
  .get("/home-sections", canRead, (c) => c.json({ sections: home.listHomeSections(getDb()) }, 200))
  .patch("/home-sections", canEdit, validate("json", homeSectionsUpdateSchema), (c) =>
    c.json({ sections: home.updateHomeSections(getDb(), c.get("staff"), c.req.valid("json"), { ipAddress: requestIp(c) }) }, 200),
  );
