import { can } from "@/shared/permissions";
import type { Metadata } from "next";
import { PageHeader, NoAccess } from "@/components/admin/admin-shell";
import { BlacklistForm } from "@/components/admin/blacklist/blacklist-form";
import { BackBar } from "@/components/admin/crumbs";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";

export const metadata: Metadata = { title: "Add to blacklist" };

export default async function NewBlacklistPage() {
  const staff = await requireStaffPage();
  if (!can(staff, "blacklist.add")) return <NoAccess />;
  return (
    <>
      <BackBar
        href="/admin/blacklist"
        label={t("adminOrders.ui.blacklistPage.back")}
      />
      <PageHeader title={t("adminOrders.ui.blacklistPage.addTitle")} description={t("adminOrders.ui.blacklistPage.addDescription")} />
      <BlacklistForm />
    </>
  );
}
