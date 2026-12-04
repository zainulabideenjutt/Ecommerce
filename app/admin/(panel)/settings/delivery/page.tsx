import type { Metadata } from "next";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { CityList } from "@/components/admin/settings/city-list";
import { DeliverySettingsForm } from "@/components/admin/settings/delivery-settings-form";
import { SettingsNav } from "@/components/admin/settings/settings-nav";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { getDeliverySettings, listAdminCities } from "@/server/services/store-settings";

export const metadata: Metadata = { title: t("settings.ui.delivery.title") };

// FR-A6.3 (partial; zones come in Phase 13).
export default async function DeliverySettingsPage() {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;
  const db = getDb();
  return (
    <>
      <PageHeader title={t("settings.ui.delivery.title")} description={t("settings.ui.delivery.description")} />
      <SettingsNav current="delivery" />
      <div className="flex flex-col gap-6">
        <DeliverySettingsForm settings={getDeliverySettings(db)} />
        <CityList cities={listAdminCities(db)} />
      </div>
    </>
  );
}
