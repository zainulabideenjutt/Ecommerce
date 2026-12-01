import { eq } from "drizzle-orm";
import type { Context, MiddlewareHandler } from "hono";
import { t } from "@/i18n";
import { getDb, type DB } from "../db/client";
import { rateLimits } from "../db/schema";
import { errorBody } from "./errors";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
}

/**
 * Fixed-window counter stored in SQLite, so limits hold across restarts (NFR-7).
 * Runs in one transaction; better-sqlite3 serializes writers.
 */
export function consumeRateLimit(
  db: DB,
  key: string,
  limit: number,
  windowMs: number,
  now: number = Date.now(),
): RateLimitResult {
  return db.transaction((tx) => {
    const row = tx.select().from(rateLimits).where(eq(rateLimits.key, key)).get();
    if (!row || row.resetAt <= now) {
      const resetAt = now + windowMs;
      tx.insert(rateLimits)
        .values({ key, count: 1, resetAt })
        .onConflictDoUpdate({ target: rateLimits.key, set: { count: 1, resetAt } })
        .run();
      return { allowed: true, remaining: limit - 1, resetAt };
    }
    if (row.count >= limit) {
      return { allowed: false, remaining: 0, resetAt: row.resetAt };
    }
    tx.update(rateLimits).set({ count: row.count + 1 }).where(eq(rateLimits.key, key)).run();
    return { allowed: true, remaining: limit - row.count - 1, resetAt: row.resetAt };
  });
}

/** Best-effort client IP. Only trust these headers behind a proxy that sets them. */
export function clientIp(c: Context): string {
  const forwarded = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || c.req.header("x-real-ip") || "unknown";
}

export interface RateLimitOptions {
  /** Bucket name, e.g. "login" or "checkout". */
  name: string;
  limit: number;
  windowMs: number;
  /** Defaults to the client IP. */
  key?: (c: Context) => string;
}

/** Hono middleware: 429 with the standard error shape and Retry-After when over the limit. */
export function rateLimit(options: RateLimitOptions): MiddlewareHandler {
  return async (c, next) => {
    const id = options.key ? options.key(c) : clientIp(c);
    const result = consumeRateLimit(getDb(), `${options.name}:${id}`, options.limit, options.windowMs);
    c.header("RateLimit-Limit", String(options.limit));
    c.header("RateLimit-Remaining", String(result.remaining));
    if (!result.allowed) {
      const seconds = Math.max(1, Math.ceil((result.resetAt - Date.now()) / 1000));
      c.header("Retry-After", String(seconds));
      return c.json(errorBody("RATE_LIMITED", t("errors.rateLimited", { seconds })), 429);
    }
    await next();
  };
}
