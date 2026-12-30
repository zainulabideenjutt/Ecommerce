import { BottomNav } from "@/components/store/bottom-nav";
import { CartDrawerLazy } from "@/components/store/cart/cart-drawer-lazy";
import { AnalyticsScripts } from "@/components/store/analytics/analytics-scripts";
import { CartSync } from "@/components/store/cart/cart-sync";
import { CurrencyFormatSync } from "@/components/store/content/currency-format";
import { SiteFooter } from "@/components/store/site-footer";
import { SiteHeader } from "@/components/store/site-header";
import { NavProgress } from "@/components/store/nav-progress";
import { PushPromptLazy } from "@/components/store/push-prompt-lazy";
import { StoreSessionProvider } from "@/components/store/store-session-context";
import { WhatsAppButton } from "@/components/store/whatsapp-button";
import { StoreWhatsAppProvider } from "@/components/store/whatsapp-context";
import { StoreWishlistProvider } from "@/components/store/wishlist-provider";
import { t } from "@/i18n";
import { isStaffRole } from "@/server/auth/permissions";
import {
  getCachedPublicCategories,
  getCachedPublicStoreConfig,
  getCachedUser,
} from "@/server/services/request-cache";
import type { StorefrontCategory } from "@/shared/storefront";

export async function StoreShell({ children }: Readonly<{ children: React.ReactNode }>) {
  const config = getCachedPublicStoreConfig();
  const categories = getCachedPublicCategories();
  const user = await getCachedUser();
  const isStaff = isStaffRole(user?.role);
  return (
    <StoreSessionProvider userId={user?.id ?? null} role={user?.role ?? null}>
      <StoreWishlistProvider>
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
          <PushPromptLazy />
          <WhatsAppButton whatsappUrl={config.store.whatsappUrl} greeting={config.store.whatsappGreeting} />
          <CartDrawerLazy />
        </div>
      </StoreWishlistProvider>
    </StoreSessionProvider>
  );
}

/** Every category slug (sub-categories too): category pages light the Shop tab. */
function categorySlugs(categories: StorefrontCategory[]): string[] {
  return categories.flatMap((category) => [category.slug, ...categorySlugs(category.children ?? [])]);
}
