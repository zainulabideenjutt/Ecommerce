import type { Metadata } from "next";
import Link from "next/link";
import ArrowLeft from "lucide-react/icons/arrow-left";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Wordmark } from "@/components/brand/logo";
import { AccountDashboard } from "@/components/store/account/account-dashboard";
import { AccountShell } from "@/components/store/account/account-shell";
import { getRawNextParam, resolvePostSignInRedirect } from "@/components/store/account/auth-helpers";
import { CustomerAuthView } from "@/components/store/account/customer-auth-view";
import { BottomNav } from "@/components/store/bottom-nav";
import { CartDrawerLazy } from "@/components/store/cart/cart-drawer-lazy";
import { CartSync } from "@/components/store/cart/cart-sync";
import { CurrencyFormatSync } from "@/components/store/content/currency-format";
import { ZipVisual } from "@/components/store/home/zip-visual";
import { routes } from "@/components/store/links";
import { StoreSessionProvider } from "@/components/store/store-session-context";
import { StoreShell } from "@/components/store/store-shell";
import { ThemeToggle } from "@/components/theme-toggle";
import { t } from "@/i18n";
import { getUserFromHeaders } from "@/server/auth/middleware";
import { isStaffRole } from "@/server/auth/permissions";
import { getDb } from "@/server/db/client";
import { getCustomerProfile } from "@/server/services/customer-account";
import { getCachedPublicCategories } from "@/server/services/request-cache";
import { getPublicStoreConfig } from "@/server/services/store-config";
import { isWhatsAppOtpEnabled } from "@/server/services/whatsapp-settings";
import { isAdminPath, resolveAdminRedirect } from "@/shared/safe-redirect";
import type { StorefrontCategory } from "@/shared/storefront";

export const dynamic = "force-dynamic";

function categorySlugs(categories: StorefrontCategory[]): string[] {
  return categories.flatMap((category) => [category.slug, ...categorySlugs(category.children ?? [])]);
}

export async function generateMetadata(): Promise<Metadata> {
  const user = await getUserFromHeaders(await headers());
  return {
    title: user ? t("account.title") : t("auth.tab.signIn"),
    robots: { index: false },
  };
}

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const rawNext = getRawNextParam(sp);
  const user = await getUserFromHeaders(await headers());
  const db = getDb();

  if (user) {
    if (rawNext) {
      if (isStaffRole(user.role) && isAdminPath(rawNext)) {
        redirect(resolveAdminRedirect(rawNext));
      }
      if (!isStaffRole(user.role)) {
        const target = resolvePostSignInRedirect(user.role, rawNext);
        if (target !== "/account") {
          redirect(target);
        }
      }
    }
    return (
      <StoreShell>
        <AccountShell teamRole={isStaffRole(user.role) ? user.role : null}>
          <AccountDashboard
            initialProfile={getCustomerProfile(db, user.id)}
            whatsappOtpEnabled={isWhatsAppOtpEnabled(db)}
          />
        </AccountShell>
      </StoreShell>
    );
  }

  const config = getPublicStoreConfig(db);
  const categories = getCachedPublicCategories();
  const rawTab = sp.tab;
  const initialTab = (Array.isArray(rawTab) ? rawTab[0] : rawTab) === "signup" ? "signup" : "signin";
  const googleEnabled = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

  return (
    <StoreSessionProvider userId={null} role={null}>
      <CurrencyFormatSync format={config.store.currencyFormat} />
      <CartSync />
      <div className="grid min-h-dvh max-lg:pb-[calc(4rem+env(safe-area-inset-bottom))] lg:grid-cols-2">
        <a
          href="#account-auth-main"
          className="sr-only z-50 rounded-md bg-primary px-4 py-3 text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
        >
          {t("common.skipToContent")}
        </a>
        <div className="flex flex-col gap-4 p-6 md:p-10">
          <div className="flex items-center justify-between gap-2">
            <Link
              href={routes.home}
              aria-label={config.store.name}
              className="inline-flex min-h-11 items-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring lg:min-h-0"
            >
              <Wordmark name={config.store.name} className="text-2xl sm:text-3xl" />
            </Link>
            <div className="flex items-center gap-1 sm:gap-2">
              <Link
                href={routes.home}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors hover:bg-surface hover:text-foreground lg:min-h-9"
              >
                <ArrowLeft aria-hidden className="size-4 shrink-0" />
                <span>{t("auth.backToStore")}</span>
              </Link>
              <ThemeToggle />
            </div>
          </div>
          <main id="account-auth-main" className="flex flex-1 items-center justify-center py-4">
            <div className="w-full max-w-sm">
              <CustomerAuthView
                initialTab={initialTab}
                rawNext={rawNext}
                googleEnabled={googleEnabled}
                storeName={config.store.name}
                whatsappOtpEnabled={isWhatsAppOtpEnabled(db)}
              />
            </div>
          </main>
        </div>
        {/* Brand panel: dark surface in both themes with inverse foreground text. */}
        <div className="relative hidden overflow-hidden bg-inverse lg:block">
          <ZipVisual className="absolute inset-0 size-full" />
          <div className="absolute inset-0 flex flex-col justify-between bg-gradient-to-t from-inverse/90 via-inverse/20 to-inverse/40 p-10 text-inverse-foreground dark:from-background/90 dark:via-background/20 dark:to-background/40 dark:text-foreground">
            <Wordmark name={config.store.name} inverse className="text-4xl" />
            <blockquote className="max-w-md space-y-2">
              <p className="text-lg leading-relaxed">{t("auth.brandPanelQuote")}</p>
              <footer className="text-sm opacity-80">{config.store.name}</footer>
            </blockquote>
          </div>
        </div>
      </div>
      <BottomNav categorySlugs={categorySlugs(categories)} />
      <CartDrawerLazy />
    </StoreSessionProvider>
  );
}
