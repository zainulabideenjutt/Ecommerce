import type { Metadata } from "next";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { SettingsNav } from "@/components/admin/settings/settings-nav";
import { StoreSettingsForm } from "@/components/admin/settings/store-settings-form";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { getStoreSettings } from "@/server/services/store-settings";

export const metadata: Metadata = { title: t("settings.ui.store.title") };

// FR-A6.1, FR-A6.2.
export default async function StoreSettingsPage() {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;
  const settings = getStoreSettings(getDb());
  return (
    <>
      <PageHeader title={t("settings.ui.store.title")} description={t("settings.ui.store.description")} />
      <SettingsNav current="store" />
      <StoreSettingsForm settings={settings} />
    </>
  );
}
