"use client";

import * as React from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Building2 from "lucide-react/icons/building-2";
import Heart from "lucide-react/icons/heart";
import Package from "lucide-react/icons/package";
import Plus from "lucide-react/icons/plus";
import ShieldCheck from "lucide-react/icons/shield-check";
import Truck from "lucide-react/icons/truck";
import { toast } from "sonner";
import { useWishlistCount } from "@/client/wishlist-store";
import { OrderStatusBadge } from "@/components/store/orders/order-parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { t } from "@/i18n";
import type { CustomerOrderSummary, CustomerProfileDTO } from "@/shared/account";
import { formatDateTime } from "@/shared/format";
import { formatPKR } from "@/shared/money";
import { formatPkMobile } from "@/shared/phone";
import { accountApi, accountKeys } from "./account-api";
import { ConfirmDialog } from "./confirm-dialog";
import { OrderTrackerCard } from "./order-tracker-card";

function StatTile({
  label,
  icon,
  children,
}: {
  label: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-xl bg-card p-5 shadow-card">
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>{label}</span>
        {icon}
      </div>
      <span className="truncate text-2xl font-semibold tracking-tight tabular-nums">{children}</span>
    </div>
  );
}

export function AccountStatsGrid({
  stats,
  liveWishlistCount,
  defaultCity,
}: {
  stats: CustomerProfileDTO["stats"];
  liveWishlistCount?: number | null;
  defaultCity?: string | null;
}) {
  const wishlistDisplay =
    typeof liveWishlistCount === "number" ? liveWishlistCount : stats.wishlistItems;

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
      <StatTile label={t("account.stats.totalOrders")} icon={<Package aria-hidden className="size-4" />}>
        {stats.totalOrders}
      </StatTile>
      <StatTile label={t("account.stats.inProgress")} icon={<Truck aria-hidden className="size-4 text-brand" />}>
        <span className="text-brand">{stats.inProgressOrders}</span>
      </StatTile>
      <StatTile label={t("account.stats.wishlistItems")} icon={<Heart aria-hidden className="size-4" />}>
        {wishlistDisplay}
      </StatTile>
      <StatTile label={t("account.stats.defaultCity")} icon={<Building2 aria-hidden className="size-4" />}>
        {defaultCity ?? "—"}
      </StatTile>
    </div>
  );
}

function SectionHeading({ title, action }: { title: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <h2 className="font-heading text-xl font-semibold tracking-tight">{title}</h2>
      {action}
    </div>
  );
}

const viewAllClass =
  "inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-brand hover:underline lg:min-h-0";

function paymentShortLabel(method: CustomerOrderSummary["paymentMethod"]) {
  if (method === "cod") return t("account.orders.cod");
  return t(method === "jazzcash" ? "footer.payment.jazzcash" : "footer.payment.easypaisa");
}

function itemsLabel(count: number) {
  return count === 1 ? t("cart.itemCountOne") : t("cart.itemCountMany", { count });
}

export function AccountDashboard({
  initialProfile,
  whatsappOtpEnabled = false,
}: {
  initialProfile: CustomerProfileDTO;
  whatsappOtpEnabled?: boolean;
}) {
  const queryClient = useQueryClient();
  const { count: liveWishlistCount, isReady: wishlistReady } = useWishlistCount();

  const profileQuery = useQuery({
    queryKey: accountKeys.profile,
    queryFn: ({ signal }) => accountApi.getProfile(signal),
    initialData: initialProfile,
  });

  const ordersQuery = useQuery({
    queryKey: accountKeys.orders(1, 3),
    queryFn: ({ signal }) => accountApi.listOrders(1, 3, signal),
  });

  const addressesQuery = useQuery({
    queryKey: accountKeys.addresses,
    queryFn: ({ signal }) => accountApi.listAddresses(signal),
  });

  const latestOrderNumber = ordersQuery.data?.orders[0]?.orderNumber ?? null;

  const latestDetailQuery = useQuery({
    queryKey: accountKeys.orderDetail(latestOrderNumber ?? ""),
    enabled: Boolean(latestOrderNumber),
    queryFn: ({ signal }) => accountApi.getOrderDetail(latestOrderNumber!, signal),
  });

  const profile = profileQuery.data;
  const recentOrders = ordersQuery.data?.orders ?? [];
  const addresses = addressesQuery.data?.addresses ?? [];
  const defaultAddress = addresses.find((a) => a.isDefault) ?? addresses[0] ?? null;

  const handleOrderCancelled = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: accountKeys.profile }),
      queryClient.invalidateQueries({ queryKey: ["me", "orders"] }),
      latestOrderNumber
        ? queryClient.invalidateQueries({ queryKey: accountKeys.orderDetail(latestOrderNumber) })
        : Promise.resolve(),
    ]);
  };

  const handleDeleteAddress = async (id: number) => {
    await accountApi.deleteAddress(id);
    toast.success(t("account.addresses.deleted"));
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: accountKeys.addresses }),
      queryClient.invalidateQueries({ queryKey: accountKeys.profile }),
    ]);
  };

  return (
    <>
      {/* Greeting & WhatsApp verification badge */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-xs font-medium tracking-widest text-muted-foreground uppercase">
            {t("account.dashboardKicker")}
          </p>
          <h1 className="font-heading text-2xl font-semibold tracking-tight sm:text-3xl">
            {t("account.greeting", { name: profile.name })}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {profile.phoneNumber && profile.phoneNumberVerified ? (
            <Badge className="h-8 bg-brand-container px-3 text-xs text-brand-container-foreground">
              <ShieldCheck aria-hidden />
              <span className="tabular-nums">{formatPkMobile(profile.phoneNumber)}</span>
              <span>· {t("account.phoneVerified")}</span>
            </Badge>
          ) : whatsappOtpEnabled ? (
            <>
              {profile.phoneNumber ? (
                <Badge variant="warning" className="h-8 px-3 text-xs">
                  <span className="tabular-nums">{formatPkMobile(profile.phoneNumber)}</span>
                  <span>· {t("account.phoneUnverified")}</span>
                </Badge>
              ) : null}
              <Button asChild variant="outline" size="sm">
                <Link href="/account/verify-phone">{t("account.verifyNow")}</Link>
              </Button>
            </>
          ) : profile.phoneNumber ? (
            <Badge variant="secondary" className="h-8 px-3 text-xs">
              <span className="tabular-nums">{formatPkMobile(profile.phoneNumber)}</span>
            </Badge>
          ) : null}
        </div>
      </header>

      <AccountStatsGrid
        stats={profile.stats}
        liveWishlistCount={wishlistReady ? liveWishlistCount : null}
        defaultCity={defaultAddress?.cityName}
      />

      {/* Latest order */}
      {ordersQuery.isLoading || (latestOrderNumber && latestDetailQuery.isLoading) ? (
        <Skeleton className="h-56 w-full rounded-xl" />
      ) : latestDetailQuery.data ? (
        <OrderTrackerCard order={latestDetailQuery.data} onCancelled={handleOrderCancelled} />
      ) : !latestOrderNumber ? (
        <div className="flex flex-col items-center gap-3 rounded-xl bg-surface px-6 py-10 text-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-surface-mid text-muted-foreground">
            <Package aria-hidden className="size-6" />
          </span>
          <h2 className="font-heading text-base font-semibold">{t("account.orders.emptyTitle")}</h2>
          <p className="max-w-md text-sm text-muted-foreground">{t("account.orders.emptyBody")}</p>
          <Button asChild className="mt-1">
            <Link href="/shop">{t("account.orders.emptyCta")}</Link>
          </Button>
        </div>
      ) : null}

      {/* Recent orders */}
      {recentOrders.length > 0 ? (
        <section aria-label={t("account.orders.title")} className="flex flex-col gap-3">
          <SectionHeading
            title={t("account.orders.title")}
            action={
              <Link href="/account/orders" className={viewAllClass}>
                {profile.stats.totalOrders > 1
                  ? t("account.orders.viewAllCount", { count: profile.stats.totalOrders })
                  : t("account.recentOrder.viewAll")}
              </Link>
            }
          />
          <div className="hidden overflow-hidden rounded-xl bg-card shadow-card lg:block">
            <Table>
              <TableHeader className="bg-surface">
                <TableRow className="border-0 hover:bg-transparent">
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
                {recentOrders.map((order) => (
                  <TableRow key={order.orderNumber} className="h-14 border-0 even:bg-surface/60">
                    <TableCell className="font-semibold tabular-nums">#{order.orderNumber}</TableCell>
                    <TableCell className="text-xs text-muted-foreground tabular-nums">
                      {formatDateTime(order.createdAt)}
                    </TableCell>
                    <TableCell className="text-xs">{itemsLabel(order.itemCount)}</TableCell>
                    <TableCell className="text-xs">{paymentShortLabel(order.paymentMethod)}</TableCell>
                    <TableCell>
                      <OrderStatusBadge status={order.status} label={order.statusLabel} />
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">
                      {formatPKR(order.grandTotal)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Link href={`/orders/${encodeURIComponent(order.orderNumber)}`} className={viewAllClass}>
                        {t("account.orders.viewDetails")}
                      </Link>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <ul className="flex flex-col gap-2 lg:hidden">
            {recentOrders.map((order) => (
              <li key={order.orderNumber}>
                <Link
                  href={`/orders/${encodeURIComponent(order.orderNumber)}`}
                  className="flex flex-col gap-1.5 rounded-xl bg-card p-4 shadow-card"
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-semibold tabular-nums">#{order.orderNumber}</span>
                    <OrderStatusBadge status={order.status} label={order.statusLabel} />
                  </span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {formatDateTime(order.createdAt)} · {itemsLabel(order.itemCount)} ·{" "}
                    {paymentShortLabel(order.paymentMethod)}
                  </span>
                  <span className="font-semibold tabular-nums">{formatPKR(order.grandTotal)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* Saved addresses preview */}
      {addressesQuery.data ? (
        <section aria-label={t("account.addresses.title")} className="flex flex-col gap-3">
          <SectionHeading
            title={t("account.addresses.title")}
            action={
              <Button asChild size="sm" className="min-h-11 bg-primary-soft lg:min-h-8">
                <Link href="/account/addresses">
                  <Plus aria-hidden />
                  {t("account.addresses.add")}
                </Link>
              </Button>
            }
          />
          {addresses.length === 0 ? (
            <p className="rounded-xl bg-surface px-5 py-6 text-center text-sm text-muted-foreground">
              {t("account.addresses.noneYet")}
            </p>
          ) : (
            <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {addresses.slice(0, 2).map((address) => (
                <li key={address.id} className="flex flex-col gap-1.5 rounded-xl bg-card p-5 shadow-card">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="truncate text-sm font-semibold">{address.label || address.cityName}</h3>
                    {address.isDefault ? (
                      <Badge className="bg-brand-container text-brand-container-foreground">
                        {t("account.addresses.defaultBadge")}
                      </Badge>
                    ) : null}
                  </div>
                  <p className="text-sm font-medium">{address.fullName}</p>
                  <p className="text-xs text-muted-foreground tabular-nums">{formatPkMobile(address.phone)}</p>
                  <p className="text-xs text-muted-foreground">
                    {address.addressLine}, {address.cityName}, {address.province}
                  </p>
                  <div className="mt-auto flex items-center gap-4 pt-3">
                    <Link href="/account/addresses" className={viewAllClass}>
                      {t("account.addresses.editShort")}
                    </Link>
                    <ConfirmDialog
                      trigger={
                        <button
                          type="button"
                          className="inline-flex min-h-11 items-center text-sm font-semibold text-destructive hover:underline lg:min-h-0"
                        >
                          {t("account.addresses.delete")}
                        </button>
                      }
                      title={t("account.addresses.deleteTitle")}
                      description={t("account.addresses.deleteBody")}
                      confirmLabel={t("account.addresses.delete")}
                      pendingLabel={t("account.addresses.delete")}
                      cancelLabel={t("account.addresses.keep")}
                      danger
                      onConfirm={() => handleDeleteAddress(address.id)}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

    </>
  );
}
