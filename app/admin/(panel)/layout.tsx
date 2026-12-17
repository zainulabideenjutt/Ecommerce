import { AdminAnalyticsGuard } from "@/components/admin/admin-analytics-guard";
import { AdminShell } from "@/components/admin/admin-shell";
import { CurrencyFormatSync } from "@/components/store/content/currency-format";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { getPublicStoreConfig } from "@/server/services/store-config";

// Every admin page needs a signed-in Admin or Staff; the API enforces the same rule.
export const dynamic = "force-dynamic";

export default async function AdminPanelLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const staff = await requireStaffPage();
  const { store, analytics } = getPublicStoreConfig(getDb());
  return (
    <>
      <AdminAnalyticsGuard ga4Id={analytics.ga4Id} />
      <CurrencyFormatSync format={store.currencyFormat} />
      <AdminShell staff={staff}>{children}</AdminShell>
    </>
  );
}
