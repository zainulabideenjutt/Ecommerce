import type { Metadata } from "next";
import { AdminAnalyticsGuard } from "@/components/admin/admin-analytics-guard";
import { getDb } from "@/server/db/client";
import { getSettings } from "@/server/services/settings";

export const metadata: Metadata = {
  title: { default: "Admin", template: "%s | TotBay admin" },
  robots: { index: false, follow: false },
};

export default function AdminRootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const ga4Id = getSettings(getDb(), ["analytics.ga4_id"])["analytics.ga4_id"] || null;
  return (
    <>
      <AdminAnalyticsGuard ga4Id={ga4Id} />
      {children}
    </>
  );
}
