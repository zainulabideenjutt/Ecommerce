import Link from "next/link";
import type { ReactNode } from "react";
import ImageOff from "lucide-react/icons/image-off";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { t, type MessageKey } from "@/i18n";
import { cn } from "@/lib/utils";
import { IMAGE_SIZES, imageUrl } from "@/shared/images";
import { formatPKR } from "@/shared/money";
import {
  periodLabel,
  REPORT_KINDS,
  type CityReport,
  type PaymentMethodReport,
  type ReportGroupBy,
  type ReportKind,
  type ReportRange,
  type SalesReport,
  type TopProductsReport,
} from "@/shared/reports";

// Reports page pieces (FR-A7.1), built from the Stitch "Admin Reports" screen. Tables show
// from lg; phones get the same numbers as cards (docs/FRONTEND.md).

export interface ReportsState {
  kind: ReportKind;
  range: ReportRange;
  groupBy: ReportGroupBy;
}

export function reportsHref(state: ReportsState, change: Partial<ReportsState> = {}): string {
  const next = { ...state, ...change };
  const sp = new URLSearchParams();
  if (next.kind !== "sales") sp.set("report", next.kind);
  sp.set("from", next.range.from);
  sp.set("to", next.range.to);
  if (next.kind === "sales" && next.groupBy === "month") sp.set("groupBy", "month");
  return `/admin/reports?${sp}`;
}

export function exportHref(state: ReportsState, format: "csv" | "xlsx"): string {
  const sp = new URLSearchParams({ from: state.range.from, to: state.range.to, format });
  if (state.kind === "sales") sp.set("groupBy", state.groupBy);
  return `/api/admin/reports/${state.kind}?${sp}`;
}

const TAB_LABELS: Record<ReportKind, MessageKey> = {
  sales: "reports.ui.tab.sales",
  "top-products": "reports.ui.topProducts",
  "by-city": "reports.ui.byCity",
  "by-payment-method": "reports.ui.byPaymentMethod",
};

const pill = "inline-flex min-h-11 shrink-0 items-center rounded-md px-3 text-sm font-medium transition-colors lg:min-h-9";

export function ReportTabs({ state }: { state: ReportsState }) {
  return (
    <nav aria-label={t("reports.ui.tabsLabel")} className="mb-6 grid w-full grid-cols-2 gap-1 rounded-lg bg-surface-mid p-1 sm:inline-flex sm:w-fit">
      {REPORT_KINDS.map((kind) => {
        const active = state.kind === kind;
        return (
          <Link
            key={kind}
            href={reportsHref(state, { kind })}
            aria-current={active ? "page" : undefined}
            className={cn(pill, "justify-center px-4", active ? "bg-surface-lowest text-brand shadow-card" : "text-muted-foreground hover:text-foreground")}
          >
            {t(TAB_LABELS[kind])}
          </Link>
        );
      })}
    </nav>
  );
}

const DAY_MS = 86_400_000;
const karachiDay = (ms: number) => new Date(ms + 5 * 3_600_000).toISOString().slice(0, 10);

/** Quick ranges relative to today in Asia/Karachi. */
export function presetRanges(now = Date.now()): { key: string; label: string; range: ReportRange }[] {
  const today = karachiDay(now);
  const t0 = Date.parse(`${today}T00:00:00Z`);
  const ago = (days: number) => new Date(t0 - days * DAY_MS).toISOString().slice(0, 10);
  const monthStart = `${today.slice(0, 7)}-01`;
  const lastMonthEnd = new Date(Date.parse(`${monthStart}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10);
  return [
    { key: "last7", label: t("reports.ui.preset.last7"), range: { from: ago(6), to: today } },
    { key: "last30", label: t("reports.ui.preset.last30"), range: { from: ago(29), to: today } },
    { key: "thisMonth", label: t("reports.ui.preset.thisMonth"), range: { from: monthStart, to: today } },
    { key: "lastMonth", label: t("reports.ui.preset.lastMonth"), range: { from: `${lastMonthEnd.slice(0, 7)}-01`, to: lastMonthEnd } },
  ];
}

export function ReportFilters({ state }: { state: ReportsState }) {
  return (
    <section aria-label={t("reports.ui.dateRange")} className="mb-6 flex flex-col gap-4 rounded-xl bg-surface p-4 sm:p-5">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        {/* A plain GET form: works without JavaScript and keeps the range in the URL. */}
        <form method="get" action="/admin/reports" className="flex flex-wrap items-end gap-3">
          {state.kind !== "sales" ? <input type="hidden" name="report" value={state.kind} /> : null}
          {state.kind === "sales" && state.groupBy === "month" ? <input type="hidden" name="groupBy" value="month" /> : null}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="report-from" className="text-xs text-muted-foreground">
              {t("reports.ui.from")}
            </Label>
            <Input id="report-from" name="from" type="date" required defaultValue={state.range.from} max={state.range.to} className="h-11 w-40 bg-surface-lowest lg:h-9" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="report-to" className="text-xs text-muted-foreground">
              {t("reports.ui.to")}
            </Label>
            <Input id="report-to" name="to" type="date" required defaultValue={state.range.to} className="h-11 w-40 bg-surface-lowest lg:h-9" />
          </div>
          <Button type="submit" variant="outline" className="h-11 bg-surface-lowest lg:h-9">
            {t("reports.ui.apply")}
          </Button>
        </form>
        <nav aria-label={t("reports.ui.quickRanges")} className="flex flex-wrap gap-2">
          {presetRanges().map((p) => {
            const active = p.range.from === state.range.from && p.range.to === state.range.to;
            return (
              <Link
                key={p.key}
                href={reportsHref(state, { range: p.range })}
                aria-current={active ? "true" : undefined}
                className={cn(
                  "inline-flex min-h-11 items-center rounded-full border px-3.5 text-xs font-semibold transition-colors lg:min-h-8",
                  active
                    ? "border-brand-container bg-brand-container text-brand-container-foreground"
                    : "border-border bg-surface-lowest text-muted-foreground hover:text-foreground",
                )}
              >
                {p.label}
              </Link>
            );
          })}
        </nav>
      </div>
      {state.kind === "sales" ? (
        <div className="flex items-center gap-3">
          <span className="text-xs text-muted-foreground">{t("reports.ui.groupBy")}</span>
          <nav aria-label={t("reports.ui.groupBy")} className="inline-flex rounded-lg bg-surface-mid p-1">
            {(["day", "month"] as const).map((g) => (
              <Link
                key={g}
                href={reportsHref(state, { groupBy: g })}
                aria-current={state.groupBy === g ? "true" : undefined}
                className={cn(
                  "inline-flex min-h-11 items-center rounded-md px-3 text-xs font-semibold lg:min-h-7",
                  state.groupBy === g ? "bg-surface-lowest text-foreground shadow-card" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t(g === "day" ? "reports.ui.groupBy.day" : "reports.ui.groupBy.month")}
              </Link>
            ))}
          </nav>
        </div>
      ) : null}
    </section>
  );
}

export function Kpi({ label, value, testId }: { label: string; value: string | number; testId?: string }) {
  return (
    <div className="rounded-xl bg-card p-5 shadow-card" data-testid={testId}>
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-2 text-2xl font-semibold tracking-tight tabular-nums sm:text-[1.65rem]">{value}</p>
    </div>
  );
}

export function Panel({ title, aside, children, className, testId }: { title: string; aside?: ReactNode; children: ReactNode; className?: string; testId?: string }) {
  return (
    <section className={cn("overflow-hidden rounded-xl bg-card shadow-card", className)} data-testid={testId}>
      <header className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4 pb-3 sm:px-5">
        <h2 className="text-base font-semibold">{title}</h2>
        {aside ? <div className="text-xs text-muted-foreground">{aside}</div> : null}
      </header>
      {children}
    </section>
  );
}

export function EmptyReport() {
  return <p className="px-4 pb-6 text-sm text-muted-foreground sm:px-5">{t("reports.ui.empty")}</p>;
}

const th = "h-11 px-4 text-xs font-semibold text-muted-foreground";
const td = "px-4 py-3";
const num = "text-right tabular-nums";

function ShareBar({ value }: { value: number }) {
  return (
    <span className="flex items-center gap-3">
      <span aria-hidden className="h-1.5 w-full min-w-16 overflow-hidden rounded-full bg-surface-mid">
        <span className="block h-full rounded-full bg-brand" style={{ width: `${Math.min(100, value)}%` }} />
      </span>
      <span className="w-12 shrink-0 text-right text-xs text-muted-foreground tabular-nums">{value}%</span>
    </span>
  );
}

// ── Sales ───────────────────────────────────────────────────────────────────

export function SalesTable({ report }: { report: SalesReport }) {
  const firstCol = report.groupBy === "month" ? t("reports.ui.col.month") : t("reports.ui.col.date");
  const tot = report.totals;
  return (
    <>
      <div className="hidden lg:block">
        <table className="w-full text-sm" data-testid="sales-table">
          <thead className="bg-surface">
            <tr>
              <th scope="col" className={cn(th, "text-left")}>{firstCol}</th>
              <th scope="col" className={cn(th, num)}>{t("reports.ui.col.orders")}</th>
              <th scope="col" className={cn(th, num)}>{t("reports.ui.col.items")}</th>
              <th scope="col" className={cn(th, num)}>{t("reports.ui.col.subtotal")}</th>
              <th scope="col" className={cn(th, num)}>{t("reports.ui.col.discounts")}</th>
              <th scope="col" className={cn(th, num)}>{t("reports.ui.col.delivery")}</th>
              <th scope="col" className={cn(th, num)}>{t("reports.ui.col.netSales")}</th>
            </tr>
          </thead>
          <tbody>
            {report.rows.map((r) => (
              <tr key={r.period} className="border-t border-border/60">
                <th scope="row" className={cn(td, "text-left font-medium")}>{periodLabel(r.period)}</th>
                <td className={cn(td, num)}>{r.orders}</td>
                <td className={cn(td, num)}>{r.items}</td>
                <td className={cn(td, num, "text-muted-foreground")}>{formatPKR(r.subtotal)}</td>
                <td className={cn(td, num, "text-muted-foreground")}>{formatPKR(r.discounts)}</td>
                <td className={cn(td, num, "text-muted-foreground")}>{formatPKR(r.delivery)}</td>
                <td className={cn(td, num, "font-semibold")}>{formatPKR(r.netSales)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-border bg-surface font-semibold">
            <tr>
              <th scope="row" className={cn(td, "text-left")}>{t("reports.ui.total")}</th>
              <td className={cn(td, num)}>{tot.orders}</td>
              <td className={cn(td, num)}>{tot.items}</td>
              <td className={cn(td, num)}>{formatPKR(tot.subtotal)}</td>
              <td className={cn(td, num)}>{formatPKR(tot.discounts)}</td>
              <td className={cn(td, num)}>{formatPKR(tot.delivery)}</td>
              <td className={cn(td, num)} data-testid="sales-total">{formatPKR(tot.netSales)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      {/* Phones list only the days/months with orders; the table and the exports keep every day. */}
      <ul className="flex flex-col lg:hidden">
        {report.rows.filter((r) => r.orders > 0).map((r) => (
          <li key={r.period} className="flex items-start justify-between gap-3 border-t border-border/60 px-4 py-3">
            <div className="min-w-0">
              <p className="font-medium">{periodLabel(r.period)}</p>
              <p className="text-xs text-muted-foreground tabular-nums">
                {t("reports.ui.ordersCount", { count: r.orders })} · {t("reports.ui.unitsCount", { count: r.items })}
                {r.discounts ? ` · ${t("reports.ui.col.discounts")} ${formatPKR(r.discounts)}` : ""}
              </p>
            </div>
            <p className="shrink-0 font-semibold tabular-nums">{formatPKR(r.netSales)}</p>
          </li>
        ))}
        <li className="flex items-center justify-between gap-3 border-t-2 border-border bg-surface px-4 py-3 font-semibold">
          <span>
            {t("reports.ui.total")} · <span className="tabular-nums">{t("reports.ui.ordersCount", { count: tot.orders })}</span>
          </span>
          <span className="tabular-nums">{formatPKR(tot.netSales)}</span>
        </li>
      </ul>
    </>
  );
}

// ── Top products ────────────────────────────────────────────────────────────

function ProductThumb({ imageKey }: { imageKey: string | null }) {
  return imageKey ? (
    // eslint-disable-next-line @next/next/no-img-element -- stored WebP sizes, already small
    <img src={imageUrl(imageKey, IMAGE_SIZES.product[0])} alt="" width={40} height={40} loading="lazy" className="size-10 shrink-0 rounded-md bg-surface object-cover" />
  ) : (
    <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-md bg-surface text-muted-foreground">
      <ImageOff className="size-4" />
    </span>
  );
}

function ProductName({ row }: { row: TopProductsReport["rows"][number] }) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      <ProductThumb imageKey={row.imageKey} />
      <span className="min-w-0">
        {row.productId && !row.deleted ? (
          <Link
            href={`/admin/products/${row.productId}`}
            className="flex min-h-11 items-center font-medium underline-offset-4 hover:underline lg:block lg:min-h-0"
          >
            <span className="truncate">{row.name}</span>
          </Link>
        ) : (
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate font-medium">{row.name}</span>
            {row.deleted && (
              <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                {t("reports.ui.deleted")}
              </span>
            )}
          </span>
        )}
        <span className="block truncate font-mono text-xs text-muted-foreground">{row.sku}</span>
      </span>
    </span>
  );
}

export function TopProductsTable({ report, limit }: { report: TopProductsReport; limit?: number }) {
  const rows = limit ? report.rows.slice(0, limit) : report.rows;
  return (
    <>
      <div className="hidden lg:block">
        <table className="w-full table-fixed text-sm" data-testid="top-products-table">
          <thead className="bg-surface">
            <tr>
              <th scope="col" className={cn(th, "w-16 text-left")}>{t("reports.ui.col.rank")}</th>
              <th scope="col" className={cn(th, "text-left")}>{t("reports.ui.col.product")}</th>
              <th scope="col" className={cn(th, num, "w-28")}>{t("reports.ui.col.unitsSold")}</th>
              <th scope="col" className={cn(th, num, "w-36")}>{t("reports.ui.col.revenue")}</th>
              <th scope="col" className={cn(th, "w-56 text-left")}>{t("reports.ui.col.share")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.rank}-${r.sku}`} className="border-t border-border/60">
                <td className={cn(td, "text-muted-foreground tabular-nums")}>{r.rank}</td>
                <td className={td}>
                  <ProductName row={r} />
                </td>
                <td className={cn(td, num)}>{r.units}</td>
                <td className={cn(td, num, "font-semibold")}>{formatPKR(r.revenue)}</td>
                <td className={td}>
                  <ShareBar value={r.share} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="flex flex-col lg:hidden">
        {rows.map((r) => (
          <li key={`${r.rank}-${r.sku}`} className="flex flex-col gap-2 border-t border-border/60 px-4 py-3">
            <div className="flex items-center gap-3">
              <span className="w-5 shrink-0 text-sm text-muted-foreground tabular-nums">{r.rank}</span>
              <ProductName row={r} />
            </div>
            <div className="flex items-center justify-between gap-3 pl-8 text-sm">
              <span className="text-muted-foreground tabular-nums">{t("reports.ui.unitsCount", { count: r.units })}</span>
              <span className="font-semibold tabular-nums">{formatPKR(r.revenue)}</span>
            </div>
            <div className="pl-8">
              <ShareBar value={r.share} />
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

// ── By city ─────────────────────────────────────────────────────────────────

export function CityTable({ report, limit }: { report: CityReport; limit?: number }) {
  const rows = limit ? report.rows.slice(0, limit) : report.rows;
  return (
    <>
      <div className="hidden lg:block">
        <table className="w-full text-sm" data-testid="city-table">
          <thead className="bg-surface">
            <tr>
              <th scope="col" className={cn(th, "text-left")}>{t("reports.ui.col.city")}</th>
              <th scope="col" className={cn(th, "text-left")}>{t("reports.ui.col.province")}</th>
              <th scope="col" className={cn(th, num)}>{t("reports.ui.col.orders")}</th>
              <th scope="col" className={cn(th, num)}>{t("reports.ui.col.netSales")}</th>
              <th scope="col" className={cn(th, num)}>{t("reports.ui.col.share")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.city}-${r.province}`} className="border-t border-border/60">
                <th scope="row" className={cn(td, "text-left font-medium")}>{r.city}</th>
                <td className={cn(td, "text-muted-foreground")}>{r.province}</td>
                <td className={cn(td, num)}>{r.orders}</td>
                <td className={cn(td, num, "font-semibold")}>{formatPKR(r.netSales)}</td>
                <td className={cn(td, num, "text-muted-foreground")}>{r.share}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="flex flex-col lg:hidden">
        {rows.map((r) => (
          <li key={`${r.city}-${r.province}`} className="flex items-center justify-between gap-3 border-t border-border/60 px-4 py-3">
            <div className="min-w-0">
              <p className="truncate font-medium">{r.city}</p>
              <p className="text-xs text-muted-foreground tabular-nums">
                {r.province} · {t("reports.ui.ordersCount", { count: r.orders })} · {r.share}%
              </p>
            </div>
            <p className="shrink-0 font-semibold tabular-nums">{formatPKR(r.netSales)}</p>
          </li>
        ))}
      </ul>
    </>
  );
}

// ── By payment method ───────────────────────────────────────────────────────

export function PaymentMethodBars({ report }: { report: PaymentMethodReport }) {
  return (
    <ul className="flex flex-col gap-5 px-4 pb-5 sm:px-5" data-testid="payment-method-list">
      {report.rows.map((r) => (
        <li key={r.method} className="flex flex-col gap-2">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
            <span className="font-medium">{t(`orders.server.payment.${r.method}`)}</span>
            <span className="text-muted-foreground tabular-nums">
              {t("reports.ui.ordersCount", { count: r.orders })} · <span className="font-semibold text-foreground">{formatPKR(r.netSales)}</span>
              <span className="ml-2 text-xs">{r.share}%</span>
            </span>
          </div>
          <span aria-hidden className="h-2 overflow-hidden rounded-full bg-surface-mid">
            <span className="block h-full rounded-full bg-brand" style={{ width: `${Math.min(100, r.share)}%` }} />
          </span>
        </li>
      ))}
    </ul>
  );
}
