import type { Metadata } from "next";
import { NotFoundContent } from "@/components/store/not-found-content";
import { SiteFooter } from "@/components/store/site-footer";
import { SiteHeader } from "@/components/store/site-header";
import { t } from "@/i18n";
import { getDb } from "@/server/db/client";
import { getPublicStoreConfig } from "@/server/services/store-config";
import { listPublicCategories } from "@/server/services/storefront-catalog";

export const metadata: Metadata = { title: t("notFound.title"), robots: { index: false } };

// Branded 404 with the normal header and footer, so unfinished links still lead somewhere useful.
export default function NotFound() {
  const db = getDb();
  const config = getPublicStoreConfig(db);
  const categories = listPublicCategories(db);
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader config={config} categories={categories} />
      <main id="main" className="flex-1">
        <NotFoundContent />
      </main>
      <SiteFooter config={config} categories={categories} />
    </div>
  );
}
