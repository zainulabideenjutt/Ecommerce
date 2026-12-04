"use client";

import * as React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import ChevronLeft from "lucide-react/icons/chevron-left";
import ChevronRight from "lucide-react/icons/chevron-right";
import Download from "lucide-react/icons/download";
import Package from "lucide-react/icons/package";
import { ItemThumb, OrderStatusBadge, paymentStatusLabel } from "@/components/store/orders/order-parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { t } from "@/i18n";
import { formatDateTime } from "@/shared/format";
import { formatPKR } from "@/shared/money";
import type { PaymentMethod } from "@/shared/settings";
import { accountApi, accountKeys } from "./account-api";
import { AccountShell } from "./account-shell";

const PAGE_SIZE = 10;

function paymentMethodLabel(method: PaymentMethod): string {
  switch (method) {
    case "cod":
      return t("orders.server.payment.cod");
    case "jazzcash":
      return t("orders.server.payment.jazzcash");
    case "easypaisa":
      return t("orders.server.payment.easypaisa");
  }
}

export function AccountOrdersView() {
  const [page, setPage] = React.useState(1);

  const ordersQuery = useQuery({
    queryKey: accountKeys.orders(page, PAGE_SIZE),
    queryFn: ({ signal }) => accountApi.listOrders(page, PAGE_SIZE, signal),
  });

  const data = ordersQuery.data;
  const orders = data?.orders ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <AccountShell active="orders" ordersCount={total}>
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-2xl font-semibold tracking-tight sm:text-3xl">
          {t("account.orders.title")}
        </h1>
        <p className="text-sm text-muted-foreground">{t("account.orders.subtitle")}</p>
      </header>

      {ordersQuery.isLoading ? (
        <div className="flex flex-col gap-3" aria-hidden>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-20 w-full rounded-xl" />
          ))}
        </div>
      ) : ordersQuery.isError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-destructive-soft p-5 text-destructive-soft-foreground"
        >
          <p className="text-sm font-medium">{t("orders.ui.recent.error")}</p>
          <Button type="button" variant="outline" onClick={() => void ordersQuery.refetch()}>
            {t("cart.error.retry")}
          </Button>
        </div>
      ) : orders.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl bg-surface px-6 py-12 text-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <Package aria-hidden className="size-6" />
          </span>
          <h2 className="font-heading text-lg font-semibold">{t("account.orders.emptyTitle")}</h2>
          <p className="max-w-md text-sm text-muted-foreground">{t("account.orders.emptyBody")}</p>
          <Button asChild className="mt-1">
            <Link href="/shop">{t("account.orders.emptyCta")}</Link>
          </Button>
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden overflow-hidden rounded-xl bg-card shadow-card lg:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("adminOrders.ui.col.order")}</TableHead>
                  <TableHead>{t("adminOrders.ui.col.placed")}</TableHead>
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
                      <Link
                        href={`/orders/${encodeURIComponent(order.orderNumber)}`}
                        className="hover:text-brand hover:underline"
                      >
                        #{order.orderNumber}
                      </Link>
                    </TableCell>
                    <TableCell className="text-muted-foreground tabular-nums">
                      {formatDateTime(order.createdAt)}
                    </TableCell>
                    <TableCell className="max-w-[220px]">
                      <div className="flex items-center gap-2.5">
                        <ItemThumb image={order.firstItemImage} className="w-10" sizes="40px" />
                        <span className="truncate text-sm">
                          {order.itemCount > 1
                            ? t("orders.ui.recent.itemsMore", {
                                name: order.firstItemName,
                                count: order.itemCount - 1,
                              })
                            : order.firstItemName}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col gap-0.5 text-xs">
                        <span className="font-medium text-foreground">
                          {paymentMethodLabel(order.paymentMethod)}
                        </span>
                        <span className="text-muted-foreground">
                          {paymentStatusLabel(order.paymentStatus)}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <OrderStatusBadge status={order.status} label={order.statusLabel} />
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">
                      {formatPKR(order.grandTotal)}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button asChild variant="outline" size="sm">
                          <Link href={`/orders/${encodeURIComponent(order.orderNumber)}`}>
                            {t("account.orders.viewOrder")}
                          </Link>
                        </Button>
                        <Button
                          asChild
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`${t("orders.ui.detail.invoice")} #${order.orderNumber}`}
                        >
                          <a href={`/api/orders/${encodeURIComponent(order.orderNumber)}/invoice.pdf`} download>
                            <Download aria-hidden className="size-4" />
                          </a>
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Mobile & Tablet Cards */}
          <div className="flex flex-col gap-3 lg:hidden">
            {orders.map((order) => (
              <article
                key={order.orderNumber}
                className="flex flex-col gap-3 rounded-xl bg-card shadow-card p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <ItemThumb image={order.firstItemImage} className="w-12" sizes="48px" />
                    <div className="flex min-w-0 flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold tabular-nums">#{order.orderNumber}</span>
                        <OrderStatusBadge status={order.status} label={order.statusLabel} />
                      </div>
                      <p className="truncate text-xs text-muted-foreground">
                        {order.itemCount > 1
                          ? t("orders.ui.recent.itemsMore", {
                              name: order.firstItemName,
                              count: order.itemCount - 1,
                            })
                          : order.firstItemName}
                      </p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {formatDateTime(order.createdAt)}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 font-semibold tabular-nums">
                    {formatPKR(order.grandTotal)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                  <Badge variant="secondary">
                    {paymentMethodLabel(order.paymentMethod)} · {paymentStatusLabel(order.paymentStatus)}
                  </Badge>
                  <div className="flex items-center gap-2">
                    <Button asChild variant="outline" size="default">
                      <a href={`/api/orders/${encodeURIComponent(order.orderNumber)}/invoice.pdf`} download>
                        <Download aria-hidden />
                        {t("orders.ui.detail.invoice")}
                      </a>
                    </Button>
                    <Button asChild size="default">
                      <Link href={`/orders/${encodeURIComponent(order.orderNumber)}`}>
                        {t("account.orders.viewOrder")}
                      </Link>
                    </Button>
                  </div>
                </div>
              </article>
            ))}
          </div>

          {totalPages > 1 ? (
            <nav
              aria-label={t("account.orders.title")}
              className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4"
            >
              <span className="text-sm text-muted-foreground tabular-nums">
                {t("catalog.showingCount", { shown: orders.length, total })}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="default"
                  disabled={page <= 1}
                  aria-label={t("product.gallery.prev")}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft aria-hidden />
                </Button>
                <span className="px-2 text-sm font-medium tabular-nums">
                  {page} / {totalPages}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="default"
                  disabled={page >= totalPages}
                  aria-label={t("product.gallery.next")}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  <ChevronRight aria-hidden />
                </Button>
              </div>
            </nav>
          ) : null}
        </>
      )}
    </AccountShell>
  );
}
