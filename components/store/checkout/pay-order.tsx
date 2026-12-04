"use client";

import * as React from "react";
import Link from "next/link";
import ArrowRight from "lucide-react/icons/arrow-right";
import CheckCircle2 from "lucide-react/icons/check-circle-2";
import Clock from "lucide-react/icons/clock";
import PackageX from "lucide-react/icons/package-x";
import ShieldCheck from "lucide-react/icons/shield-check";
import Smartphone from "lucide-react/icons/smartphone";
import { toast } from "sonner";
import { StoreApiError } from "@/client/orders-api";
import { getOrderToken } from "@/client/orders-storage";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { CheckoutShell } from "@/components/store/checkout/checkout-page";
import { routes } from "@/components/store/links";
import {
  OrderStatusBadge,
  paymentStatusLabel,
  SummaryRow,
} from "@/components/store/orders/order-parts";
import { cancelOrder, fetchOrderDetail } from "@/components/store/orders/orders-client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { t } from "@/i18n";
import { formatDateTime } from "@/shared/format";
import { formatPKR } from "@/shared/money";
import type { OrderDetail, PaymentStatus } from "@/shared/orders";

// FR-P.2 / NFR-15: online payments (JazzCash / Easypaisa) only become `paid` after server-side
// gateway callback verification. This screen renders the genuine server order + payment state.

type State =
  | { status: "loading" }
  | { status: "ready"; order: OrderDetail }
  | { status: "notFound" }
  | { status: "error"; message: string };

const paymentStatusBadgeVariant: Record<PaymentStatus, React.ComponentProps<typeof Badge>["variant"]> = {
  unpaid: "warning",
  paid: "success",
  failed: "destructive",
  refunded: "secondary",
};

export function PayOrderPage({ orderNumber }: { orderNumber: string }) {
  const [state, setState] = React.useState<State>({ status: "loading" });
  const [token, setToken] = React.useState<string | null>(null);
  const [retry, setRetry] = React.useState(0);

  React.useEffect(() => {
    const saved = getOrderToken(orderNumber);
    setToken(saved);
    const controller = new AbortController();
    setState({ status: "loading" });
    fetchOrderDetail(orderNumber, saved, controller.signal)
      .then((order) => setState({ status: "ready", order }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof StoreApiError && error.status === 404) {
          setState({ status: "notFound" });
        } else {
          setState({
            status: "error",
            message: error instanceof StoreApiError ? error.message : t("orders.ui.error.generic"),
          });
        }
      });
    return () => controller.abort();
  }, [orderNumber, retry]);

  async function handleCancel() {
    try {
      const res = await cancelOrder(orderNumber, token, null);
      setState({ status: "ready", order: res.order });
      toast.success(t("orders.ui.cancel.done"));
    } catch (error) {
      if (error instanceof StoreApiError && error.code === "ORDER_NOT_CANCELLABLE") {
        setRetry((n) => n + 1);
      }
      throw error instanceof Error ? error : new Error(t("orders.ui.error.generic"));
    }
  }

  if (state.status === "loading") {
    return (
      <CheckoutShell>
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 rounded-xl bg-card shadow-card p-6 sm:p-8" aria-hidden>
          <Skeleton className="h-6 w-36" />
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-32 w-full rounded-xl" />
          <div className="flex gap-3">
            <Skeleton className="h-11 flex-1" />
            <Skeleton className="h-11 flex-1" />
          </div>
        </div>
      </CheckoutShell>
    );
  }

  if (state.status === "notFound") {
    return (
      <CheckoutShell>
        <div className="mx-auto flex w-full max-w-lg flex-col items-center gap-3 rounded-xl bg-surface px-6 py-12 text-center">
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
      </CheckoutShell>
    );
  }

  if (state.status === "error") {
    return (
      <CheckoutShell>
        <div
          role="alert"
          className="mx-auto flex w-full max-w-2xl flex-wrap items-center justify-between gap-3 rounded-xl bg-destructive-soft p-5 text-destructive-soft-foreground"
        >
          <p className="text-sm font-medium">{state.message}</p>
          <Button type="button" variant="outline" className="min-h-11 lg:h-9 lg:min-h-0" onClick={() => setRetry((n) => n + 1)}>
            {t("cart.error.retry")}
          </Button>
        </div>
      </CheckoutShell>
    );
  }

  const { order } = state;
  const itemCount = order.items.reduce((n, i) => n + i.quantity, 0);
  const isPaid = order.paymentStatus === "paid";

  return (
    <CheckoutShell>
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
        <div className="flex flex-col gap-5 rounded-xl bg-card shadow-card p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <OrderStatusBadge status={order.status} label={order.statusLabel} testId="pay-order-status" />
              <Badge variant={paymentStatusBadgeVariant[order.paymentStatus]} data-testid="pay-payment-status">
                {paymentStatusLabel(order.paymentStatus)}
              </Badge>
            </div>
            <span className="font-mono text-sm font-semibold tabular-nums" data-testid="pay-order-number">
              #{order.orderNumber}
            </span>
          </div>

          <div className="flex flex-col gap-1.5">
            <h1 className="font-heading text-2xl font-semibold tracking-tight sm:text-3xl">
              {isPaid ? `${order.paymentMethodLabel} payment confirmed` : `Complete ${order.paymentMethodLabel} payment`}
            </h1>
            <p className="text-sm text-muted-foreground">
              {t("orders.ui.detail.placedAt", { date: formatDateTime(order.createdAt) })}
            </p>
          </div>

          <div className="flex items-start gap-3 rounded-xl bg-brand-soft p-4 text-sm text-brand-soft-foreground">
            {isPaid ? (
              <CheckCircle2 aria-hidden className="mt-0.5 size-5 shrink-0 text-success" />
            ) : (
              <Clock aria-hidden className="mt-0.5 size-5 shrink-0 text-brand" />
            )}
            <div className="flex flex-col gap-1">
              <p className="font-medium text-foreground">
                {isPaid ? "Payment verified by gateway." : t("checkout.payment.pendingOnlineNote")}
              </p>
              {!isPaid ? (
                <p className="text-xs leading-relaxed">
                  {order.paymentMethod === "jazzcash"
                    ? t("checkout.payment.jazzcashHint")
                    : order.paymentMethod === "easypaisa"
                      ? t("checkout.payment.easypaisaHint")
                      : order.openParcelText}
                </p>
              ) : null}
            </div>
          </div>

          <div className="flex flex-col gap-3 rounded-xl bg-surface p-4">
            <dl className="flex flex-col gap-2.5">
              <SummaryRow label={t("orders.ui.detail.paymentMethod")}>
                <span className="inline-flex items-center gap-1.5">
                  <Smartphone aria-hidden className="size-4 text-brand" />
                  {order.paymentMethodLabel}
                </span>
              </SummaryRow>
              <SummaryRow label={t("orders.ui.detail.items")}>{itemCount}</SummaryRow>
              <SummaryRow label={t("orders.ui.detail.deliverTo")}>
                {order.cityName}, {order.province}
              </SummaryRow>
            </dl>
            <Separator />
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-semibold">{t("cart.summary.total")}</span>
              <span className="font-heading text-xl font-bold tabular-nums" data-testid="pay-order-total">
                {formatPKR(order.grandTotal)}
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
            <Button asChild size="lg" className="min-h-11 flex-1">
              <Link href={`/orders/${encodeURIComponent(order.orderNumber)}`}>
                {t("orders.ui.received.viewDetails")}
                <ArrowRight aria-hidden className="size-4" />
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="min-h-11 flex-1">
              <Link href={`/order-received/${encodeURIComponent(order.orderNumber)}`}>
                {t("orders.ui.received.summary")}
              </Link>
            </Button>
          </div>

          {order.canCancel ? (
            <div className="flex items-center justify-between gap-3 border-t pt-4">
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <ShieldCheck aria-hidden className="size-4 text-brand" />
                Need to switch or change items? Cancel before shipping.
              </span>
              <ConfirmDialog
                trigger={
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11 text-destructive hover:text-destructive lg:h-9 lg:min-h-0"
                  >
                    <PackageX aria-hidden className="size-4" />
                    {t("orders.ui.cancel.button")}
                  </Button>
                }
                title={t("orders.ui.cancel.title", { number: order.orderNumber })}
                description={t("orders.ui.cancel.body")}
                confirmLabel={t("orders.ui.cancel.confirm")}
                pendingLabel={t("orders.ui.cancel.pending")}
                cancelLabel={t("orders.ui.cancel.keep")}
                danger
                onConfirm={handleCancel}
              />
            </div>
          ) : null}
        </div>
      </div>
    </CheckoutShell>
  );
}
