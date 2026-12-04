import Link from "next/link";
import type { ComponentType, ReactNode } from "react";
import Banknote from "lucide-react/icons/banknote";
import History from "lucide-react/icons/history";
import PackageCheck from "lucide-react/icons/package-check";
import ReceiptText from "lucide-react/icons/receipt-text";
import RefreshCw from "lucide-react/icons/refresh-cw";
import ShieldCheck from "lucide-react/icons/shield-check";
import ShoppingBag from "lucide-react/icons/shopping-bag";
import Truck from "lucide-react/icons/truck";
import { ItemThumb, OrderStatusBadge, SummaryRow } from "@/components/store/orders/order-parts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { t } from "@/i18n";
import type { AdminOrderDetail } from "@/shared/admin-orders";
import { formatDate, formatDateTime } from "@/shared/format";
import { formatPKR } from "@/shared/money";
import {
  getOrderDetailCapabilities,
  STAGE3_COURIER_UNAVAILABLE_REASON,
  STAGE3_RETURNS_UNAVAILABLE_REASON,
} from "./order-gating";
import { viaText } from "./order-text";

// Server-rendered sections of the admin order detail page (FR-A3.1, FR-A3.2, FR-C.3, FR-R.3).

export function CardHeading({ icon: Icon, children }: { icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>; children: ReactNode }) {
  return (
    <CardTitle className="flex items-center gap-2 text-base">
      <Icon aria-hidden className="size-4.5 text-brand" />
      <h2>{children}</h2>
    </CardTitle>
  );
}

export function OrderItemsCard({ order }: { order: AdminOrderDetail }) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardHeading icon={ShoppingBag}>{t("adminOrders.ui.detail.items")}</CardHeading>
        <span className="text-sm text-muted-foreground tabular-nums">
          {order.items.length === 1 ? t("cart.itemCountOne") : t("cart.itemCountMany", { count: order.items.length })}
        </span>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <ul className="flex flex-col gap-3">
          {order.items.map((item) => (
            <li key={item.id} className="flex gap-3 rounded-lg bg-surface p-3 sm:gap-4" data-testid={`order-item-${item.sku}`}>
              <ItemThumb image={item.image} className="w-16 sm:w-20" sizes="80px" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">
                  {item.productId ? (
                    <Link href={`/admin/products/${item.productId}`} className="underline-offset-4 hover:underline">
                      {item.productName}
                    </Link>
                  ) : (
                    item.productName
                  )}
                </p>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                  {item.variantLabel ? <span className="rounded-md bg-surface-mid px-2 py-0.5">{item.variantLabel}</span> : null}
                  <span className="font-mono text-muted-foreground">{t("adminOrders.ui.sku", { sku: item.sku })}</span>
                </p>
                <p className="mt-1.5 text-sm tabular-nums">
                  {formatPKR(item.unitPrice)} × {item.quantity}
                  {item.listPrice > item.unitPrice ? (
                    <s className="ml-2 text-xs text-muted-foreground">{formatPKR(item.listPrice)}</s>
                  ) : null}
                </p>
              </div>
              <p className="shrink-0 text-sm font-semibold tabular-nums">{formatPKR(item.lineTotal)}</p>
            </li>
          ))}
        </ul>
        <dl className="flex flex-col gap-2.5 rounded-lg bg-surface p-4">
          <SummaryRow label={t("adminOrders.ui.detail.subtotal")}>{formatPKR(order.subtotal)}</SummaryRow>
          {order.discountTotal > 0 ? (
            <SummaryRow label={t("adminOrders.ui.detail.discount")}>
              <span className="text-brand">−{formatPKR(order.discountTotal)}</span>
            </SummaryRow>
          ) : null}
          <SummaryRow label={t("adminOrders.ui.detail.delivery")}>
            {order.deliveryFee === 0 ? <span className="text-brand">{t("adminOrders.ui.detail.free")}</span> : formatPKR(order.deliveryFee)}
          </SummaryRow>
          <SummaryRow label={order.pricesIncludeTax ? t("adminOrders.ui.detail.taxIncluded") : t("adminOrders.ui.detail.tax")}>
            {formatPKR(order.taxTotal)}
          </SummaryRow>
          <div className="mt-1 rounded-lg bg-surface-mid px-3 py-2.5">
            <SummaryRow label={t("adminOrders.ui.detail.total")} testId="order-total">
              <span className="text-lg font-semibold">{formatPKR(order.grandTotal)}</span>
            </SummaryRow>
          </div>
        </dl>
      </CardContent>
    </Card>
  );
}

/**
 * Status-gated Shipment & Return/Refund/Replacement controls (FR-A3.2, FR-R.3).
 * Stage 3 courier/return backend endpoints are not present yet, so controls render honestly disabled
 * with clear availability text and strictly respect status gating.
 */
export function OrderShipmentReturnCard({ order }: { order: AdminOrderDetail }) {
  const caps = getOrderDetailCapabilities({ status: order.status, paymentStatus: order.paymentStatus });
  if (!caps.showCourierSection && !caps.showReturnSection) return null;

  return (
    <Card>
      <CardHeader>
        <CardHeading icon={Truck}>Shipment &amp; courier</CardHeading>
        <CardDescription>{STAGE3_COURIER_UNAVAILABLE_REASON}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {caps.showCourierSection ? (
          <div className="flex flex-col gap-3">
            {order.paymentMethod === "cod" ? (
              <div className="flex items-start gap-2.5 rounded-lg bg-brand-soft p-4 text-xs text-brand-soft-foreground">
                <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0" />
                <div>
                  <p className="font-semibold">Courier Special Instructions</p>
                  <p>Open-parcel inspection allowed before COD payment.</p>
                </div>
              </div>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {caps.canBookCourier ? (
                <Button type="button" disabled title={STAGE3_COURIER_UNAVAILABLE_REASON} className="bg-brand text-brand-foreground">
                  <Truck aria-hidden />
                  Book Leopards shipment
                </Button>
              ) : null}
              <Button type="button" variant="secondary" disabled={!caps.canPrintAwb} title={STAGE3_COURIER_UNAVAILABLE_REASON}>
                <ReceiptText aria-hidden />
                Print airway bill
              </Button>
            </div>
          </div>
        ) : null}

        {caps.showReturnSection ? (
          <div className="flex flex-col gap-2.5 pt-2">
            <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
              Return &amp; Exchange Controls
            </p>
            <div className="flex flex-wrap gap-2">
              {caps.canMarkReceivedBack ? (
                <Button type="button" variant="secondary" disabled title={STAGE3_RETURNS_UNAVAILABLE_REASON}>
                  <PackageCheck aria-hidden />
                  Mark received back (restore stock)
                </Button>
              ) : null}
              {caps.canInitiateRefund ? (
                <Button type="button" variant="secondary" disabled title={STAGE3_RETURNS_UNAVAILABLE_REASON}>
                  <Banknote aria-hidden />
                  Initiate refund
                </Button>
              ) : null}
              {caps.canCreateReplacement ? (
                <Button type="button" variant="secondary" disabled title={STAGE3_RETURNS_UNAVAILABLE_REASON}>
                  <RefreshCw aria-hidden />
                  Create Rs. 0 replacement order
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function OrderHistoryCard({ order }: { order: AdminOrderDetail }) {
  return (
    <Card>
      <CardHeader>
        <CardHeading icon={History}>{t("adminOrders.ui.detail.history")}</CardHeading>
      </CardHeader>
      <CardContent>
        <ol data-testid="order-history" className="flex flex-col">
          {order.history.map((h, i) => (
            <li key={h.id} data-testid="history-entry" data-status={h.toStatus} className="relative flex gap-3 pb-5 last:pb-0">
              {i < order.history.length - 1 ? <span aria-hidden className="absolute top-4 left-[5px] h-full w-px bg-border" /> : null}
              <span aria-hidden className="relative mt-1.5 size-[11px] shrink-0 rounded-full bg-brand" />
              <div className="min-w-0 flex-1 text-sm">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <OrderStatusBadge status={h.toStatus} label={h.toStatusLabel} />
                  <span className="text-muted-foreground">{formatDateTime(h.createdAt)}</span>
                </p>
                <p className="mt-1">
                  {t("adminOrders.ui.detail.by", { name: h.actorName })}
                  {h.contactMethod ? (
                    <span className="text-muted-foreground"> · {t("adminOrders.ui.detail.via", { via: viaText(h.contactMethod) })}</span>
                  ) : null}
                </p>
                {h.note ? <p className="mt-1 break-words text-muted-foreground">{h.note}</p> : null}
              </div>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}

export function CustomerStats({ order }: { order: AdminOrderDetail }) {
  const s = order.customer;
  const stats = [
    { label: t("adminOrders.ui.stats.past"), value: s.pastOrders },
    { label: t("adminOrders.ui.stats.delivered"), value: s.delivered },
    { label: t("adminOrders.ui.stats.cancelled"), value: s.cancelled },
    { label: t("adminOrders.ui.stats.returned"), value: s.returned },
  ];
  return (
    <div data-testid="customer-stats" className="flex flex-col gap-2 rounded-lg bg-surface p-3">
      <dl className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
        {stats.map((x) => (
          <div key={x.label} className="flex gap-1">
            <dt className="text-muted-foreground">{x.label}:</dt>
            <dd className="font-semibold tabular-nums">{x.value}</dd>
          </div>
        ))}
      </dl>
      {s.recent.length ? (
        <ul className="flex flex-col text-sm">
          {s.recent.map((r) => (
            <li key={r.id}>
              <Link href={`/admin/orders/${r.id}`} className="flex min-h-11 items-center justify-between gap-2 py-1 hover:underline">
                <span className="flex flex-col">
                  <span className="font-medium">#{r.orderNumber}</span>
                  <span className="text-xs text-muted-foreground">{formatDate(r.createdAt)}</span>
                </span>
                <span className="flex flex-col items-end gap-1">
                  <OrderStatusBadge status={r.status} label={r.statusLabel} />
                  <span className="tabular-nums">{formatPKR(r.grandTotal)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{t("adminOrders.ui.stats.firstOrder")}</p>
      )}
    </div>
  );
}
