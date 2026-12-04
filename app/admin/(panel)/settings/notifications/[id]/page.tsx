import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { BackBar } from "@/components/admin/crumbs";
import { channelLabel, eventLabel, eventWhen } from "@/components/admin/settings/notification-parts";
import { NotificationTemplateForm } from "@/components/admin/settings/notification-template-form";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { env } from "@/server/lib/env";
import { AppError } from "@/server/lib/errors";
import { getNotificationTemplate } from "@/server/services/notifications";
import { getSetting } from "@/server/services/settings";
import { SAMPLE_VARS, type NotificationTemplateDTO } from "@/shared/notifications";

export const metadata: Metadata = { title: t("notifications.ui.metaTitle") };

// FR-A6.5: edit one order message (Stitch: "Admin Edit Message"). Dedicated page with Back, no modal.
export default async function EditNotificationPage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();

  const db = getDb();
  let template: NotificationTemplateDTO;
  try {
    template = getNotificationTemplate(db, id);
  } catch (e) {
    if (e instanceof AppError && e.status === 404) notFound();
    throw e;
  }

  const storeName = getSetting(db, "store.name");
  const appUrl = env().appUrl.replace(/\/$/, "");
  const sampleVars = { ...SAMPLE_VARS, store_name: storeName, order_url: `${appUrl}/orders/track?number=${SAMPLE_VARS.order_number}` };
  const names = { event: eventLabel(template.event), channel: channelLabel(template.channel) };

  return (
    <>
      <BackBar href="/admin/settings/notifications" label={t("notifications.ui.back")} />
      <PageHeader title={t("notifications.ui.editTitle", names)} description={`${eventWhen(template.event)}.`} />
      <NotificationTemplateForm
        key={template.updatedAt}
        template={template}
        sampleVars={sampleVars}
        from={env().mailFrom ?? storeName}
      />
    </>
  );
}
