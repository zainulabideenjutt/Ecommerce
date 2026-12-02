import Plus from "lucide-react/icons/plus";
import type { Metadata } from "next";
import Link from "next/link";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { BannerManager } from "@/components/admin/home/banner-manager";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listBanners } from "@/server/services/home";

export const metadata: Metadata = { title: "Banners" };

// FR-A5.2: Home page hero banners with drag-and-drop slide ordering.
export default async function BannersPage() {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;

  return (
    <>
      <PageHeader
        title={t("admin.banners.title")}
        description={t("admin.banners.subtitle")}
        action={
          <Button asChild>
            <Link href="/admin/banners/new">
              <Plus aria-hidden />
              {t("admin.banners.new")}
            </Link>
          </Button>
        }
      />
      <BannerManager banners={listBanners(getDb())} />
    </>
  );
}
