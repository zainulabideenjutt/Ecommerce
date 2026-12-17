"use client";

import { createColumnHelper, tableFeatures, useTable } from "@tanstack/react-table";
import CircleCheck from "lucide-react/icons/circle-check";
import MessageCircle from "lucide-react/icons/message-circle";
import Phone from "lucide-react/icons/phone";
import Printer from "lucide-react/icons/printer";
import ShieldX from "lucide-react/icons/shield-x";
import ShoppingBag from "lucide-react/icons/shopping-bag";
import Truck from "lucide-react/icons/truck";
import Link from "next/link";
import { useState } from "react";
import { DataTable } from "@/components/admin/data-table";
import { OrderStatusBadge, paymentStatusLabel } from "@/components/store/orders/order-parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import { t } from "@/i18n";
import type { AdminOrderRow } from "@/shared/admin-orders";
import { formatDateTime } from "@/shared/format";
import { formatPKR } from "@/shared/money";
import { displayPhone, telHref } from "@/shared/phone";
import { isRefundDue } from "@/shared/orders";
import type { PaymentMethod } from "@/shared/settings";
import { ConfirmOrderButton, StatusButtons } from "./order-actions";
import { getOrderDetailCapabilities, getOrderListRowActions, STAGE3_COURIER_UNAVAILABLE_REASON } from "./order-gating";
import { paymentMethodText, whatsappHref } from "./order-text";

const features = tableFeatures({});
const helper = createColumnHelper<typeof features, AdminOrderRow>();

const pktDateFmt = new Intl.DateTimeFormat("en-PK", { day: "numeric", month: "short", timeZone: "Asia/Karachi" });
const pktTimeFmt = new Intl.DateTimeFormat("en-PK", { hour: "2-digit", minute: "2-digit", hour12: true, timeZone: "Asia/Karachi" });

const shortPaymentMethod: Record<PaymentMethod, string> = {
  cod: "COD",
  jazzcash: "JazzCash",
  easypaisa: "Easypaisa",
};

function BlacklistedBadge() {
  return (
    <Badge variant="destructive" title={t("adminOrders.ui.blacklisted")}>
      <ShieldX aria-hidden />
      {t("adminOrders.ui.blacklisted")}
    </Badge>
  );
}

// FR-A3.1: orders as a table from lg, cards below. Each order links to its detail page.
export function OrderList({
  orders,
  filtered,
  showActions = true,
}: {
  orders: AdminOrderRow[];
  filtered: boolean;
  showActions?: boolean;
}) {
  const [openingId, setOpeningId] = useState<number | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  const selectedCount = orders.filter((o) => selected.has(o.id)).length;
  const allSelected = orders.length > 0 && selectedCount === orders.length;
  const toggle = (id: number, on: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const baseColumns = [
    helper.accessor("orderNumber", {
      header: t("adminOrders.ui.col.order"),
      cell: (info) => {
        const o = info.row.original;
        return (
          <div className="flex flex-col gap-0.5 whitespace-nowrap">
            <Link
              href={`/admin/orders/${o.id}`}
              onClick={() => setOpeningId(o.id)}
              aria-busy={openingId === o.id || undefined}
              className="inline-flex items-center gap-1.5 font-medium underline-offset-4 hover:underline tabular-nums"
            >
              <span>
                <span aria-hidden>#</span>
                {o.orderNumber}
              </span>
              {openingId === o.id ? <Spinner className="size-3.5 text-muted-foreground" /> : null}
            </Link>
            <span className="text-xs text-muted-foreground tabular-nums">
              {t("adminOrders.ui.itemCount", { count: o.itemCount })}
            </span>
          </div>
        );
      },
    }),
    helper.display({
      id: "customer",
      header: t("adminOrders.ui.col.customer"),
      cell: (info) => {
        const o = info.row.original;
        return (
          <div className="flex max-w-[220px] flex-col gap-0.5">
            <span className="flex flex-wrap items-center gap-1.5">
              <span className="truncate font-medium">{o.customerName}</span>
              {o.blacklisted ? <BlacklistedBadge /> : null}
            </span>
            <span className="truncate text-xs text-muted-foreground tabular-nums">
              {displayPhone(o.phone)} · {o.cityName}
            </span>
          </div>
        );
      },
    }),
    helper.accessor("paymentMethod", {
      header: t("adminOrders.ui.col.payment"),
      cell: (info) => {
        const o = info.row.original;
        return (
          <span className="text-xs whitespace-nowrap text-muted-foreground">
            <span className="font-medium text-foreground">{shortPaymentMethod[info.getValue()]}</span> ·{" "}
            {isRefundDue(o) ? (
              <span className="font-medium text-warning-soft-foreground">{t("adminOrders.ui.refundDue")}</span>
            ) : (
              <span className={o.paymentStatus === "paid" ? "font-medium text-brand" : undefined}>
                {paymentStatusLabel(o.paymentStatus)}
              </span>
            )}
          </span>
        );
      },
    }),
    helper.accessor("status", {
      header: t("adminOrders.ui.col.status"),
      cell: (info) => <OrderStatusBadge status={info.getValue()} label={info.row.original.statusLabel} />,
    }),
    helper.accessor("grandTotal", {
      header: () => <span className="block text-right">{t("adminOrders.ui.col.total")}</span>,
      cell: (info) => (
        <span className="block text-right font-medium whitespace-nowrap tabular-nums">{formatPKR(info.getValue())}</span>
      ),
    }),
    helper.accessor("createdAt", {
      header: t("adminOrders.ui.col.placed"),
      cell: (info) => {
        const ts = info.getValue();
        return (
          <div className="flex flex-col text-xs whitespace-nowrap text-muted-foreground tabular-nums">
            <span className="font-medium text-foreground">{pktDateFmt.format(ts)}</span>
            <span>{pktTimeFmt.format(ts)} PKT</span>
          </div>
        );
      },
    }),
  ];

  const actionColumn = helper.display({
    id: "actions",
    header: () => <span className="block text-right">Actions</span>,
    cell: (info) => {
      const o = info.row.original;
      const gates = getOrderListRowActions(o.status);
      return (
        <div className="flex items-center justify-end gap-1 whitespace-nowrap">
          {gates.showConfirm ? (
            <ConfirmOrderButton orderId={o.id} orderNumber={o.orderNumber} size="sm" />
          ) : null}
          {gates.showTrack ? (
            <Button type="button" variant="secondary" size="sm" disabled title={STAGE3_COURIER_UNAVAILABLE_REASON}>
              Track
            </Button>
          ) : null}
          {gates.showCall ? (
            <Button variant="secondary" size="icon-sm" asChild>
              <a href={telHref(o.phone)} aria-label={`Call ${o.customerName}`} title={t("adminOrders.ui.call")}>
                <Phone aria-hidden />
              </a>
            </Button>
          ) : null}
          {gates.showWhatsApp ? (
            <Button variant="secondary" size="icon-sm" className="bg-brand-container text-brand-container-foreground" asChild>
              <a
                href={whatsappHref(o.phone)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`WhatsApp ${o.customerName}`}
                title={t("adminOrders.ui.whatsapp")}
              >
                <MessageCircle aria-hidden />
              </a>
            </Button>
          ) : null}
          {gates.showView ? (
            <Button variant="secondary" size="sm" asChild>
              <Link href={`/admin/orders/${o.id}`}>View</Link>
            </Button>
          ) : null}
        </div>
      );
    },
  });

  const selectColumn = helper.display({
    id: "select",
    header: () => (
      <Checkbox
        className="data-checked:border-brand data-checked:bg-brand"
        checked={allSelected ? true : selectedCount > 0 ? "indeterminate" : false}
        onCheckedChange={(on) => setSelected(on === true ? new Set(orders.map((o) => o.id)) : new Set())}
        aria-label={t("adminOrders.ui.select.all")}
      />
    ),
    cell: (info) => {
      const o = info.row.original;
      return (
        <Checkbox
          className="data-checked:border-brand data-checked:bg-brand"
          checked={selected.has(o.id)}
          onCheckedChange={(on) => toggle(o.id, on === true)}
          aria-label={t("adminOrders.ui.select.one", { number: o.orderNumber })}
        />
      );
    },
  });

  const columns = helper.columns(showActions ? [selectColumn, ...baseColumns, actionColumn] : baseColumns);
  const table = useTable({ features, columns, data: orders, getRowId: (r) => r.orderNumber });

  if (orders.length === 0) {
    return (
      <Empty className="bg-surface">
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
      {selectedCount > 0 ? (
        // Courier booking and bulk printing arrive with the courier phase (FR-A3.3).
        <div className="mb-3 hidden items-center gap-3 rounded-xl bg-brand-container px-4 py-3 text-sm text-brand-container-foreground lg:flex">
          <CircleCheck aria-hidden className="size-4" />
          <span className="font-semibold tabular-nums">{t("adminOrders.ui.select.count", { count: selectedCount })}</span>
          <span className="ml-auto flex items-center gap-2">
            <Badge variant="secondary">{t("common.soon")}</Badge>
            <Button type="button" size="sm" disabled title={STAGE3_COURIER_UNAVAILABLE_REASON}>
              <Truck aria-hidden />
              {t("adminOrders.ui.select.book")}
            </Button>
            <Button type="button" size="sm" variant="secondary" disabled>
              <Printer aria-hidden />
              {t("adminOrders.ui.select.print")}
            </Button>
          </span>
        </div>
      ) : null}
      <DataTable
        table={table}
        label={t("adminOrders.ui.title")}
        className="hidden lg:block [&_td]:px-2.5 [&_td]:py-3 [&_th]:px-2.5"
        rowTestId={(o) => `order-row-${o.orderNumber}`}
      />
      <ul className="flex flex-col gap-3 lg:hidden" aria-label={t("adminOrders.ui.title")}>
        {orders.map((o) => {
          const gates = getOrderListRowActions(o.status);
          if (!showActions) {
            return (
              <li key={o.id} data-testid={`order-card-${o.orderNumber}`}>
                <Link
                  href={`/admin/orders/${o.id}`}
                  onClick={() => setOpeningId(o.id)}
                  aria-busy={openingId === o.id || undefined}
                  className="flex flex-col gap-1.5 rounded-xl bg-card shadow-card p-3.5 transition-opacity aria-busy:opacity-70"
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 font-medium tabular-nums">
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
                      {formatPKR(o.grandTotal)}{" "}
                      <span className="font-normal text-muted-foreground">· {paymentMethodText(o.paymentMethod)}</span>
                    </span>
                    <span className="text-xs text-muted-foreground">{formatDateTime(o.createdAt)}</span>
                  </span>
                </Link>
              </li>
            );
          }

          const action = "h-11 rounded-xl px-3 text-sm font-semibold";
          const plain = `${action} w-full bg-surface-mid text-foreground hover:bg-surface-high`;
          const canFulfil = o.status === "confirmed" || o.status === "packed";
          const next = getOrderDetailCapabilities(o).nextStatuses.slice(0, 1);
          return (
            <li
              key={o.id}
              data-testid={`order-card-${o.orderNumber}`}
              className="flex flex-col gap-3 rounded-2xl bg-card p-4 shadow-card"
            >
              <div className="flex items-center justify-between gap-2">
                <Link
                  href={`/admin/orders/${o.id}`}
                  onClick={() => setOpeningId(o.id)}
                  aria-busy={openingId === o.id || undefined}
                  className="inline-flex min-h-11 items-center gap-1.5 font-semibold underline-offset-4 hover:underline tabular-nums"
                >
                  <span>
                    <span aria-hidden>#</span>
                    {o.orderNumber}
                  </span>
                  {openingId === o.id ? <Spinner className="size-3.5 text-muted-foreground" /> : null}
                </Link>
                <OrderStatusBadge status={o.status} label={o.statusLabel} />
              </div>

              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-1.5 font-medium">
                    <span className="truncate">
                      {o.customerName} · {o.cityName}
                    </span>
                    {o.blacklisted ? <BlacklistedBadge /> : null}
                  </p>
                  {gates.showCall ? (
                    <p className="text-sm text-muted-foreground tabular-nums">{displayPhone(o.phone)}</p>
                  ) : null}
                  <p className="text-sm text-muted-foreground">
                    {o.paymentMethod === "cod" && o.paymentStatus !== "paid"
                      ? `${t(o.itemCount === 1 ? "adminOrders.ui.itemsOne" : "adminOrders.ui.items", { count: o.itemCount })} · ${paymentMethodText("cod")}`
                      : `${shortPaymentMethod[o.paymentMethod]} · ${isRefundDue(o) ? t("adminOrders.ui.refundDue") : paymentStatusLabel(o.paymentStatus)}`}
                  </p>
                </div>
                <p className="shrink-0 text-base font-semibold tabular-nums">{formatPKR(o.grandTotal)}</p>
              </div>

              {gates.showCall ? (
                <div className="grid grid-cols-3 gap-2">
                  <Button variant="ghost" asChild className={plain}>
                    <a href={telHref(o.phone)}>
                      <Phone aria-hidden />
                      {t("adminOrders.ui.call")}
                    </a>
                  </Button>
                  <Button variant="ghost" asChild className={plain}>
                    <a href={whatsappHref(o.phone)} target="_blank" rel="noopener noreferrer">
                      <MessageCircle aria-hidden className="text-brand" />
                      {t("adminOrders.ui.whatsapp")}
                    </a>
                  </Button>
                  <ConfirmOrderButton
                    orderId={o.id}
                    orderNumber={o.orderNumber}
                    className="h-11 w-full rounded-xl px-2 text-sm font-semibold bg-brand text-brand-foreground hover:bg-brand/90"
                  />
                </div>
              ) : next.length > 0 && canFulfil ? (
                <div className="flex flex-col gap-2">
                  <StatusButtons
                    orderId={o.id}
                    orderNumber={o.orderNumber}
                    targets={next}
                    variant="default"
                    chevron={false}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    {/* Courier booking arrives with the courier phase (FR-A3.3). */}
                    <Button
                      type="button"
                      variant="ghost"
                      disabled
                      title={STAGE3_COURIER_UNAVAILABLE_REASON}
                      className={`${action} w-full bg-surface-mid font-medium text-muted-foreground`}
                    >
                      {t("adminOrders.ui.select.book")}
                    </Button>
                    <Button variant="ghost" asChild className={plain}>
                      <Link href={`/admin/orders/${o.id}`}>View</Link>
                    </Button>
                  </div>
                </div>
              ) : next.length > 0 ? (
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <StatusButtons
                      orderId={o.id}
                      orderNumber={o.orderNumber}
                      targets={next}
                      variant="default"
                      chevron={false}
                    />
                  </div>
                  <Button variant="ghost" asChild className={`${action} shrink-0 bg-surface-mid px-5 text-foreground hover:bg-surface-high`}>
                    <Link href={`/admin/orders/${o.id}`}>View</Link>
                  </Button>
                </div>
              ) : canFulfil ? (
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    disabled
                    title={STAGE3_COURIER_UNAVAILABLE_REASON}
                    className={`${action} w-full bg-surface-mid font-medium text-muted-foreground`}
                  >
                    {t("adminOrders.ui.select.book")}
                  </Button>
                  <Button variant="ghost" asChild className={plain}>
                    <Link href={`/admin/orders/${o.id}`}>View</Link>
                  </Button>
                </div>
              ) : (
                <Button variant="ghost" asChild className={plain}>
                  <Link href={`/admin/orders/${o.id}`}>View</Link>
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
