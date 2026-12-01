import { hc } from "hono/client";
import type { AppType } from "@/server/app";

/**
 * Type-safe API client (hono.dev/docs/guides/rpc). Usage: `await api.api.health.$get()`.
 * In the browser it calls the same origin; on the server it uses APP_URL.
 */
export function createApiClient(baseUrl?: string) {
  const base =
    baseUrl ??
    (typeof window === "undefined"
      ? (process.env.APP_URL ?? "http://localhost:3000")
      : window.location.origin);
  return hc<AppType>(base);
}

export const api = createApiClient();
