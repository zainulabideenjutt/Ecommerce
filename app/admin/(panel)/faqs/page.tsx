import { can } from "@/shared/permissions";
import type { Metadata } from "next";
import Link from "next/link";
import ExternalLink from "lucide-react/icons/external-link";
import Plus from "lucide-react/icons/plus";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { FaqManager } from "@/components/admin/content/faq-manager";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listFaqs } from "@/server/services/faqs";

export const metadata: Metadata = { title: t("content.ui.faqs.title") };

// FR-11.1: questions shown on /faqs, in this order.
export default async function FaqsPage() {
  const staff = await requireStaffPage();
  if (!can(staff, "content.pages")) return <NoAccess />;
  return (
    <>
      <PageHeader
        title={t("content.ui.faqs.title")}
        description={t("content.ui.faqs.description")}
        action={
          <>
            <Button variant="outline" asChild>
              <Link href="/faqs" target="_blank">
                <ExternalLink aria-hidden />
                {t("content.ui.faqs.view")}
              </Link>
            </Button>
            <Button asChild>
              <Link href="/admin/faqs/new">
                <Plus />
                {t("content.ui.faqs.add")}
              </Link>
            </Button>
          </>
        }
      />
      <FaqManager faqs={listFaqs(getDb())} />
    </>
  );
}
