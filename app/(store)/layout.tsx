import { CurrencyFormatSync } from "@/components/store/content/currency-format";
import { SiteFooter } from "@/components/store/site-footer";
import { SiteHeader } from "@/components/store/site-header";
import { getDb } from "@/server/db/client";
import { getPublicStoreConfig } from "@/server/services/store-config";
import { listPublicCategories } from "@/server/services/storefront-catalog";

// Settings and categories can change at any time from admin, so the shell is rendered per request.
export const dynamic = "force-dynamic";

export default function StoreLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const db = getDb();
  const config = getPublicStoreConfig(db);
  const categories = listPublicCategories(db);
  return (
    <div className="flex min-h-dvh flex-col">
      <CurrencyFormatSync format={config.store.currencyFormat} />
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-primary px-4 py-3 text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Skip to content
      </a>
      <SiteHeader config={config} categories={categories} />
      <main id="main" className="flex-1">
        {children}
      </main>
      <SiteFooter config={config} />
    </div>
  );
}
