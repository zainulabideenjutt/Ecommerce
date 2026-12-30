"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { startAnalytics, trackRouteChange, type AnalyticsConfig } from "@/client/analytics";

// NFR-11: GA4 + Meta Pixel on storefront and checkout pages (never in admin). Each loads only
// when its ID is set in Settings → Store; IDs are validated (shared/analytics.ts) before saving.
// Meta Pixel's base snippet is SSR-injected into <head> by RootLayout (with client fallback in
// startAnalytics) so Meta's automated detector and browsers see fbq('init') before hydration.
// Both external scripts (gtag/js and fbevents.js) are deferred until first user interaction or
// post-load idle fallback in client/analytics.ts so they never block FCP/LCP/TBT.
export function AnalyticsScripts({ config }: { config: AnalyticsConfig }) {
  const pathname = usePathname();

  useEffect(() => {
    startAnalytics(config);
  }, [config]);

  useEffect(() => {
    trackRouteChange(pathname);
  }, [pathname]);

  return null;
}
