import Link from "next/link";
import ShoppingBag from "lucide-react/icons/shopping-bag";
import UserRound from "lucide-react/icons/user-round";
import { Wordmark } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import type { PublicStoreConfig } from "@/shared/settings";
import type { StorefrontCategory } from "@/shared/storefront";
import { AnnouncementBar } from "./announcement-bar";
import { routes } from "./links";
import { MegaMenu } from "./mega-menu";
import { MobileMenu } from "./mobile-menu";
import { SearchAutocomplete } from "./search-autocomplete";

// FR-1.3. The bag count comes from the cart in Phase 6; until then it is 0 and the badge is hidden.
export function SiteHeader({
  config,
  categories = [],
  cartCount = 0,
}: {
  config: PublicStoreConfig;
  categories?: StorefrontCategory[];
  cartCount?: number;
}) {
  const search = { label: t("header.searchLabel"), placeholder: t("header.searchPlaceholder") };
  const homeLabel = t("header.homeLabel", { name: config.store.name });
  const bagLabel =
    cartCount === 0
      ? t("header.bagEmpty")
      : cartCount === 1
        ? t("header.bagOne")
        : t("header.bagMany", { count: cartCount });
  return (
    <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur supports-backdrop-filter:bg-background/80">
      <AnnouncementBar deliveryMessage={config.delivery.message} openParcel={config.openParcelText} />
      <div className="mx-auto grid max-w-7xl grid-cols-[1fr_auto_1fr] items-center gap-x-3 px-4 pt-2 pb-2 sm:px-6 lg:grid-cols-[auto_minmax(0,36rem)_1fr] lg:gap-x-10 lg:py-3">
        <div className="flex items-center">
          <MobileMenu config={config} categories={categories} />
          <Link href={routes.home} className="hidden min-h-11 items-center rounded-md lg:inline-flex" aria-label={homeLabel}>
            <Wordmark name={config.store.name} className="text-[1.875rem]" />
          </Link>
        </div>

        <Link href={routes.home} className="inline-flex min-h-11 items-center rounded-md lg:hidden" aria-label={homeLabel}>
          <Wordmark name={config.store.name} className="text-[1.75rem]" />
        </Link>

        <SearchAutocomplete idPrefix="header-search-desktop" action="/search" {...search} className="hidden lg:block" />

        <nav aria-label={t("header.accountAndBag")} className="flex items-center justify-end gap-1">
          <Button variant="ghost" asChild className="hidden lg:h-11 xl:inline-flex">
            <Link href={routes.trackOrder}>{t("nav.trackOrder")}</Link>
          </Button>
          <ThemeToggle className="hidden sm:inline-flex lg:size-11" />
          <Button variant="ghost" size="icon" asChild className="lg:size-11">
            <Link href={routes.account} aria-label={t("nav.account")}>
              <UserRound aria-hidden className="size-5" />
            </Link>
          </Button>
          <Button variant="ghost" size="icon" asChild className="relative -me-2 lg:size-11">
            <Link href={routes.cart} aria-label={bagLabel}>
              <ShoppingBag aria-hidden className="size-5" />
              {cartCount > 0 ? (
                <span aria-hidden className="absolute top-1 end-0.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-sale px-1 text-[0.625rem] font-semibold text-destructive-foreground tabular-nums">
                  {cartCount > 99 ? "99+" : cartCount}
                </span>
              ) : null}
            </Link>
          </Button>
        </nav>

        <SearchAutocomplete idPrefix="header-search-mobile" action="/search" {...search} className="col-span-3 pt-1 lg:hidden" />
      </div>
      {categories.length > 0 ? <MegaMenu categories={categories} /> : null}
    </header>
  );
}
