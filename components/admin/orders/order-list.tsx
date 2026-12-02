"use client";

import { createColumnHelper, tableFeatures, useTable } from "@tanstack/react-table";
import ShieldX from "lucide-react/icons/shield-x";
import ShoppingBag from "lucide-react/icons/shopping-bag";
import Link from "next/link";
import { useState } from "react";
import { DataTable } from "@/components/admin/data-table";
import { OrderStatusBadge } from "@/components/store/orders/order-parts";
import { Badge } from "@/components/ui/badge";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import { t } from "@/i18n";
import type { AdminOrderRow } from "@/shared/admin-orders";
import { formatDateTime } from "@/shared/format";
import { formatPKR } from "@/shared/money";
import { displayPhone } from "@/shared/phone";
import { paymentMethodText } from "./order-text";

const features = tableFeatures({});
const helper = createColumnHelper<typeof features, AdminOrderRow>();

function BlacklistedBadge() {
  return (
    <Badge variant="destructive" title={t("adminOrders.ui.blacklisted")}>
      <ShieldX aria-hidden />
      {t("adminOrders.ui.blacklisted")}
    </Badge>
  );
}

// FR-A3.1: orders as a table from lg, cards below. Each order links to its detail page.
export function OrderList({ orders, filtered }: { orders: AdminOrderRow[]; filtered: boolean }) {
  const [openingId, setOpeningId] = useState<number | null>(null);
  const columns = helper.columns([
    helper.accessor("orderNumber", {
      header: t("adminOrders.ui.col.order"),
      cell: (info) => {
        const o = info.row.original;
        return (
          <Link href={`/admin/orders/${o.id}`} onClick={() => setOpeningId(o.id)} aria-busy={openingId === o.id || undefined} className="inline-flex items-center gap-2 font-medium underline-offset-4 hover:underline">
            {o.orderNumber}
            {openingId === o.id ? <Spinner className="size-3.5 text-muted-foreground" /> : null}
          </Link>
        );
      },
    }),
    helper.display({
      id: "customer",
      header: t("adminOrders.ui.col.customer"),
      cell: (info) => {
        const o = info.row.original;
        return (
          <span className="flex flex-col">
            <span className="flex items-center gap-2">
              {o.customerName}
              {o.blacklisted ? <BlacklistedBadge /> : null}
            </span>
            <span className="text-xs text-muted-foreground tabular-nums">
              {displayPhone(o.phone)} · {o.cityName}
            </span>
          </span>
        );
      },
    }),
    helper.accessor("status", { header: t("adminOrders.ui.col.status"), cell: (info) => <OrderStatusBadge status={info.getValue()} label={info.row.original.statusLabel} /> }),
    helper.accessor("paymentMethod", { header: t("adminOrders.ui.col.payment"), cell: (info) => paymentMethodText(info.getValue()) }),
    helper.accessor("grandTotal", {
      header: t("adminOrders.ui.col.total"),
      cell: (info) => (
        <span className="flex flex-col tabular-nums">
          {formatPKR(info.getValue())}
          <span className="text-xs text-muted-foreground">{t("adminOrders.ui.itemCount", { count: info.row.original.itemCount })}</span>
        </span>
      ),
    }),
    helper.accessor("createdAt", { header: t("adminOrders.ui.col.placed"), cell: (info) => <span className="text-sm whitespace-nowrap text-muted-foreground">{formatDateTime(info.getValue())}</span> }),
  ]);
  const table = useTable({ features, columns, data: orders, getRowId: (r) => r.orderNumber });

  if (orders.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <ShoppingBag />
          </EmptyMedia>
          <EmptyTitle>{filtered ? t("adminOrders.ui.empty.filteredTitle") : t("adminOrders.ui.empty.title")}</EmptyTitle>
          <EmptyDescription>{filtered ? t("adminOrders.ui.empty.filteredBody") : t("adminOrders.ui.empty.body")}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <>
      <DataTable table={table} label={t("adminOrders.ui.title")} className="hidden lg:block" rowTestId={(o) => `order-row-${o.orderNumber}`} />
      <ul className="flex flex-col gap-2 lg:hidden" aria-label={t("adminOrders.ui.title")}>
        {orders.map((o) => (
          <li key={o.id} data-testid={`order-card-${o.orderNumber}`}>
            <Link
              href={`/admin/orders/${o.id}`}
              onClick={() => setOpeningId(o.id)}
              aria-busy={openingId === o.id || undefined}
              className="flex flex-col gap-1.5 rounded-xl border bg-card p-3 transition-opacity aria-busy:opacity-70"
            >
              <span className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 font-medium">
                  {o.orderNumber}
                  {openingId === o.id ? <Spinner className="size-3.5 text-muted-foreground" /> : null}
                </span>
                <OrderStatusBadge status={o.status} label={o.statusLabel} />
              </span>
              <span className="flex flex-wrap items-center gap-2 text-sm">
                {o.customerName}
                {o.blacklisted ? <BlacklistedBadge /> : null}
              </span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {displayPhone(o.phone)} · {o.cityName}
              </span>
              <span className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="font-medium tabular-nums">
                  {formatPKR(o.grandTotal)} <span className="font-normal text-muted-foreground">· {paymentMethodText(o.paymentMethod)}</span>
                </span>
                <span className="text-xs text-muted-foreground">{formatDateTime(o.createdAt)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
