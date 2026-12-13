"use client";

import * as React from "react";
import Link from "next/link";
import ChevronRight from "lucide-react/icons/chevron-right";
import PackageSearch from "lucide-react/icons/package-search";
import { ordersApi } from "@/client/orders-api";
import { getRecentOrders } from "@/client/orders-storage";
import { routes } from "@/components/store/links";
import { ItemThumb, OrderStatusBadge, StorePageShell } from "@/components/store/orders/order-parts";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { t } from "@/i18n";
import { formatDate } from "@/shared/format";
import { formatPKR } from "@/shared/money";
import type { OrderSummary } from "@/shared/orders";

// FR-6.3: guest orders placed on this device (tokens in localStorage `zw.recentOrders`).

type State = { status: "loading" } | { status: "ready"; orders: OrderSummary[] } | { status: "error" };

export function RecentOrders() {
  const [state, setState] = React.useState<State>({ status: "loading" });
  const [retry, setRetry] = React.useState(0);

  React.useEffect(() => {
    const refs = getRecentOrders();
    if (refs.length === 0) {
      setState({ status: "ready", orders: [] });
      return;
    }
    const controller = new AbortController();
    setState({ status: "loading" });
    ordersApi
      .recent({ orders: refs.map((r) => ({ number: r.number, token: r.token })) }, controller.signal)
      .then((res) => {
        const rank = new Map(refs.map((r, i) => [r.number, i]));
        const sorted = [...res.orders].sort(
          (a, b) => b.createdAt - a.createdAt || (rank.get(a.orderNumber) ?? 0) - (rank.get(b.orderNumber) ?? 0),
        );
        setState({ status: "ready", orders: sorted });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ status: "error" });
      });
    return () => controller.abort();
  }, [retry]);

  return (
    <StorePageShell crumbs={[{ label: t("orders.ui.navMyOrders") }]}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="font-heading text-2xl font-semibold tracking-tight sm:text-3xl">{t("orders.ui.recent.heading")}</h1>
          <p className="text-sm text-muted-foreground">{t("orders.ui.recent.subtitle")}</p>
        </div>
        <Button asChild variant="outline" className="min-h-11 lg:h-10 lg:min-h-0">
          <Link href={routes.trackOrder}>{t("orders.ui.recent.trackOther")}</Link>
        </Button>
      </div>

      {state.status === "loading" ? (
        <RecentOrdersSkeleton />
      ) : state.status === "error" ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-destructive-soft p-5 text-destructive-soft-foreground"
        >
          <p className="text-sm font-medium">{t("orders.ui.recent.error")}</p>
          <Button type="button" variant="outline" className="min-h-11 lg:h-9 lg:min-h-0" onClick={() => setRetry((n) => n + 1)}>
            {t("cart.error.retry")}
          </Button>
        </div>
      ) : state.orders.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl bg-surface px-6 py-12 text-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <PackageSearch aria-hidden className="size-6" />
          </span>
          <h2 className="font-heading text-lg font-semibold">{t("orders.ui.recent.emptyTitle")}</h2>
          <p className="max-w-sm text-sm text-muted-foreground">{t("orders.ui.recent.emptyBody")}</p>
          <div className="mt-2 flex flex-wrap justify-center gap-2">
            <Button asChild className="min-h-11">
              <Link href={routes.trackOrder}>{t("orders.ui.recent.trackCta")}</Link>
            </Button>
            <Button asChild variant="outline" className="min-h-11">
              <Link href="/">{t("cart.empty.cta")}</Link>
            </Button>
          </div>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {state.orders.map((order) => (
            <li key={order.orderNumber}>
              <Link
                href={`/orders/${encodeURIComponent(order.orderNumber)}`}
                data-testid="recent-order"
                data-order-number={order.orderNumber}
                className="flex min-h-11 items-center gap-3 rounded-xl bg-card shadow-card p-3.5 transition-colors hover:border-brand/50 hover:bg-surface focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none sm:gap-4 sm:p-4"
              >
                <ItemThumb image={order.firstItemImage} />
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-semibold tabular-nums">{t("orders.ui.orderNumber", { number: order.orderNumber })}</span>
                    <OrderStatusBadge status={order.status} label={order.statusLabel} />
                  </span>
                  <span className="truncate text-sm text-muted-foreground">
                    {order.itemCount > 1
                      ? t("orders.ui.recent.itemsMore", { name: order.firstItemName, count: order.itemCount - 1 })
                      : order.firstItemName}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {t("orders.ui.recent.placed", { date: formatDate(order.createdAt) })}
                  </span>
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="font-semibold tabular-nums">{formatPKR(order.grandTotal)}</span>
                  <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </StorePageShell>
  );
}

export function RecentOrdersSkeleton() {
  return (
    <ul className="flex flex-col gap-3" aria-hidden>
      {[0, 1, 2].map((i) => (
        <li key={i} className="flex items-center gap-3 rounded-xl bg-card shadow-card p-3.5 sm:gap-4 sm:p-4">
          <Skeleton className="aspect-square w-14 rounded-lg sm:w-16" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-3/4" />
            <Skeleton className="h-3 w-24" />
          </div>
          <Skeleton className="h-5 w-20" />
        </li>
      ))}
    </ul>
  );
}
