import { can } from "@/shared/permissions";
import type { Metadata } from "next";
import Plus from "lucide-react/icons/plus";
import Link from "next/link";
import { PageHeader, NoAccess } from "@/components/admin/admin-shell";
import { BlacklistTable } from "@/components/admin/blacklist/blacklist-table";
import { SearchForm } from "@/components/search-form";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listBlacklist } from "@/server/services/blacklist";

export const metadata: Metadata = { title: "Blacklist" };

// FR-A4.2 / D2: phone numbers that can't use cash on delivery.
export default async function BlacklistPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const staff = await requireStaffPage();
  if (!can(staff, "blacklist.add", "blacklist.remove", "orders.view")) return <NoAccess />;
  const q = (await searchParams).q?.trim().slice(0, 80) || undefined;
  const { entries } = listBlacklist(getDb(), q);
  return (
    <>
      <PageHeader
        title={t("adminOrders.ui.blacklistPage.title")}
        description={t("adminOrders.ui.blacklistPage.description")}
        action={
          <Button asChild>
            <Link href="/admin/blacklist/new">
              <Plus aria-hidden />
              {t("adminOrders.ui.blacklistPage.add")}
            </Link>
          </Button>
        }
      />
      <SearchForm
        action="/admin/blacklist"
        label={t("adminOrders.ui.blacklistPage.search")}
        placeholder={t("adminOrders.ui.blacklistPage.searchPlaceholder")}
        defaultValue={q}
        className="mb-4 sm:max-w-sm"
      />
      <BlacklistTable entries={entries} canRemove={can(staff, "blacklist.remove")} query={q} />
    </>
  );
}
