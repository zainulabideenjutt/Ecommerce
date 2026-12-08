"use client";

import * as React from "react";
import Link from "next/link";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import FunnelX from "lucide-react/icons/funnel-x";
import Package from "lucide-react/icons/package";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { accountApi, accountKeys } from "./account-api";
import { OrderFilterBar, useOrderFilters } from "./order-filters";
import { OrderResults } from "./order-results";

const PAGE_SIZE = 10;

export function AccountOrdersView() {
  const state = useOrderFilters();
  const { filters, page, setPage } = state;

  const ordersQuery = useQuery({
    queryKey: accountKeys.orders(page, PAGE_SIZE, filters),
    queryFn: ({ signal }) => accountApi.listOrders(page, PAGE_SIZE, signal, filters),
    // The old list stays on screen while the next one loads.
    placeholderData: keepPreviousData,
  });

  const data = ordersQuery.data;
  const orders = data?.orders ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const isUpdating = ordersQuery.isPlaceholderData;
  const hasNoOrders = data?.allCount === 0;

  // A page number past the end (old link, an order that left this tab): show the last page.
  const pastTheEnd = !isUpdating && total > 0 && page > totalPages;
  React.useEffect(() => {
    if (pastTheEnd) setPage(totalPages);
  }, [pastTheEnd, totalPages, setPage]);

  return (
    <>
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-2xl font-semibold tracking-tight sm:text-3xl">
          {t("account.orders.title")}
        </h1>
        <p className="text-sm text-muted-foreground">{t("account.orders.subtitle")}</p>
      </header>

      {ordersQuery.isPending ? (
        <div className="flex flex-col gap-3" aria-hidden>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-20 w-full rounded-xl" />
          ))}
        </div>
      ) : hasNoOrders ? (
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
        <div className="flex min-w-0 flex-col gap-4">
          <OrderFilterBar state={state} counts={data?.counts} />

          {ordersQuery.isError ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-destructive-soft p-5 text-destructive-soft-foreground"
            >
              <p className="text-sm font-medium">{t("orders.ui.recent.error")}</p>
              <Button type="button" variant="outline" onClick={() => void ordersQuery.refetch()}>
                {t("cart.error.retry")}
              </Button>
            </div>
          ) : (
            <div aria-busy={isUpdating} className={cn("transition-opacity", isUpdating && "opacity-60")}>
              {total === 0 ? (
                <div className="flex flex-col items-center gap-2 rounded-xl bg-surface px-6 py-10 text-center">
                  <FunnelX aria-hidden className="size-6 text-muted-foreground" />
                  <h2 className="text-sm font-semibold">{t("account.orders.filters.emptyTitle")}</h2>
                  <p className="max-w-md text-xs text-muted-foreground">{t("account.orders.filters.emptyBody")}</p>
                  <Button type="button" variant="outline" className="mt-1" onClick={state.clear}>
                    {t("account.orders.filters.clear")}
                  </Button>
                </div>
              ) : (
                <OrderResults
                  orders={orders}
                  total={total}
                  page={page}
                  totalPages={totalPages}
                  onPage={setPage}
                />
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}
