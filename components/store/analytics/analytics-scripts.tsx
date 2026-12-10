"use client";

import Script from "next/script";
import { useEffect } from "react";
import { startAnalytics, type AnalyticsConfig } from "@/client/analytics";

// NFR-11: GA4 + Meta Pixel on storefront and checkout pages (never in admin). Each loads only
// when its ID is set in Settings → Store; IDs are validated (shared/analytics.ts) before saving.
export function AnalyticsScripts({ config }: { config: AnalyticsConfig }) {
  useEffect(() => {
    startAnalytics(config);
  }, [config]);

  return (
    <>
      {config.ga4Id ? (
        <Script
          id="ga4"
          strategy="afterInteractive"
          src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(config.ga4Id)}`}
        />
      ) : null}
      {config.metaPixelId ? (
        <Script id="meta-pixel" strategy="afterInteractive" src="https://connect.facebook.net/en_US/fbevents.js" />
      ) : null}
    </>
  );
}
