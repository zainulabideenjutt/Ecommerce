import type { Metadata } from "next";
import { NoAccess } from "@/components/admin/admin-shell";
import { NotificationTemplateList } from "@/components/admin/settings/notification-template-list";
import { SettingsSectionHeader } from "@/components/admin/settings/settings-section";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listNotificationTemplates } from "@/server/services/notifications";

export const metadata: Metadata = { title: t("notifications.ui.title") };

// FR-A6.5: order message templates, Admin only (Stitch: "Admin Notification Settings").
export default async function NotificationSettingsPage() {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;
  const templates = listNotificationTemplates(getDb());
  return (
    <>
      <SettingsSectionHeader title={t("notifications.ui.title")} description={t("notifications.ui.description")} />
      <NotificationTemplateList templates={templates} />
    </>
  );
}
