"use client";

import { createColumnHelper, tableFeatures, useTable } from "@tanstack/react-table";
import Plus from "lucide-react/icons/plus";
import Ticket from "lucide-react/icons/ticket";
import Link from "next/link";
import { DataTable } from "@/components/admin/data-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { t } from "@/i18n";
import type { AdminCouponRow, CouponStatus } from "@/shared/coupons";
import { formatPKR } from "@/shared/money";
import {
  COUPON_COPY,
  formatAppliesToLabel,
  formatCouponDiscount,
  formatCouponValidity,
} from "./coupon-helpers";

const features = tableFeatures({});
const helper = createColumnHelper<typeof features, AdminCouponRow>();

const statusBadgeClass: Record<CouponStatus, string> = {
  active: "bg-brand-container text-brand-container-foreground",
  scheduled: "bg-info-soft text-info-soft-foreground",
  expired: "bg-warning-soft text-warning-soft-foreground",
  inactive: "bg-surface-mid text-muted-foreground",
};

function CouponStatusBadge({ status }: { status: CouponStatus }) {
  return (
    <Badge className={statusBadgeClass[status]}>
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {t(`admin.coupons.status.${status}`)}
    </Badge>
  );
}

export function CouponsList({ coupons, fromSettings = false }: { coupons: AdminCouponRow[]; fromSettings?: boolean }) {
  const from = fromSettings ? "?from=settings" : "";
  const columns = helper.columns([
    helper.accessor("code", {
      header: t("admin.coupons.col.code"),
      cell: (info) => {
        const c = info.row.original;
        return (
          <Link
            href={`/admin/coupons/${c.id}${from}`}
            className="font-mono font-semibold text-foreground underline-offset-4 hover:underline"
          >
            {c.code}
          </Link>
        );
      },
    }),
    helper.display({
      id: "discount",
      header: t("admin.coupons.col.discount"),
      cell: (info) => {
        const c = info.row.original;
        return (
          <div className="flex flex-col tabular-nums">
            <span className="font-medium">{formatCouponDiscount(c)}</span>
            <span className="text-xs text-muted-foreground">
              {c.applyPerItem ? COUPON_COPY.applyPerItemBadge : COUPON_COPY.applyOverallOrderBadge}
              {c.type === "percent" && c.maxDiscountPaisa
                ? ` · ${COUPON_COPY.capPrefix} ${formatPKR(c.maxDiscountPaisa)}`
                : ""}
            </span>
          </div>
        );
      },
    }),
    helper.accessor("minOrderPaisa", {
      header: t("admin.coupons.col.minOrder"),
      cell: (info) => (
        <span className="text-sm tabular-nums">
          {info.getValue() > 0 ? formatPKR(info.getValue()) : "—"}
        </span>
      ),
    }),
    helper.display({
      id: "usage",
      header: t("admin.coupons.col.usage"),
      cell: (info) => {
        const c = info.row.original;
        return (
          <div className="flex flex-col text-sm tabular-nums">
            <span>
              {c.usedCount} / {c.usageLimit ?? "Unlimited"}
            </span>
            {c.perCustomerLimit ? (
              <span className="text-xs text-muted-foreground">
                {COUPON_COPY.perCustomerSuffix.replace("{count}", String(c.perCustomerLimit))}
              </span>
            ) : null}
          </div>
        );
      },
    }),
    helper.accessor("appliesTo", {
      header: COUPON_COPY.appliesToCol,
      cell: (info) => <span className="text-sm text-muted-foreground">{formatAppliesToLabel(info.getValue())}</span>,
    }),
    helper.display({
      id: "validity",
      header: t("admin.coupons.col.validity"),
      cell: (info) => {
        const c = info.row.original;
        return (
          <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
            {formatCouponValidity(c.startsAt, c.endsAt)}
          </span>
        );
      },
    }),
    helper.accessor("status", {
      header: t("admin.coupons.col.status"),
      cell: (info) => <CouponStatusBadge status={info.getValue()} />,
    }),
  ]);

  const table = useTable({
    features,
    columns,
    data: coupons,
    getRowId: (row) => String(row.id),
  });

  if (coupons.length === 0) {
    return (
      <Empty className="bg-surface">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Ticket aria-hidden />
          </EmptyMedia>
          <EmptyTitle>{t("admin.coupons.emptyTitle")}</EmptyTitle>
          <EmptyDescription>{t("admin.coupons.emptyBody")}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button asChild>
            <Link href={`/admin/coupons/new${from}`}>
              <Plus aria-hidden />
              {t("admin.coupons.new")}
            </Link>
          </Button>
        </EmptyContent>
      </Empty>
    );
  }

  return (
    <>
      <DataTable
        table={table}
        label={t("admin.coupons.title")}
        className="hidden lg:block"
        rowTestId={(c) => `coupon-row-${c.id}`}
      />
      <ul className="flex flex-col gap-3 lg:hidden" aria-label={t("admin.coupons.title")}>
        {coupons.map((c) => (
          <li key={c.id} data-testid={`coupon-card-${c.id}`}>
            <Link
              href={`/admin/coupons/${c.id}${from}`}
              className="flex min-h-11 flex-col gap-2 rounded-xl bg-card shadow-card p-3.5 transition-colors hover:bg-surface"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-base font-semibold text-foreground">{c.code}</span>
                <CouponStatusBadge status={c.status} />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="font-medium tabular-nums">
                  {formatCouponDiscount(c)}{" "}
                  <span className="text-xs font-normal text-muted-foreground">
                    ({c.applyPerItem ? COUPON_COPY.applyPerItemBadge : COUPON_COPY.applyOverallOrderBadge})
                  </span>
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {t("admin.coupons.col.minOrder")}: {c.minOrderPaisa > 0 ? formatPKR(c.minOrderPaisa) : "—"}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums">
                <span>
                  {t("admin.coupons.col.usage")}: {c.usedCount} / {c.usageLimit ?? "∞"}
                </span>
                <span>{formatCouponValidity(c.startsAt, c.endsAt)}</span>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
