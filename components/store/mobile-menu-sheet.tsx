"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import Phone from "lucide-react/icons/phone";
import { useCloseOnBack } from "@/client/use-close-on-back";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { t } from "@/i18n/store";
import { cn } from "@/lib/utils";
import { displayPhone, telHref } from "@/shared/phone";
import type { PublicStoreConfig } from "@/shared/settings";
import type { StorefrontCategory } from "@/shared/storefront";
import { companyLinks, helpLinks, routes } from "./links";
import { useMyOrdersHref } from "./my-orders-link";
import { WhatsAppIcon } from "./whatsapp-icon";

const linkClass =
  "flex min-h-11 items-center rounded-lg px-3 text-sm font-medium transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const activeLinkClass = "bg-brand-soft font-semibold text-brand-soft-foreground hover:bg-brand-soft";

export function MobileMenuSheet({
  open,
  onOpenChange,
  config,
  categories = [],
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: PublicStoreConfig;
  categories?: StorefrontCategory[];
}) {
  const { store } = config;
  const pathname = usePathname();
  const isHome = pathname === routes.home;
  const isShop = pathname === routes.shop;
  const isWishlist = pathname === routes.wishlist;
  const isAccount = (pathname === routes.account || pathname.startsWith(`${routes.account}/`)) && !isWishlist;
  useCloseOnBack(open, () => onOpenChange(false));
  const myOrdersHref = useMyOrdersHref();

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="gap-0 p-0 data-[side=left]:w-[min(20rem,88vw)]">
        <SheetHeader className="flex-row items-center justify-between gap-2 border-b pe-14">
          <SheetTitle>{t("menu.title")}</SheetTitle>
          <SheetDescription className="sr-only">{t("menu.title")}</SheetDescription>
          <ThemeToggle />
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <nav aria-label={t("menu.title")} className="flex flex-col gap-6 px-3 py-4">
            <ul className="flex flex-col gap-0.5">
              <li>
                <SheetClose asChild>
                  <Link
                    href={routes.home}
                    prefetch={false}
                    aria-current={isHome ? "page" : undefined}
                    className={cn(linkClass, isHome && activeLinkClass)}
                  >
                    {t("nav.home")}
                  </Link>
                </SheetClose>
              </li>
              <li>
                <SheetClose asChild>
                  <Link
                    href={routes.shop}
                    prefetch={false}
                    aria-current={isShop ? "page" : undefined}
                    className={cn(linkClass, isShop && activeLinkClass)}
                  >
                    {t("footer.shopAll")}
                  </Link>
                </SheetClose>
              </li>
              <li>
                <SheetClose asChild>
                  <Link href={routes.newArrivals} prefetch={false} className={linkClass}>
                    {t("nav.newArrivals")}
                  </Link>
                </SheetClose>
              </li>
              <li>
                <SheetClose asChild>
                  <Link href={routes.onSale} prefetch={false} className={linkClass}>
                    {t("nav.onSale")}
                  </Link>
                </SheetClose>
              </li>
              <li>
                <SheetClose asChild>
                  <Link
                    href={routes.wishlist}
                    prefetch={false}
                    aria-current={isWishlist ? "page" : undefined}
                    className={cn(linkClass, isWishlist && activeLinkClass)}
                  >
                    {t("account.nav.wishlist")}
                  </Link>
                </SheetClose>
              </li>
              <li>
                <SheetClose asChild>
                  <Link
                    href={routes.account}
                    prefetch={false}
                    aria-current={isAccount ? "page" : undefined}
                    className={cn(linkClass, isAccount && activeLinkClass)}
                  >
                    {t("nav.account")}
                  </Link>
                </SheetClose>
              </li>
            </ul>

            {categories.length > 0 ? (
              <div>
                <h2 className="px-3 pb-1.5 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                  {t("nav.categories")}
                </h2>
                <ul className="flex flex-col gap-0.5">
                  {categories.map((cat) => {
                    const isCatActive = pathname === `/${cat.slug}`;
                    return (
                      <li key={cat.id}>
                        <SheetClose asChild>
                          <Link
                            href={`/${cat.slug}`}
                            prefetch={false}
                            aria-current={isCatActive ? "page" : undefined}
                            className={cn(linkClass, "justify-between gap-2", isCatActive && activeLinkClass)}
                          >
                            <span className="truncate">{cat.name}</span>
                            {cat.productCount > 0 ? (
                              <span
                                className={cn(
                                  "shrink-0 text-xs tabular-nums",
                                  isCatActive ? "text-brand-soft-foreground/80" : "text-muted-foreground",
                                )}
                              >
                                {cat.productCount}
                              </span>
                            ) : null}
                          </Link>
                        </SheetClose>
                        {cat.children && cat.children.length > 0 ? (
                          <ul className="ms-3 mt-0.5 flex flex-col gap-0.5 border-s border-border ps-2">
                            {cat.children.map((sub) => {
                              const isSubActive = pathname === `/${sub.slug}`;
                              return (
                                <li key={sub.id}>
                                  <SheetClose asChild>
                                    <Link
                                      href={`/${sub.slug}`}
                                      prefetch={false}
                                      aria-current={isSubActive ? "page" : undefined}
                                      className={cn(
                                        "flex min-h-11 items-center justify-between gap-2 rounded-lg px-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                        isSubActive
                                          ? activeLinkClass
                                          : "text-muted-foreground hover:bg-muted hover:text-foreground",
                                      )}
                                    >
                                      <span className="truncate">{sub.name}</span>
                                      {sub.productCount > 0 ? (
                                        <span
                                          className={cn(
                                            "shrink-0 text-xs tabular-nums",
                                            isSubActive ? "text-brand-soft-foreground/80" : undefined,
                                          )}
                                        >
                                          {sub.productCount}
                                        </span>
                                      ) : null}
                                    </Link>
                                  </SheetClose>
                                </li>
                              );
                            })}
                          </ul>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}

            <div>
              <h2 className="px-3 pb-1.5 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                {t("menu.help")}
              </h2>
              <ul className="flex flex-col gap-0.5">
                {helpLinks.map((link) => {
                  const href = link.href === routes.recentOrders ? myOrdersHref : link.href;
                  const isActive = pathname === href;
                  return (
                    <li key={link.href}>
                      <SheetClose asChild>
                        <Link
                          href={href}
                          prefetch={false}
                          aria-current={isActive ? "page" : undefined}
                          className={cn(linkClass, isActive && activeLinkClass)}
                        >
                          {t(link.labelKey)}
                        </Link>
                      </SheetClose>
                    </li>
                  );
                })}
              </ul>
            </div>

            {store.whatsappUrl || store.phone ? (
              <div className="flex flex-col gap-2 px-3">
                {store.whatsappUrl ? (
                  <Button asChild>
                    <a href={store.whatsappUrl} target="_blank" rel="noopener">
                      <WhatsAppIcon className="size-4" />
                      {t("menu.chatWhatsapp")}
                    </a>
                  </Button>
                ) : null}
                {store.phone ? (
                  <Button variant="outline" asChild>
                    <a href={telHref(store.phone)}>
                      <Phone aria-hidden />
                      {t("menu.callPhone", { phone: displayPhone(store.phone) })}
                    </a>
                  </Button>
                ) : null}
              </div>
            ) : null}

            <ul className="flex flex-col gap-0.5 border-t pt-3">
              {companyLinks.map((link) => {
                const isActive = pathname === link.href;
                return (
                  <li key={link.href}>
                    <SheetClose asChild>
                      <Link
                        href={link.href}
                        prefetch={false}
                        aria-current={isActive ? "page" : undefined}
                        className={cn(
                          "flex min-h-11 items-center rounded-lg px-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          isActive
                            ? activeLinkClass
                            : "text-muted-foreground hover:bg-muted hover:text-foreground",
                        )}
                      >
                        {t(link.labelKey)}
                      </Link>
                    </SheetClose>
                  </li>
                );
              })}
            </ul>
          </nav>
        </div>
      </SheetContent>
    </Sheet>
  );
}
