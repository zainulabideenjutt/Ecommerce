"use client";

import Bell from "lucide-react/icons/bell";
import ChartColumn from "lucide-react/icons/chart-column";
import Activity from "lucide-react/icons/activity";
import ChevronDown from "lucide-react/icons/chevron-down";
import ExternalLink from "lucide-react/icons/external-link";
import CircleHelp from "lucide-react/icons/circle-help";
import CreditCard from "lucide-react/icons/credit-card";
import FileText from "lucide-react/icons/file-text";
import FolderTree from "lucide-react/icons/folder-tree";
import Image from "lucide-react/icons/image";
import LayoutDashboard from "lucide-react/icons/layout-dashboard";
import LayoutGrid from "lucide-react/icons/layout-grid";
import LoaderCircle from "lucide-react/icons/loader-circle";
import LogOut from "lucide-react/icons/log-out";
import MessageSquare from "lucide-react/icons/message-square";
import MessageSquareText from "lucide-react/icons/message-square-text";
import Package from "lucide-react/icons/package";
import PackageMinus from "lucide-react/icons/package-minus";
import Ruler from "lucide-react/icons/ruler";
import Settings from "lucide-react/icons/settings";
import ShieldX from "lucide-react/icons/shield-x";
import ShoppingBag from "lucide-react/icons/shopping-bag";
import Undo2 from "lucide-react/icons/undo-2";
import Tag from "lucide-react/icons/tag";
import Tags from "lucide-react/icons/tags";
import Ticket from "lucide-react/icons/ticket";
import Truck from "lucide-react/icons/truck";
import UserCheck from "lucide-react/icons/user-check";
import Users from "lucide-react/icons/users";
import { useEffect, useState, type ComponentType } from "react";
import Link, { useLinkStatus } from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Wordmark } from "@/components/brand/logo";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { adminContentApi } from "@/client/admin-content";
import { adminOrdersApi } from "@/client/admin-orders";
import { adminReviewsApi } from "@/client/admin-reviews";
import { authClient } from "@/client/auth-client";
import { t, type MessageKey } from "@/i18n";
import { cn } from "@/lib/utils";
import { can, type Permission } from "@/shared/permissions";
import { getVisibleNavGroups, type AdminRole } from "./admin-nav";

const ICONS: Record<string, ComponentType<{ className?: string }>> = {
  "/admin": LayoutDashboard,
  "/admin/reports": ChartColumn,
  "/admin/orders": ShoppingBag,
  "/admin/returns": Undo2,
  "/admin/customers": UserCheck,
  "/admin/blacklist": ShieldX,
  "/admin/products": Package,
  "/admin/categories": FolderTree,
  "/admin/brands": Tag,
  "/admin/attributes": Ruler,
  "/admin/tags": Tags,
  "/admin/inventory": PackageMinus,
  "/admin/coupons": Ticket,
  "/admin/banners": Image,
  "/admin/home-sections": LayoutGrid,
  "/admin/reviews": MessageSquareText,
  "/admin/pages": FileText,
  "/admin/faqs": CircleHelp,
  "/admin/messages": MessageSquare,
  "/admin/settings/store": Settings,
  "/admin/settings/delivery": Truck,
  "/admin/settings/payments": CreditCard,
  "/admin/settings/notifications": Bell,
  "/admin/users": Users,
  "/admin/activity": Activity,
};

const roleLabelKeys: Record<AdminRole, MessageKey> = { admin: "admin.role.admin", staff: "admin.role.staff" };

const footerActionClass =
  "inline-flex min-h-11 items-center gap-1.5 rounded-md px-1 text-xs font-semibold hover:underline lg:min-h-8";

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

export function AppSidebar({
  name,
  email,
  role,
  permissions,
}: {
  name: string;
  email: string;
  role: AdminRole;
  permissions: Permission[];
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { setOpenMobile } = useSidebar();
  // The clicked item is highlighted at once, before the next page arrives (dev mode has no prefetch).
  const [clickedHref, setClickedHref] = useState<string | null>(null);
  useEffect(() => setClickedHref(null), [pathname]);
  const currentPath = clickedHref ?? pathname;
  const isActive = (href: string) =>
    href === "/admin"
      ? currentPath === "/admin"
      : currentPath === href ||
        currentPath.startsWith(`${href}/`) ||
        // The Coupons tab in Settings is the same list as the sidebar's Coupons page.
        (href === "/admin/coupons" && currentPath === "/admin/settings/coupons");
  const visibleGroups = getVisibleNavGroups({ role, permissions });
  const canOrders = can({ role, permissions }, "orders.view");
  const canMessages = can({ role, permissions }, "content.messages");
  const canReviews = can({ role, permissions }, "marketing.reviews");

  // Pending-confirmation count for the Orders badge; refreshed on every navigation.
  const [pending, setPending] = useState(0);
  const [unread, setUnread] = useState(0);
  const [waitingReviews, setWaitingReviews] = useState(0);
  useEffect(() => {
    let live = true;
    if (canOrders) {
      adminOrdersApi
        .pendingCount()
        .then((n) => live && setPending(n))
        .catch(() => undefined);
    }
    if (canMessages) {
      adminContentApi
        .unreadCount()
        .then((n) => live && setUnread(n))
        .catch(() => undefined);
    }
    if (canReviews) {
      adminReviewsApi
        .pendingCount()
        .then((n) => live && setWaitingReviews(n))
        .catch(() => undefined);
    }
    return () => {
      live = false;
    };
  }, [pathname, canOrders, canMessages, canReviews]);

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="shrink-0 px-3 pt-4 group-data-[collapsible=icon]:px-2">
        <Link
          href="/admin"
          aria-label={t("admin.dashboardAria")}
          onClick={() => setOpenMobile(false)}
          className="flex min-h-11 flex-col justify-center rounded-md px-1 group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:px-0"
        >
          <Wordmark className="text-xl group-data-[collapsible=icon]:hidden" />
          <span className="text-xs font-medium tracking-widest text-muted-foreground uppercase group-data-[collapsible=icon]:hidden">
            {t("admin.brandSubtitle")}
          </span>
          <span aria-hidden className="hidden font-brand text-lg group-data-[collapsible=icon]:block">
            Z
          </span>
        </Link>
      </SidebarHeader>

      <SidebarContent className="min-h-0 flex-1 overflow-y-auto pb-2">
        <nav aria-label={t("admin.navAria")} className="pb-2">
          {visibleGroups.map((group) => (
            <Collapsible key={group.labelKey} defaultOpen className="group/collapsible">
              <SidebarGroup>
                <SidebarGroupLabel asChild>
                  <CollapsibleTrigger className="w-full cursor-pointer justify-between text-left text-xs font-semibold tracking-wider uppercase hover:text-sidebar-foreground">
                    <span>{t(group.labelKey)}</span>
                    <ChevronDown
                      aria-hidden
                      className="ml-auto size-3.5 opacity-0 transition-[transform,opacity] duration-200 group-hover/collapsible:opacity-100 group-data-[state=closed]/collapsible:opacity-100 group-data-[state=open]/collapsible:rotate-180 max-lg:opacity-100"
                    />
                  </CollapsibleTrigger>
                </SidebarGroupLabel>
                <CollapsibleContent>
                  <SidebarGroupContent>
                    <SidebarMenu>
                      {group.items.map((item) => {
                        const label = t(item.labelKey);
                        const Icon = ICONS[item.href] ?? LayoutDashboard;
                        return (
                          <SidebarMenuItem key={item.href}>
                            <SidebarMenuButton
                              asChild
                              isActive={isActive(item.href)}
                              tooltip={label}
                              className="h-11 justify-start gap-3 rounded-lg px-3 text-left data-active:bg-brand-container data-active:font-semibold data-active:text-brand-container-foreground lg:h-9"
                            >
                              <Link
                                href={item.href}
                                aria-current={isActive(item.href) ? "page" : undefined}
                                onClick={(e) => {
                                  setOpenMobile(false);
                                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && item.href !== pathname) setClickedHref(item.href);
                                }}
                              >
                                <Icon />
                                <span>{label}</span>
                                <NavPendingSpinner />
                              </Link>
                            </SidebarMenuButton>
                            {item.pendingBadge && pending > 0 ? (
                              <SidebarMenuBadge
                                data-testid="orders-pending-badge"
                                className="-translate-y-1/2 rounded-full bg-brand-container text-brand-container-foreground peer-data-[size=default]/menu-button:top-1/2 peer-hover/menu-button:text-brand-container-foreground peer-data-active/menu-button:bg-card peer-data-active/menu-button:text-brand-container-foreground"
                              >
                                {pending}
                                <span className="sr-only">{t("adminOrders.ui.nav.pendingSr")}</span>
                              </SidebarMenuBadge>
                            ) : null}
                            {item.unreadBadge && unread > 0 ? (
                              <SidebarMenuBadge
                                data-testid="messages-unread-badge"
                                className="-translate-y-1/2 bg-brand-soft text-brand-soft-foreground peer-data-[size=default]/menu-button:top-1/2 peer-hover/menu-button:text-brand-soft-foreground peer-data-active/menu-button:text-brand-soft-foreground"
                              >
                                {unread}
                                <span className="sr-only">{t("content.ui.nav.unreadSr")}</span>
                              </SidebarMenuBadge>
                            ) : null}
                            {item.reviewBadge && waitingReviews > 0 ? (
                              <SidebarMenuBadge
                                data-testid="reviews-waiting-badge"
                                className="-translate-y-1/2 bg-brand-soft text-brand-soft-foreground peer-data-[size=default]/menu-button:top-1/2 peer-hover/menu-button:text-brand-soft-foreground peer-data-active/menu-button:text-brand-soft-foreground"
                              >
                                {waitingReviews}
                                <span className="sr-only">{t("reviews.admin.waitingSr")}</span>
                              </SidebarMenuBadge>
                            ) : null}
                          </SidebarMenuItem>
                        );
                      })}
                    </SidebarMenu>
                  </SidebarGroupContent>
                </CollapsibleContent>
              </SidebarGroup>
            </Collapsible>
          ))}
        </nav>
      </SidebarContent>

      <SidebarFooter className="shrink-0 gap-2 bg-surface-mid p-3 group-data-[collapsible=icon]:p-2">
        <Link
          href="/admin/profile"
          onClick={() => setOpenMobile(false)}
          aria-label={t("admin.myProfile")}
          className="flex min-h-11 items-center gap-2.5 rounded-md hover:bg-surface-high/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <Avatar className="size-9 group-data-[collapsible=icon]:size-8" title={email}>
            <AvatarFallback className="bg-primary-soft text-xs font-semibold text-primary-foreground">{initials(name)}</AvatarFallback>
          </Avatar>
          <span className="grid min-w-0 flex-1 leading-tight group-data-[collapsible=icon]:hidden">
            <span className="truncate text-sm font-semibold">
              {name} · {t(roleLabelKeys[role])}
            </span>
            <span className="truncate text-xs text-muted-foreground">{email}</span>
          </span>
        </Link>
        <div className="flex items-center justify-between gap-2 group-data-[collapsible=icon]:flex-col">
          <Link href="/" target="_blank" aria-label={t("admin.viewStore")} className={cn(footerActionClass, "text-brand")}>
            <ExternalLink aria-hidden className="size-4" />
            <span className="group-data-[collapsible=icon]:hidden">{t("admin.viewStore")}</span>
          </Link>
          <button
            type="button"
            aria-label={t("admin.signOut")}
            className={footerActionClass}
            onClick={async () => {
              await authClient.signOut();
              router.replace("/admin/login");
              router.refresh();
            }}
          >
            <LogOut aria-hidden className="size-4" />
            <span className="group-data-[collapsible=icon]:hidden">{t("admin.signOut")}</span>
          </button>
        </div>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

/** Small spinner inside a sidebar link while its page is loading. */
function NavPendingSpinner() {
  const { pending } = useLinkStatus();
  return pending ? <LoaderCircle aria-hidden className="ms-auto size-3.5 animate-spin text-muted-foreground" /> : null;
}
