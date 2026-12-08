import { can } from "@/shared/permissions";
import type { Metadata } from "next";
import BadgeCheck from "lucide-react/icons/badge-check";
import Banknote from "lucide-react/icons/banknote";
import ExternalLink from "lucide-react/icons/external-link";
import MapPin from "lucide-react/icons/map-pin";
import RotateCcw from "lucide-react/icons/rotate-ccw";
import ShoppingBag from "lucide-react/icons/shopping-bag";
import Truck from "lucide-react/icons/truck";
import Link from "next/link";
import { notFound } from "next/navigation";
import { NoAccess } from "@/components/admin/admin-shell";
import { CrumbLabel } from "@/components/admin/admin-breadcrumbs";
import { BackBar } from "@/components/admin/crumbs";
import { CustomerControlsForm } from "@/components/admin/customers/customer-controls-form";
import { CUSTOMER_COPY } from "@/components/admin/customers/customer-helpers";
import { paymentMethodText } from "@/components/admin/orders/order-text";
import { OrderStatusBadge, paymentStatusLabel } from "@/components/store/orders/order-parts";
import { Badge } from "@/components/ui/badge";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { AppError } from "@/server/lib/errors";
import { getAdminCustomerDetail } from "@/server/services/admin-customers";
import type { AdminCustomerDetail } from "@/shared/admin-customers";
import { formatDate } from "@/shared/format";
import { formatPKR } from "@/shared/money";
import { displayPhone } from "@/shared/phone";

export const metadata: Metadata = { title: t("admin.customers.title") };

export default async function AdminCustomerDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const staff = await requireStaffPage();
  if (!can(staff, "customers.view", "customers.edit")) return <NoAccess />;

  const { id } = await params;
  let customer: AdminCustomerDetail;
  try {
    customer = getAdminCustomerDetail(getDb(), id);
  } catch (err) {
    if (err instanceof AppError) {
      if (err.status === 404) notFound();
      if (err.status === 403) return <NoAccess />;
    }
    throw err;
  }

  const kpis = [
    {
      label: t("admin.customers.detail.stats.totalOrders"),
      value: String(customer.orderCount),
      icon: ShoppingBag,
      tone: "text-foreground",
    },
    {
      label: t("admin.customers.detail.stats.totalSpent"),
      value: formatPKR(customer.totalSpentPaisa),
      icon: Banknote,
      tone: "text-foreground",
    },
    {
      label: t("admin.customers.detail.stats.delivered"),
      value: String(customer.deliveredOrders),
      icon: Truck,
      tone: "text-brand",
    },
    {
      label: t("admin.customers.detail.stats.returned"),
      value: String(customer.returnedOrders),
      icon: RotateCcw,
      tone: customer.returnedOrders > 0 ? "text-destructive" : "text-foreground",
    },
  ] as const;

  const addressCount = customer.addresses.length;

  return (
    <div className="flex flex-col gap-6 rounded-2xl bg-surface p-4 lg:p-8">
      <CrumbLabel value={customer.name} />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <BackBar href="/admin/customers" label={t("admin.customers.detail.back")} />
        <span aria-hidden className="hidden text-muted-foreground sm:inline">
          ·
        </span>
        <h1 className="text-base font-semibold tracking-tight">{customer.name}</h1>
        {customer.phoneNumber ? (
          <Badge
            className={
              customer.phoneNumberVerified
                ? "h-auto bg-brand-container py-1 text-brand-container-foreground"
                : "h-auto bg-surface-mid py-1 text-muted-foreground"
            }
          >
            {customer.phoneNumberVerified ? <BadgeCheck aria-hidden /> : null}
            <span className="tabular-nums">
              {displayPhone(customer.phoneNumber)}
              {customer.phoneNumberVerified ? ` · ${CUSTOMER_COPY.verifiedVia}` : ""}
            </span>
          </Badge>
        ) : null}
        {customer.banned ? (
          <Badge variant="destructive">{t("admin.customers.badge.banned")}</Badge>
        ) : customer.codBlocked ? (
          <Badge variant="warning">{t("admin.customers.badge.codBlocked")}</Badge>
        ) : null}
        <p className="w-full font-mono text-xs break-all text-muted-foreground tabular-nums lg:ml-auto lg:w-auto">
          {customer.email ? `${customer.email} · ` : null}{CUSTOMER_COPY.joinedPrefix} {formatDate(customer.createdAt)}
        </p>
      </div>

      {/* 4 Lifetime KPI Cards (real DB aggregates only) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Card key={kpi.label} size="sm">
              <CardContent className="flex items-center justify-between gap-3 pt-1">
                <div>
                  <p className="text-xs font-medium tracking-wider text-muted-foreground uppercase">{kpi.label}</p>
                  <p className={`mt-1 text-2xl font-semibold tabular-nums ${kpi.tone}`}>{kpi.value}</p>
                </div>
                <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                  <Icon aria-hidden className="size-5" />
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <div className="flex flex-col gap-6 lg:col-span-7">
          {/* Saved Addresses */}
          <Card>
            <CardHeader>
              <CardTitle>
                <h2 className="text-sm tracking-wider uppercase">{t("admin.customers.detail.addresses")}</h2>
              </CardTitle>
              {addressCount > 0 ? (
                <CardAction className="text-xs text-muted-foreground">
                  {addressCount === 1 ? CUSTOMER_COPY.addressOne : CUSTOMER_COPY.addressMany.replace("{count}", String(addressCount))}
                </CardAction>
              ) : null}
            </CardHeader>
            <CardContent>
              {customer.addresses.length === 0 ? (
                <p className="text-sm text-muted-foreground">{CUSTOMER_COPY.noAddresses}</p>
              ) : (
                <ul className="flex flex-col gap-3">
                  {customer.addresses.map((addr) => (
                    <li key={addr.id} className="flex items-start gap-3 rounded-xl bg-surface p-3.5">
                      <MapPin aria-hidden className="mt-0.5 size-4 shrink-0 text-brand" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-foreground">{addr.fullName}</span>
                          {addr.label ? <Badge variant="outline">{addr.label}</Badge> : null}
                          {addr.isDefault ? <Badge className="bg-brand-container text-brand-container-foreground">{CUSTOMER_COPY.defaultAddress}</Badge> : null}
                          {!addr.codEnabled ? (
                            <Badge variant="warning">{CUSTOMER_COPY.codRestrictedAddress}</Badge>
                          ) : null}
                        </div>
                        <p className="mt-1 text-sm text-foreground">{addr.addressLine}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                          {addr.cityName}, {addr.province} · {displayPhone(addr.phone)}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          {/* Order History */}
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle>
                  <h2 className="text-sm tracking-wider uppercase">{t("admin.customers.detail.orders")}</h2>
                </CardTitle>
                {customer.orders.length > 0 ? (
                  <Link
                    href={`/admin/orders?q=${encodeURIComponent(customer.phoneNumber ?? customer.email)}`}
                    className="inline-flex min-h-11 items-center gap-1 text-xs font-medium text-brand underline-offset-4 hover:underline lg:min-h-0"
                  >
                    <span>{CUSTOMER_COPY.viewAllOrders}</span>
                    <ExternalLink aria-hidden className="size-3.5" />
                  </Link>
                ) : null}
              </div>
            </CardHeader>
            <CardContent>
              {customer.orders.length === 0 ? (
                <p className="text-sm text-muted-foreground">{CUSTOMER_COPY.noOrders}</p>
              ) : (
                <>
                  <div className="hidden overflow-hidden rounded-lg md:block [&_th]:text-xs [&_th]:tracking-wider [&_th]:text-muted-foreground [&_th]:uppercase [&_thead]:bg-surface [&_tr]:border-0">
                    <Table>
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          <TableHead>{CUSTOMER_COPY.orderCol}</TableHead>
                          <TableHead>{CUSTOMER_COPY.dateCol}</TableHead>
                          <TableHead>{CUSTOMER_COPY.paymentCol}</TableHead>
                          <TableHead>{CUSTOMER_COPY.statusCol}</TableHead>
                          <TableHead className="text-right">{CUSTOMER_COPY.totalCol}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {customer.orders.map((o) => (
                          <TableRow key={o.orderNumber}>
                            <TableCell className="font-medium tabular-nums">
                              <Link
                                href={`/admin/orders?q=${encodeURIComponent(o.orderNumber)}`}
                                className="underline-offset-4 hover:underline"
                              >
                                #{o.orderNumber}
                              </Link>
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground tabular-nums">
                              {formatDate(o.createdAt)}
                            </TableCell>
                            <TableCell className="text-xs">
                              {o.paymentMethod === "cod" ? CUSTOMER_COPY.codShort : paymentMethodText(o.paymentMethod)}
                            </TableCell>
                            <TableCell>
                              <OrderStatusBadge status={o.status} label={o.statusLabel} />
                            </TableCell>
                            <TableCell className="text-right font-semibold tabular-nums">
                              {formatPKR(o.grandTotal)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>

                  <ul className="flex flex-col gap-2.5 md:hidden">
                    {customer.orders.map((o) => (
                      <li key={o.orderNumber}>
                        <Link
                          href={`/admin/orders?q=${encodeURIComponent(o.orderNumber)}`}
                          className="flex min-h-11 flex-col gap-1.5 rounded-lg bg-surface p-3 transition-colors hover:bg-surface-mid"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold tabular-nums">#{o.orderNumber}</span>
                            <OrderStatusBadge status={o.status} label={o.statusLabel} />
                          </div>
                          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                            <span>
                              {paymentMethodText(o.paymentMethod)} · {paymentStatusLabel(o.paymentStatus)}
                            </span>
                            <span className="tabular-nums">{formatDate(o.createdAt)}</span>
                          </div>
                          <div className="flex items-center justify-between text-sm">
                            <span className="truncate text-muted-foreground">
                              {o.firstItemName || `${o.itemCount} item(s)`}
                            </span>
                            <span className="font-semibold tabular-nums">{formatPKR(o.grandTotal)}</span>
                          </div>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="lg:col-span-5">
          {/* FR-A8.3: blocking and notes need "Edit & block customers". */}
          {can(staff, "customers.edit") ? (
            <CustomerControlsForm key={`${customer.id}-${customer.banned}-${customer.codBlocked}`} customer={customer} />
          ) : null}
        </div>
      </div>
    </div>
  );
}
