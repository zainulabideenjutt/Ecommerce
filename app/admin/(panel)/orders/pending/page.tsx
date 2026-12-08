import { can } from "@/shared/permissions";
import type { Metadata } from "next";
import CircleCheck from "lucide-react/icons/circle-check";
import MessageCircle from "lucide-react/icons/message-circle";
import Phone from "lucide-react/icons/phone";
import Search from "lucide-react/icons/search";
import ShieldX from "lucide-react/icons/shield-x";
import Link from "next/link";
import { PageHeader, NoAccess } from "@/components/admin/admin-shell";
import { CancelOrderButton, ConfirmOrderButton } from "@/components/admin/orders/order-actions";
import { paymentMethodText, whatsappHref } from "@/components/admin/orders/order-text";
import { QueueTabs } from "@/components/admin/orders/queue-tabs";
import { Pager } from "@/components/admin/pager";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listAdminOrders } from "@/server/services/admin-orders";
import { adminOrderListQuerySchema, type AdminOrderRow } from "@/shared/admin-orders";
import { formatDateTime } from "@/shared/format";
import { formatPKR } from "@/shared/money";
import { displayPhone, telHref } from "@/shared/phone";

export const metadata: Metadata = { title: "Pending confirmation" };

// FR-C.1: COD orders waiting for a call or WhatsApp confirmation, oldest first.
export default async function PendingOrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const staff = await requireStaffPage();
  if (!can(staff, "orders.view")) return <NoAccess />;
  const raw = await searchParams;
  const parsed = adminOrderListQuerySchema.safeParse({ queue: "pending", page: raw.page, q: raw.q || undefined });
  const query = parsed.success ? parsed.data : adminOrderListQuerySchema.parse({ queue: "pending" });
  const { orders, total, page, pageSize, pendingCount } = listAdminOrders(getDb(), query);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const href = (p: number) => {
    const qs = new URLSearchParams();
    if (query.q) qs.set("q", query.q);
    if (p > 1) qs.set("page", String(p));
    const s = qs.toString();
    return `/admin/orders/pending${s ? `?${s}` : ""}`;
  };

  return (
    <>
      <PageHeader title={t("adminOrders.ui.pending.title")} description={t("adminOrders.ui.pending.description")} />
      <QueueTabs current="pending" pendingCount={pendingCount} />
      {/* Plain GET form: works before hydration too. */}
      <form action="/admin/orders/pending" method="get" role="search" className="mb-4 flex gap-2">
        <Input
          type="search"
          name="q"
          defaultValue={query.q ?? ""}
          placeholder="Order number, name or phone"
          aria-label="Search pending orders"
          className="flex-1"
        />
        <Button type="submit" variant="outline">
          <Search aria-hidden />
          Search
        </Button>
      </form>
      {orders.length === 0 ? (
        <Empty className="bg-surface">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CircleCheck />
            </EmptyMedia>
            <EmptyTitle>{t(query.q ? "adminOrders.ui.pending.noMatchTitle" : "adminOrders.ui.pending.emptyTitle")}</EmptyTitle>
            <EmptyDescription>{t(query.q ? "adminOrders.ui.pending.noMatchBody" : "adminOrders.ui.pending.emptyBody")}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2" aria-label={t("adminOrders.ui.pending.title")}>
          {orders.map((o) => (
            <PendingCard key={o.id} order={o} />
          ))}
        </ul>
      )}
      <Pager label={t("adminOrders.ui.pages")} page={page} pages={pages} prev={page > 1 ? href(page - 1) : undefined} next={page < pages ? href(page + 1) : undefined} />
    </>
  );
}

function PendingCard({ order: o }: { order: AdminOrderRow }) {
  return (
    <li data-testid={`pending-card-${o.orderNumber}`} className="flex flex-col gap-3 rounded-xl bg-card shadow-card p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <Link href={`/admin/orders/${o.id}`} className="inline-flex min-h-11 items-center font-medium underline-offset-4 hover:underline lg:min-h-0">
            #{o.orderNumber}
          </Link>
          <p className="text-xs text-muted-foreground">{formatDateTime(o.createdAt)}</p>
        </div>
        <span className="text-right">
          <span className="block font-semibold tabular-nums">{formatPKR(o.grandTotal)}</span>
          <span className="block text-xs text-muted-foreground">
            {paymentMethodText(o.paymentMethod)} · {t("adminOrders.ui.itemCount", { count: o.itemCount })}
          </span>
        </span>
      </div>
      <div className="text-sm">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          {o.customerName}
          {o.blacklisted ? (
            <Badge variant="destructive">
              <ShieldX aria-hidden />
              {t("adminOrders.ui.blacklisted")}
            </Badge>
          ) : null}
        </p>
        <p className="text-muted-foreground tabular-nums">
          {displayPhone(o.phone)} · {o.cityName}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" asChild>
          <a href={telHref(o.phone)}>
            <Phone aria-hidden />
            {t("adminOrders.ui.call")}
          </a>
        </Button>
        <Button variant="outline" size="sm" asChild>
          <a href={whatsappHref(o.phone)} target="_blank" rel="noopener noreferrer">
            <MessageCircle aria-hidden />
            {t("adminOrders.ui.whatsapp")}
          </a>
        </Button>
        <span className="ml-auto flex flex-wrap gap-2">
          <CancelOrderButton orderId={o.id} orderNumber={o.orderNumber} size="sm" />
          <ConfirmOrderButton orderId={o.id} orderNumber={o.orderNumber} size="sm" />
        </span>
      </div>
    </li>
  );
}
