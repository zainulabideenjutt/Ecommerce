import { headers } from "next/headers";
import Link from "next/link";
import ArrowLeft from "lucide-react/icons/arrow-left";
import Lock from "lucide-react/icons/lock";
import { AnalyticsScripts } from "@/components/store/analytics/analytics-scripts";
import { CartSync } from "@/components/store/cart/cart-sync";
import { CurrencyFormatSync } from "@/components/store/content/currency-format";
import { StoreLogo } from "@/components/store/content/store-logo";
import { routes } from "@/components/store/links";
import { ThemeToggle } from "@/components/theme-toggle";
import { t } from "@/i18n";
import { getUserFromHeaders } from "@/server/auth/middleware";
import { isStaffRole } from "@/server/auth/permissions";
import { getDb } from "@/server/db/client";
import { getPublicStoreConfig } from "@/server/services/store-config";

// FR-6 / Stitch C8: distraction-free checkout header (Back to bag | centered ZAIN WEAR | Secure checkout + ThemeToggle),
// with zero search/mega-menu so the shopper stays focused on completing checkout.
export const dynamic = "force-dynamic";

export default async function CheckoutLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const config = getPublicStoreConfig(getDb());
  const user = await getUserFromHeaders(await headers()).catch(() => null);
  const isStaff = isStaffRole(user?.role);
  const year = new Date().getFullYear();
  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <CurrencyFormatSync format={config.store.currencyFormat} />
      <CartSync />
      {!isStaff ? <AnalyticsScripts config={config.analytics} /> : null}
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-primary px-4 py-3 text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {t("checkout.shell.skip")}
      </a>
      <header className="sticky top-0 z-40 bg-background/85 shadow-header backdrop-blur-xl">
        <div className="mx-auto grid h-16 max-w-6xl grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 sm:px-6">
          <Link
            href={routes.cart}
            className="inline-flex min-h-11 w-fit items-center gap-1.5 rounded-md px-1 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <ArrowLeft aria-hidden className="size-4" />
            <span className="max-sm:sr-only">{t("checkout.shell.backToBag")}</span>
          </Link>
          <Link
            href={routes.home}
            className="inline-flex min-h-11 min-w-0 items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={t("header.homeLabel", { name: config.store.name })}
          >
            <StoreLogo store={config.store} className="max-w-full truncate text-xl tracking-[0.14em] lg:text-2xl" imgClassName="h-9" />
          </Link>
          <div className="flex items-center justify-end gap-2 sm:gap-3">
            <span className="inline-flex items-center gap-1.5 text-sm font-medium text-brand">
              <Lock aria-hidden className="size-4" />
              <span className="max-sm:sr-only">{t("checkout.shell.secure")}</span>
            </span>
            <ThemeToggle />
          </div>
        </div>
      </header>
      <main id="main" className="flex-1">
        {children}
      </main>
      <footer className="px-4 py-8 text-center text-xs text-muted-foreground">
        <p>{t("footer.copyright", { year, name: config.store.name })}</p>
      </footer>
    </div>
  );
}
