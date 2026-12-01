import { Hono } from "hono";
import { getDb } from "../db/client";
import { getPublicStoreConfig } from "../services/store-config";

// GET /api/store/config — public store settings for the storefront (FR-1.3, FR-1.4, FR-S.3).
export const storeRoutes = new Hono().get("/config", (c) => {
  c.header("Cache-Control", "public, max-age=60");
  return c.json(getPublicStoreConfig(getDb()), 200);
});
