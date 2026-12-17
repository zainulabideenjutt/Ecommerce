"use client";

import * as React from "react";
import Link from "next/link";
import Banknote from "lucide-react/icons/banknote";
import Check from "lucide-react/icons/check";
import Copy from "lucide-react/icons/copy";
import Download from "lucide-react/icons/download";
import MapPin from "lucide-react/icons/map-pin";
import Headset from "lucide-react/icons/headset";
import PackageCheck from "lucide-react/icons/package-check";
import Smartphone from "lucide-react/icons/smartphone";
import { trackPurchase } from "@/client/analytics";
import { getOrderToken } from "@/client/orders-storage";
import { routes } from "@/components/store/links";
import { MyOrdersLink } from "@/components/store/my-orders-link";
import {
  ItemThumb,
  paymentStatusLabel,
  SummaryRow,
} from "@/components/store/orders/order-parts";
import { InstallAppPrompt } from "@/components/store/install-app-prompt";
import { OrderPushCard } from "@/components/store/orders/order-push-card";
import { fetchOrderDetail } from "@/components/store/orders/orders-client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { t } from "@/i18n";
import { formatDateTime } from "@/shared/format";
import { formatPKR } from "@/shared/money";
import type { OrderDetail, OrderStatus } from "@/shared/orders";
import { formatPkMobile } from "@/shared/phone";

// FR-6 step 5, FR-6.3, Stitch C9: order is received (pending confirmation); the store calls or
// WhatsApps the customer before packing. Loads via guest token OR signed-in owner session.

const STEP_META = [
  { key: "orders.ui.received.step.received", sub: "Active now" },
  { key: "orders.ui.received.step.confirmed", sub: "Via call / WhatsApp" },
  { key: "orders.ui.received.step.shipped", sub: "Dispatched" },
  { key: "orders.ui.received.step.delivered", sub: "Open & pay" },
] as const;

function activeStepIndex(status: OrderStatus | undefined): number {
  switch (status) {
    case "confirmed":
    case "packed":
      return 1;
    case "shipped":
      return 2;
    case "delivered":
    case "returned":
    case "refunded":
      return 3;
    default:
      return 0;
  }
}

export function OrderReceived({ orderNumber }: { orderNumber: string }) {
  const [order, setOrder] = React.useState<OrderDetail | null>(null);
  const [state, setState] = React.useState<"loading" | "ready" | "none">("loading");
  const [copied, setCopied] = React.useState(false);

  React.useEffect(() => {
    const token = getOrderToken(orderNumber);
    const controller = new AbortController();
    fetchOrderDetail(orderNumber, token, controller.signal)
      .then((res) => {
        setOrder(res);
        setState("ready");
        trackPurchase(res); // NFR-11: once per order (cash on delivery, or paid online)
      })
      .catch(() => {
        if (!controller.signal.aborted) setState("none");
      });
    return () => controller.abort();
  }, [orderNumber]);

  const handleCopy = () => {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(orderNumber).catch(() => {});
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const detailHref = `/orders/${encodeURIComponent(orderNumber)}`;
  const stepIndex = activeStepIndex(order?.status);
  const itemCount = order ? order.items.reduce((n, i) => n + i.quantity, 0) : 0;
  const [confirmBefore, confirmAfter] = t("orders.ui.received.confirmCallPhone", { phone: "\u0000" }).split("\u0000");
  const PaymentIcon = order?.paymentMethod === "cod" ? Banknote : Smartphone;

  return (
    <div className="px-4 py-6 sm:px-6 lg:py-8">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 pb-6 lg:gap-8">
        {/* 1. Centered Confirmation Hero Card */}
        <section className="flex flex-col items-center rounded-xl bg-card px-5 py-8 text-center shadow-card sm:px-10 sm:py-12">
          <div
            data-testid="order-received-status-pill"
            className="mb-5 inline-flex items-center gap-2 rounded-full bg-warning-soft px-3.5 py-1.5 text-xs font-semibold tracking-wider text-warning-soft-foreground uppercase"
          >
            <span aria-hidden className="size-2 rounded-full bg-warning" />
            <span>{order?.statusLabel ?? t("orders.server.status.pending_confirmation")}</span>
          </div>

          <h1 className="mb-5 font-heading text-3xl font-bold tracking-tight sm:text-4xl lg:text-5xl">
            {t("orders.ui.received.heading")}
          </h1>

          <div className="mb-7 inline-flex flex-wrap items-center justify-center gap-2.5 rounded-lg bg-surface px-4 py-2">
            <span className="text-sm text-muted-foreground">{t("orders.ui.received.numberLabel")}</span>
            <span className="font-mono text-base font-semibold tracking-tight text-foreground tabular-nums">
              <span aria-hidden>#</span>
              <span data-testid="order-number">{orderNumber}</span>
            </span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleCopy}
              aria-label={`Copy order number ${orderNumber}`}
              data-testid="copy-order-number"
              className="min-h-11 gap-1.5 px-2.5 text-xs lg:h-7 lg:min-h-0"
            >
              {copied ? <Check aria-hidden className="size-3.5 text-success" /> : <Copy aria-hidden className="size-3.5" />}
              <span>{copied ? "Copied" : "Copy"}</span>
            </Button>
          </div>

          <div className="flex w-full max-w-2xl items-start gap-3 rounded-xl bg-brand-soft p-4 text-left text-sm text-brand-soft-foreground sm:p-5">
            <Headset aria-hidden className="mt-0.5 size-5 shrink-0 text-brand" />
            <p className="leading-relaxed">
              {order ? (
                <>
                  {confirmBefore}
                  <strong className="font-semibold whitespace-nowrap">{formatPkMobile(order.phone)}</strong>
                  {confirmAfter}
                </>
              ) : (
                t("orders.ui.received.confirmCall")
              )}
            </p>
          </div>
        </section>

        <OrderPushCard orderNumber={orderNumber} />
        <InstallAppPrompt />

        {/* 2. 4-Step Order Progress Tracker */}
        <section className="rounded-xl bg-card p-5 shadow-card sm:p-8">
          <div className="mb-6 flex items-center justify-between gap-3">
            <span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
              {t("orders.ui.received.statusHeading")}
            </span>
            <span className="font-mono text-xs text-muted-foreground tabular-nums">
              Step {stepIndex + 1} of 4
            </span>
          </div>
          <ol aria-label={t("orders.ui.received.timeline")} className="grid grid-cols-4">
            {STEP_META.map((step, idx) => {
              const isDoneOrActive = idx <= stepIndex;
              const isCurrent = idx === stepIndex;
              return (
                <li
                  key={step.key}
                  aria-current={isCurrent ? "step" : undefined}
                  className="relative flex flex-col items-center px-0.5 text-center"
                >
                  <span
                    aria-hidden
                    className={`absolute inset-x-0 top-[0.9375rem] h-0.5 ${isDoneOrActive ? "bg-brand" : "bg-surface-high"}`}
                  />
                  <span
                    aria-hidden
                    className={`relative mb-2.5 flex size-8 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${
                      isDoneOrActive
                        ? "bg-brand text-brand-foreground"
                        : "bg-surface-high text-muted-foreground"
                    }`}
                  >
                    {isDoneOrActive ? <Check className="size-4" /> : idx + 1}
                  </span>
                  <span className={`text-sm ${isDoneOrActive ? "font-semibold text-foreground" : "font-medium text-muted-foreground"}`}>
                    {t(step.key)}
                  </span>
                  <span className={`mt-0.5 text-xs ${isCurrent ? "font-medium text-brand" : "text-muted-foreground"}`}>
                    {step.sub}
                  </span>
                </li>
              );
            })}
          </ol>
        </section>

        {/* 3. Itemized Order Summary & Delivery/Payment Cards */}
        {state === "loading" ? (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12" aria-hidden>
            <div className="flex flex-col gap-4 rounded-xl bg-card p-6 shadow-card lg:col-span-7">
              <Skeleton className="h-5 w-36" />
              <Skeleton className="h-20 w-full rounded-lg" />
              <Skeleton className="h-20 w-full rounded-lg" />
              <Skeleton className="h-24 w-full rounded-lg" />
            </div>
            <div className="flex flex-col gap-6 lg:col-span-5">
              <Skeleton className="h-32 w-full rounded-xl" />
              <Skeleton className="h-36 w-full rounded-xl" />
            </div>
          </div>
        ) : order ? (
          <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
            <section
              aria-labelledby="received-summary"
              className="flex flex-col overflow-hidden rounded-xl bg-card shadow-card lg:col-span-7"
            >
              <div className="flex items-center justify-between gap-3 p-5 sm:p-8 sm:pb-5">
                <h2 id="received-summary" className="font-heading text-lg font-semibold">
                  {t("orders.ui.received.summary")}
                </h2>
                <span className="font-mono text-xs text-muted-foreground tabular-nums">
                  {itemCount === 1 ? t("cart.itemCountOne") : t("cart.itemCountMany", { count: itemCount })}
                </span>
              </div>

              <ul className="flex flex-col px-5 pb-6 sm:px-8">
                {order.items.map((item) => (
                  <li key={item.id} className="flex items-start gap-4 py-2.5 first:pt-0 last:pb-0">
                    <ItemThumb image={item.image} className="w-16 sm:w-20" sizes="80px" />
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <p className="text-sm leading-snug font-semibold text-foreground">{item.productName}</p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {item.variantLabel ? `${item.variantLabel} · ` : ""}
                        {t("checkout.summary.qtyTimesPrice", { qty: item.quantity, price: formatPKR(item.unitPrice) })}
                      </p>
                    </div>
                    <span className="shrink-0 text-sm font-semibold tabular-nums">{formatPKR(item.lineTotal)}</span>
                  </li>
                ))}
              </ul>

              <div className="flex flex-col gap-2.5 bg-surface p-5 sm:px-8 sm:py-6">
                <SummaryRow label={t("orders.ui.detail.placedOn")}>{formatDateTime(order.createdAt)}</SummaryRow>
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
                                <div className="flex items-baseline justify-between gap-3">
                  <div>
                    <span className="font-heading text-base font-bold">{t("cart.summary.total")}</span>
                    {order.pricesIncludeTax ? (
                      <p className="text-xs text-muted-foreground">
                        {order.taxTotal > 0
                          ? t("cart.summary.includesGst", { amount: formatPKR(order.taxTotal) })
                          : t("cart.summary.pricesIncludeGst")}
                      </p>
                    ) : null}
                  </div>
                  <span className="font-heading text-xl font-bold tabular-nums" data-testid="order-received-total">
                    {formatPKR(order.grandTotal)}
                  </span>
                </div>
              </div>
            </section>

            <div className="flex flex-col gap-6 lg:col-span-5">
              <section className="flex flex-col gap-3 rounded-xl bg-card p-5 shadow-card sm:p-6">
                <div className="flex items-center gap-2">
                  <MapPin aria-hidden className="size-4 text-muted-foreground" />
                  <h2 className="font-heading text-sm font-semibold tracking-wider uppercase">
                    {t("orders.ui.detail.deliveryHeading")}
                  </h2>
                </div>
                <address className="text-sm leading-relaxed not-italic">
                  <p className="font-semibold text-foreground">
                    {order.customerName} · <span className="font-normal text-muted-foreground tabular-nums">{formatPkMobile(order.phone)}</span>
                  </p>
                  {order.alternatePhone ? (
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {t("orders.ui.detail.altPhone")} {formatPkMobile(order.alternatePhone)}
                    </p>
                  ) : null}
                  <p className="mt-1 whitespace-pre-line text-muted-foreground">{order.addressLine}</p>
                  {order.area ? <p className="text-muted-foreground">{order.area}</p> : null}
                  {order.landmark ? (
                    <p className="text-muted-foreground">{t("orders.ui.detail.landmark", { landmark: order.landmark })}</p>
                  ) : null}
                  <p className="text-muted-foreground">
                    {order.cityName}, {order.province}
                  </p>
                </address>
              </section>

              <section className="flex flex-col gap-3 rounded-xl bg-card p-5 shadow-card sm:p-6">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <PaymentIcon aria-hidden className="size-4 text-muted-foreground" />
                    <h2 className="font-heading text-sm font-semibold tracking-wider uppercase">
                      {t("orders.ui.detail.paymentMethod")}
                    </h2>
                  </div>
                  <Badge variant={order.paymentStatus === "paid" ? "success" : "secondary"}>
                    {paymentStatusLabel(order.paymentStatus)}
                  </Badge>
                </div>
                <p className="text-sm font-semibold text-foreground">
                  {order.paymentMethodLabel} · {paymentStatusLabel(order.paymentStatus)}
                </p>
                {order.openParcelText ? (
                  <div className="flex items-start gap-2.5 rounded-lg bg-brand-soft p-3 text-xs text-brand-soft-foreground">
                    <PackageCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-brand" />
                    <span className="leading-relaxed">{order.openParcelText}</span>
                  </div>
                ) : null}
              </section>
            </div>
          </div>
        ) : null}

        {/* 4. Action Footer */}
        <div className="flex flex-col items-center gap-5 pt-4 text-center">
          <p className="max-w-xl text-sm text-muted-foreground">{t("orders.ui.received.keepNumber")}</p>
          <div className="flex w-full flex-col flex-wrap justify-center gap-2.5 sm:w-auto sm:flex-row">
            <Button asChild size="lg" className="min-h-11">
              <Link href={detailHref}>{t("orders.ui.received.viewDetails")}</Link>
            </Button>
            {order ? (
              <Button asChild size="lg" variant="outline" className="min-h-11">
                <a href={order.invoiceUrl} download>
                  <Download aria-hidden className="size-4" />
                  {t("orders.ui.detail.invoice")}
                </a>
              </Button>
            ) : null}
            <Button asChild size="lg" variant="outline" className="min-h-11">
              <MyOrdersLink>{t("orders.ui.navMyOrders")}</MyOrdersLink>
            </Button>
            <Button asChild size="lg" variant="outline" className="min-h-11">
              <Link href={routes.trackOrder}>{t("orders.ui.track.submit")}</Link>
            </Button>
            <Button asChild size="lg" variant="ghost" className="min-h-11 text-brand hover:text-brand">
              <Link href="/">{t("cart.summary.continueShopping")}</Link>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
