import { Hono } from "hono";
import { getDb } from "../db/client";
import { listStoreCities } from "../services/orders";
import { getPublicStoreConfig } from "../services/store-config";

// GET /api/store/config — public store settings for the storefront (FR-1.3, FR-1.4, FR-S.3).
// GET /api/store/cities — active cities for checkout, sorted (FR-6).
export const storeRoutes = new Hono()
  .get("/config", (c) => {
    c.header("Cache-Control", "public, max-age=60");
    return c.json(getPublicStoreConfig(getDb()), 200);
  })
  .get("/cities", (c) => {
    c.header("Cache-Control", "public, max-age=60");
    return c.json(listStoreCities(getDb()), 200);
  });
