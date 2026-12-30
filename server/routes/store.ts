import { Hono } from "hono";
import { metaCapiEventRequestSchema } from "@/shared/analytics";
import { getUserFromHeaders } from "../auth/middleware";
import { getDb } from "../db/client";
import { clientIpFromHeaders } from "../lib/client-ip";
import { rateLimit } from "../lib/rate-limit";
import { validate } from "../lib/validate";
import { enqueueStorefrontCapiEvent, extractMetaCookies } from "../services/meta-capi";
import { listStoreCities } from "../services/orders";
import { getPublicStoreConfig } from "../services/store-config";

// GET /api/store/config — public store settings for the storefront (FR-1.3, FR-1.4, FR-S.3).
// GET /api/store/cities — active cities for checkout, sorted (FR-6).
// POST /api/store/meta-capi — browser-triggered funnel CAPI relay (PageView, ViewContent,
// AddToCart, InitiateCheckout, Contact). Purchase is intentionally server-only (NFR-15).
export const storeRoutes = new Hono()
  .get("/config", (c) => {
    c.header("Cache-Control", "public, max-age=60");
    return c.json(getPublicStoreConfig(getDb()), 200);
  })
  .get("/cities", (c) => {
    c.header("Cache-Control", "public, max-age=60");
    return c.json(listStoreCities(getDb()), 200);
  })
  .post(
    "/meta-capi",
    rateLimit({ name: "meta-capi", limit: 120, windowMs: 60_000 }),
    validate("json", metaCapiEventRequestSchema),
    async (c) => {
      const user = await getUserFromHeaders(c.req.raw.headers);
      const { fbp, fbc } = extractMetaCookies(c.req.header("cookie"));
      enqueueStorefrontCapiEvent(getDb(), c.req.valid("json"), {
        ipAddress: clientIpFromHeaders(c.req.raw.headers),
        userAgent: c.req.header("user-agent") ?? null,
        fbp,
        fbc,
        eventSourceUrl: c.req.header("referer") ?? null,
        userId: user?.id ?? null,
        email: user?.email ?? null,
        phone: user?.phoneNumber ?? null,
        name: user?.name ?? null,
      });
      return c.body(null, 204);
    },
  );
