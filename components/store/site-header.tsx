import Link from "next/link";
import ShoppingBag from "lucide-react/icons/shopping-bag";
import UserRound from "lucide-react/icons/user-round";
import { Wordmark } from "@/components/brand/logo";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { SearchField } from "@/components/ui/input";
import type { PublicStoreConfig } from "@/shared/settings";
import { AnnouncementBar } from "./announcement-bar";
import { routes } from "./links";
import { MobileMenu } from "./mobile-menu";

// FR-1.3. The bag count comes from the cart in Phase 6; until then it is 0 and the badge is hidden.
export function SiteHeader({ config, cartCount = 0 }: { config: PublicStoreConfig; cartCount?: number }) {
  const search = { label: "Search products", placeholder: "Search tracksuits…" };
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-white">
      <AnnouncementBar deliveryMessage={config.delivery.message} openParcel={config.openParcelText} />
      <div className="mx-auto grid max-w-7xl grid-cols-[1fr_auto_1fr] items-center gap-x-3 px-4 pt-2 pb-2 sm:px-6 lg:grid-cols-[auto_minmax(0,36rem)_1fr] lg:gap-x-10 lg:py-3">
        <div className="flex items-center">
          <MobileMenu config={config} />
          <Link href={routes.home} className="hidden min-h-11 items-center rounded-md no-underline lg:inline-flex" aria-label={`${config.store.name} home`}>
            <Wordmark name={config.store.name} className="text-[2.125rem]" />
          </Link>
        </div>

        <Link href={routes.home} className="inline-flex min-h-11 items-center rounded-md no-underline lg:hidden" aria-label={`${config.store.name} home`}>
          <Wordmark name={config.store.name} className="text-[1.875rem]" />
        </Link>

        <SearchField {...search} className="hidden w-full lg:block" />

        <nav aria-label="Account and bag" className="flex items-center justify-end gap-1">
          <Link href={routes.trackOrder} className="hidden min-h-11 items-center px-3 text-[0.9375rem] text-ink no-underline hover:text-primary xl:inline-flex">
            Track order
          </Link>
          <Link href={routes.account} aria-label="Your account" className={buttonClass("ghost", "icon")}>
            <UserRound aria-hidden className="size-6" />
          </Link>
          <Link
            href={routes.cart}
            aria-label={cartCount > 0 ? `Bag, ${cartCount} ${cartCount === 1 ? "item" : "items"}` : "Bag, empty"}
            className={buttonClass("ghost", "icon", "relative -me-2")}
          >
            <ShoppingBag aria-hidden className="size-6" />
            {cartCount > 0 ? (
              <Badge tone="count" aria-hidden className="absolute top-1 end-0.5">
                {cartCount > 99 ? "99+" : cartCount}
              </Badge>
            ) : null}
          </Link>
        </nav>

        <SearchField {...search} className="col-span-3 pt-1 lg:hidden" />
      </div>
    </header>
  );
}
