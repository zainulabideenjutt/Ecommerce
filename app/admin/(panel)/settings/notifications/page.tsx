import type { Metadata } from "next";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { NotificationTemplateList } from "@/components/admin/settings/notification-template-list";
import { SettingsNav } from "@/components/admin/settings/settings-nav";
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
      <PageHeader title={t("notifications.ui.title")} description={t("notifications.ui.description")} />
      <SettingsNav current="notifications" />
      <NotificationTemplateList templates={templates} />
    </>
  );
}
