import { redirect } from "next/navigation";
import { NoAccess } from "@/components/admin/admin-shell";
import { firstAllowedHref } from "@/components/admin/admin-nav";
import { can, type Permission } from "@/shared/permissions";
import type { Metadata } from "next";
import Link from "next/link";
import ArrowRight from "lucide-react/icons/arrow-right";
import type { ComponentType } from "react";
import Banknote from "lucide-react/icons/banknote";
import CalendarDays from "lucide-react/icons/calendar-days";
import Clock from "lucide-react/icons/clock";
import Image from "lucide-react/icons/image";
import Package from "lucide-react/icons/package";
import PackageMinus from "lucide-react/icons/package-minus";
import PackagePlus from "lucide-react/icons/package-plus";
import Plus from "lucide-react/icons/plus";
import ShoppingBag from "lucide-react/icons/shopping-bag";
import Users from "lucide-react/icons/users";
import Wallet from "lucide-react/icons/wallet";
import { DashboardChart } from "@/components/admin/dashboard/dashboard-chart";
import { StatCard } from "@/components/admin/dashboard/stat-card";
import { OrderList } from "@/components/admin/orders/order-list";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { t, type MessageKey } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { getDashboard } from "@/server/services/dashboard";
import { formatPKR } from "@/shared/money";

export const metadata: Metadata = { title: t("dashboard.title") };

const todayFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Karachi" });

const quickLinks: Array<{
  href: string;
  labelKey: MessageKey;
  icon: ComponentType<{ className?: string }>;
  /** Shown when the member holds any of these; admins see every link. */
  anyOf: Permission[] | "admin";
}> = [
  { href: "/admin/orders", labelKey: "dashboard.quick.orders", icon: ShoppingBag, anyOf: ["orders.view"] },
  { href: "/admin/products/new", labelKey: "dashboard.quick.addProduct", icon: PackagePlus, anyOf: ["catalog.products"] },
  { href: "/admin/products", labelKey: "dashboard.quick.products", icon: Package, anyOf: ["catalog.products"] },
  { href: "/admin/inventory", labelKey: "dashboard.quick.inventory", icon: PackageMinus, anyOf: ["inventory.view", "inventory.adjust"] },
  { href: "/admin/home-sections", labelKey: "dashboard.quick.banners", icon: Image, anyOf: ["marketing.storefront"] },
  { href: "/admin/users", labelKey: "dashboard.quick.team", icon: Users, anyOf: "admin" },
];

// FR-A1.1, FR-A1.2: today's and this month's figures, a 30-day chart and the latest orders.
// Staff get order counts only unless they may see sales figures (FR-A8.1, FR-A8.3).
export default async function AdminDashboardPage() {
  const staff = await requireStaffPage();
  if (!can(staff, "dashboard.view")) {
    // Sign-in lands here: send staff without the dashboard to their first allowed section.
    const first = firstAllowedHref(staff);
    if (first) redirect(first);
    return <NoAccess />;
  }
  const data = getDashboard(getDb(), staff);
  const isAdmin = data.sales !== null;
  const firstName = staff.name.split(" ")[0];
  const links = quickLinks.filter((l) => staff.role === "admin" || (l.anyOf !== "admin" && can(staff, ...l.anyOf)));

  return (
    <>
      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex min-w-0 max-w-3xl flex-col gap-2">
          <p className="flex flex-wrap items-center gap-2 text-xs font-semibold tracking-widest text-muted-foreground uppercase">
            <span aria-hidden className="size-1.5 rounded-full bg-brand" />
            <span className="text-brand">{t("dashboard.kicker")}</span>
            <span aria-hidden>/</span>
            <span>PKT (UTC+5)</span>
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-balance sm:text-[1.75rem]">
            {t("dashboard.title")} — {t("dashboard.welcomeName", { name: firstName })}{" "}
            <span className="font-normal text-muted-foreground">{t("dashboard.welcomeTail")}</span>
          </h1>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <span className="inline-flex h-11 items-center gap-2 rounded-lg bg-surface px-4 text-sm font-medium tabular-nums lg:h-9">
            <CalendarDays aria-hidden className="size-4 text-brand" />
            {todayFmt.format(new Date())}
          </span>
          {isAdmin ? (
            <Button asChild className="h-11 lg:h-9">
              <Link href="/admin/products/new">
                <Plus aria-hidden />
                {t("dashboard.quick.addProduct")}
              </Link>
            </Button>
          ) : null}
        </div>
      </div>

      <section aria-label={t("dashboard.figuresAria")} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {isAdmin && data.sales ? (
          <>
            <StatCard
              label={t("dashboard.salesToday")}
              value={formatPKR(data.sales.today)}
              testId="dashboard-sales-today"
              icon={Banknote}
              tint="bg-surface text-brand"
              hint={t("dashboard.salesHint")}
            />
            <StatCard
              label={t("dashboard.salesMonth")}
              value={formatPKR(data.sales.month)}
              testId="dashboard-sales-month"
              icon={Wallet}
              tint="bg-surface text-brand"
              hint={t("dashboard.salesHint")}
            />
          </>
        ) : null}
        <StatCard
          label={t("dashboard.ordersToday")}
          value={data.orders.today}
          testId="dashboard-orders-today"
          icon={ShoppingBag}
          tint="bg-surface text-muted-foreground"
        />
        <StatCard
          label={t("dashboard.ordersMonth")}
          value={data.orders.month}
          testId="dashboard-orders-month"
          icon={CalendarDays}
          tint="bg-surface text-muted-foreground"
        />
        <StatCard
          label={t("dashboard.pending")}
          value={data.pendingConfirmation}
          testId="dashboard-pending"
          icon={Clock}
          tint="bg-warning/10 text-warning-soft-foreground"
          tone={data.pendingConfirmation > 0 ? "warning" : "default"}
          link={{ href: "/admin/orders/pending", label: t("dashboard.pendingLink") }}
        />
        <StatCard
          label={t("dashboard.lowStock")}
          value={data.lowStock}
          testId="dashboard-low-stock"
          icon={PackageMinus}
          tint="bg-highlight-soft text-highlight-soft-foreground"
          tone="muted"
          link={{ href: "/admin/inventory", label: t("dashboard.lowStockLink") }}
        />
      </section>

      <Card className="mt-6" data-testid="dashboard-chart">
        <CardHeader>
          <CardTitle className="text-lg">
            <h2>{isAdmin ? t("dashboard.chart.salesTitle") : t("dashboard.chart.ordersTitle")}</h2>
          </CardTitle>
          <CardDescription>{t("dashboard.chart.description")}</CardDescription>
        </CardHeader>
        <CardContent>
          <DashboardChart chart={data.chart} metric={isAdmin ? "sales" : "orders"} />
        </CardContent>
      </Card>

      <section aria-labelledby="dashboard-latest" data-testid="dashboard-latest-orders" className="mt-6 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 id="dashboard-latest" className="text-lg font-semibold tracking-tight">
              {t("dashboard.latest.title")}
            </h2>
            <p className="text-sm text-muted-foreground">{t("dashboard.latest.description")}</p>
          </div>
          <Button variant="secondary" size="sm" asChild className="min-h-11 shrink-0 lg:min-h-8">
            <Link href="/admin/orders">
              {t("dashboard.latest.viewAll")}
              <ArrowRight aria-hidden />
            </Link>
          </Button>
        </div>
        <OrderList orders={data.latestOrders} filtered={false} showActions={false} />
      </section>

      <section aria-labelledby="dashboard-quick-heading" className="mt-6 flex flex-col gap-3">
        <h2 id="dashboard-quick-heading" className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
          {t("dashboard.quick.title")}
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="group flex min-h-16 items-center gap-3 rounded-xl bg-card p-3.5 text-sm font-semibold shadow-card transition-colors hover:bg-surface"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface text-muted-foreground transition-colors group-hover:bg-brand-soft group-hover:text-brand-soft-foreground">
                <l.icon className="size-4" />
              </span>
              <span className="line-clamp-2 leading-tight">{t(l.labelKey)}</span>
            </Link>
          ))}
        </div>
      </section>
    </>
  );
}
