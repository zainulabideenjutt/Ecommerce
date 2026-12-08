import { can } from "@/shared/permissions";
import type { Metadata } from "next";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { PageForm } from "@/components/admin/content/page-form";
import { BackBar } from "@/components/admin/crumbs";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { env } from "@/server/lib/env";

export const metadata: Metadata = { title: t("content.ui.pages.add") };

export default async function NewPagePage() {
  const staff = await requireStaffPage();
  if (!can(staff, "content.pages")) return <NoAccess />;
  return (
    <>
      <BackBar
        href="/admin/pages"
        label={t("content.ui.pages.back")}
      />
      <PageHeader title={t("content.ui.pages.add")} description={t("content.ui.pages.newDescription")} />
      <PageForm host={new URL(env().appUrl).host} />
    </>
  );
}
