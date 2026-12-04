"use client";

import { createColumnHelper, tableFeatures, useTable } from "@tanstack/react-table";
import BadgeCheck from "lucide-react/icons/badge-check";
import Users from "lucide-react/icons/users";
import Link from "next/link";
import { DataTable } from "@/components/admin/data-table";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import type { AdminCustomerRow } from "@/shared/admin-customers";
import { formatDate } from "@/shared/format";
import { formatPKR } from "@/shared/money";
import { displayPhone } from "@/shared/phone";
import { CUSTOMER_COPY, getCustomerInitials, getCustomerStatus } from "./customer-helpers";

const features = tableFeatures({});
const helper = createColumnHelper<typeof features, AdminCustomerRow>();

function CustomerStatusBadge({ customer }: { customer: Pick<AdminCustomerRow, "banned" | "codBlocked"> }) {
  const status = getCustomerStatus(customer);
  if (status === "banned") {
    return (
      <Badge className="bg-destructive-soft text-destructive-soft-foreground">
        <span aria-hidden className="size-1.5 rounded-full bg-current" />
        {t("admin.customers.badge.banned")}
      </Badge>
    );
  }
  if (status === "cod_blocked") {
    return (
      <Badge className="bg-destructive-soft text-destructive-soft-foreground">
        <span aria-hidden className="size-1.5 rounded-full bg-current" />
        {t("admin.customers.badge.codBlocked")}
      </Badge>
    );
  }
  return (
    <Badge className="bg-brand-container text-brand-container-foreground">
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {t("admin.customers.badge.active")}
    </Badge>
  );
}

export function CustomersList({ customers }: { customers: AdminCustomerRow[] }) {
  const columns = helper.columns([
    helper.accessor("name", {
      header: t("admin.customers.col.customer"),
      cell: (info) => {
        const c = info.row.original;
        return (
          <div className="flex min-w-0 items-center gap-3">
            <Avatar className="shrink-0">
              <AvatarFallback
                className={cn(
                  "text-xs font-semibold",
                  c.codBlocked || c.banned ? "bg-destructive-soft text-destructive-soft-foreground" : "bg-brand-container text-brand-container-foreground",
                )}
              >
                {getCustomerInitials(c.name)}
              </AvatarFallback>
            </Avatar>
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
              <Link
                href={`/admin/customers/${c.id}`}
                className="block truncate font-medium text-foreground underline-offset-4 hover:underline"
              >
                {c.name}
              </Link>
              <p className="truncate text-xs text-muted-foreground xl:text-sm">
                <span aria-hidden className="hidden xl:inline">· </span>
                {c.email}
              </p>
            </div>
          </div>
        );
      },
    }),
    helper.accessor("phoneNumber", {
      header: t("admin.customers.col.phone"),
      cell: (info) => {
        const c = info.row.original;
        if (!c.phoneNumber) {
          return <span className="text-xs text-muted-foreground">—</span>;
        }
        return (
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap tabular-nums">
            <span>{displayPhone(c.phoneNumber)}</span>
            {c.phoneNumberVerified ? (
              <BadgeCheck
                aria-label={t("admin.customers.badge.verified")}
                className="size-4 shrink-0 text-brand"
              />
            ) : null}
          </span>
        );
      },
    }),
    helper.accessor("primaryCity", {
      header: t("admin.customers.col.city"),
      cell: (info) => <span className="text-sm">{info.getValue() ?? "—"}</span>,
    }),
    helper.accessor("orderCount", {
      header: t("admin.customers.col.orders"),
      cell: (info) => <span className="font-medium tabular-nums">{info.getValue()}</span>,
    }),
    helper.accessor("returnedCount", {
      header: t("admin.customers.col.returns"),
      cell: (info) => (
        <span className={cn("tabular-nums", info.getValue() > 0 ? "font-semibold text-destructive" : "text-muted-foreground")}>
          {info.getValue()}
        </span>
      ),
    }),
    helper.accessor("totalSpentPaisa", {
      header: t("admin.customers.col.spent"),
      cell: (info) => <span className="font-medium whitespace-nowrap tabular-nums">{formatPKR(info.getValue())}</span>,
    }),
    helper.display({
      id: "status",
      header: t("admin.customers.col.status"),
      cell: (info) => <CustomerStatusBadge customer={info.row.original} />,
    }),
  ]);

  const table = useTable({
    features,
    columns,
    data: customers,
    getRowId: (row) => row.id,
  });

  if (customers.length === 0) {
    return (
      <Empty className="bg-surface">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Users aria-hidden />
          </EmptyMedia>
          <EmptyTitle>{t("admin.customers.emptyTitle")}</EmptyTitle>
          <EmptyDescription>{t("admin.customers.emptyBody")}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <>
      <DataTable
        table={table}
        label={t("admin.customers.title")}
        className="hidden lg:block"
        rowTestId={(c) => `customer-row-${c.id}`}
      />
      <ul className="flex flex-col gap-3 lg:hidden" aria-label={t("admin.customers.title")}>
        {customers.map((c) => (
          <li key={c.id} data-testid={`customer-card-${c.id}`}>
            <Link
              href={`/admin/customers/${c.id}`}
              className="flex min-h-11 flex-col gap-2.5 rounded-xl bg-card shadow-card p-3.5 transition-colors hover:bg-surface"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Avatar size="sm" className="shrink-0">
                    <AvatarFallback>{getCustomerInitials(c.name)}</AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <p className="truncate font-medium text-foreground">{c.name}</p>
                    <p className="truncate text-xs text-muted-foreground">{c.email}</p>
                  </div>
                </div>
                <CustomerStatusBadge customer={c} />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1 tabular-nums">
                  {c.phoneNumber ? displayPhone(c.phoneNumber) : CUSTOMER_COPY.noPhone}
                  {c.phoneNumberVerified ? (
                    <BadgeCheck aria-label={t("admin.customers.badge.verified")} className="size-3.5 text-brand" />
                  ) : null}
                </span>
                <span className="tabular-nums">
                  {CUSTOMER_COPY.joinedPrefix} {formatDate(c.createdAt)}
                </span>
              </div>
              <div className="flex items-center justify-between pt-1 text-sm">
                <span className="text-muted-foreground tabular-nums">
                  {t("admin.customers.col.orders")}: <strong className="text-foreground">{c.orderCount}</strong>
                </span>
                <span className="font-semibold text-foreground tabular-nums">{formatPKR(c.totalSpentPaisa)}</span>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
