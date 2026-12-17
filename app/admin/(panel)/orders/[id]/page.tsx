import { can } from "@/shared/permissions";
import type { Metadata } from "next";
import Banknote from "lucide-react/icons/banknote";
import Clock from "lucide-react/icons/clock";
import Eye from "lucide-react/icons/eye";
import MapPin from "lucide-react/icons/map-pin";
import MessageCircle from "lucide-react/icons/message-circle";
import Pencil from "lucide-react/icons/pencil";
import Phone from "lucide-react/icons/phone";
import Printer from "lucide-react/icons/printer";
import ShieldX from "lucide-react/icons/shield-x";
import UserRound from "lucide-react/icons/user-round";
import Link from "next/link";
import { PageHeader, NoAccess } from "@/components/admin/admin-shell";
import { CrumbLabel } from "@/components/admin/admin-breadcrumbs";
import { BackBar } from "@/components/admin/crumbs";
import { loadAdminOrder } from "@/components/admin/orders/load-order";
import { BlacklistNumberButton, CancelOrderButton, ConfirmOrderButton, StatusButtons } from "@/components/admin/orders/order-actions";
import {
  CardHeading,
  CustomerStats,
  OrderHistoryCard,
  OrderItemsCard,
  OrderReturnRefundCard,
  OrderShipmentReturnCard,
} from "@/components/admin/orders/order-detail-parts";
import { getOrderDetailCapabilities } from "@/components/admin/orders/order-gating";
import { viaText } from "@/components/admin/orders/order-text";
import { OrderStatusBadge, paymentStatusLabel, SummaryRow } from "@/components/store/orders/order-parts";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { formatDateTime } from "@/shared/format";
import { formatPKR } from "@/shared/money";
import { isRefundDue } from "@/shared/orders";
import { displayPhone } from "@/shared/phone";

export const metadata: Metadata = { title: "Order" };

// FR-A3.1/A3.2/C.1–C.3: one order with its actions, history and what we know about the customer.
export default async function AdminOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaffPage();
  if (!can(staff, "orders.view")) return <NoAccess />;
  const loaded = loadAdminOrder((await params).id);
  // FR-A8.3: hide actions this member isn't allowed to take (the API checks again).
  const order = {
    ...loaded,
    returns: {
      ...loaded.returns,
      canReceiveBack: loaded.returns.canReceiveBack && can(staff, "returns.manage"),
      canRefund: loaded.returns.canRefund && can(staff, "returns.refund"),
    },
  };
  const statusCaps = getOrderDetailCapabilities({ status: order.status, paymentStatus: order.paymentStatus });
  const mayChangeStatus = can(staff, "orders.status");
  const caps = {
    ...statusCaps,
    canConfirm: statusCaps.canConfirm && mayChangeStatus,
    nextStatuses: mayChangeStatus ? statusCaps.nextStatuses : [],
    canEdit: statusCaps.canEdit && can(staff, "orders.edit"),
    canCancel: statusCaps.canCancel && can(staff, "orders.cancel"),
  };
  const hasNextSteps = caps.canConfirm || caps.nextStatuses.length > 0;
  const riskLabel = order.blacklisted
    ? "Blacklisted"
    : order.customer.returned > 0 || order.customer.cancelled > 1
      ? "Review history"
      : "Low risk";
  const riskVariant = order.blacklisted
    ? "destructive"
    : order.customer.returned > 0 || order.customer.cancelled > 1
      ? "warning"
      : "success";

  return (
    <>
      <CrumbLabel value={`#${order.orderNumber}`} />
      <BackBar
        href="/admin/orders"
        label={t("adminOrders.ui.backToOrders")}
      />
      <PageHeader
        title={t("adminOrders.ui.detail.title", { number: order.orderNumber })}
        chip={<OrderStatusBadge status={order.status} label={order.statusLabel} testId="order-status" />}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Clock aria-hidden className="size-4" />
            <span>{t("adminOrders.ui.detail.placed", { time: formatDateTime(order.createdAt) })}</span>
          </span>
        }
        action={
          <>
            <Button variant="ghost" className="bg-surface-lowest shadow-card" asChild>
              <a href={order.invoiceUrl} target="_blank" rel="noopener">
                <Printer aria-hidden />
                {t("adminOrders.ui.detail.printInvoice")}
              </a>
            </Button>
            {caps.canEdit ? (
              <Button variant="ghost" className="bg-surface-lowest shadow-card" asChild>
                <Link href={`/admin/orders/${order.id}/edit`}>
                  <Pencil aria-hidden />
                  {t("adminOrders.ui.detail.edit")}
                </Link>
              </Button>
            ) : null}
            {caps.canCancel ? <CancelOrderButton orderId={order.id} orderNumber={order.orderNumber} paidAmount={order.returns.amountPaid} /> : null}
          </>
        }
      />

      {order.blacklisted ? (
        <Alert variant="destructive" className="mb-6" data-testid="blacklisted-badge">
          <ShieldX aria-hidden />
          <AlertTitle>{t("adminOrders.ui.detail.blacklistedTitle")}</AlertTitle>
          <AlertDescription>{order.blacklistReason ?? t("adminOrders.ui.detail.blacklistedBody")}</AlertDescription>
        </Alert>
      ) : null}

      {isRefundDue(order) ? (
        <Alert className="mb-6 border-transparent bg-warning-soft text-warning-soft-foreground" data-testid="refund-due">
          <Banknote aria-hidden />
          <AlertTitle>{t("returns.ui.card.refundDueTitle", { amount: formatPKR(order.returns.refundable) })}</AlertTitle>
          <AlertDescription className="flex flex-col items-start gap-3 text-warning-soft-foreground">
            <span>
              {t(order.returns.canRefund ? "returns.ui.card.refundDueBody" : "returns.ui.card.refundDueNoAccess", { method: order.paymentMethodLabel })}
            </span>
            {order.returns.canRefund ? (
              <Button asChild className="h-11 lg:h-10">
                <Link href={`/admin/orders/${order.id}/refund`}>
                  <Banknote aria-hidden />
                  {t("returns.ui.card.refundButton")}
                </Link>
              </Button>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-6 lg:col-span-2">
          <OrderItemsCard order={order} />
          <OrderShipmentReturnCard order={order} />
          <OrderReturnRefundCard order={order} />
          <OrderHistoryCard order={order} />
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          {hasNextSteps ? (
            <Card aria-label={t("adminOrders.ui.detail.actions")}>
              <CardHeader className="flex flex-row items-center justify-between gap-2">
                <CardTitle>
                  <h2>Next-Step Actions</h2>
                </CardTitle>
                {order.paymentMethod === "cod" ? (
                  <span className="text-xs font-medium text-brand">COD Verification</span>
                ) : null}
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                {caps.canConfirm ? (
                  <ConfirmOrderButton
                    orderId={order.id}
                    orderNumber={order.orderNumber}
                    className="h-11 w-full bg-brand text-brand-foreground hover:bg-brand/90"
                  />
                ) : null}
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="secondary" className="h-11 lg:h-10" asChild>
                    <a href={order.telUrl}>
                      <Phone aria-hidden />
                      {t("adminOrders.ui.call")}
                    </a>
                  </Button>
                  <Button variant="secondary" className="h-11 lg:h-10" asChild>
                    <a href={order.whatsappUrl} target="_blank" rel="noopener noreferrer">
                      <MessageCircle aria-hidden />
                      {t("adminOrders.ui.whatsapp")}
                    </a>
                  </Button>
                </div>
                {caps.nextStatuses.length > 0 ? (
                  <div className="flex flex-col gap-2 pt-2">
                    <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                      {t("adminOrders.ui.detail.progression")}
                    </p>
                    <StatusButtons orderId={order.id} orderNumber={order.orderNumber} targets={caps.nextStatuses} />
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardHeading icon={UserRound}>{t("adminOrders.ui.detail.customer")}</CardHeading>
              <Badge variant={riskVariant}>{riskLabel}</Badge>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-sm">
              <div>
                <p className="font-medium">{order.customerName}</p>
                <p className="text-muted-foreground tabular-nums">{displayPhone(order.phone)}</p>
                {order.alternatePhone ? (
                  <p className="text-muted-foreground tabular-nums">
                    {t("orders.ui.detail.altPhone")} {displayPhone(order.alternatePhone)}
                  </p>
                ) : null}
                {order.email ? <p className="break-all text-muted-foreground">{order.email}</p> : null}
              </div>
              {!hasNextSteps ? (
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" className="h-11 lg:h-10" asChild>
                    <a href={order.telUrl}>
                      <Phone aria-hidden />
                      {t("adminOrders.ui.call")}
                    </a>
                  </Button>
                  <Button variant="secondary" className="h-11 lg:h-10" asChild>
                    <a href={order.whatsappUrl} target="_blank" rel="noopener noreferrer">
                      <MessageCircle aria-hidden />
                      {t("adminOrders.ui.whatsapp")}
                    </a>
                  </Button>
                </div>
              ) : null}
              <CustomerStats order={order} />
              {order.blacklisted ? null : <BlacklistNumberButton phone={order.phone} />}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardHeading icon={MapPin}>{t("adminOrders.ui.detail.address")}</CardHeading>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-sm">
              <div>
                <p className="break-words">{order.addressLine}</p>
                {order.area ? <p className="text-muted-foreground">{order.area}</p> : null}
                {order.landmark ? (
                  <p className="text-muted-foreground">{t("orders.ui.detail.landmark", { landmark: order.landmark })}</p>
                ) : null}
                <p>
                  {order.cityName}
                  {order.province ? `, ${order.province}` : ""}
                </p>
                {order.paymentMethod === "cod" ? (
                  <Badge variant="brand" className="mt-2 gap-1.5">
                    <Eye aria-hidden />
                    Open-parcel inspection allowed
                  </Badge>
                ) : null}
              </div>
              {order.notes ? (
                <div className="rounded-lg bg-surface p-3">
                  <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                    {t("adminOrders.ui.detail.notes")}
                  </p>
                  <p className="mt-1 break-words whitespace-pre-line">{order.notes}</p>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardHeading icon={Banknote}>{t("adminOrders.ui.detail.payment")}</CardHeading>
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
                {order.deliveredAt ? (
                  <SummaryRow label={t("adminOrders.ui.detail.delivered")}>{formatDateTime(order.deliveredAt)}</SummaryRow>
                ) : null}
                {order.cancelledAt ? (
                  <SummaryRow label={t("adminOrders.ui.detail.cancelled")}>{formatDateTime(order.cancelledAt)}</SummaryRow>
                ) : null}
              </dl>
              {order.cancelReason ? (
                <p className="mt-3 text-sm text-muted-foreground">
                  {t("adminOrders.ui.detail.cancelReason", { reason: order.cancelReason })}
                </p>
              ) : null}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
