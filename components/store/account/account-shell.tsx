"use client";

import * as React from "react";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import Heart from "lucide-react/icons/heart";
import ShieldCheck from "lucide-react/icons/shield-check";
import LayoutDashboard from "lucide-react/icons/layout-dashboard";
import LogOut from "lucide-react/icons/log-out";
import MapPin from "lucide-react/icons/map-pin";
import MessageSquareText from "lucide-react/icons/message-square-text";
import Truck from "lucide-react/icons/truck";
import UserRound from "lucide-react/icons/user-round";
import { authClient } from "@/client/auth-client";
import { useWishlistCount } from "@/client/wishlist-store";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import type { StaffRole } from "@/server/auth/permissions";
import { accountApi, accountKeys } from "./account-api";
import { TeamAccountBanner } from "./team-account";

export type AccountNavSection = "overview" | "orders" | "addresses" | "wishlist" | "reviews" | "profile";

function sectionFromPath(pathname: string): AccountNavSection {
  if (pathname.startsWith("/account/orders")) return "orders";
  if (pathname.startsWith("/account/addresses")) return "addresses";
  if (pathname.startsWith("/account/wishlist")) return "wishlist";
  if (pathname.startsWith("/account/reviews")) return "reviews";
  if (pathname.startsWith("/account/profile")) return "profile";
  return "overview";
}

// Lets a nav <Link> tell the shell that its navigation is in flight (vinext/Next useLinkStatus:
// at most one link is pending; it clears when the new page has rendered, or when another
// navigation, back/forward included, takes over).
const PendingSectionContext = React.createContext<(section: AccountNavSection, pending: boolean) => void>(() => {});

function ReportPendingSection({ section }: { section: AccountNavSection }) {
  const { pending } = useLinkStatus();
  const report = React.useContext(PendingSectionContext);
  React.useLayoutEffect(() => {
    report(section, pending);
  }, [report, section, pending]);
  return null;
}

// Rendered once by app/(store)/account/(portal)/layout.tsx, so it stays put between sections.
export function AccountShell({ children, teamRole = null }: { children: React.ReactNode; teamRole?: StaffRole | null }) {
  const pathname = usePathname();
  const active = sectionFromPath(pathname);
  // Shares the cache with the overview and addresses pages, which load the same profile.
  const profileQuery = useQuery({
    queryKey: accountKeys.profile,
    queryFn: ({ signal }) => accountApi.getProfile(signal),
  });
  const ordersCount = profileQuery.data?.stats.totalOrders;
  const { count: wishlistCount, isReady: wishlistReady } = useWishlistCount();
  const [signingOut, setSigningOut] = React.useState(false);

  // The highlighted item has one rule: the section whose link is loading right now (so a click
  // shows at once, even when the page takes a moment), otherwise the section in the URL.
  const [pendingSection, setPendingSection] = React.useState<AccountNavSection | null>(null);
  const reportPending = React.useCallback((section: AccountNavSection, pending: boolean) => {
    setPendingSection((prev) => (pending ? section : prev === section ? null : prev));
  }, []);
  const current: AccountNavSection = pendingSection ?? active;

  // Phones: the pill row scrolls sideways, so bring the active pill into view.
  const pillNavRef = React.useRef<HTMLElement>(null);
  React.useEffect(() => {
    const nav = pillNavRef.current;
    const pill = nav?.querySelector<HTMLElement>("[data-highlighted]");
    if (!nav || !pill) return;
    nav.scrollLeft = pill.offsetLeft - (nav.clientWidth - pill.offsetWidth) / 2;
  }, [current]);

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
      key: "reviews",
      href: "/account/reviews",
      label: t("account.nav.reviews"),
      icon: <MessageSquareText aria-hidden className="size-4 shrink-0" />,
    },
    {
      key: "profile",
      href: "/account/profile",
      label: t("account.nav.profile"),
      icon: <UserRound aria-hidden className="size-4 shrink-0" />,
    },
  ];

  return (
    <PendingSectionContext.Provider value={reportPending}>
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:py-10">
      {teamRole ? (
        <div className="mb-6 lg:mb-10">
          <TeamAccountBanner role={teamRole} />
        </div>
      ) : null}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:gap-10">
        {/* Mobile & Tablet Horizontal Pill Nav */}
        <nav
          ref={pillNavRef}
          aria-label={t("account.title")}
          className="relative flex items-center gap-2 overflow-x-auto pb-1 lg:hidden"
        >
          {navItems.map((item) => {
            const isActive = item.key === current;
            return (
              <Link
                key={item.key}
                href={item.href}
                aria-current={item.key === active ? "page" : undefined}
                data-highlighted={isActive || undefined}
                className={cn(
                  "inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-medium whitespace-nowrap transition-colors",
                  isActive
                    ? "bg-primary-soft text-primary-foreground"
                    : "bg-surface text-muted-foreground hover:bg-surface-mid hover:text-foreground",
                )}
              >
                <ReportPendingSection section={item.key} />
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
            const isActive = item.key === current;
            return (
              <Link
                key={item.key}
                href={item.href}
                aria-current={item.key === active ? "page" : undefined}
                data-highlighted={isActive || undefined}
                className={cn(
                  "flex min-h-11 items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm transition-colors",
                  isActive
                    ? "bg-primary-soft font-semibold text-primary-foreground"
                    : "font-medium text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <ReportPendingSection section={item.key} />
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
          {teamRole ? (
            <Link
              href="/admin"
              className="flex min-h-10 items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <ShieldCheck aria-hidden className="size-4 shrink-0" />
              <span>{t("account.nav.adminPanel")}</span>
            </Link>
          ) : null}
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
        <div data-account-content className="flex min-w-0 flex-col gap-8 lg:col-span-9">{children}</div>
      </div>
    </div>
    </PendingSectionContext.Provider>
  );
}
