import type { Metadata } from "next";
import Link from "next/link";
import Banknote from "lucide-react/icons/banknote";
import CalendarDays from "lucide-react/icons/calendar-days";
import Clock from "lucide-react/icons/clock";
import PackageMinus from "lucide-react/icons/package-minus";
import ShoppingBag from "lucide-react/icons/shopping-bag";
import Wallet from "lucide-react/icons/wallet";
import { PageHeader } from "@/components/admin/admin-shell";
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

const quickLinks: Array<{ href: string; labelKey: MessageKey; adminOnly?: boolean }> = [
  { href: "/admin/orders", labelKey: "dashboard.quick.orders" },
  { href: "/admin/products/new", labelKey: "dashboard.quick.addProduct", adminOnly: true },
  { href: "/admin/products", labelKey: "dashboard.quick.products", adminOnly: true },
  { href: "/admin/inventory", labelKey: "dashboard.quick.inventory" },
  { href: "/admin/banners", labelKey: "dashboard.quick.banners", adminOnly: true },
  { href: "/admin/users", labelKey: "dashboard.quick.team", adminOnly: true },
];

// FR-A1.1, FR-A1.2: today's and this month's figures, a 30-day chart and the latest orders.
// Staff get order counts only; the server sends them no sales figures (FR-A8.1).
export default async function AdminDashboardPage() {
  const staff = await requireStaffPage();
  const data = getDashboard(getDb(), staff);
  const isAdmin = staff.role === "admin" && data.sales !== null;
  const firstName = staff.name.split(" ")[0];
  const links = quickLinks.filter((l) => staff.role === "admin" || !l.adminOnly);

  return (
    <>
      <PageHeader title={t("dashboard.title")} description={t("dashboard.welcome", { name: firstName })} />

      <section aria-label={t("dashboard.figuresAria")} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {isAdmin && data.sales ? (
          <>
            <StatCard
              label={t("dashboard.salesToday")}
              value={formatPKR(data.sales.today)}
              testId="dashboard-sales-today"
              icon={Banknote}
              tint="bg-brand-soft text-brand-soft-foreground"
              hint={t("dashboard.salesHint")}
            />
            <StatCard
              label={t("dashboard.salesMonth")}
              value={formatPKR(data.sales.month)}
              testId="dashboard-sales-month"
              icon={Wallet}
              tint="bg-brand-soft text-brand-soft-foreground"
              hint={t("dashboard.salesHint")}
            />
          </>
        ) : null}
        <StatCard
          label={t("dashboard.ordersToday")}
          value={data.orders.today}
          testId="dashboard-orders-today"
          icon={ShoppingBag}
          tint="bg-info-soft text-info-soft-foreground"
        />
        <StatCard
          label={t("dashboard.ordersMonth")}
          value={data.orders.month}
          testId="dashboard-orders-month"
          icon={CalendarDays}
          tint="bg-info-soft text-info-soft-foreground"
        />
        <StatCard
          label={t("dashboard.pending")}
          value={data.pendingConfirmation}
          testId="dashboard-pending"
          icon={Clock}
          tint="bg-warning-soft text-warning-soft-foreground"
          link={{ href: "/admin/orders/pending", label: t("dashboard.pendingLink") }}
        />
        <StatCard
          label={t("dashboard.lowStock")}
          value={data.lowStock}
          testId="dashboard-low-stock"
          icon={PackageMinus}
          tint="bg-highlight-soft text-highlight-soft-foreground"
          link={{ href: "/admin/inventory", label: t("dashboard.lowStockLink") }}
        />
      </section>

      <Card className="mt-6" data-testid="dashboard-chart">
        <CardHeader>
          <CardTitle>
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
          <h2 id="dashboard-latest" className="text-lg font-semibold tracking-tight">
            {t("dashboard.latest.title")}
          </h2>
          <Button variant="outline" size="sm" asChild>
            <Link href="/admin/orders">{t("dashboard.latest.viewAll")}</Link>
          </Button>
        </div>
        <OrderList orders={data.latestOrders} filtered={false} />
      </section>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>
            <h2>{t("dashboard.quick.title")}</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {links.map((l) => (
            <Button key={l.href} variant="outline" asChild>
              <Link href={l.href}>{t(l.labelKey)}</Link>
            </Button>
          ))}
        </CardContent>
      </Card>
    </>
  );
}
