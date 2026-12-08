import { can } from "@/shared/permissions";
import type { Metadata } from "next";
import Link from "next/link";
import Plus from "lucide-react/icons/plus";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { PageList } from "@/components/admin/content/page-list";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listPages } from "@/server/services/pages";

export const metadata: Metadata = { title: t("content.ui.pages.title") };

// FR-11.1: policy and info pages shown in the footer and at checkout.
export default async function PagesPage() {
  const staff = await requireStaffPage();
  if (!can(staff, "content.pages")) return <NoAccess />;
  return (
    <>
      <PageHeader
        title={t("content.ui.pages.title")}
        description={t("content.ui.pages.description")}
        action={
          <Button asChild>
            <Link href="/admin/pages/new">
              <Plus />
              {t("content.ui.pages.add")}
            </Link>
          </Button>
        }
      />
      <PageList pages={listPages(getDb())} />
    </>
  );
}
