import { headers } from "next/headers";
import { BottomNav } from "@/components/store/bottom-nav";
import { CartDrawer } from "@/components/store/cart/cart-drawer";
import { AnalyticsScripts } from "@/components/store/analytics/analytics-scripts";
import { CartSync } from "@/components/store/cart/cart-sync";
import { CurrencyFormatSync } from "@/components/store/content/currency-format";
import { SiteFooter } from "@/components/store/site-footer";
import { SiteHeader } from "@/components/store/site-header";
import { NavProgress } from "@/components/store/nav-progress";
import { PushPrompt } from "@/components/store/push-prompt";
import { WhatsAppButton } from "@/components/store/whatsapp-button";
import { StoreWhatsAppProvider } from "@/components/store/whatsapp-context";
import { t } from "@/i18n";
import { getUserFromHeaders } from "@/server/auth/middleware";
import { isStaffRole } from "@/server/auth/permissions";
import { getDb } from "@/server/db/client";
import { getPublicStoreConfig } from "@/server/services/store-config";
import { listPublicCategories } from "@/server/services/storefront-catalog";
import type { StorefrontCategory } from "@/shared/storefront";

// Settings and categories can change at any time from admin, so the shell is rendered per request.
export const dynamic = "force-dynamic";

export default async function StoreLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const db = getDb();
  const config = getPublicStoreConfig(db);
  const categories = listPublicCategories(db);
  const user = await getUserFromHeaders(await headers()).catch(() => null);
  const isStaff = isStaffRole(user?.role);
  return (
    <div className="group/store flex min-h-dvh flex-col max-lg:pb-[calc(4rem+env(safe-area-inset-bottom))] max-lg:has-data-mobile-buybar:pb-[calc(4.5rem+env(safe-area-inset-bottom))]">
      <CurrencyFormatSync format={config.store.currencyFormat} />
      <NavProgress />
      <CartSync />
      {!isStaff ? <AnalyticsScripts config={config.analytics} /> : null}
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-primary px-4 py-3 text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {t("common.skipToContent")}
      </a>
      <SiteHeader config={config} categories={categories} />
      <StoreWhatsAppProvider
        value={{
          whatsappUrl: config.store.whatsappUrl,
          productMessage: config.store.whatsappProductMessage,
        }}
      >
        <main id="main" className="flex-1">
          {children}
        </main>
      </StoreWhatsAppProvider>
      <SiteFooter config={config} categories={categories} />
      <BottomNav categorySlugs={categorySlugs(categories)} />
      <PushPrompt />
      <WhatsAppButton whatsappUrl={config.store.whatsappUrl} greeting={config.store.whatsappGreeting} />
      <CartDrawer />
    </div>
  );
}

/** Every category slug (sub-categories too): category pages light the Shop tab. */
function categorySlugs(categories: StorefrontCategory[]): string[] {
  return categories.flatMap((category) => [category.slug, ...categorySlugs(category.children ?? [])]);
}
