import { can } from "@/shared/permissions";
import type { Metadata } from "next";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { BackBar } from "@/components/admin/crumbs";
import { BannerForm } from "@/components/admin/home/banner-form";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";

export const metadata: Metadata = { title: "Add banner" };

export default async function NewBannerPage() {
  const staff = await requireStaffPage();
  if (!can(staff, "marketing.storefront")) return <NoAccess />;

  return (
    <>
      <BackBar
        href="/admin/home-sections"
        label={t("admin.banners.back")}
      />
      <PageHeader
        title={t("admin.banners.newTitle")}
        description={t("admin.banners.field.desktopHint")}
      />
      <BannerForm />
    </>
  );
}
