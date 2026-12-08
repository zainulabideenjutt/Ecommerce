"use client";

import Link from "next/link";
import ChevronLeft from "lucide-react/icons/chevron-left";
import ChevronRight from "lucide-react/icons/chevron-right";
import Download from "lucide-react/icons/download";
import { ItemThumb, OrderStatusBadge, paymentStatusLabel } from "@/components/store/orders/order-parts";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { t } from "@/i18n";
import type { CustomerOrderSummary } from "@/shared/account";
import { formatDate } from "@/shared/format";
import { formatPKR } from "@/shared/money";
import { paymentMethodLabel } from "./order-filters";

const orderHref = (order: CustomerOrderSummary) => `/orders/${encodeURIComponent(order.orderNumber)}`;
const invoiceHref = (order: CustomerOrderSummary) =>
  `/api/orders/${encodeURIComponent(order.orderNumber)}/invoice.pdf`;

function itemsSummary(order: CustomerOrderSummary): string {
  return order.itemCount > 1
    ? t("orders.ui.recent.itemsMore", { name: order.firstItemName, count: order.itemCount - 1 })
    : order.firstItemName;
}

/** The matching orders: a table from lg, cards below, with the count and page controls. */
export function OrderResults({
  orders,
  total,
  page,
  totalPages,
  onPage,
}: {
  orders: CustomerOrderSummary[];
  total: number;
  page: number;
  totalPages: number;
  onPage: (page: number) => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs font-medium text-muted-foreground tabular-nums lg:hidden" aria-live="polite">
        {total === 1
          ? t("account.orders.filters.countOne")
          : t("account.orders.filters.countMany", { count: total })}
      </p>

      {/* Desktop table */}
      <div className="hidden overflow-hidden rounded-xl bg-card shadow-card lg:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("adminOrders.ui.col.order")}</TableHead>
              <TableHead className="hidden xl:table-cell">{t("adminOrders.ui.col.placed")}</TableHead>
              <TableHead>{t("orders.ui.detail.items")}</TableHead>
              <TableHead>{t("adminOrders.ui.col.payment")}</TableHead>
              <TableHead>{t("adminOrders.ui.col.status")}</TableHead>
              <TableHead className="text-right">{t("adminOrders.ui.col.total")}</TableHead>
              <TableHead className="text-right">{t("adminOrders.ui.blacklistPage.col.actions")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {orders.map((order) => (
              <TableRow key={order.orderNumber}>
                <TableCell className="font-semibold tabular-nums">
                  <Link href={orderHref(order)} className="hover:text-brand hover:underline">
                    #{order.orderNumber}
                  </Link>
                  {/* Below xl there is no room for the date column or thumbnail; the date sits under the number. */}
                  <span className="block text-xs font-normal text-muted-foreground xl:hidden">
                    {formatDate(order.createdAt)}
                  </span>
                </TableCell>
                <TableCell className="hidden text-muted-foreground tabular-nums xl:table-cell">
                  {formatDate(order.createdAt)}
                </TableCell>
                <TableCell className="max-w-[130px] xl:max-w-[220px]">
                  <div className="flex items-center gap-2.5">
                    <ItemThumb image={order.firstItemImage} className="hidden w-10 xl:block" sizes="40px" />
                    <span className="truncate text-sm">{itemsSummary(order)}</span>
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex flex-col gap-0.5 text-xs">
                    <span className="font-medium text-foreground">{paymentMethodLabel(order.paymentMethod)}</span>
                    <span className="text-muted-foreground">{paymentStatusLabel(order.paymentStatus)}</span>
                  </div>
                </TableCell>
                <TableCell>
                  <OrderStatusBadge status={order.status} label={order.statusLabel} />
                </TableCell>
                <TableCell className="text-right font-semibold tabular-nums">{formatPKR(order.grandTotal)}</TableCell>
                <TableCell className="text-right">
                  <div className="flex items-center justify-end gap-1.5">
                    <Button asChild variant="outline" size="sm">
                      <Link href={orderHref(order)}>{t("account.orders.viewOrder")}</Link>
                    </Button>
                    <Button
                      asChild
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`${t("orders.ui.detail.invoice")} #${order.orderNumber}`}
                    >
                      <a href={invoiceHref(order)} download>
                        <Download aria-hidden className="size-4" />
                      </a>
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3">
          <p className="text-xs text-muted-foreground tabular-nums" aria-live="polite">
            {t("account.orders.filters.showing", { shown: orders.length, total })}
          </p>
          {totalPages > 1 ? <DesktopPager page={page} totalPages={totalPages} onPage={onPage} /> : null}
        </div>
      </div>

      {/* Phone and tablet cards */}
      <div className="flex flex-col gap-3 lg:hidden">
        {orders.map((order) => (
          <article key={order.orderNumber} className="flex flex-col gap-3 rounded-xl bg-card p-4 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold tabular-nums">
                {t("orders.ui.orderNumber", { number: order.orderNumber })}
              </h2>
              <OrderStatusBadge status={order.status} label={order.statusLabel} />
            </div>
            <div className="flex gap-3.5">
              <ItemThumb image={order.firstItemImage} className="w-16 self-start" sizes="64px" />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <p className="line-clamp-2 text-sm font-medium">{itemsSummary(order)}</p>
                <p className="text-xs text-muted-foreground tabular-nums">{formatDate(order.createdAt)}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
              <span className="text-xs text-muted-foreground">
                {paymentMethodLabel(order.paymentMethod)} · {paymentStatusLabel(order.paymentStatus)}
              </span>
              <span className="text-sm font-semibold tabular-nums">{formatPKR(order.grandTotal)}</span>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <Button asChild variant="outline">
                <a href={invoiceHref(order)} download aria-label={`${t("orders.ui.detail.invoice")} #${order.orderNumber}`}>
                  <Download aria-hidden />
                  {t("orders.ui.detail.invoice")}
                </a>
              </Button>
              <Button asChild>
                <Link href={orderHref(order)}>{t("account.orders.viewOrder")}</Link>
              </Button>
            </div>
          </article>
        ))}
      </div>

      {totalPages > 1 ? (
        <nav aria-label={t("account.orders.filters.pages")} className="flex items-center justify-center gap-2 lg:hidden">
          <Button
            type="button"
            variant="outline"
            size="icon"
            disabled={page <= 1}
            aria-label={t("account.orders.filters.previous")}
            onClick={() => onPage(page - 1)}
          >
            <ChevronLeft aria-hidden />
          </Button>
          <span className="px-2 text-sm font-medium tabular-nums">
            {page} / {totalPages}
          </span>
          <Button
            type="button"
            variant="outline"
            size="icon"
            disabled={page >= totalPages}
            aria-label={t("account.orders.filters.next")}
            onClick={() => onPage(page + 1)}
          >
            <ChevronRight aria-hidden />
          </Button>
        </nav>
      ) : null}
    </div>
  );
}

const PAGE_WINDOW = 5;

function DesktopPager({
  page,
  totalPages,
  onPage,
}: {
  page: number;
  totalPages: number;
  onPage: (page: number) => void;
}) {
  const first = Math.max(1, Math.min(page - 2, totalPages - PAGE_WINDOW + 1));
  const numbers = Array.from({ length: Math.min(PAGE_WINDOW, totalPages) }, (_, i) => first + i);
  return (
    <nav aria-label={t("account.orders.filters.pages")} className="flex items-center gap-1">
      <Button
        type="button"
        variant="outline"
        size="icon-sm"
        disabled={page <= 1}
        aria-label={t("account.orders.filters.previous")}
        onClick={() => onPage(page - 1)}
      >
        <ChevronLeft aria-hidden />
      </Button>
      {numbers.map((n) => (
        <Button
          key={n}
          type="button"
          variant={n === page ? "default" : "outline"}
          size="icon-sm"
          className="tabular-nums"
          aria-current={n === page ? "page" : undefined}
          aria-label={t("account.orders.filters.page", { page: n })}
          onClick={() => onPage(n)}
        >
          {n}
        </Button>
      ))}
      <Button
        type="button"
        variant="outline"
        size="icon-sm"
        disabled={page >= totalPages}
        aria-label={t("account.orders.filters.next")}
        onClick={() => onPage(page + 1)}
      >
        <ChevronRight aria-hidden />
      </Button>
    </nav>
  );
}
