"use client";

import Activity from "lucide-react/icons/activity";
import ChevronsUpDown from "lucide-react/icons/chevrons-up-down";
import CircleHelp from "lucide-react/icons/circle-help";
import FileText from "lucide-react/icons/file-text";
import FolderTree from "lucide-react/icons/folder-tree";
import Image from "lucide-react/icons/image";
import LayoutDashboard from "lucide-react/icons/layout-dashboard";
import LayoutGrid from "lucide-react/icons/layout-grid";
import LogOut from "lucide-react/icons/log-out";
import MessageSquare from "lucide-react/icons/message-square";
import Package from "lucide-react/icons/package";
import PackageMinus from "lucide-react/icons/package-minus";
import Ruler from "lucide-react/icons/ruler";
import ShieldX from "lucide-react/icons/shield-x";
import ShoppingBag from "lucide-react/icons/shopping-bag";
import Settings from "lucide-react/icons/settings";
import Store from "lucide-react/icons/store";
import Tag from "lucide-react/icons/tag";
import Tags from "lucide-react/icons/tags";
import Truck from "lucide-react/icons/truck";
import Users from "lucide-react/icons/users";
import { useEffect, useState, type ComponentType } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Wordmark } from "@/components/brand/logo";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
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
import { authClient } from "@/client/auth-client";
import { t, type MessageKey } from "@/i18n";

type Role = "admin" | "staff";
type Item = { href: string; labelKey: MessageKey; icon: ComponentType<{ className?: string }>; adminOnly?: boolean; pendingBadge?: boolean; unreadBadge?: boolean };

// Sections grow phase by phase (orders, settings…). Staff never see admin-only ones.
const groups: Array<{ labelKey: MessageKey; items: Item[] }> = [
  { labelKey: "admin.group.overview", items: [{ href: "/admin", labelKey: "admin.nav.dashboard", icon: LayoutDashboard }] },
  {
    labelKey: "adminOrders.ui.nav.group",
    items: [
      { href: "/admin/orders", labelKey: "adminOrders.ui.nav.orders", icon: ShoppingBag, pendingBadge: true },
      { href: "/admin/blacklist", labelKey: "adminOrders.ui.nav.blacklist", icon: ShieldX },
    ],
  },
  {
    labelKey: "admin.group.catalog",
    items: [
      { href: "/admin/products", labelKey: "admin.nav.products", icon: Package, adminOnly: true },
      { href: "/admin/categories", labelKey: "admin.nav.categories", icon: FolderTree, adminOnly: true },
      { href: "/admin/brands", labelKey: "admin.nav.brands", icon: Tag, adminOnly: true },
      { href: "/admin/attributes", labelKey: "admin.nav.attributes", icon: Ruler, adminOnly: true },
      { href: "/admin/tags", labelKey: "admin.nav.tags", icon: Tags, adminOnly: true },
      { href: "/admin/inventory", labelKey: "admin.nav.inventory", icon: PackageMinus },
    ],
  },
  {
    labelKey: "admin.group.marketing",
    items: [
      { href: "/admin/banners", labelKey: "admin.nav.banners", icon: Image, adminOnly: true },
      { href: "/admin/home-sections", labelKey: "admin.nav.homeSections", icon: LayoutGrid, adminOnly: true },
    ],
  },
  {
    labelKey: "content.ui.nav.group",
    items: [
      { href: "/admin/pages", labelKey: "content.ui.nav.pages", icon: FileText, adminOnly: true },
      { href: "/admin/faqs", labelKey: "content.ui.nav.faqs", icon: CircleHelp, adminOnly: true },
      { href: "/admin/messages", labelKey: "content.ui.nav.messages", icon: MessageSquare, adminOnly: true, unreadBadge: true },
    ],
  },
  {
    labelKey: "settings.ui.nav.group",
    items: [
      { href: "/admin/settings/store", labelKey: "settings.ui.nav.store", icon: Settings, adminOnly: true },
      { href: "/admin/settings/delivery", labelKey: "settings.ui.nav.delivery", icon: Truck, adminOnly: true },
    ],
  },
  {
    labelKey: "admin.group.team",
    items: [
      { href: "/admin/users", labelKey: "admin.nav.users", icon: Users, adminOnly: true },
      { href: "/admin/activity", labelKey: "admin.nav.activity", icon: Activity, adminOnly: true },
    ],
  },
];

const roleLabelKeys: Record<Role, MessageKey> = { admin: "admin.role.admin", staff: "admin.role.staff" };

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

export function AppSidebar({ name, email, role }: { name: string; email: string; role: Role }) {
  const pathname = usePathname();
  const router = useRouter();
  const { setOpenMobile } = useSidebar();
  const isActive = (href: string) => (href === "/admin" ? pathname === "/admin" : pathname.startsWith(href));
  // Pending-confirmation count for the Orders badge; refreshed on every navigation.
  const [pending, setPending] = useState(0);
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    let live = true;
    adminOrdersApi
      .pendingCount()
      .then((n) => live && setPending(n))
      .catch(() => undefined);
    if (role === "admin") {
      adminContentApi
        .unreadCount()
        .then((n) => live && setUnread(n))
        .catch(() => undefined);
    }
    return () => {
      live = false;
    };
  }, [pathname, role]);

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild>
              <Link href="/admin" aria-label={t("admin.dashboardAria")} onClick={() => setOpenMobile(false)}>
                <span className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary font-brand text-lg text-sidebar-primary-foreground">
                  Z
                </span>
                <span className="grid flex-1 text-left leading-tight">
                  <Wordmark className="text-lg" />
                  <span className="truncate text-xs text-muted-foreground">{t("admin.brandSubtitle")}</span>
                </span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        <nav aria-label={t("admin.navAria")}>
          {groups.map((group) => {
            const items = group.items.filter((i) => role === "admin" || !i.adminOnly);
            if (!items.length) return null;
            return (
              <SidebarGroup key={group.labelKey}>
                <SidebarGroupLabel>{t(group.labelKey)}</SidebarGroupLabel>
                <SidebarMenu>
                  {items.map((item) => {
                    const label = t(item.labelKey);
                    return (
                      <SidebarMenuItem key={item.href}>
                        <SidebarMenuButton asChild isActive={isActive(item.href)} tooltip={label}>
                          <Link
                            href={item.href}
                            aria-current={isActive(item.href) ? "page" : undefined}
                            onClick={() => setOpenMobile(false)}
                          >
                            <item.icon />
                            <span>{label}</span>
                          </Link>
                        </SidebarMenuButton>
                        {item.pendingBadge && pending > 0 ? (
                          <SidebarMenuBadge
                            data-testid="orders-pending-badge"
                            className="-translate-y-1/2 bg-warning-soft text-warning-soft-foreground peer-data-[size=default]/menu-button:top-1/2 peer-hover/menu-button:text-warning-soft-foreground peer-data-active/menu-button:text-warning-soft-foreground"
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
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroup>
            );
          })}
        </nav>
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton size="lg" aria-label={t("admin.accountAria", { name })} className="data-[state=open]:bg-sidebar-accent">
                  <Avatar className="size-8 rounded-lg">
                    <AvatarFallback className="rounded-lg">{initials(name)}</AvatarFallback>
                  </Avatar>
                  <span className="grid flex-1 text-left text-sm leading-tight">
                    <span className="truncate font-medium">{name}</span>
                    <span className="truncate text-xs text-muted-foreground">{t(roleLabelKeys[role])}</span>
                  </span>
                  <ChevronsUpDown className="ml-auto size-4" />
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="start" className="w-(--radix-dropdown-menu-trigger-width) min-w-56">
                <DropdownMenuLabel className="font-normal">
                  <span className="block font-medium text-foreground">{name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{email}</span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link href="/" target="_blank">
                    <Store />
                    {t("admin.viewStore")}
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={async () => {
                    await authClient.signOut();
                    router.replace("/admin/login");
                    router.refresh();
                  }}
                >
                  <LogOut />
                  {t("admin.signOut")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
