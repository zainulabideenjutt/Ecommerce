"use client";

import * as React from "react";
import Link from "next/link";
import CircleCheck from "lucide-react/icons/circle-check";
import MessageCircle from "lucide-react/icons/message-circle";
import { ordersApi } from "@/client/orders-api";
import { getOrderToken } from "@/client/orders-storage";
import { routes } from "@/components/store/links";
import { StorePageShell, SummaryRow } from "@/components/store/orders/order-parts";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { t } from "@/i18n";
import { formatDateTime } from "@/shared/format";
import { formatPKR } from "@/shared/money";
import type { OrderDetail } from "@/shared/orders";
import { formatPkMobile } from "@/shared/phone";

// FR-6 step 5, FR-6.3: the order is received, not yet confirmed; the store calls or WhatsApps
// the customer to confirm. Details load with the token this device saved at checkout.

export function OrderReceived({ orderNumber }: { orderNumber: string }) {
  const [order, setOrder] = React.useState<OrderDetail | null>(null);
  const [state, setState] = React.useState<"loading" | "ready" | "none">("loading");

  React.useEffect(() => {
    const token = getOrderToken(orderNumber);
    if (!token) {
      setState("none");
      return;
    }
    const controller = new AbortController();
    ordersApi
      .detail(orderNumber, token, controller.signal)
      .then((res) => {
        setOrder(res);
        setState("ready");
      })
      .catch(() => {
        if (!controller.signal.aborted) setState("none");
      });
    return () => controller.abort();
  }, [orderNumber]);

  const detailHref = `/orders/${encodeURIComponent(orderNumber)}`;

  return (
    <StorePageShell crumbs={[{ label: t("orders.ui.received.crumb") }]}>
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
        <div className="flex flex-col items-center gap-3 rounded-xl border bg-card px-5 py-8 text-center sm:px-8">
          <span className="flex size-14 items-center justify-center rounded-full bg-success-soft text-success-soft-foreground">
            <CircleCheck aria-hidden className="size-7" />
          </span>
          <h1 className="font-heading text-2xl font-semibold tracking-tight sm:text-3xl">
            {t("orders.ui.received.heading")}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t("orders.ui.received.numberLabel")}{" "}
            <span className="font-mono text-base font-semibold text-foreground" data-testid="order-number">
              {orderNumber}
            </span>
          </p>
          <p className="flex max-w-md items-start gap-2 rounded-lg bg-info-soft px-3 py-2 text-left text-sm text-info-soft-foreground">
            <MessageCircle aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span>
              {order
                ? t("orders.ui.received.confirmCallPhone", { phone: formatPkMobile(order.phone) })
                : t("orders.ui.received.confirmCall")}
            </span>
          </p>
        </div>

        {state === "loading" ? (
          <div className="flex flex-col gap-3 rounded-xl border bg-card p-5" aria-hidden>
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        ) : order ? (
          <section aria-labelledby="received-summary" className="flex flex-col gap-4 rounded-xl border bg-card p-5">
            <h2 id="received-summary" className="font-heading text-lg font-semibold">
              {t("orders.ui.received.summary")}
            </h2>
            <dl className="flex flex-col gap-2.5">
              <SummaryRow label={t("orders.ui.detail.placedOn")}>{formatDateTime(order.createdAt)}</SummaryRow>
              <SummaryRow label={t("orders.ui.detail.items")}>
                {order.items.reduce((n, i) => n + i.quantity, 0)}
              </SummaryRow>
              <SummaryRow label={t("orders.ui.detail.paymentMethod")}>{order.paymentMethodLabel}</SummaryRow>
              <SummaryRow label={t("orders.ui.detail.deliverTo")}>{order.cityName}</SummaryRow>
              <SummaryRow label={t("cart.summary.total")} testId="order-received-total">
                {formatPKR(order.grandTotal)}
              </SummaryRow>
            </dl>
            <p className="text-sm text-muted-foreground">{order.openParcelText}</p>
          </section>
        ) : null}

        <p className="text-center text-sm text-muted-foreground">{t("orders.ui.received.keepNumber")}</p>

        <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
          <Button asChild size="lg">
            <Link href={detailHref}>{t("orders.ui.received.viewDetails")}</Link>
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link href={routes.recentOrders}>{t("orders.ui.navMyOrders")}</Link>
          </Button>
          <Button asChild size="lg" variant="ghost">
            <Link href="/">{t("cart.summary.continueShopping")}</Link>
          </Button>
        </div>
      </div>
    </StorePageShell>
  );
}
