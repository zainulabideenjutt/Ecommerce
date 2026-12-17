import type { Metadata } from "next";
import { NoAccess } from "@/components/admin/admin-shell";
import { NotificationTemplateList } from "@/components/admin/settings/notification-template-list";
import { PushStatusBanner } from "@/components/admin/settings/push-status-banner";
import { SettingsSectionHeader } from "@/components/admin/settings/settings-section";
import { WhatsAppStatusBanner } from "@/components/admin/settings/whatsapp-connection-form";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listNotificationTemplates } from "@/server/services/notifications";
import { getAdminPush } from "@/server/services/push";
import { getAdminWhatsApp } from "@/server/services/whatsapp-settings";

export const metadata: Metadata = { title: t("notifications.ui.title") };

// FR-A6.5, FR-10.1: WhatsApp Business + Browser Push status + order message templates, Admin only.
export default async function NotificationSettingsPage() {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;
  const db = getDb();
  const templates = listNotificationTemplates(db);
  const whatsapp = getAdminWhatsApp(db);
  const push = await getAdminPush(db);
  return (
    <>
      <SettingsSectionHeader title={t("notifications.ui.title")} description={t("notifications.ui.description")} />
      <PushStatusBanner push={push} />
      <WhatsAppStatusBanner whatsapp={whatsapp} />
      <NotificationTemplateList templates={templates} />
    </>
  );
}
