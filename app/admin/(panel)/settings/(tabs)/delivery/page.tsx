import type { Metadata } from "next";
import { NoAccess } from "@/components/admin/admin-shell";
import { CityList } from "@/components/admin/settings/city-list";
import { DeliverySettingsForm } from "@/components/admin/settings/delivery-settings-form";
import { DeliveryZonesCard } from "@/components/admin/settings/delivery-zones-card";
import { SettingsSectionHeader } from "@/components/admin/settings/settings-section";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listDeliveryZones } from "@/server/services/delivery";
import { getDeliverySettings, listAdminCities } from "@/server/services/store-settings";

export const metadata: Metadata = { title: t("settings.ui.delivery.title") };

// FR-A6.3, FR-S.1: delivery charges, zones, COD rules and per-city settings.
export default async function DeliverySettingsPage() {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;
  const db = getDb();
  const zones = listDeliveryZones(db);
  return (
    <>
      <SettingsSectionHeader title={t("settings.ui.delivery.title")} description={t("settings.ui.delivery.description")} />
      <div className="flex flex-col gap-6">
        <DeliverySettingsForm settings={getDeliverySettings(db)} zonesCard={<DeliveryZonesCard zones={zones} />} />
        <CityList cities={listAdminCities(db)} zones={zones} />
      </div>
    </>
  );
}
