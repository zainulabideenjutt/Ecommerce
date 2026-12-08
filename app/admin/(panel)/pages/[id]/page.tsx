import { can } from "@/shared/permissions";
import type { Metadata } from "next";
import Link from "next/link";
import ExternalLink from "lucide-react/icons/external-link";
import { notFound } from "next/navigation";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { DeletePageButton, PageForm } from "@/components/admin/content/page-form";
import { BackBar } from "@/components/admin/crumbs";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { env } from "@/server/lib/env";
import { findPage } from "@/server/services/pages";

export const metadata: Metadata = { title: t("content.ui.pages.edit") };

export default async function EditPagePage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaffPage();
  if (!can(staff, "content.pages")) return <NoAccess />;
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const page = findPage(getDb(), id);
  if (!page) notFound();

  return (
    <>
      <BackBar href="/admin/pages" label={t("content.ui.pages.back")} />
      <PageHeader
        title={page.title}
        description={page.isSystem ? t("content.ui.pages.systemNote", { slug: page.slug }) : `/pages/${page.slug}`}
        action={
          <>
            {page.isPublished ? (
              <Button variant="outline" asChild>
                <Link href={`/pages/${page.slug}`} target="_blank">
                  <ExternalLink aria-hidden />
                  {t("content.ui.pages.view")}
                </Link>
              </Button>
            ) : null}
            {page.isSystem ? null : <DeletePageButton id={page.id} title={page.title} />}
          </>
        }
      />
      <PageForm key={page.updatedAt} page={page} host={new URL(env().appUrl).host} />
    </>
  );
}
