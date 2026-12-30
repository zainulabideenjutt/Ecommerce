import { DurableObject } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import vinextHandler from "vinext/server/fetch-handler";
import { openDurableDatabase, runMigrations, setDb } from "@/server/db/client";
import { coupons, pages, settings, user } from "@/server/db/schema";
import { seedFirstAdmin } from "@/server/db/seed/admin";
import { seedAttributes } from "@/server/db/seed/attributes";
import { seedCities } from "@/server/db/seed/cities";
import { seedFaqs } from "@/server/db/seed/faqs";
import { seedHomeSections } from "@/server/db/seed/home-sections";
import { seedNotificationTemplates } from "@/server/db/seed/notification-templates";
import { seedSystemPages } from "@/server/db/seed/pages";
import { seedSettings } from "@/server/db/seed/settings";
import { resetEnvCache } from "@/server/lib/env";
import { setQueue } from "@/server/queue";
import { setWaitUntil } from "@/server/queue/drain";
import { jobHandlers } from "@/server/queue/handlers";
import { SqliteQueue } from "@/server/queue/sqlite-queue";
import { ensureVapidKeys } from "@/server/services/push";
import { setImageResizer, setStorage } from "@/server/storage";
import { DoKvStorage } from "@/server/storage/do-kv";
import { R2Storage, type R2BucketLike } from "@/server/storage/r2";

declare const __ASSET_BUILD_ID__: string | undefined;

const BOOT_VERSION = "20261215-prod-v4-push";
const MEDIA_CACHE_VERSION = "v2";
const HTML_BUILD_ID = typeof __ASSET_BUILD_ID__ === "string" ? __ASSET_BUILD_ID__ : "dev";
const HTML_FRESH_MS = 60_000;
const HTML_STALE_MAX_AGE_S = 3600;
const PUBLIC_CACHE_PATHS = new Set(["/api/store/config", "/api/store/cities", "/manifest.webmanifest"]);
const PRIVATE_HTML_PREFIXES = [
  "/api",
  "/admin",
  "/account",
  "/checkout",
  "/cart",
  "/orders",
  "/order-received",
  "/search",
  "/_next",
  "/uploads",
  "/dev",
  "/sw.js",
  "/manifest.webmanifest",
  "/robots.txt",
  "/sitemap.xml",
  "/favicon.ico",
  "/apple-touch-icon.png",
  "/opengraph-image.png",
] as const;

const TRACKING_QUERY_PARAMS = ["fbclid", "gclid", "mc_cid", "mc_eid"] as const;

function hasAuthCookie(request: Request): boolean {
  const cookie = request.headers.get("cookie");
  return Boolean(cookie && /(?:^|;\s*)(?:__Secure-)?better-auth\./.test(cookie));
}

function isPublicStorefrontHtml(request: Request, url: URL): boolean {
  if (request.method !== "GET") return false;
  if (request.headers.has("authorization") || request.headers.has("rsc") || hasAuthCookie(request)) return false;
  if (url.searchParams.has("_rsc")) return false;
  const p = url.pathname;
  return !PRIVATE_HTML_PREFIXES.some((prefix) => p === prefix || p.startsWith(`${prefix}/`));
}

function stripTrackingParams(url: URL): URL {
  const clean = new URL(url.toString());
  const toDelete: string[] = [];
  for (const key of clean.searchParams.keys()) {
    if (
      key === "_bv" ||
      key.startsWith("utm_") ||
      TRACKING_QUERY_PARAMS.includes(key as (typeof TRACKING_QUERY_PARAMS)[number])
    ) {
      toDelete.push(key);
    }
  }
  for (const key of toDelete) clean.searchParams.delete(key);
  clean.searchParams.sort();
  return clean;
}

function normalizeHtmlCacheKey(url: URL): Request {
  const clean = stripTrackingParams(url);
  clean.searchParams.set("_bv", HTML_BUILD_ID);
  return new Request(clean.toString(), { method: "GET" });
}

function buildCachedHtmlResponse(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", `public, max-age=0, s-maxage=${HTML_STALE_MAX_AGE_S}`);
  headers.set("Vary", "Accept-Encoding");
  headers.set("X-Edge-Cached-At", String(Date.now()));
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function toBrowserHtmlResponse(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "public, max-age=0, must-revalidate");
  headers.delete("X-Edge-Cached-At");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function refreshHtmlCache(
  env: WorkerEnv,
  cache: Cache,
  cacheKey: Request,
  originUrl: string,
): Promise<void> {
  try {
    const stub = env.STORE.get(env.STORE.idFromName("main"), { locationHint: "apac" });
    const fresh = await stub.fetch(
      new Request(originUrl, {
        method: "GET",
        headers: { Accept: "text/html,application/xhtml+xml" },
      }),
    );
    const contentType = fresh.headers.get("content-type") ?? "";
    if (fresh.status === 200 && contentType.includes("text/html") && !fresh.headers.has("set-cookie")) {
      await cache.put(cacheKey, buildCachedHtmlResponse(fresh));
    }
  } catch (err) {
    console.warn("[Worker:html-refresh]", err);
  }
}

interface ImagesBindingLike {
  input(stream: ReadableStream<Uint8Array>): {
    transform(options: { width?: number; fit?: "scale-down" | "contain" | "cover" | "crop" | "pad" }): {
      output(options: { format: "image/webp" | "image/avif" | "image/jpeg" | "image/png"; quality?: number }): Promise<{
        response(): Response;
      }>;
    };
  };
}

interface WorkerEnv {
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
  STORE: DurableObjectNamespace<StoreDO>;
  UPLOADS?: R2BucketLike;
  IMAGES?: ImagesBindingLike;
  [key: string]: unknown;
}

const EXPLICIT_ENV_KEYS = [
  "APP_URL",
  "BETTER_AUTH_URL",
  "BETTER_AUTH_SECRET",
  "APP_ENCRYPTION_KEY",
  "ADMIN_EMAIL",
  "ADMIN_PASSWORD",
  "ADMIN_NAME",
  "RESEND_API_KEY",
  "R2_PUBLIC_URL",
  "CLIENT_IP_HEADER",
  "MAIL_FROM",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
] as const;

function syncEnvVars(workerEnv: WorkerEnv): void {
  for (const [key, value] of Object.entries(workerEnv)) {
    if (key === "NODE_ENV") continue;
    if (typeof value === "string") {
      process.env[key] = value;
    }
  }
  for (const key of EXPLICIT_ENV_KEYS) {
    const value = workerEnv[key];
    if (typeof value === "string") {
      process.env[key] = value;
    }
  }
  // Cloudflare Workers always populates CF-Connecting-IP; use it by default so rate limits
  // never fall back to client-spoofable X-Forwarded-For headers.
  if (!process.env.CLIENT_IP_HEADER) {
    process.env.CLIENT_IP_HEADER = "cf-connecting-ip";
  }
  resetEnvCache();
}

function internalErrorResponse(): Response {
  return Response.json(
    { error: { code: "INTERNAL_ERROR", message: "Something went wrong. Please try again." } },
    { status: 500 },
  );
}

export class StoreDO extends DurableObject<WorkerEnv> {
  private readonly ready: Promise<void>;
  private initError: unknown = null;
  private queue!: SqliteQueue;

  constructor(ctx: DurableObjectState, env: WorkerEnv) {
    super(ctx, env);
    this.ready = ctx.blockConcurrencyWhile(async () => {
      try {
        syncEnvVars(env);
        const db = openDurableDatabase(ctx.storage);
        setDb(db);
        setStorage(
          env.UPLOADS
            ? new R2Storage(env.UPLOADS, typeof env.R2_PUBLIC_URL === "string" ? env.R2_PUBLIC_URL : undefined)
            : new DoKvStorage(ctx.storage),
        );
        if (env.IMAGES) {
          const imagesBinding = env.IMAGES;
          setImageResizer(async (data, width, quality = 78) => {
            try {
              const stream = new ReadableStream<Uint8Array>({
                start(controller) {
                  controller.enqueue(data);
                  controller.close();
                },
              });
              const out = await imagesBinding
                .input(stream)
                .transform({ width, fit: "scale-down" })
                .output({ format: "image/webp", quality });
              return new Uint8Array(await out.response().arrayBuffer());
            } catch (err) {
              console.warn("[StoreDO:imageResize]", err);
              return null;
            }
          });
        } else {
          setImageResizer(undefined);
        }
        this.queue = new SqliteQueue(db, {
          onSchedule: (runAt) => void this.scheduleAlarm(runAt),
        });
        setQueue(this.queue);
        setWaitUntil((promise) => ctx.waitUntil(promise));

        const bootVersion = await ctx.storage.get<string>("_boot_version");
        console.log("[StoreDO:boot]", {
          bootVersion,
          hasEnvEmail: typeof env.ADMIN_EMAIL === "string" && env.ADMIN_EMAIL.length > 0,
          hasEnvPw: typeof env.ADMIN_PASSWORD === "string" && env.ADMIN_PASSWORD.length > 0,
          hasProcEmail: Boolean(process.env.ADMIN_EMAIL),
          hasProcPw: Boolean(process.env.ADMIN_PASSWORD),
        });
        if (bootVersion !== BOOT_VERSION) {
          runMigrations(db);
          seedSettings(db);
          seedCities(db);
          seedAttributes(db);
          seedHomeSections(db);
          seedSystemPages(db);
          seedFaqs(db);
          seedNotificationTemplates(db);
          await ensureVapidKeys(db).catch((err) => console.error("[StoreDO:vapid]", err));
          await seedFirstAdmin(db);
          await ctx.storage.put("_boot_version", BOOT_VERSION);
          const hasAdmin = db.select({ id: user.id }).from(user).where(eq(user.role, "admin")).get();
          if (hasAdmin) await ctx.storage.put("_admin_seeded", true);
        } else {
          const adminSeeded = await ctx.storage.get<boolean>("_admin_seeded");
          if (!adminSeeded) {
            const msg = await seedFirstAdmin(db);
            console.log("[StoreDO:seedAdmin]", msg);
            const hasAdmin = db.select({ id: user.id }).from(user).where(eq(user.role, "admin")).get();
            if (hasAdmin) await ctx.storage.put("_admin_seeded", true);
          }
        }

        const brandMigrated = await ctx.storage.get<boolean>("_brand_totbay_v1");
        if (!brandMigrated) {
          const storeNameRow = db.select().from(settings).where(eq(settings.key, "store.name")).get();
          if (storeNameRow && storeNameRow.value === "Zain Wear") {
            db.update(settings)
              .set({ value: "TotBay", updatedAt: Date.now() })
              .where(eq(settings.key, "store.name"))
              .run();
          }
          seedSystemPages(db);
          const allPages = db.select().from(pages).all();
          for (const p of allPages) {
            const nextBody = p.bodyHtml.replaceAll("Zain Wear", "TotBay");
            const nextMeta = p.metaDescription ? p.metaDescription.replaceAll("Zain Wear", "TotBay") : p.metaDescription;
            if (nextBody !== p.bodyHtml || nextMeta !== p.metaDescription) {
              db.update(pages)
                .set({ bodyHtml: nextBody, metaDescription: nextMeta })
                .where(eq(pages.id, p.id))
                .run();
            }
          }
          await ctx.storage.put("_brand_totbay_v1", true);
        }

        const couponPerItemMigrated = await ctx.storage.get<boolean>("_coupon_per_item_v1");
        if (!couponPerItemMigrated) {
          db.update(coupons).set({ applyPerItem: true, updatedAt: Date.now() }).run();
          await ctx.storage.put("_coupon_per_item_v1", true);
        }

        const pendingRunAt = this.queue.nextPendingRunAt();
        if (pendingRunAt !== null) {
          await this.scheduleAlarm(pendingRunAt);
        }
      } catch (err) {
        this.initError = err;
        console.error("[StoreDO:init]", err);
      }
    });
  }

  private async scheduleAlarm(runAtMs: number): Promise<void> {
    const target = Math.max(Date.now() + 500, runAtMs);
    const existing = await this.ctx.storage.getAlarm();
    if (existing === null || target < existing) {
      await this.ctx.storage.setAlarm(target);
    }
  }

  async alarm(): Promise<void> {
    await this.ready;
    if (this.initError) return;
    const started = Date.now();
    for (let batch = 0; batch < 5 && Date.now() - started < 20_000; batch++) {
      const result = await this.queue.process(jobHandlers, { limit: 10, workerId: "do-alarm" });
      if (result.claimed === 0) break;
    }
    const nextRunAt = this.queue.nextPendingRunAt();
    if (nextRunAt !== null) {
      await this.ctx.storage.setAlarm(Math.max(Date.now() + 1000, nextRunAt));
    }
  }

  async fetch(request: Request): Promise<Response> {
    await this.ready;
    if (this.initError) {
      console.error("[StoreDO:initError]", this.initError);
      return internalErrorResponse();
    }
    try {
      return await vinextHandler.fetch(request, this.env, {
        waitUntil: (promise: Promise<unknown>) => this.ctx.waitUntil(promise),
      });
    } catch (err) {
      console.error("[StoreDO:fetch]", err);
      return internalErrorResponse();
    }
  }
}

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.hostname === "www.totbay.com") {
      url.hostname = "totbay.com";
      return Response.redirect(url.toString(), 301);
    }
    const isPublicMedia =
      request.method === "GET" &&
      (url.pathname.startsWith("/uploads/") ||
        url.pathname === "/api/push/icon.png" ||
        url.pathname === "/api/push/icon-512.png" ||
        url.pathname === "/api/push/icon-maskable-512.png");

    const canEdgeCache =
      isPublicMedia ||
      (request.method === "GET" &&
        PUBLIC_CACHE_PATHS.has(url.pathname) &&
        !hasAuthCookie(request) &&
        !request.headers.has("authorization"));

    if (canEdgeCache) {
      try {
        const cache = (caches as unknown as { default?: Cache }).default;
        if (cache) {
          // Normalize cache key for public media so query strings, cookies, and headers don't split the edge cache.
          const cacheKey = isPublicMedia
            ? new Request(`${url.origin}${url.pathname}?_cv=${MEDIA_CACHE_VERSION}`, { method: "GET" })
            : request;
          const hit = await cache.match(cacheKey);
          if (hit) return hit;
          const stub = env.STORE.get(env.STORE.idFromName("main"), { locationHint: "apac" });
          const res = await stub.fetch(request);
          if (res.status === 200) {
            const toCache = isPublicMedia
              ? new Response(res.clone().body, {
                  status: res.status,
                  headers: (() => {
                    const h = new Headers(res.headers);
                    if (!h.has("Cache-Control")) h.set("Cache-Control", "public, max-age=31536000, immutable");
                    return h;
                  })(),
                })
              : res.clone();
            ctx.waitUntil(cache.put(cacheKey, toCache));
          }
          return res;
        }
      } catch (err) {
        console.warn("[Worker:cache]", err);
      }
    }

    const isPublicHtml = isPublicStorefrontHtml(request, url);
    if (isPublicHtml) {
      try {
        const cache = (caches as unknown as { default?: Cache }).default;
        const cleanUrl = stripTrackingParams(url);
        const cacheKey = normalizeHtmlCacheKey(url);
        if (cache) {
          const hit = await cache.match(cacheKey);
          if (hit) {
            const cachedAt = Number(hit.headers.get("X-Edge-Cached-At") ?? "0");
            if (!Number.isFinite(cachedAt) || Date.now() - cachedAt > HTML_FRESH_MS) {
              ctx.waitUntil(refreshHtmlCache(env, cache, cacheKey, cleanUrl.toString()));
            }
            return toBrowserHtmlResponse(hit);
          }
        }
        const stub = env.STORE.get(env.STORE.idFromName("main"), { locationHint: "apac" });
        const res = await stub.fetch(request);
        const contentType = res.headers.get("content-type") ?? "";
        if (res.status === 200 && contentType.includes("text/html") && !res.headers.has("set-cookie")) {
          if (cache) {
            ctx.waitUntil(cache.put(cacheKey, buildCachedHtmlResponse(res.clone())));
          }
          // Strip no-store so browsers allow back/forward cache (bf-cache) even on uncached hits.
          return toBrowserHtmlResponse(res);
        }
        return res;
      } catch (err) {
        console.warn("[Worker:html-cache]", err);
      }
    }

    const isAdminMutation =
      url.pathname.startsWith("/api/admin/") &&
      (request.method === "POST" ||
        request.method === "PATCH" ||
        request.method === "PUT" ||
        request.method === "DELETE");

    try {
      const stub = env.STORE.get(env.STORE.idFromName("main"), { locationHint: "apac" });
      const res = await stub.fetch(request);
      if (isAdminMutation && res.ok) {
        try {
          const cache = (caches as unknown as { default?: Cache }).default;
          if (cache) {
            const homeUrl = new URL("/", url.origin);
            ctx.waitUntil(refreshHtmlCache(env, cache, normalizeHtmlCacheKey(homeUrl), homeUrl.toString()));
            if (url.pathname.startsWith("/api/admin/settings")) {
              ctx.waitUntil(cache.delete(new Request(`${url.origin}/api/store/config`, { method: "GET" })));
            }
          }
        } catch (err) {
          console.warn("[Worker:admin-invalidate]", err);
        }
      }
      return res;
    } catch (err) {
      console.error("[Worker:fetch]", err);
      return internalErrorResponse();
    }
  },
};
