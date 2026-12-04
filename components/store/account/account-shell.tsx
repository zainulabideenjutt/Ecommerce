"use client";

import * as React from "react";
import Link from "next/link";
import Heart from "lucide-react/icons/heart";
import LayoutDashboard from "lucide-react/icons/layout-dashboard";
import LogOut from "lucide-react/icons/log-out";
import MapPin from "lucide-react/icons/map-pin";
import Truck from "lucide-react/icons/truck";
import UserRound from "lucide-react/icons/user-round";
import { authClient } from "@/client/auth-client";
import { useWishlistCount } from "@/client/wishlist-store";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";

export type AccountNavSection = "overview" | "orders" | "addresses" | "wishlist" | "profile";

interface AccountShellProps {
  active: AccountNavSection;
  ordersCount?: number;
  children: React.ReactNode;
}

export function AccountShell({ active, ordersCount, children }: AccountShellProps) {
  const { count: wishlistCount, isReady: wishlistReady } = useWishlistCount();
  const [signingOut, setSigningOut] = React.useState(false);

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await authClient.signOut();
      // A full load drops every cached customer query and clears the saved bag from this device.
      window.location.assign("/");
    } catch {
      setSigningOut(false);
    }
  };

  const navItems: Array<{
    key: AccountNavSection;
    href: string;
    label: string;
    icon: React.ReactNode;
    badge?: number | null;
    brandBadge?: boolean;
  }> = [
    {
      key: "overview",
      href: "/account",
      label: t("account.nav.overview"),
      icon: <LayoutDashboard aria-hidden className="size-4 shrink-0" />,
    },
    {
      key: "orders",
      href: "/account/orders",
      label: t("account.nav.orders"),
      icon: <Truck aria-hidden className="size-4 shrink-0" />,
      badge: typeof ordersCount === "number" && ordersCount > 0 ? ordersCount : null,
    },
    {
      key: "addresses",
      href: "/account/addresses",
      label: t("account.nav.addresses"),
      icon: <MapPin aria-hidden className="size-4 shrink-0" />,
    },
    {
      key: "wishlist",
      href: "/account/wishlist",
      label: t("account.nav.wishlist"),
      icon: <Heart aria-hidden className="size-4 shrink-0" />,
      badge: wishlistReady && wishlistCount > 0 ? wishlistCount : null,
      brandBadge: true,
    },
    {
      key: "profile",
      href: "/account#profile",
      label: t("account.nav.profile"),
      icon: <UserRound aria-hidden className="size-4 shrink-0" />,
    },
  ];

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:py-10">
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:gap-10">
        {/* Mobile & Tablet Horizontal Pill Nav */}
        <nav
          aria-label={t("account.title")}
          className="flex items-center gap-2 overflow-x-auto pb-1 lg:hidden"
        >
          {navItems.map((item) => {
            const isActive = item.key === active;
            return (
              <Link
                key={item.key}
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-medium whitespace-nowrap transition-colors",
                  isActive
                    ? "bg-primary-soft text-primary-foreground"
                    : "bg-surface text-muted-foreground hover:bg-surface-mid hover:text-foreground",
                )}
              >
                {item.icon}
                <span>{item.label}</span>
                {item.badge !== null && item.badge !== undefined ? (
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-xs font-semibold tabular-nums",
                      isActive
                        ? "bg-primary-foreground/20 text-primary-foreground"
                        : item.brandBadge
                          ? "bg-brand-container text-brand-container-foreground"
                          : "text-muted-foreground",
                    )}
                  >
                    {item.badge}
                  </span>
                ) : null}
              </Link>
            );
          })}
          <button
            type="button"
            disabled={signingOut}
            onClick={() => void handleSignOut()}
            className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full bg-surface px-4 text-sm font-medium whitespace-nowrap text-destructive transition-colors hover:bg-destructive-soft disabled:opacity-50"
          >
            <LogOut aria-hidden className="size-4 shrink-0" />
            <span>{t("account.nav.signOut")}</span>
          </button>
        </nav>

        {/* Desktop Sticky Left Rail */}
        <aside
          aria-label={t("account.title")}
          className="hidden lg:col-span-3 lg:sticky lg:top-28 lg:flex lg:flex-col lg:gap-1 lg:rounded-xl lg:bg-surface lg:p-3"
        >
          <p className="px-3 py-3 text-xs font-semibold tracking-widest text-muted-foreground uppercase">
            {t("account.portal")}
          </p>
          {navItems.map((item) => {
            const isActive = item.key === active;
            return (
              <Link
                key={item.key}
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "flex min-h-11 items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm transition-colors",
                  isActive
                    ? "bg-primary-soft font-semibold text-primary-foreground"
                    : "font-medium text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge !== null && item.badge !== undefined ? (
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
                      isActive
                        ? "bg-primary-foreground/20 text-primary-foreground"
                        : item.brandBadge
                          ? "bg-brand-container text-brand-container-foreground"
                          : "text-muted-foreground",
                    )}
                  >
                    {item.badge}
                  </span>
                ) : null}
              </Link>
            );
          })}
          <div className="my-1.5 border-t border-border" />
          <button
            type="button"
            disabled={signingOut}
            onClick={() => void handleSignOut()}
            className="flex min-h-10 items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium text-destructive transition-colors hover:bg-destructive-soft disabled:opacity-50"
          >
            <LogOut aria-hidden className="size-4 shrink-0" />
            <span>{t("account.nav.signOut")}</span>
          </button>
        </aside>

        {/* Main Content Column */}
        <div className="flex min-w-0 flex-col gap-8 lg:col-span-9">{children}</div>
      </div>
    </div>
  );
}
