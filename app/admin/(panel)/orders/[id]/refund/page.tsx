import { can } from "@/shared/permissions";
import { NoAccess } from "@/components/admin/admin-shell";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BackBar } from "@/components/admin/crumbs";
import { loadAdminOrder } from "@/components/admin/orders/load-order";
import { shortDateTime } from "@/components/admin/returns/return-parts";
import { RefundForm } from "@/components/admin/returns/refund-form";
import { OrderStatusBadge, SummaryRow } from "@/components/store/orders/order-parts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { formatPKR } from "@/shared/money";
import type { RefundMethod } from "@/shared/returns";

export const metadata: Metadata = { title: "Refund order" };

// FR-R.3, FR-A3.5: refund a paid order that came back or was cancelled (Stitch "Admin Refund Order (#10234)").
export default async function RefundOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaffPage();
  if (!can(staff, "returns.refund")) return <NoAccess />;
  const order = loadAdminOrder((await params).id);
  if (!order.returns.canRefund) redirect(`/admin/orders/${order.id}`);
  const defaultMethod: RefundMethod = order.paymentMethod === "cod" ? "cash" : order.paymentMethod;
  const meta = [
    order.returns.returnedAt ? t("returns.ui.refund.receivedOn", { time: shortDateTime(order.returns.returnedAt) }) : null,
    order.cancelledAt ? t("returns.ui.refund.cancelledOn", { time: shortDateTime(order.cancelledAt) }) : null,
    order.paymentMethodLabel,
    t("returns.ui.refund.paid", { amount: formatPKR(order.returns.amountPaid) }),
  ].filter(Boolean);

  return (
    <div className="mx-auto w-full max-w-2xl">
      <BackBar href={`/admin/orders/${order.id}`} label={t("returns.ui.backToOrder")} />
      <div className="mb-6">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">{t("returns.ui.refund.title", { number: order.orderNumber })}</h1>
          <OrderStatusBadge status={order.status} label={order.statusLabel} />
        </div>
        <p className="mt-1 text-sm text-muted-foreground">{meta.join(" · ")}</p>
      </div>

      <Card className="mb-6">
        <CardContent className="pt-6">
          <RefundForm orderId={order.id} refundable={order.returns.refundable} suggested={order.returns.suggestedRefund} defaultMethod={defaultMethod} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{t("returns.ui.refund.summary")}</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="flex flex-col gap-2 text-sm">
            {order.items.map((i) => (
              <li key={i.id} className="flex justify-between gap-3">
                <span className="min-w-0">
                  {i.productName}
                  {i.variantLabel ? ` — ${i.variantLabel}` : ""} ({t("returns.ui.refund.qty", { qty: i.quantity })})
                </span>
                <span className="shrink-0 tabular-nums">{formatPKR(i.lineTotal)}</span>
              </li>
            ))}
          </ul>
          <Separator className="my-4" />
          <dl className="flex flex-col gap-2">
            <SummaryRow label={t("returns.ui.refund.subtotal")}>{formatPKR(order.subtotal)}</SummaryRow>
            {order.discountTotal > 0 ? <SummaryRow label={t("returns.ui.refund.discount")}>−{formatPKR(order.discountTotal)}</SummaryRow> : null}
            <SummaryRow label={t("returns.ui.refund.delivery")}>
              {order.deliveryFee > 0 ? formatPKR(order.deliveryFee) : <span className="text-brand">{t("returns.ui.refund.free")}</span>}
            </SummaryRow>
          </dl>
          <Separator className="my-4" />
          <div className="flex justify-between text-base font-semibold">
            <span>{t("returns.ui.total")}</span>
            <span className="tabular-nums">{formatPKR(order.grandTotal)}</span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
