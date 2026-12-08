import type { Metadata } from "next";
import Plus from "lucide-react/icons/plus";
import Link from "next/link";
import { NoAccess } from "@/components/admin/admin-shell";
import { CouponsPanel } from "@/components/admin/coupons/coupons-panel";
import { SettingsSectionHeader } from "@/components/admin/settings/settings-section";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";

export const metadata: Metadata = { title: t("admin.coupons.title") };

// FR-A5.1 inside Settings (Stitch: "Admin Settings (Coupons)"). Staff with coupon access use /admin/coupons.
export default async function SettingsCouponsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;

  return (
    <>
      <SettingsSectionHeader
        title={t("admin.coupons.title")}
        description={t("admin.coupons.subtitle")}
        action={
          <Button asChild>
            <Link href="/admin/coupons/new?from=settings">
              <Plus aria-hidden />
              {t("admin.coupons.new")}
            </Link>
          </Button>
        }
      />
      <CouponsPanel searchParams={await searchParams} from="settings" />
    </>
  );
}
