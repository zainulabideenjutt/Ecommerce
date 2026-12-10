import { BottomNav } from "@/components/store/bottom-nav";
import { CartDrawer } from "@/components/store/cart/cart-drawer";
import { AnalyticsScripts } from "@/components/store/analytics/analytics-scripts";
import { CartSync } from "@/components/store/cart/cart-sync";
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
    <div className="group/store flex min-h-dvh flex-col max-lg:pb-[calc(4rem+env(safe-area-inset-bottom))] max-lg:has-data-auth-page:pb-0 max-lg:has-data-mobile-buybar:pb-0">
      <CurrencyFormatSync format={config.store.currencyFormat} />
      <CartSync />
      <AnalyticsScripts config={config.analytics} />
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
      <SiteFooter config={config} categories={categories} />
      <BottomNav />
      <CartDrawer />
    </div>
  );
}
