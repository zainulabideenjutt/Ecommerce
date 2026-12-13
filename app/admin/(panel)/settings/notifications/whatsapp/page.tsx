import type { Metadata } from "next";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { BackBar } from "@/components/admin/crumbs";
import { WhatsAppConnectionForm } from "@/components/admin/settings/whatsapp-connection-form";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { getAdminWhatsApp } from "@/server/services/whatsapp-settings";

export const metadata: Metadata = { title: t("whatsapp.ui.metaTitle") };

// FR-10.1, D7: connect Meta's WhatsApp Cloud API (Stitch: "Zain Wear — Admin WhatsApp Connection").
export default async function WhatsAppConnectionPage() {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;
  const whatsapp = getAdminWhatsApp(getDb());
  return (
    <>
      <BackBar href="/admin/settings/notifications" label={t("notifications.ui.back")} />
      <PageHeader title={t("whatsapp.ui.title")} description={t("whatsapp.ui.description")} />
      <WhatsAppConnectionForm initial={whatsapp} />
    </>
  );
}
