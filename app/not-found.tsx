import type { Metadata } from "next";
import Link from "next/link";
import { SearchField } from "@/components/ui/input";
import { buttonClass } from "@/components/ui/button";
import { SiteFooter } from "@/components/store/site-footer";
import { SiteHeader } from "@/components/store/site-header";
import { t } from "@/i18n";
import { getDb } from "@/server/db/client";
import { getPublicStoreConfig } from "@/server/services/store-config";

export const metadata: Metadata = { title: t("notFound.title"), robots: { index: false } };

// Branded 404 with the normal header and footer, so unfinished links still lead somewhere useful.
export default function NotFound() {
  const config = getPublicStoreConfig(getDb());
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader config={config} />
      <main id="main" className="flex-1">
        <section className="mx-auto max-w-xl px-4 py-16 text-center sm:py-24">
          <p className="font-display text-7xl text-ink">404</p>
          <h1 className="mt-4 text-3xl text-ink sm:text-4xl">{t("notFound.title")}</h1>
          <p className="mt-4 text-lg leading-8 text-muted">{t("notFound.body")}</p>
          <SearchField label="Search products" placeholder="Search tracksuits…" className="mx-auto mt-8 max-w-sm text-start" />
          <Link href="/" className={buttonClass("primary", "lg", "mt-6")}>
            {t("notFound.cta")}
          </Link>
        </section>
      </main>
      <SiteFooter config={config} />
    </div>
  );
}
