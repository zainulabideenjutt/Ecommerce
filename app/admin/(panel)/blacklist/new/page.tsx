import type { Metadata } from "next";
import { PageHeader } from "@/components/admin/admin-shell";
import { BlacklistForm } from "@/components/admin/blacklist/blacklist-form";
import { BackBar } from "@/components/admin/crumbs";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";

export const metadata: Metadata = { title: "Add to blacklist" };

export default async function NewBlacklistPage() {
  await requireStaffPage();
  return (
    <>
      <BackBar
        href="/admin/blacklist"
        label={t("adminOrders.ui.blacklistPage.back")}
        crumbs={[{ label: t("adminOrders.ui.blacklistPage.title"), href: "/admin/blacklist" }, { label: t("adminOrders.ui.blacklistPage.addTitle") }]}
      />
      <PageHeader title={t("adminOrders.ui.blacklistPage.addTitle")} description={t("adminOrders.ui.blacklistPage.addDescription")} />
      <BlacklistForm />
    </>
  );
}
