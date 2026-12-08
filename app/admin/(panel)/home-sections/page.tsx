import { can } from "@/shared/permissions";
import type { Metadata } from "next";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { HOME_SECTIONS_FORM_ID, HomeSectionsManager, ViewHomeButton } from "@/components/admin/home/home-sections-manager";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { BannerManager } from "@/components/admin/home/banner-manager";
import { listBanners, listHomeSections } from "@/server/services/home";
import { getSettings } from "@/server/services/settings";

export const metadata: Metadata = { title: "Home sections" };

// FR-A5.2: Manage home page sections (order, headings, visibility, item counts,
// and automatic vs hand-picked products). Design: Stitch "Admin Home Sections (Dark)".
export default async function HomeSectionsPage() {
  const staff = await requireStaffPage();
  if (!can(staff, "marketing.storefront")) return <NoAccess />;
  const db = getDb();

  return (
    <>
      <PageHeader
        title={t("admin.homeSections.title")}
        description={t("admin.homeSections.subtitle")}
        action={
          <div className="flex flex-wrap items-center gap-3">
            <ViewHomeButton />
            <Button type="submit" form={HOME_SECTIONS_FORM_ID}>
              {t("admin.homeSections.save")}
            </Button>
          </div>
        }
      />
      <div className="mb-5">
        <BannerManager banners={listBanners(db)} />
      </div>
      <HomeSectionsManager
        sections={listHomeSections(db)}
        lowStockThreshold={getSettings(db, ["inventory.low_stock_threshold"])["inventory.low_stock_threshold"]}
      />
    </>
  );
}
