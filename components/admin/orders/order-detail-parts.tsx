import Link from "next/link";
import { ItemThumb, OrderStatusBadge, SummaryRow } from "@/components/store/orders/order-parts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { t } from "@/i18n";
import type { AdminOrderDetail } from "@/shared/admin-orders";
import { formatDate, formatDateTime } from "@/shared/format";
import { formatPKR } from "@/shared/money";
import { viaText } from "./order-text";

// Server-rendered sections of the admin order detail page (FR-A3.1, FR-A3.2, FR-C.3).

export function OrderItemsCard({ order }: { order: AdminOrderDetail }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{t("adminOrders.ui.detail.items", { count: order.items.length })}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <ul className="flex flex-col divide-y">
          {order.items.map((item) => (
            <li key={item.id} className="flex gap-3 py-3 first:pt-0" data-testid={`order-item-${item.sku}`}>
              <ItemThumb image={item.image} className="w-12 sm:w-14" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">
                  {item.productId ? (
                    <Link href={`/admin/products/${item.productId}`} className="underline-offset-4 hover:underline">
                      {item.productName}
                    </Link>
                  ) : (
                    item.productName
                  )}
                </p>
                <p className="text-xs text-muted-foreground">
                  {item.variantLabel} · {t("adminOrders.ui.sku", { sku: item.sku })}
                </p>
                <p className="mt-1 text-sm tabular-nums">
                  {formatPKR(item.unitPrice)} × {item.quantity}
                  {item.listPrice > item.unitPrice ? <s className="ml-2 text-xs text-muted-foreground">{formatPKR(item.listPrice)}</s> : null}
                </p>
              </div>
              <p className="text-sm font-medium tabular-nums">{formatPKR(item.lineTotal)}</p>
            </li>
          ))}
        </ul>
        <Separator />
        <dl className="flex flex-col gap-2">
          <SummaryRow label={t("adminOrders.ui.detail.subtotal")}>{formatPKR(order.subtotal)}</SummaryRow>
          {order.discountTotal > 0 ? <SummaryRow label={t("adminOrders.ui.detail.discount")}>−{formatPKR(order.discountTotal)}</SummaryRow> : null}
          <SummaryRow label={t("adminOrders.ui.detail.delivery")}>{order.deliveryFee === 0 ? t("adminOrders.ui.detail.free") : formatPKR(order.deliveryFee)}</SummaryRow>
          <SummaryRow label={order.pricesIncludeTax ? t("adminOrders.ui.detail.taxIncluded") : t("adminOrders.ui.detail.tax")}>{formatPKR(order.taxTotal)}</SummaryRow>
          <Separator />
          <SummaryRow label={t("adminOrders.ui.detail.total")} testId="order-total">
            <span className="text-base">{formatPKR(order.grandTotal)}</span>
          </SummaryRow>
        </dl>
      </CardContent>
    </Card>
  );
}

export function OrderHistoryCard({ order }: { order: AdminOrderDetail }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{t("adminOrders.ui.detail.history")}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ol data-testid="order-history" className="flex flex-col">
          {order.history.map((h, i) => (
            <li key={h.id} data-testid="history-entry" data-status={h.toStatus} className="relative flex gap-3 pb-5 last:pb-0">
              {i < order.history.length - 1 ? <span aria-hidden className="absolute top-4 left-[5px] h-full w-px bg-border" /> : null}
              <span aria-hidden className="relative mt-1.5 size-[11px] shrink-0 rounded-full border-2 border-primary bg-background" />
              <div className="min-w-0 flex-1 text-sm">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <OrderStatusBadge status={h.toStatus} label={h.toStatusLabel} />
                  <span className="text-muted-foreground">{formatDateTime(h.createdAt)}</span>
                </p>
                <p className="mt-1">
                  {t("adminOrders.ui.detail.by", { name: h.actorName })}
                  {h.contactMethod ? <span className="text-muted-foreground"> · {t("adminOrders.ui.detail.via", { via: viaText(h.contactMethod) })}</span> : null}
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

export function CustomerStatsCard({ order }: { order: AdminOrderDetail }) {
  const s = order.customer;
  const stats = [
    { label: t("adminOrders.ui.stats.past"), value: s.pastOrders },
    { label: t("adminOrders.ui.stats.delivered"), value: s.delivered },
    { label: t("adminOrders.ui.stats.cancelled"), value: s.cancelled },
    { label: t("adminOrders.ui.stats.returned"), value: s.returned },
  ];
  return (
    <Card data-testid="customer-stats">
      <CardHeader>
        <CardTitle>
          <h2>{t("adminOrders.ui.stats.title")}</h2>
        </CardTitle>
        <CardDescription>{t("adminOrders.ui.stats.description")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <dl className="grid grid-cols-2 gap-2">
          {stats.map((x) => (
            <div key={x.label} className="rounded-lg bg-muted/60 px-3 py-2">
              <dt className="text-xs text-muted-foreground">{x.label}</dt>
              <dd className="text-lg font-semibold tabular-nums">{x.value}</dd>
            </div>
          ))}
        </dl>
        {s.recent.length ? (
          <ul className="flex flex-col divide-y text-sm">
            {s.recent.map((r) => (
              <li key={r.id}>
                <Link href={`/admin/orders/${r.id}`} className="flex min-h-11 items-center justify-between gap-2 py-1.5 hover:underline lg:min-h-0">
                  <span className="flex flex-col">
                    <span className="font-medium">{r.orderNumber}</span>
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
      </CardContent>
    </Card>
  );
}
