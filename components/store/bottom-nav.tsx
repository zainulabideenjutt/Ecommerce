"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import Heart from "lucide-react/icons/heart";
import House from "lucide-react/icons/house";
import LayoutGrid from "lucide-react/icons/layout-grid";
import ShoppingBag from "lucide-react/icons/shopping-bag";
import UserRound from "lucide-react/icons/user-round";
import { closeCartDrawer, openCartDrawer, useCartDrawer } from "@/client/cart-drawer";
import { t, type StoreMessageKey } from "@/i18n/store";
import { cn } from "@/lib/utils";
import { tabForPath, type TabId } from "./bottom-nav-tabs";
import { routes } from "./links";

const itemClass =
  "flex min-h-11 min-w-14 flex-col items-center justify-center gap-0.5 rounded-lg text-[0.6875rem] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

type Tab = { id: TabId; labelKey: StoreMessageKey; icon: typeof House; href?: string };

const tabs: ReadonlyArray<Tab> = [
  { id: "home", href: routes.home, labelKey: "nav.home", icon: House },
  { id: "shop", href: routes.shop, labelKey: "nav.shop", icon: LayoutGrid },
  { id: "wishlist", href: routes.wishlist, labelKey: "nav.wishlistShort", icon: Heart },
  { id: "bag", labelKey: "nav.bag", icon: ShoppingBag },
  { id: "account", href: routes.account, labelKey: "nav.accountShort", icon: UserRound },
];

/**
 * Phone and tablet tab bar, on every store page except those with their own bottom buy bar
 * (data-mobile-buybar). Bag opens the bag drawer above the bar instead of leaving the page: while
 * the drawer is open the bar sits over its backdrop, stays tappable (CartDrawer lets its taps
 * through) and lights Bag only. Tapping another tab closes the drawer and opens that tab.
 */
export function BottomNav({ categorySlugs }: { categorySlugs: readonly string[] }) {
  const pathname = usePathname();
  const { open: bagOpen } = useCartDrawer();
  const current: TabId | null = bagOpen ? "bag" : tabForPath(pathname, categorySlugs);
  const stateClass = (active: boolean) => (active ? "font-semibold text-brand" : "text-muted-foreground");

  return (
    <nav
      data-bottom-nav=""
      aria-label={t("nav.quickLinks")}
      className={cn(
        "pointer-events-auto fixed inset-x-0 bottom-0 bg-background/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-1px_8px_rgb(0_0_0/0.06)] backdrop-blur-md group-has-data-mobile-buybar/store:hidden supports-backdrop-filter:bg-background/85 lg:hidden",
        // Over the drawer's backdrop (z-50) while the bag is open, and until its 200 ms exit ends;
        // solid then, so the dimmed backdrop doesn't show through and the bar looks unchanged.
        bagOpen
          ? "z-60 bg-background supports-backdrop-filter:bg-background"
          : "z-30 [transition:z-index_0s_200ms]",
      )}
    >
      <ul className="flex h-16 items-center justify-around px-2">
        {tabs.map((tab) => {
          const active = current === tab.id;
          const content = (
            <>
              <tab.icon aria-hidden className="size-[1.375rem]" />
              {t(tab.labelKey)}
            </>
          );
          return (
            <li key={tab.id}>
              {tab.href ? (
                <Link href={tab.href} prefetch={false} aria-current={active ? "page" : undefined} className={cn(itemClass, stateClass(active))}>
                  {content}
                </Link>
              ) : (
                <button
                  type="button"
                  aria-haspopup="dialog"
                  aria-expanded={bagOpen}
                  onClick={() => (bagOpen ? closeCartDrawer() : openCartDrawer())}
                  className={cn(itemClass, stateClass(active))}
                >
                  {content}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
