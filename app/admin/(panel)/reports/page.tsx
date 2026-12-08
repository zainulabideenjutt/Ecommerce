import type { Metadata } from "next";
import Download from "lucide-react/icons/download";
import FileSpreadsheet from "lucide-react/icons/file-spreadsheet";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import {
  CityTable,
  EmptyReport,
  exportHref,
  Kpi,
  Panel,
  PaymentMethodBars,
  ReportFilters,
  ReportTabs,
  SalesTable,
  TopProductsTable,
  reportsHref,
  type ReportsState,
} from "@/components/admin/reports/report-parts";
import { SalesChart } from "@/components/admin/reports/sales-chart";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { AppError } from "@/server/lib/errors";
import { cityReport, getReport, paymentMethodReport, resolveRange, topProductsReport } from "@/server/services/reports";
import { formatPKR } from "@/shared/money";
import { periodLabel, REPORT_KINDS, reportQuerySchema, type Report, type ReportKind } from "@/shared/reports";

export const metadata: Metadata = { title: t("reports.ui.title") };

// FR-A7.1: sales by day/month, top products, by city, by payment method, with CSV/Excel
// export. Admin only (FR-A8.1). Built from the Stitch screen "Zain Wear — Admin Reports".
export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;
  const raw = await searchParams;
  const kind: ReportKind = (REPORT_KINDS as readonly string[]).includes(raw.report ?? "") ? (raw.report as ReportKind) : "sales";

  // A bad range in the URL falls back to the last 30 days with a note, instead of an error page.
  let problem: string | null = null;
  const parsed = reportQuerySchema.safeParse({ from: raw.from || undefined, to: raw.to || undefined, groupBy: raw.groupBy || undefined });
  const query = parsed.success ? parsed.data : reportQuerySchema.parse({});
  if (!parsed.success) problem = parsed.error.issues[0]?.message ?? null;
  let range;
  try {
    range = resolveRange(query);
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    problem = Object.values(error.fields ?? {}).flat()[0] ?? error.message;
    range = resolveRange({});
  }

  const db = getDb();
  const state: ReportsState = { kind, range, groupBy: query.groupBy };
  const report: Report = getReport(db, kind, range, query.groupBy);
  const rangeText = `${periodLabel(range.from)} – ${periodLabel(range.to)}`;

  return (
    <>
      <PageHeader
        title={t("reports.ui.title")}
        description={t("reports.ui.subtitle")}
        action={
          <>
            <Button asChild variant="outline" className="h-11 bg-surface-lowest lg:h-10">
              <a href={exportHref(state, "csv")} download data-testid="export-csv">
                <Download aria-hidden />
                {t("reports.ui.exportCsv")}
              </a>
            </Button>
            <Button asChild className="h-11 lg:h-10">
              <a href={exportHref(state, "xlsx")} download data-testid="export-xlsx">
                <FileSpreadsheet aria-hidden />
                {t("reports.ui.exportExcel")}
              </a>
            </Button>
          </>
        }
      />
      {problem ? (
        <Alert variant="destructive" className="mb-4">
          <AlertDescription>{t("reports.ui.badRange", { message: problem })}</AlertDescription>
        </Alert>
      ) : null}
      <ReportFilters state={state} />
      <ReportTabs state={state} />

      {report.kind === "sales" ? (
        <SalesView report={report} rangeText={rangeText} state={state} />
      ) : report.kind === "top-products" ? (
        <Panel title={t("reports.ui.topProducts")} aside={t("reports.ui.topProductsNote")} testId="report-panel">
          {report.rows.length ? <TopProductsTable report={report} /> : <EmptyReport />}
        </Panel>
      ) : report.kind === "by-city" ? (
        <Panel title={t("reports.ui.byCity")} aside={rangeText} testId="report-panel">
          {report.rows.length ? <CityTable report={report} /> : <EmptyReport />}
        </Panel>
      ) : (
        <Panel title={t("reports.ui.byPaymentMethod")} aside={rangeText} testId="report-panel">
          {report.totals.orders ? <PaymentMethodBars report={report} /> : <EmptyReport />}
        </Panel>
      )}
    </>
  );
}

function SalesView({ report, rangeText, state }: { report: Extract<Report, { kind: "sales" }>; rangeText: string; state: ReportsState }) {
  const db = getDb();
  const tot = report.totals;
  const top = topProductsReport(db, report.range, 3);
  const cities = cityReport(db, report.range);
  const methods = paymentMethodReport(db, report.range);
  const empty = tot.orders === 0;

  return (
    <div className="flex flex-col gap-6">
      <section aria-label={t("reports.ui.kpi.netSales")} className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Kpi label={t("reports.ui.kpi.netSales")} value={formatPKR(tot.netSales)} testId="kpi-net-sales" />
        <Kpi label={t("reports.ui.kpi.orders")} value={tot.orders} testId="kpi-orders" />
        <Kpi label={t("reports.ui.kpi.averageOrder")} value={formatPKR(tot.averageOrder)} testId="kpi-average" />
        <Kpi label={t("reports.ui.kpi.itemsSold")} value={tot.items} testId="kpi-items" />
      </section>

      <Panel title={t(report.groupBy === "month" ? "reports.ui.chart.month" : "reports.ui.chart.day")} aside={rangeText}>
        <div className="px-2 pb-4 sm:px-4">{empty ? <EmptyReport /> : <SalesChart rows={report.rows} />}</div>
      </Panel>

      <Panel title={t("reports.ui.kpi.netSales")} aside={rangeText} testId="report-panel">
        <SalesTable report={report} />
      </Panel>

      {empty ? null : (
        <section className="flex flex-col gap-4" aria-labelledby="breakdowns-title">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="breakdowns-title" className="text-lg font-semibold">
              {t("reports.ui.breakdowns")}
            </h2>
            <p className="text-xs text-muted-foreground">{t("reports.ui.breakdownsHint")}</p>
          </div>
          <Panel
            title={t("reports.ui.topProducts")}
            aside={
              <a href={reportsHref(state, { kind: "top-products" })} className="inline-flex min-h-11 items-center font-semibold text-brand hover:underline lg:min-h-0">
                {t("reports.ui.viewAll")}
              </a>
            }
          >
            <TopProductsTable report={top} />
          </Panel>
          <div className="grid gap-4 lg:grid-cols-2">
            <Panel
              title={t("reports.ui.byCity")}
              aside={
                <a href={reportsHref(state, { kind: "by-city" })} className="inline-flex min-h-11 items-center font-semibold text-brand hover:underline lg:min-h-0">
                  {t("reports.ui.viewAll")}
                </a>
              }
            >
              <CityTable report={cities} limit={5} />
            </Panel>
            <Panel title={t("reports.ui.byPaymentMethod")}>
              <PaymentMethodBars report={methods} />
            </Panel>
          </div>
        </section>
      )}
    </div>
  );
}
