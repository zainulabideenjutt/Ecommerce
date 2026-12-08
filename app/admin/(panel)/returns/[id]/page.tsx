import { can } from "@/shared/permissions";
import { NoAccess } from "@/components/admin/admin-shell";
import type { Metadata } from "next";
import ArrowUpRight from "lucide-react/icons/arrow-up-right";
import Maximize2 from "lucide-react/icons/maximize-2";
import RefreshCw from "lucide-react/icons/refresh-cw";
import Link from "next/link";
import { CrumbLabel } from "@/components/admin/admin-breadcrumbs";
import { BackBar } from "@/components/admin/crumbs";
import { ReturnDecision } from "@/components/admin/returns/return-decision";
import { loadAdminReturn } from "@/components/admin/returns/load-return";
import { ReturnStatusBadge, ReturnTypeBadge, shortDateTime } from "@/components/admin/returns/return-parts";
import { paymentStatusLabel, ItemThumb, SummaryRow } from "@/components/store/orders/order-parts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { formatDate } from "@/shared/format";
import { formatPKR } from "@/shared/money";
import { displayPhone } from "@/shared/phone";

export const metadata: Metadata = { title: "Return request" };

// FR-R.4, FR-R.5, D5: one request with the customer's reason and photo, the decision, and next steps
// (Stitch "Admin Return Request (#R12)").
export default async function ReturnRequestPage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaffPage();
  if (!can(staff, "returns.manage", "returns.refund")) return <NoAccess />;
  const loaded = loadAdminReturn((await params).id);
  // FR-A8.3: decisions and replacement orders need "Manage returns & exchanges".
  const manage = can(staff, "returns.manage");
  const r = { ...loaded, canDecide: loaded.canDecide && manage, canCreateReplacement: loaded.canCreateReplacement && manage };
  const meta = [
    t("returns.ui.orderRef", { number: r.orderNumber }),
    r.customerName,
    displayPhone(r.phone),
    r.deliveredAt ? t("returns.ui.deliveredOn", { date: formatDate(r.deliveredAt) }) : null,
    t("returns.ui.requestedOn", { time: shortDateTime(r.createdAt) }),
  ].filter(Boolean);

  return (
    <>
      <CrumbLabel value={`#R${r.id}`} />
      <BackBar href="/admin/returns" label={t("returns.ui.backToReturns")} />
      <div className="mb-6">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">{t("returns.ui.detailTitle", { id: r.id })}</h1>
          <ReturnStatusBadge status={r.status} label={r.statusLabel} testId="return-status" />
          <ReturnTypeBadge type={r.type} />
        </div>
        <p className="mt-1 text-sm text-muted-foreground">{meta.join(" · ")}</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>{t("returns.ui.items")}</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="flex flex-col gap-4">
                {r.items.map((item) => (
                  <li key={item.orderItemId} className="flex items-center gap-3 sm:gap-4">
                    <ItemThumb image={item.image} className="w-14 sm:w-16" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold">
                        {item.productName}
                        {item.variantLabel ? ` — ${item.variantLabel}` : ""}
                      </p>
                      <p className="text-xs text-muted-foreground tabular-nums">{t("returns.ui.qtyOf", { qty: item.quantity, of: item.orderedQuantity })}</p>
                    </div>
                    <p className="text-sm font-semibold tabular-nums">{formatPKR(item.unitPrice * item.quantity)}</p>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>{t("returns.ui.reason")}</h2>
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <p className="text-sm font-medium" data-testid="return-reason">
                {r.reasonLabel}
              </p>
              {r.details ? <p className="rounded-lg bg-surface p-3 text-sm break-words whitespace-pre-line">&ldquo;{r.details}&rdquo;</p> : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>{t("returns.ui.photo")}</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {r.photoUrl ? (
                <div className="relative w-36 overflow-hidden rounded-lg border sm:w-44">
                  {/* eslint-disable-next-line @next/next/no-img-element -- private, staff-only file */}
                  <img src={r.photoUrl} alt={t("returns.ui.photoAlt")} className="aspect-[4/5] w-full object-cover" data-testid="return-photo" />
                  <Button asChild size="sm" variant="secondary" className="absolute right-2 bottom-2 h-9 bg-card/90 shadow-card">
                    <a href={r.photoUrl} target="_blank" rel="noopener">
                      <Maximize2 aria-hidden />
                      {t("returns.ui.expand")}
                    </a>
                  </Button>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">{t("returns.ui.noPhoto")}</p>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          <Card data-testid="return-decision">
            <CardHeader>
              <CardTitle>
                <h2>{t("returns.ui.decision")}</h2>
              </CardTitle>
              {r.decidedAt ? (
                <CardDescription>
                  {t(r.status === "rejected" ? "returns.ui.rejectedBy" : "returns.ui.approvedBy", { name: r.decidedByName ?? t("adminOrders.server.system"), date: formatDate(r.decidedAt) })}
                </CardDescription>
              ) : null}
            </CardHeader>
            <CardContent>
              {r.canDecide ? (
                <ReturnDecision id={r.id} />
              ) : r.adminNote ? (
                <p className="rounded-lg bg-surface p-3 text-sm break-words whitespace-pre-line">{r.adminNote}</p>
              ) : (
                <p className="text-sm text-muted-foreground">{t("returns.ui.noNote")}</p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>{t("returns.ui.nextSteps")}</h2>
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 text-sm">
              <div>
                <p className="font-semibold">{t("returns.ui.forReturn")}</p>
                <p className="mt-1 text-muted-foreground">{t("returns.ui.forReturnBody")}</p>
              </div>
              <Separator />
              <div className="flex flex-col gap-2">
                <p className="font-semibold">{t("returns.ui.forExchange")}</p>
                {r.replacementOrder ? (
                  <Button asChild variant="secondary" className="h-11 lg:h-10">
                    <Link href={`/admin/orders/${r.replacementOrder.id}`} data-testid="replacement-order-link">
                      {t("returns.ui.replacementOrder", { number: r.replacementOrder.orderNumber })}
                      <ArrowUpRight aria-hidden />
                    </Link>
                  </Button>
                ) : r.canCreateReplacement ? (
                  <Button asChild className="h-11 lg:h-10">
                    <Link href={`/admin/returns/${r.id}/replacement`}>
                      <RefreshCw aria-hidden />
                      {t("returns.ui.createReplacement")}
                    </Link>
                  </Button>
                ) : (
                  <Button type="button" variant="secondary" disabled className="h-11 lg:h-10">
                    {t("returns.ui.createReplacement")}
                  </Button>
                )}
                <p className="text-xs text-muted-foreground">{t("returns.ui.replacementHint", { number: r.orderNumber })}</p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>{t("returns.ui.order")}</h2>
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-sm">
              <Link href={`/admin/orders/${r.orderId}`} className="inline-flex min-h-11 items-center gap-1 font-medium text-brand underline-offset-4 hover:underline lg:min-h-0">
                {t("returns.ui.openOrder", { number: r.orderNumber })}
                <ArrowUpRight aria-hidden className="size-4" />
              </Link>
              <dl className="flex flex-col gap-2">
                <SummaryRow label={t("returns.ui.orderStatus")}>{r.orderStatusLabel}</SummaryRow>
                <SummaryRow label={t("adminOrders.ui.detail.payment")}>
                  {r.paymentMethodLabel} · {paymentStatusLabel(r.paymentStatus)}
                </SummaryRow>
                <SummaryRow label={t("returns.ui.total")}>{formatPKR(r.grandTotal)}</SummaryRow>
              </dl>
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
