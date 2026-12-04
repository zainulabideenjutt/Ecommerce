"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import Heart from "lucide-react/icons/heart";
import House from "lucide-react/icons/house";
import LayoutGrid from "lucide-react/icons/layout-grid";
import ShoppingBag from "lucide-react/icons/shopping-bag";
import UserRound from "lucide-react/icons/user-round";
import { openCartDrawer } from "@/client/cart-drawer";
import { t, type MessageKey } from "@/i18n";
import { cn } from "@/lib/utils";
import { routes } from "./links";

const itemClass =
  "flex min-h-11 min-w-14 flex-col items-center justify-center gap-0.5 rounded-lg text-[0.6875rem] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const links: ReadonlyArray<{ href: string; labelKey: MessageKey; icon: typeof House }> = [
  { href: routes.home, labelKey: "nav.home", icon: House },
  { href: routes.shop, labelKey: "nav.shop", icon: LayoutGrid },
  { href: routes.wishlist, labelKey: "nav.wishlistShort", icon: Heart },
  { href: routes.account, labelKey: "nav.accountShort", icon: UserRound },
];

// Phone and tablet tab bar. Pages with their own bottom buy bar (data-mobile-buybar) hide it.
export function BottomNav() {
  const pathname = usePathname();
  const stateClass = (active: boolean) => (active ? "font-semibold text-brand" : "text-muted-foreground");
  const items = links.map((link) => {
    const active = pathname === link.href;
    return (
      <li key={link.href}>
        <Link href={link.href} aria-current={active ? "page" : undefined} className={cn(itemClass, stateClass(active))}>
          <link.icon aria-hidden className="size-[1.375rem]" />
          {t(link.labelKey)}
        </Link>
      </li>
    );
  });
  items.splice(
    3,
    0,
    <li key="bag">
      <button type="button" aria-haspopup="dialog" onClick={() => openCartDrawer()} className={cn(itemClass, stateClass(pathname === routes.cart))}>
        <ShoppingBag aria-hidden className="size-[1.375rem]" />
        {t("nav.bag")}
      </button>
    </li>,
  );

  return (
    <nav
      aria-label={t("nav.quickLinks")}
      className="fixed inset-x-0 bottom-0 z-30 bg-background/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-1px_8px_rgb(0_0_0/0.06)] backdrop-blur-xl group-has-data-auth-page/store:hidden group-has-data-mobile-buybar/store:hidden supports-backdrop-filter:bg-background/80 lg:hidden"
    >
      <ul className="flex h-16 items-center justify-around px-2">{items}</ul>
    </nav>
  );
}
