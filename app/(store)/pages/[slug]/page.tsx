import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { RichHtml } from "@/components/store/content/rich-html";
import { StorePageShell } from "@/components/store/orders/order-parts";
import { t } from "@/i18n";
import { getDb } from "@/server/db/client";
import { findPublicPage } from "@/server/services/pages";
import { breadcrumbJsonLd, plainExcerpt, serializeJsonLd, shareMetadata } from "@/server/services/seo";
import { formatDate } from "@/shared/format";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const db = getDb();
  const page = findPublicPage(db, (await params).slug);
  // notFound() here (before streaming starts) keeps a real 404 status despite loading.tsx.
  if (!page) notFound();
  const title = page.metaTitle || page.title;
  const description = page.metaDescription || plainExcerpt(page.bodyHtml) || undefined;
  return { title, description, ...shareMetadata(db, { title, description, path: `/pages/${page.slug}` }) };
}

// FR-11.1: About us, policies and any other page written in admin.
export default async function StaticPage({ params }: Props) {
  const page = findPublicPage(getDb(), (await params).slug);
  if (!page) notFound();
  const crumbsLd = breadcrumbJsonLd([
    { name: t("nav.home"), path: "/" },
    { name: page.title },
  ]);
  return (
    <StorePageShell crumbs={[{ label: page.title }]}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(crumbsLd) }} />
      <article className="flex flex-col gap-6">
        <header className="flex flex-col gap-1">
          <h1 className="font-heading text-2xl font-semibold tracking-tight sm:text-3xl">{page.title}</h1>
          <p className="text-sm text-muted-foreground">{t("content.ui.store.lastUpdated", { date: formatDate(page.updatedAt) })}</p>
        </header>
        <RichHtml html={page.bodyHtml} testId="page-body" />
      </article>
    </StorePageShell>
  );
}
