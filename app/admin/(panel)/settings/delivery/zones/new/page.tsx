import type { Metadata } from "next";
import { NoAccess } from "@/components/admin/admin-shell";
import { BackBar } from "@/components/admin/crumbs";
import { DeliveryZoneForm } from "@/components/admin/settings/delivery-zone-form";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listDeliveryZones } from "@/server/services/delivery";
import { getDeliverySettings, listAdminCities } from "@/server/services/store-settings";

export const metadata: Metadata = { title: t("settings.ui.zones.newTitle") };

// FR-S.1, FR-A6.3: dedicated add page for a delivery zone (no modal).
export default async function NewDeliveryZonePage() {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;
  const db = getDb();
  return (
    <>
      <BackBar href="/admin/settings/delivery" label={t("settings.ui.zones.back")} />
      <DeliveryZoneForm
        zones={listDeliveryZones(db)}
        cities={listAdminCities(db)}
        chargeEnabled={getDeliverySettings(db).chargeEnabled}
      />
    </>
  );
}
