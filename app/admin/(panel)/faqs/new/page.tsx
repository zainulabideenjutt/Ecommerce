import { can } from "@/shared/permissions";
import type { Metadata } from "next";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { FaqForm } from "@/components/admin/content/faq-form";
import { BackBar } from "@/components/admin/crumbs";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";

export const metadata: Metadata = { title: t("content.ui.faqs.add") };

export default async function NewFaqPage() {
  const staff = await requireStaffPage();
  if (!can(staff, "content.pages")) return <NoAccess />;
  return (
    <>
      <BackBar href="/admin/faqs" label={t("content.ui.faqs.back")} />
      <PageHeader title={t("content.ui.faqs.add")} description={t("content.ui.faqs.newDescription")} />
      <FaqForm />
    </>
  );
}
