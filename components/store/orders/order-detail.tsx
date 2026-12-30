"use client";

import * as React from "react";
import Link from "next/link";
import Check from "lucide-react/icons/check";
import Copy from "lucide-react/icons/copy";
import Download from "lucide-react/icons/download";
import MessageCircle from "lucide-react/icons/message-circle";
import PackageCheck from "lucide-react/icons/package-check";
import PackageX from "lucide-react/icons/package-x";
import Undo2 from "lucide-react/icons/undo-2";
import { toast } from "sonner";
import { StoreApiError } from "@/client/orders-api";
import { getOrderToken } from "@/client/orders-storage";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { routes } from "@/components/store/links";
import { useMyOrdersHref } from "@/components/store/my-orders-link";
import {
  cancelText,
  ItemThumb,
  OrderStatusBadge,
  paymentStatusLabel,
  SectionCard,
  StorePageShell,
  SummaryRow,
} from "@/components/store/orders/order-parts";
import { InstallAppPrompt } from "@/components/store/install-app-prompt";
import { OrderPushCard } from "@/components/store/orders/order-push-card";
import { cancelOrder, fetchOrderDetail } from "@/components/store/orders/orders-client";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { t } from "@/i18n";
import { formatDateTime } from "@/shared/format";
import { formatPKR } from "@/shared/money";
import { ORDER_TOKEN_HEADER, isRefundDue, type OrderDetail } from "@/shared/orders";
import { formatPkMobile } from "@/shared/phone";

// FR-8.2 (status, no tracking yet), FR-8.3 (cancel before shipping), FR-T.2 (invoice),
// FR-6.3 (guest token on this device OR signed-in customer session across devices).

type State =
  | { status: "loading" }
  | { status: "ready"; order: OrderDetail }
  | { status: "notFound" }
  | { status: "error"; message: string };

export function OrderDetailView({ orderNumber }: { orderNumber: string }) {
  const [state, setState] = React.useState<State>({ status: "loading" });
  const [token, setToken] = React.useState<string | null>(null);
  const [retry, setRetry] = React.useState(0);
  const [copied, setCopied] = React.useState(false);
  const [downloadingInvoice, setDownloadingInvoice] = React.useState(false);

  React.useEffect(() => {
    const saved = getOrderToken(orderNumber);
    setToken(saved);
    const controller = new AbortController();
    setState({ status: "loading" });
    fetchOrderDetail(orderNumber, saved, controller.signal)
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
  const myOrdersHref = useMyOrdersHref();
  const crumbs = [{ label: t("orders.ui.navMyOrders"), href: myOrdersHref }, { label: title }];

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
        <div className="mx-auto flex max-w-lg flex-col items-center gap-3 rounded-xl bg-surface px-6 py-12 text-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <PackageX aria-hidden className="size-6" />
          </span>
          <h1 className="font-heading text-xl font-semibold">{t("orders.ui.detail.notFoundTitle")}</h1>
          <p className="text-sm text-muted-foreground">{t("orders.ui.detail.notFoundBody")}</p>
          <Button asChild className="mt-2 min-h-11">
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
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-destructive-soft p-5 text-destructive-soft-foreground"
        >
          <p className="text-sm font-medium">{state.message}</p>
          <Button type="button" variant="outline" className="min-h-11 lg:h-9 lg:min-h-0" onClick={() => setRetry((n) => n + 1)}>
            {t("cart.error.retry")}
          </Button>
        </div>
      </StorePageShell>
    );
  }

  const { order } = state;

  async function cancel() {
    try {
      const res = await cancelOrder(order.orderNumber, token, null);
      setState({ status: "ready", order: res.order });
      toast.success(t(isRefundDue(res.order) ? "orders.ui.cancel.donePaid" : "orders.ui.cancel.done"));
    } catch (error) {
      if (error instanceof StoreApiError && error.code === "ORDER_NOT_CANCELLABLE") setRetry((n) => n + 1);
      throw error instanceof Error ? error : new Error(t("orders.ui.error.generic"));
    }
  }

  const handleCopy = () => {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(order.orderNumber).catch(() => {});
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  async function downloadInvoice() {
    if (downloadingInvoice) return;
    setDownloadingInvoice(true);
    try {
      const headers: Record<string, string> = {};
      if (token) headers[ORDER_TOKEN_HEADER] = token;
      const res = await fetch(order.invoiceUrl, { headers });
      if (!res.ok) throw new Error(t("orders.ui.error.generic"));
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `totbay-invoice-${order.orderNumber}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      toast.error(t("orders.ui.error.generic"));
    } finally {
      setDownloadingInvoice(false);
    }
  }

  const itemCount = order.items.reduce((n, i) => n + i.quantity, 0);

  return (
    <StorePageShell crumbs={crumbs}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-heading text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl">{title}</h1>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleCopy}
              aria-label={`Copy order number ${order.orderNumber}`}
              data-testid="copy-order-number"
              className="min-h-11 gap-1.5 px-2.5 text-xs lg:h-7 lg:min-h-0"
            >
              {copied ? <Check aria-hidden className="size-3.5 text-success" /> : <Copy aria-hidden className="size-3.5" />}
              <span>{copied ? "Copied" : "Copy"}</span>
            </Button>
            <OrderStatusBadge status={order.status} label={order.statusLabel} testId="order-status" />
          </div>
          <p className="text-sm text-muted-foreground">
            {t("orders.ui.detail.placedAt", { date: formatDateTime(order.createdAt) })}
          </p>
        </div>
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
          <Button
            type="button"
            variant="outline"
            disabled={downloadingInvoice}
            onClick={() => void downloadInvoice()}
            className="min-h-11 lg:h-10 lg:min-h-0"
          >
            <Download aria-hidden className="size-4" />
            {t("orders.ui.detail.invoice")}
          </Button>
          {order.returns.canRequest ? (
            <Button asChild className="min-h-11 lg:h-10 lg:min-h-0">
              <Link href={`/orders/${encodeURIComponent(order.orderNumber)}/return`} data-testid="request-return">
                <Undo2 aria-hidden className="size-4" />
                {t("returns.store.requestButton")}
              </Link>
            </Button>
          ) : null}
          {order.canCancel ? (
            <ConfirmDialog
              trigger={
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11 text-destructive hover:text-destructive lg:h-10 lg:min-h-0"
                >
                  <PackageX aria-hidden className="size-4" />
                  {t("orders.ui.cancel.button")}
                </Button>
              }
              title={t("orders.ui.cancel.title", { number: order.orderNumber })}
              description={cancelText(order)}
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
        <p className="flex items-start gap-2.5 rounded-xl bg-brand-soft px-4 py-3 text-sm text-brand-soft-foreground">
          <MessageCircle aria-hidden className="mt-0.5 size-4 shrink-0 text-brand" />
          <span>{t("orders.ui.detail.pendingNotice", { phone: formatPkMobile(order.phone) })}</span>
        </p>
      ) : null}
      {order.returns.request ? (
        <div role="status" className="flex flex-col gap-1 rounded-xl bg-surface px-4 py-3 text-sm" data-testid="return-request-status">
          <p className="font-medium">
            {t("returns.store.requestStatus", {
              type: t(`returns.type.${order.returns.request.type}`),
              status: order.returns.request.statusLabel.toLowerCase(),
              date: formatDateTime(order.returns.request.createdAt),
            })}
          </p>
          <p className="text-muted-foreground">{t(`returns.store.statusHint.${order.returns.request.status}`)}</p>
          {order.returns.request.adminNote ? <p className="text-muted-foreground">{t("returns.store.storeNote", { note: order.returns.request.adminNote })}</p> : null}
        </div>
      ) : null}
      {order.status === "cancelled" ? (
        <p
          role="status"
          className="rounded-xl bg-destructive-soft px-4 py-3 text-sm text-destructive-soft-foreground"
        >
          {order.cancelledAt
            ? t("orders.ui.detail.cancelledOn", { date: formatDateTime(order.cancelledAt) })
            : t("orders.ui.detail.cancelled")}
          {order.cancelReason ? ` ${t("orders.ui.detail.reason", { reason: order.cancelReason })}` : null}
        </p>
      ) : null}
      {order.status === "cancelled" && (isRefundDue(order) || order.refund) ? (
        <p role="status" className="rounded-xl bg-surface px-4 py-3 text-sm" data-testid="refund-status">
          {order.refund
            ? t("orders.ui.detail.refundSent", { amount: formatPKR(order.refund.amount), date: formatDateTime(order.refund.sentAt) })
            : t("orders.ui.detail.refundDue", { amount: formatPKR(order.grandTotal) })}
        </p>
      ) : null}

      <OrderPushCard
        orderNumber={order.orderNumber}
        token={token}
        active={!["delivered", "cancelled", "refunded", "returned"].includes(order.status)}
      />
      <InstallAppPrompt />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-8">
        <div className="flex min-w-0 flex-col gap-6 lg:col-span-8">
          <SectionCard
            title={t("orders.ui.detail.itemsHeading", { count: itemCount })}
            titleId="order-items-heading"
          >
            <ul className="flex flex-col divide-y">
              {order.items.map((item) => (
                <li key={item.id} className="flex gap-4 py-4 first:pt-0 last:pb-0" data-testid="order-item">
                  <ItemThumb image={item.image} />
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm">
                    {item.productUrl ? (
                      <Link href={item.productUrl} className="line-clamp-2 font-medium hover:text-brand">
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
                  <span className="text-sm font-semibold tabular-nums">{formatPKR(item.lineTotal)}</span>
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
                      className={`relative mt-1 size-3.5 shrink-0 rounded-full border-2 ${last ? "border-brand bg-brand" : "border-border bg-background"}`}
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

        <div className="flex flex-col gap-6 lg:col-span-4">
          <SectionCard title={t("checkout.summary.heading")} titleId="order-summary-heading">
            <dl className="flex flex-col gap-2.5">
              <SummaryRow label={t("cart.summary.subtotal")}>{formatPKR(order.subtotal)}</SummaryRow>
              {order.discountTotal > 0 ? (
                <SummaryRow
                  label={
                    order.couponCode
                      ? `${t("cart.summary.discount")} (${order.couponCode})`
                      : t("cart.summary.discount")
                  }
                >
                  <span className="text-brand">-{formatPKR(order.discountTotal)}</span>
                </SummaryRow>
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
              <span className="font-heading text-lg font-bold tabular-nums" data-testid="order-total">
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
              <span className="font-semibold">{order.customerName}</span>
              <span className="text-muted-foreground tabular-nums">{formatPkMobile(order.phone)}</span>
              {order.alternatePhone ? (
                <span className="text-muted-foreground tabular-nums">
                  {t("orders.ui.detail.altPhone")} {formatPkMobile(order.alternatePhone)}
                </span>
              ) : null}
              {order.email ? <span className="break-all text-muted-foreground">{order.email}</span> : null}
              <span className="mt-2 whitespace-pre-line">{order.addressLine}</span>
              {order.area ? <span className="text-muted-foreground">{order.area}</span> : null}
              {order.landmark ? (
                <span className="text-muted-foreground">{t("orders.ui.detail.landmark", { landmark: order.landmark })}</span>
              ) : null}
              <span>
                {order.cityName}, {order.province}
              </span>
            </address>
            {order.notes ? (
              <p className="text-sm text-muted-foreground">
                <span className="font-medium text-foreground">{t("orders.ui.detail.notes")}</span> {order.notes}
              </p>
            ) : null}
            {order.openParcelText ? (
              <p className="flex items-start gap-2 rounded-lg bg-brand-soft p-3 text-xs text-brand-soft-foreground">
                <PackageCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-brand" />
                <span className="leading-relaxed">{order.openParcelText}</span>
              </p>
            ) : null}
          </SectionCard>
        </div>
      </div>
    </StorePageShell>
  );
}

export function OrderDetailSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-8" aria-hidden>
      <div className="flex flex-col gap-6 lg:col-span-8">
        <div className="flex flex-col gap-3 rounded-xl bg-card shadow-card p-5">
          <Skeleton className="h-5 w-32" />
          {[0, 1].map((i) => (
            <div key={i} className="flex gap-3">
              <Skeleton className="aspect-square w-14 rounded-lg sm:w-16" />
              <div className="flex flex-1 flex-col gap-2">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-3 w-1/3" />
              </div>
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-3 rounded-xl bg-card shadow-card p-5">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-4 w-40" />
        </div>
      </div>
      <div className="flex flex-col gap-6 lg:col-span-4">
        <div className="flex flex-col gap-3 rounded-xl bg-card shadow-card p-5">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-6 w-full" />
        </div>
        <div className="flex flex-col gap-3 rounded-xl bg-card shadow-card p-5">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-full" />
        </div>
      </div>
    </div>
  );
}
