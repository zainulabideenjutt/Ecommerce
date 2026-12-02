import type { Metadata } from "next";
import MessageCircle from "lucide-react/icons/message-circle";
import Pencil from "lucide-react/icons/pencil";
import Phone from "lucide-react/icons/phone";
import Printer from "lucide-react/icons/printer";
import ShieldX from "lucide-react/icons/shield-x";
import Link from "next/link";
import { PageHeader } from "@/components/admin/admin-shell";
import { BackBar } from "@/components/admin/crumbs";
import { BlacklistNumberButton, CancelOrderButton, ConfirmOrderButton, StatusButtons } from "@/components/admin/orders/order-actions";
import { CustomerStatsCard, OrderHistoryCard, OrderItemsCard } from "@/components/admin/orders/order-detail-parts";
import { loadAdminOrder } from "@/components/admin/orders/load-order";
import { viaText } from "@/components/admin/orders/order-text";
import { OrderStatusBadge, paymentStatusLabel, SummaryRow } from "@/components/store/orders/order-parts";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { formatDateTime } from "@/shared/format";
import { displayPhone } from "@/shared/phone";

export const metadata: Metadata = { title: "Order" };

// FR-A3.1/A3.2/C.1–C.3: one order with its actions, history and what we know about the customer.
export default async function AdminOrderPage({ params }: { params: Promise<{ id: string }> }) {
  await requireStaffPage();
  const order = loadAdminOrder((await params).id);
  const hasActions = order.canConfirm || order.nextStatuses.length > 0 || order.canCancel;

  return (
    <>
      <BackBar
        href="/admin/orders"
        label={t("adminOrders.ui.backToOrders")}
        crumbs={[{ label: t("adminOrders.ui.title"), href: "/admin/orders" }, { label: order.orderNumber }]}
      />
      <PageHeader
        title={t("adminOrders.ui.detail.title", { number: order.orderNumber })}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <OrderStatusBadge status={order.status} label={order.statusLabel} testId="order-status" />
            <span>{t("adminOrders.ui.detail.placed", { time: formatDateTime(order.createdAt) })}</span>
          </span>
        }
        action={
          <>
            <Button variant="outline" asChild>
              <a href={order.invoiceUrl} target="_blank" rel="noopener">
                <Printer aria-hidden />
                {t("adminOrders.ui.detail.printInvoice")}
              </a>
            </Button>
            {order.canEdit ? (
              <Button variant="outline" asChild>
                <Link href={`/admin/orders/${order.id}/edit`}>
                  <Pencil aria-hidden />
                  {t("adminOrders.ui.detail.edit")}
                </Link>
              </Button>
            ) : null}
          </>
        }
      />

      {order.blacklisted ? (
        <Alert variant="destructive" className="mb-4" data-testid="blacklisted-badge">
          <ShieldX aria-hidden />
          <AlertTitle>{t("adminOrders.ui.detail.blacklistedTitle")}</AlertTitle>
          <AlertDescription>{order.blacklistReason ?? t("adminOrders.ui.detail.blacklistedBody")}</AlertDescription>
        </Alert>
      ) : null}

      {hasActions ? (
        <section aria-label={t("adminOrders.ui.detail.actions")} className="mb-6 flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3 sm:p-4">
          {order.canConfirm ? <ConfirmOrderButton orderId={order.id} orderNumber={order.orderNumber} /> : null}
          <StatusButtons orderId={order.id} targets={order.nextStatuses} />
          {order.canCancel ? (
            <span className="ml-auto">
              <CancelOrderButton orderId={order.id} orderNumber={order.orderNumber} />
            </span>
          ) : null}
        </section>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-6 lg:col-span-2">
          <OrderItemsCard order={order} />
          <OrderHistoryCard order={order} />
        </div>
        <div className="flex min-w-0 flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>{t("adminOrders.ui.detail.customer")}</h2>
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-sm">
              <div>
                <p className="font-medium">{order.customerName}</p>
                <p className="text-muted-foreground tabular-nums">{displayPhone(order.phone)}</p>
                {order.email ? <p className="break-all text-muted-foreground">{order.email}</p> : null}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" asChild>
                  <a href={order.telUrl}>
                    <Phone aria-hidden />
                    {t("adminOrders.ui.call")}
                  </a>
                </Button>
                <Button variant="outline" size="sm" asChild>
                  <a href={order.whatsappUrl} target="_blank" rel="noopener noreferrer">
                    <MessageCircle aria-hidden />
                    {t("adminOrders.ui.whatsapp")}
                  </a>
                </Button>
                {order.blacklisted ? null : <BlacklistNumberButton phone={order.phone} />}
              </div>
              <div>
                <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{t("adminOrders.ui.detail.address")}</p>
                <p className="break-words">{order.addressLine}</p>
                <p>
                  {order.cityName}
                  {order.province ? `, ${order.province}` : ""}
                </p>
              </div>
              {order.notes ? (
                <div>
                  <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{t("adminOrders.ui.detail.notes")}</p>
                  <p className="break-words whitespace-pre-line">{order.notes}</p>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>{t("adminOrders.ui.detail.payment")}</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="flex flex-col gap-2">
                <SummaryRow label={t("adminOrders.ui.detail.method")}>{order.paymentMethodLabel}</SummaryRow>
                <SummaryRow label={t("adminOrders.ui.detail.paymentStatus")} testId="payment-status">
                  {paymentStatusLabel(order.paymentStatus)}
                </SummaryRow>
                {order.confirmedAt ? (
                  <SummaryRow label={t("adminOrders.ui.detail.confirmed")}>
                    {formatDateTime(order.confirmedAt)}
                    {order.confirmedVia ? ` · ${viaText(order.confirmedVia)}` : ""}
                  </SummaryRow>
                ) : null}
                {order.shippedAt ? <SummaryRow label={t("adminOrders.ui.detail.shipped")}>{formatDateTime(order.shippedAt)}</SummaryRow> : null}
                {order.deliveredAt ? <SummaryRow label={t("adminOrders.ui.detail.delivered")}>{formatDateTime(order.deliveredAt)}</SummaryRow> : null}
                {order.cancelledAt ? <SummaryRow label={t("adminOrders.ui.detail.cancelled")}>{formatDateTime(order.cancelledAt)}</SummaryRow> : null}
              </dl>
              {order.cancelReason ? <p className="mt-3 text-sm text-muted-foreground">{t("adminOrders.ui.detail.cancelReason", { reason: order.cancelReason })}</p> : null}
            </CardContent>
          </Card>

          <CustomerStatsCard order={order} />
        </div>
      </div>
    </>
  );
}
