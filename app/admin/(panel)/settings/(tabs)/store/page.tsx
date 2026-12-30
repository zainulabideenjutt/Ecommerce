import type { Metadata } from "next";
import { NoAccess } from "@/components/admin/admin-shell";
import { SettingsSectionHeader } from "@/components/admin/settings/settings-section";
import { StoreSettingsForm } from "@/components/admin/settings/store-settings-form";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { getMetaCapiStatus } from "@/server/services/meta-capi";
import { getStoreSettings } from "@/server/services/store-settings";

export const metadata: Metadata = { title: t("settings.ui.store.title") };

// FR-A6.1, FR-A6.2.
export default async function StoreSettingsPage() {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;
  const db = getDb();
  const settings = getStoreSettings(db);
  const capiStatus = getMetaCapiStatus(db);
  return (
    <>
      <SettingsSectionHeader title={t("settings.ui.store.title")} description={t("settings.ui.store.description")} />
      <StoreSettingsForm settings={settings} capiStatus={capiStatus} />
    </>
  );
}
