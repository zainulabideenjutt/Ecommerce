import type { Metadata } from "next";
import { PageHeader } from "@/components/admin/admin-shell";
import { OrderFilters } from "@/components/admin/orders/order-filters";
import { OrderList } from "@/components/admin/orders/order-list";
import { QueueTabs } from "@/components/admin/orders/queue-tabs";
import { Pager } from "@/components/admin/pager";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listAdminOrders } from "@/server/services/admin-orders";
import { listStoreCities } from "@/server/services/orders";
import { adminOrderListQuerySchema } from "@/shared/admin-orders";

export const metadata: Metadata = { title: "Orders" };

const FILTER_KEYS = ["q", "status", "paymentMethod", "cityId", "from", "to"] as const;

// FR-A3.1: every order, newest first, with filters and search (number, name or phone).
export default async function OrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireStaffPage();
  const raw = await searchParams;
  const input = Object.fromEntries(FILTER_KEYS.map((k) => [k, raw[k] && raw[k] !== "all" ? raw[k] : undefined]));
  const parsed = adminOrderListQuerySchema.safeParse({ ...input, page: raw.page });
  const query = parsed.success ? parsed.data : adminOrderListQuerySchema.parse({});
  const db = getDb();
  const { orders, total, page, pageSize, pendingCount } = listAdminOrders(db, query);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const filtered = FILTER_KEYS.some((k) => query[k] !== undefined && query[k] !== "");
  const href = (p: number) => {
    const sp = new URLSearchParams();
    for (const k of FILTER_KEYS) if (query[k] !== undefined && query[k] !== "") sp.set(k, String(query[k]));
    if (p > 1) sp.set("page", String(p));
    const s = sp.toString();
    return `/admin/orders${s ? `?${s}` : ""}`;
  };

  return (
    <>
      <PageHeader title={t("adminOrders.ui.title")} description={t(total === 1 ? "adminOrders.ui.countOne" : "adminOrders.ui.count", { count: total })} />
      <QueueTabs current="all" pendingCount={pendingCount} />
      <OrderFilters
        key={href(1)}
        values={{ q: query.q, status: query.status, paymentMethod: query.paymentMethod, cityId: query.cityId, from: query.from, to: query.to }}
        cities={listStoreCities(db).cities.map((c) => ({ id: c.id, name: c.name }))}
      />
      <OrderList orders={orders} filtered={filtered} />
      <Pager
        label={t("adminOrders.ui.pages")}
        page={page}
        pages={pages}
        prev={page > 1 ? href(page - 1) : undefined}
        next={page < pages ? href(page + 1) : undefined}
      />
    </>
  );
}
