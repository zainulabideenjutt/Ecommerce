import Link from "next/link";
import ArrowLeft from "lucide-react/icons/arrow-left";
import Search from "lucide-react/icons/search";
import UserRound from "lucide-react/icons/user-round";
import { StoreLogo } from "@/components/store/content/store-logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import type { PublicStoreConfig } from "@/shared/settings";
import type { StorefrontCategory } from "@/shared/storefront";
import { AnnouncementBar } from "./announcement-bar";
import { CartBagLink } from "./cart-bag-link";
import { routes } from "./links";
import { MegaMenu } from "./mega-menu";
import { HeaderBackButton } from "./header-back-button";
import { MobileMenu } from "./mobile-menu";
import { SearchAutocomplete } from "./search-autocomplete";
import { StickyHeader } from "./sticky-header";
import { WishlistBadgeLink } from "./wishlist-badge-link";

// FR-1.3. The bag and wishlist counts update live from the client stores.
export function SiteHeader({
  config,
  categories = [],
}: {
  config: PublicStoreConfig;
  categories?: StorefrontCategory[];
}) {
  const label = t("header.searchLabel");
  const homeLabel = t("header.homeLabel", { name: config.store.name });
  return (
    <StickyHeader className="sticky top-0 z-40 bg-background/95 shadow-header backdrop-blur-xl supports-backdrop-filter:bg-background/80">
      {/* Sign-in pages get a quiet header: back link, wordmark, theme and account. */}
      <div className="mx-auto hidden h-16 max-w-7xl grid-cols-[1fr_auto_1fr] items-center gap-3 px-3 group-has-data-auth-page/store:grid lg:px-12">
        <Link
          href={routes.home}
          className="inline-flex min-h-11 w-fit items-center gap-1.5 rounded-md px-1 text-sm font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft aria-hidden className="size-4" />
          <span className="max-sm:sr-only">{t("auth.backToStore")}</span>
        </Link>
        <Link href={routes.home} className="inline-flex min-h-11 min-w-0 items-center rounded-md" aria-label={homeLabel}>
          <StoreLogo store={config.store} className="max-w-full truncate text-xl tracking-[0.14em] lg:text-2xl" imgClassName="h-9" />
        </Link>
        <div className="flex items-center justify-end gap-1">
          <ThemeToggle className="text-muted-foreground lg:size-11" />
          <Button variant="ghost" size="icon" asChild className="rounded-full lg:size-11">
            <Link href={routes.account} aria-label={t("nav.account")}>
              <span className="flex size-8 items-center justify-center rounded-full bg-primary-soft text-primary-foreground">
                <UserRound aria-hidden className="size-[1.125rem]" />
              </span>
            </Link>
          </Button>
        </div>
      </div>
      <div className="group-has-data-auth-page/store:hidden">
      <div className="max-lg:group-has-data-mobile-buybar/store:hidden">
        <AnnouncementBar
          deliveryMessage={config.delivery.message}
          openParcel={config.openParcelText}
          cod={config.paymentMethods.includes("cod") ? t("announcement.cod") : null}
        />
      </div>
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-3 lg:h-16 lg:gap-6 lg:px-12">
        {/* Product pages on phones: an app-style back arrow replaces the menu button. */}
        <HeaderBackButton className="hidden max-lg:group-has-data-mobile-buybar/store:inline-flex" />
        <span className="contents max-lg:group-has-data-mobile-buybar/store:hidden">
          <MobileMenu config={config} categories={categories} />
        </span>
        <Link href={routes.home} className="inline-flex min-h-11 min-w-0 items-center rounded-md" aria-label={homeLabel}>
          <StoreLogo
            store={config.store}
            className="max-w-full truncate text-xl tracking-[0.14em] lg:text-2xl lg:tracking-wider"
            imgClassName="h-9"
          />
        </Link>

        <SearchAutocomplete
          idPrefix="header-search-desktop"
          action="/search"
          label={label}
          placeholder={t("header.searchPlaceholderLong")}
          className="mx-auto hidden max-w-md lg:block"
          groupClassName="h-10 lg:h-10"
        />

        <nav aria-label={t("header.accountAndBag")} className="flex shrink-0 items-center lg:gap-2">
          <Button variant="link" asChild className="hidden px-0 font-normal text-muted-foreground hover:text-foreground hover:no-underline lg:inline-flex lg:h-11">
            <Link href={routes.trackOrder}>{t("nav.trackOrder")}</Link>
          </Button>
          <ThemeToggle className="hidden text-muted-foreground lg:inline-flex lg:size-11" />
          <Button
            variant="ghost"
            size="icon"
            asChild
            className="hidden text-muted-foreground max-lg:group-has-data-mobile-buybar/store:inline-flex"
          >
            <Link href={routes.search} aria-label={t("header.searchLabel")}>
              <Search aria-hidden className="size-5" />
            </Link>
          </Button>
          <span className="contents max-lg:group-has-data-mobile-buybar/store:hidden">
            <WishlistBadgeLink />
          </span>
          <Button variant="ghost" size="icon" asChild className="rounded-full max-lg:order-last max-lg:group-has-data-mobile-buybar/store:hidden lg:size-11">
            <Link href={routes.account} aria-label={t("nav.account")}>
              <span className="flex size-8 items-center justify-center rounded-full bg-primary-soft text-primary-foreground">
                <UserRound aria-hidden className="size-[1.125rem]" />
              </span>
            </Link>
          </Button>
          <CartBagLink />
        </nav>
      </div>

      <div className="px-4 pb-2.5 group-has-data-mobile-buybar/store:hidden lg:hidden">
        <SearchAutocomplete
          idPrefix="header-search-mobile"
          action="/search"
          label={label}
          placeholder={t("header.searchPlaceholder")}
          groupClassName="rounded-full px-1.5"
        />
      </div>
      <MegaMenu categories={categories} />
      </div>
    </StickyHeader>
  );
}
