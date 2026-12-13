"use client";

import * as React from "react";
import Link from "next/link";
import Ban from "lucide-react/icons/ban";
import Box from "lucide-react/icons/box";
import Check from "lucide-react/icons/check";
import ClipboardCheck from "lucide-react/icons/clipboard-check";
import Download from "lucide-react/icons/download";
import ExternalLink from "lucide-react/icons/external-link";
import Home from "lucide-react/icons/home";
import PackageX from "lucide-react/icons/package-x";
import Truck from "lucide-react/icons/truck";
import { toast } from "sonner";
import { cancelText, OrderStatusBadge, paymentStatusLabel } from "@/components/store/orders/order-parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/shared/format";
import { formatPKR } from "@/shared/money";
import { isRefundDue, type OrderDetail } from "@/shared/orders";
import { accountApi } from "./account-api";
import { buildOrderTimeline, type OrderProgressStepStatus } from "./account-helpers";
import { ConfirmDialog } from "./confirm-dialog";

function StepIcon({ status }: { status: OrderProgressStepStatus }) {
  switch (status) {
    case "pending_confirmation":
      return <ClipboardCheck aria-hidden className="size-4" />;
    case "confirmed":
      return <Check aria-hidden className="size-4" />;
    case "packed":
      return <Box aria-hidden className="size-4" />;
    case "shipped":
      return <Truck aria-hidden className="size-4" />;
    case "delivered":
      return <Home aria-hidden className="size-4" />;
  }
}

export interface OrderTrackerCardViewProps {
  order: OrderDetail;
  cancelSlot?: React.ReactNode;
}

export function OrderTrackerCardView({ order, cancelSlot }: OrderTrackerCardViewProps) {
  const itemCount = order.items.reduce((sum, item) => sum + item.quantity, 0);
  const itemCountLabel =
    itemCount === 1
      ? t("cart.itemCountOne")
      : t("cart.itemCountMany", { count: itemCount });
  const timeline = buildOrderTimeline(order);
  const invoiceHref = order.invoiceUrl || `/api/orders/${encodeURIComponent(order.orderNumber)}/invoice.pdf`;

  return (
    <section
      aria-label={t("account.recentOrder.heading")}
      className="flex flex-col overflow-hidden rounded-xl bg-card shadow-card"
    >
      <div className="flex flex-col gap-5 p-4 sm:p-7">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-heading text-lg font-semibold tabular-nums sm:text-xl">
              {t("orders.ui.orderNumber", { number: order.orderNumber })}
            </h2>
            <OrderStatusBadge status={order.status} label={order.statusLabel} />
            <Badge variant="secondary">
              {order.paymentMethodLabel} · {paymentStatusLabel(order.paymentStatus)}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground tabular-nums">
            {t("orders.ui.detail.placedAt", { date: formatDateTime(order.createdAt) })} ·{" "}
            {itemCountLabel} · <span className="font-medium text-foreground">{formatPKR(order.grandTotal)}</span>
          </p>
        </div>

        {order.trackingNumber ? (
          <div
            data-testid="order-tracking-pill"
            className="flex items-center gap-2 rounded-lg bg-surface px-3 py-2 text-xs"
          >
            <Truck aria-hidden className="size-4 shrink-0 text-brand" />
            <span className="font-medium tabular-nums">#{order.trackingNumber}</span>
            {order.trackingUrl ? (
              <a
                href={order.trackingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center gap-1 font-medium text-brand hover:underline lg:min-h-0"
              >
                <span>{t("nav.trackOrder")}</span>
                <ExternalLink aria-hidden className="size-3" />
              </a>
            ) : null}
          </div>
        ) : null}
      </div>

      {timeline.isTerminal ? (
        <div
          role="status"
          className={cn(
            "rounded-xl border px-4 py-3 text-sm",
            order.status === "cancelled"
              ? "border-destructive/40 bg-destructive-soft text-destructive-soft-foreground"
              : "border-border bg-muted text-foreground",
          )}
        >
          {order.status === "cancelled"
            ? order.cancelledAt
              ? t("orders.ui.detail.cancelledOn", { date: formatDateTime(order.cancelledAt) })
              : t("orders.ui.detail.cancelled")
            : order.statusLabel}
          {order.cancelReason ? ` ${t("orders.ui.detail.reason", { reason: order.cancelReason })}` : null}
        </div>
      ) : (
        <ol
          aria-label={t("orders.ui.received.timeline")}
          className="grid grid-cols-1 gap-3 sm:grid-cols-5 sm:gap-2"
        >
          {timeline.steps.map((step) => (
            <li
              key={step.status}
              data-step-state={step.state}
              className="flex items-start gap-3 sm:flex-col sm:gap-2"
            >
              <span
                aria-hidden
                className={cn(
                  "flex size-9 shrink-0 items-center justify-center rounded-full",
                  step.state === "done" && "bg-brand text-brand-foreground",
                  step.state === "current" && "bg-brand text-brand-foreground",
                  step.state === "upcoming" && "bg-surface-high text-muted-foreground",
                )}
              >
                {step.state === "done" ? <Check aria-hidden className="size-4" /> : <StepIcon status={step.status} />}
              </span>
              <div className="flex min-w-0 flex-col gap-0.5">
                <span
                  className={cn(
                    "text-xs font-medium",
                    step.state === "current" && "text-brand font-semibold",
                    step.state === "done" && "text-foreground",
                    step.state === "upcoming" && "text-muted-foreground",
                  )}
                >
                  {step.label}
                </span>
                {step.timestamp ? (
                  <span className="text-[11px] text-muted-foreground tabular-nums">
                    {formatDateTime(step.timestamp)}
                  </span>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      )}

      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 bg-surface px-4 py-3 sm:px-7">
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild size="default" className="bg-primary-soft">
            <a href={invoiceHref} download>
              <Download aria-hidden />
              {t("orders.ui.detail.invoice")}
            </a>
          </Button>
          <Button asChild variant="ghost" size="default" className="bg-surface-lowest shadow-card">
            <Link href={`/orders/${encodeURIComponent(order.orderNumber)}`}>
              {t("account.orders.viewOrder")}
            </Link>
          </Button>
        </div>

        {cancelSlot ??
          (order.status === "shipped" ? (
            <p className="inline-flex items-center gap-2 text-xs text-muted-foreground">
              <Ban aria-hidden className="size-4" />
              {t("account.orders.cancelUnavailable")}
            </p>
          ) : null)}
      </div>
    </section>
  );
}

export function OrderTrackerCard({
  order,
  onCancelled,
}: {
  order: OrderDetail;
  onCancelled: () => Promise<void> | void;
}) {
  const handleCancel = async () => {
    const res = await accountApi.cancelOrder(order.orderNumber, null);
    toast.success(t(isRefundDue(res.order) ? "orders.ui.cancel.donePaid" : "orders.ui.cancel.done"));
    await onCancelled();
  };

  return (
    <OrderTrackerCardView
      order={order}
      cancelSlot={
        order.canCancel ? (
          <ConfirmDialog
            trigger={
              <Button
                type="button"
                variant="outline"
                size="default"
                className="text-destructive hover:text-destructive"
              >
                <PackageX aria-hidden />
                {t("orders.ui.cancel.button")}
              </Button>
            }
            title={t("orders.ui.cancel.title", { number: order.orderNumber })}
            description={cancelText(order)}
            confirmLabel={t("orders.ui.cancel.confirm")}
            pendingLabel={t("orders.ui.cancel.pending")}
            cancelLabel={t("orders.ui.cancel.keep")}
            danger
            onConfirm={handleCancel}
          />
        ) : null
      }
    />
  );
}
