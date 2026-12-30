"use client";

import { usePathname } from "next/navigation";
import Script from "next/script";
import { useEffect, useRef } from "react";
import { startAnalytics, trackPageView, type AnalyticsConfig } from "@/client/analytics";

// NFR-11: GA4 + Meta Pixel on storefront and checkout pages (never in admin). Each loads only
// when its ID is set in Settings → Store; IDs are validated (shared/analytics.ts) before saving.
// Meta Pixel's base snippet is SSR-injected into <head> by RootLayout (with client fallback in
// startAnalytics) so Meta's automated detector and browsers see fbq('init') before hydration.
export function AnalyticsScripts({ config }: { config: AnalyticsConfig }) {
  const pathname = usePathname();
  const prevPathRef = useRef<string | null>(null);

  useEffect(() => {
    startAnalytics(config);
  }, [config]);

  useEffect(() => {
    if (prevPathRef.current === null) {
      prevPathRef.current = pathname;
      return;
    }
    if (prevPathRef.current !== pathname) {
      prevPathRef.current = pathname;
      trackPageView();
    }
  }, [pathname]);

  return (
    <>
      {config.ga4Id ? (
        <Script
          id="ga4"
          strategy="afterInteractive"
          src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(config.ga4Id)}`}
        />
      ) : null}
    </>
  );
}
