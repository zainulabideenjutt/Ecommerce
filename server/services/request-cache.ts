import { headers } from "next/headers";
import { cache } from "react";
import { getUserFromHeaders } from "@/server/auth/middleware";
import { getDb } from "@/server/db/client";
import { getStorefrontHome } from "@/server/services/home";
import { getSettings } from "@/server/services/settings";
import { getPublicStoreConfig } from "@/server/services/store-config";
import { listPublicCategories } from "@/server/services/storefront-catalog";

// Per-request React.cache() deduplication so RootLayout, StoreShell, and Home share DB queries
// within a single SSR request without persisting stale data across requests.

export const getCachedPublicStoreConfig = cache(() => getPublicStoreConfig(getDb()));

export const getCachedPublicCategories = cache(() => listPublicCategories(getDb()));

export const getCachedStorefrontHome = cache(() => getStorefrontHome(getDb()));

export const getCachedStoreSettings = cache(() =>
  getSettings(getDb(), ["store.name", "store.tagline", "analytics.meta_pixel_id"]),
);

export const getCachedRequestHeaders = cache(async () => headers().catch(() => null));

export const getCachedUser = cache(async () => {
  const reqHeaders = await getCachedRequestHeaders();
  if (!reqHeaders) return null;
  return getUserFromHeaders(reqHeaders).catch(() => null);
});
