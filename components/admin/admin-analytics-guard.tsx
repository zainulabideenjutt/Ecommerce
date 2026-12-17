"use client";

import { useEffect } from "react";
import { disableAnalyticsForAdmin } from "@/client/analytics";

/** Ensures GA4 and Meta Pixel never fire on /admin routes, even after client-side nav from the store. */
export function AdminAnalyticsGuard({ ga4Id }: { ga4Id: string | null }) {
  useEffect(() => {
    disableAnalyticsForAdmin(ga4Id);
  }, [ga4Id]);

  return null;
}
