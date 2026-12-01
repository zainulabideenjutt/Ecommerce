import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { getDb } from "../db/client";

/** GET /api/health — liveness + database check (used by monitoring and Playwright). */
export const healthRoutes = new Hono().get("/", (c) => {
  const time = new Date().toISOString();
  try {
    getDb().get(sql`select 1`);
    return c.json({ status: "ok" as const, db: "ok" as const, time }, 200);
  } catch (error) {
    console.error("[health] database check failed", error);
    return c.json({ status: "error" as const, db: "error" as const, time }, 503);
  }
});
