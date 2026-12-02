"use client";

import * as React from "react";
import Link from "next/link";
import Download from "lucide-react/icons/download";
import MessageCircle from "lucide-react/icons/message-circle";
import PackageCheck from "lucide-react/icons/package-check";
import PackageX from "lucide-react/icons/package-x";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { ordersApi, StoreApiError } from "@/client/orders-api";
import { getOrderToken } from "@/client/orders-storage";
import { routes } from "@/components/store/links";
import {
  ItemThumb,
  OrderStatusBadge,
  paymentStatusLabel,
  SectionCard,
  StorePageShell,
  SummaryRow,
} from "@/components/store/orders/order-parts";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { t } from "@/i18n";
import { formatDateTime } from "@/shared/format";
import { formatPKR } from "@/shared/money";
import type { OrderDetail } from "@/shared/orders";
import { formatPkMobile } from "@/shared/phone";

// FR-8.2 (status, no tracking yet), FR-8.3 (cancel before shipping), FR-T.2 (invoice),
// FR-6.3 (guest access with the token saved on this device).

type State =
  | { status: "loading" }
  | { status: "ready"; order: OrderDetail }
  | { status: "notFound" }
  | { status: "error"; message: string };

export function OrderDetailView({ orderNumber }: { orderNumber: string }) {
  const [state, setState] = React.useState<State>({ status: "loading" });
  const [token, setToken] = React.useState<string | null>(null);
  const [retry, setRetry] = React.useState(0);

  React.useEffect(() => {
    const saved = getOrderToken(orderNumber);
    setToken(saved);
    if (!saved) {
      setState({ status: "notFound" });
      return;
    }
    const controller = new AbortController();
    setState({ status: "loading" });
    ordersApi
      .detail(orderNumber, saved, controller.signal)
      .then((order) => setState({ status: "ready", order }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof StoreApiError && error.status === 404) setState({ status: "notFound" });
        else
          setState({
            status: "error",
            message: error instanceof StoreApiError ? error.message : t("orders.ui.error.generic"),
          });
      });
    return () => controller.abort();
  }, [orderNumber, retry]);

  const title = t("orders.ui.orderNumber", { number: orderNumber });
  const crumbs = [{ label: t("orders.ui.navMyOrders"), href: routes.recentOrders }, { label: title }];

  if (state.status === "loading") {
    return (
      <StorePageShell crumbs={crumbs}>
        <h1 className="font-heading text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
        <OrderDetailSkeleton />
      </StorePageShell>
    );
  }

  if (state.status === "notFound") {
    return (
      <StorePageShell crumbs={crumbs}>
        <div className="mx-auto flex max-w-lg flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-12 text-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <PackageX aria-hidden className="size-6" />
          </span>
          <h1 className="font-heading text-xl font-semibold">{t("orders.ui.detail.notFoundTitle")}</h1>
          <p className="text-sm text-muted-foreground">{t("orders.ui.detail.notFoundBody")}</p>
          <Button asChild className="mt-2">
            <Link href={`${routes.trackOrder}?number=${encodeURIComponent(orderNumber)}`}>
              {t("orders.ui.recent.trackCta")}
            </Link>
          </Button>
        </div>
      </StorePageShell>
    );
  }

  if (state.status === "error") {
    return (
      <StorePageShell crumbs={crumbs}>
        <h1 className="font-heading text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive-soft p-5 text-destructive-soft-foreground"
        >
          <p className="text-sm font-medium">{state.message}</p>
          <Button type="button" variant="outline" onClick={() => setRetry((n) => n + 1)}>
            {t("cart.error.retry")}
          </Button>
        </div>
      </StorePageShell>
    );
  }

  const { order } = state;

  async function cancel() {
    if (!token) throw new Error(t("orders.ui.error.generic"));
    try {
      const res = await ordersApi.cancel(order.orderNumber, token, null);
      setState({ status: "ready", order: res.order });
      toast.success(t("orders.ui.cancel.done"));
    } catch (error) {
      if (error instanceof StoreApiError && error.code === "ORDER_NOT_CANCELLABLE") setRetry((n) => n + 1);
      throw error instanceof Error ? error : new Error(t("orders.ui.error.generic"));
    }
  }

  const itemCount = order.items.reduce((n, i) => n + i.quantity, 0);

  return (
    <StorePageShell crumbs={crumbs}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-heading text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
            <OrderStatusBadge status={order.status} label={order.statusLabel} testId="order-status" />
          </div>
          <p className="text-sm text-muted-foreground">
            {t("orders.ui.detail.placedAt", { date: formatDateTime(order.createdAt) })}
          </p>
        </div>
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
          <Button asChild variant="outline">
            <a href={order.invoiceUrl} download>
              <Download aria-hidden />
              {t("orders.ui.detail.invoice")}
            </a>
          </Button>
          {order.canCancel ? (
            <ConfirmDialog
              trigger={
                <Button type="button" variant="outline" className="text-destructive hover:text-destructive">
                  <PackageX aria-hidden />
                  {t("orders.ui.cancel.button")}
                </Button>
              }
              title={t("orders.ui.cancel.title", { number: order.orderNumber })}
              description={t("orders.ui.cancel.body")}
              confirmLabel={t("orders.ui.cancel.confirm")}
              pendingLabel={t("orders.ui.cancel.pending")}
              cancelLabel={t("orders.ui.cancel.keep")}
              danger
              onConfirm={cancel}
            />
          ) : null}
        </div>
      </div>

      {order.status === "pending_confirmation" ? (
        <p className="flex items-start gap-2 rounded-xl bg-info-soft px-4 py-3 text-sm text-info-soft-foreground">
          <MessageCircle aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>{t("orders.ui.detail.pendingNotice", { phone: formatPkMobile(order.phone) })}</span>
        </p>
      ) : null}
      {order.status === "cancelled" ? (
        <p
          role="status"
          className="rounded-xl border border-destructive/40 bg-destructive-soft px-4 py-3 text-sm text-destructive-soft-foreground"
        >
          {order.cancelledAt
            ? t("orders.ui.detail.cancelledOn", { date: formatDateTime(order.cancelledAt) })
            : t("orders.ui.detail.cancelled")}
          {order.cancelReason ? ` ${t("orders.ui.detail.reason", { reason: order.cancelReason })}` : null}
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-8">
        <div className="flex min-w-0 flex-col gap-6">
          <SectionCard
            title={t("orders.ui.detail.itemsHeading", { count: itemCount })}
            titleId="order-items-heading"
          >
            <ul className="flex flex-col divide-y">
              {order.items.map((item) => (
                <li key={item.id} className="flex gap-3 py-3 first:pt-0 last:pb-0" data-testid="order-item">
                  <ItemThumb image={item.image} />
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm">
                    {item.productUrl ? (
                      <Link href={item.productUrl} className="line-clamp-2 font-medium hover:text-primary">
                        {item.productName}
                      </Link>
                    ) : (
                      <span className="line-clamp-2 font-medium">{item.productName}</span>
                    )}
                    {item.variantLabel ? <span className="text-muted-foreground">{item.variantLabel}</span> : null}
                    <span className="text-muted-foreground tabular-nums">
                      {t("checkout.summary.qtyTimesPrice", { qty: item.quantity, price: formatPKR(item.unitPrice) })}
                    </span>
                  </div>
                  <span className="text-sm font-medium tabular-nums">{formatPKR(item.lineTotal)}</span>
                </li>
              ))}
            </ul>
          </SectionCard>

          <SectionCard title={t("orders.ui.detail.timeline")} titleId="order-timeline-heading">
            <ol className="flex flex-col" data-testid="order-timeline">
              {order.history.map((entry, i) => {
                const last = i === order.history.length - 1;
                return (
                  <li key={`${entry.toStatus}-${entry.createdAt}-${i}`} className="relative flex gap-3 pb-5 last:pb-0">
                    {!last ? <span aria-hidden className="absolute top-4 left-[0.4375rem] h-full w-px bg-border" /> : null}
                    <span
                      aria-hidden
                      className={`relative mt-1 size-3.5 shrink-0 rounded-full border-2 ${last ? "border-primary bg-primary" : "border-border bg-background"}`}
                    />
                    <div className="flex min-w-0 flex-col gap-0.5 text-sm">
                      <span className="font-medium">{entry.toStatusLabel}</span>
                      <span className="text-xs text-muted-foreground">{formatDateTime(entry.createdAt)}</span>
                      {entry.note ? <span className="text-muted-foreground">{entry.note}</span> : null}
                    </div>
                  </li>
                );
              })}
            </ol>
          </SectionCard>
        </div>

        <div className="flex flex-col gap-6">
          <SectionCard title={t("checkout.summary.heading")} titleId="order-summary-heading">
            <dl className="flex flex-col gap-2.5">
              <SummaryRow label={t("cart.summary.subtotal")}>{formatPKR(order.subtotal)}</SummaryRow>
              {order.discountTotal > 0 ? (
                <SummaryRow label={t("cart.summary.discount")}>-{formatPKR(order.discountTotal)}</SummaryRow>
              ) : null}
              <SummaryRow label={t("cart.summary.delivery")}>
                {order.deliveryFee === 0 ? (
                  <span className="text-success">{t("cart.summary.deliveryFree")}</span>
                ) : (
                  formatPKR(order.deliveryFee)
                )}
              </SummaryRow>
              {!order.pricesIncludeTax && order.taxTotal > 0 ? (
                <SummaryRow label={t("cart.summary.gst")}>{formatPKR(order.taxTotal)}</SummaryRow>
              ) : null}
            </dl>
            <Separator />
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-semibold">{t("cart.summary.total")}</span>
              <span className="text-lg font-semibold tabular-nums" data-testid="order-total">
                {formatPKR(order.grandTotal)}
              </span>
            </div>
            {order.pricesIncludeTax && order.taxTotal > 0 ? (
              <p className="-mt-2 text-xs text-muted-foreground">
                {t("cart.summary.includesGst", { amount: formatPKR(order.taxTotal) })}
              </p>
            ) : null}
            <Separator />
            <dl className="flex flex-col gap-2.5">
              <SummaryRow label={t("orders.ui.detail.paymentMethod")}>{order.paymentMethodLabel}</SummaryRow>
              <SummaryRow label={t("orders.ui.detail.paymentStatus")}>{paymentStatusLabel(order.paymentStatus)}</SummaryRow>
            </dl>
          </SectionCard>

          <SectionCard title={t("orders.ui.detail.deliveryHeading")} titleId="order-delivery-heading">
            <address className="flex flex-col gap-0.5 text-sm not-italic">
              <span className="font-medium">{order.customerName}</span>
              <span className="text-muted-foreground">{formatPkMobile(order.phone)}</span>
              {order.email ? <span className="break-all text-muted-foreground">{order.email}</span> : null}
              <span className="mt-2 whitespace-pre-line">{order.addressLine}</span>
              <span>
                {order.cityName}, {order.province}
              </span>
            </address>
            {order.notes ? (
              <p className="text-sm text-muted-foreground">
                <span className="font-medium text-foreground">{t("orders.ui.detail.notes")}</span> {order.notes}
              </p>
            ) : null}
            <p className="flex items-start gap-2 border-t pt-3 text-sm text-muted-foreground">
              <PackageCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
              <span>{order.openParcelText}</span>
            </p>
          </SectionCard>
        </div>
      </div>
    </StorePageShell>
  );
}

export function OrderDetailSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-8" aria-hidden>
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-3 rounded-xl border bg-card p-5">
          <Skeleton className="h-5 w-32" />
          {[0, 1].map((i) => (
            <div key={i} className="flex gap-3">
              <Skeleton className="aspect-[4/5] w-14 rounded-lg sm:w-16" />
              <div className="flex flex-1 flex-col gap-2">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-3 w-1/3" />
              </div>
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-3 rounded-xl border bg-card p-5">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-4 w-40" />
        </div>
      </div>
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-3 rounded-xl border bg-card p-5">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-6 w-full" />
        </div>
        <div className="flex flex-col gap-3 rounded-xl border bg-card p-5">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-full" />
        </div>
      </div>
    </div>
  );
}
