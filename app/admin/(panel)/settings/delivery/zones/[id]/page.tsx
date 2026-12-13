import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NoAccess } from "@/components/admin/admin-shell";
import { BackBar } from "@/components/admin/crumbs";
import { DeliveryZoneForm } from "@/components/admin/settings/delivery-zone-form";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { AppError } from "@/server/lib/errors";
import { getDeliveryZone, listDeliveryZones } from "@/server/services/delivery";
import { getDeliverySettings, listAdminCities } from "@/server/services/store-settings";
import type { DeliveryZoneDetail } from "@/shared/delivery";

export const metadata: Metadata = { title: t("settings.ui.zones.editTitle") };

// FR-S.1, FR-A6.3: dedicated edit page for a delivery zone (Stitch: "Zain Wear — Admin Edit Delivery Zone").
export default async function EditDeliveryZonePage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();

  const db = getDb();
  let zone: DeliveryZoneDetail;
  try {
    zone = getDeliveryZone(db, id);
  } catch (e) {
    if (e instanceof AppError && e.status === 404) notFound();
    throw e;
  }

  return (
    <>
      <BackBar href="/admin/settings/delivery" label={t("settings.ui.zones.back")} />
      <DeliveryZoneForm
        key={`${zone.id}-${zone.fee}-${zone.isDefault}-${zone.cityIds.join(",")}`}
        zone={zone}
        zones={listDeliveryZones(db)}
        cities={listAdminCities(db)}
        chargeEnabled={getDeliverySettings(db).chargeEnabled}
      />
    </>
  );
}
