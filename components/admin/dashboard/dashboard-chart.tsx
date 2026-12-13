"use client";

import { useEffect, useState, type ComponentType } from "react";
import { t } from "@/i18n";
import type { DashboardResult } from "@/shared/content";
import { formatPKR } from "@/shared/money";
import type { DashboardChartPoint } from "./dashboard-chart-inner";

const dayLabel = new Intl.DateTimeFormat("en-PK", { day: "numeric", month: "short", timeZone: "UTC" });
/** "2026-12-02" → "2 Dec" (the day is already an Asia/Karachi calendar day). */
function shortDay(day: string) {
  return dayLabel.format(new Date(`${day}T00:00:00Z`));
}

// FR-A1.1: 30 daily bars, oldest first. Loaded client-only to keep recharts out of the Worker SSR bundle.
export function DashboardChart({ chart, metric }: { chart: DashboardResult["chart"]; metric: "sales" | "orders" }) {
  const [Chart, setChart] = useState<ComponentType<{
    data: DashboardChartPoint[];
    metric: "sales" | "orders";
    label: string;
  }> | null>(null);

  useEffect(() => {
    let active = true;
    void import("./dashboard-chart-inner").then((mod) => {
      if (active) setChart(() => mod.DashboardChartInner);
    });
    return () => {
      active = false;
    };
  }, []);

  const label = metric === "sales" ? t("dashboard.chart.salesSeries") : t("dashboard.chart.ordersSeries");
  const data = chart.map((d) => ({ day: d.day, value: metric === "sales" ? (d.sales ?? 0) : d.orders }));
  const total = data.reduce((sum, d) => sum + d.value, 0);
  const totalText = metric === "sales" ? formatPKR(total) : String(total);
  const money = (v: number) => (metric === "sales" ? formatPKR(v) : String(v));

  return (
    <figure className="flex flex-col gap-3">
      <figcaption className="inline-flex w-fit items-center rounded-md bg-surface px-3 py-1.5 text-xs font-medium text-muted-foreground tabular-nums sm:self-end">
        {t(metric === "sales" ? "dashboard.chart.salesTotal" : "dashboard.chart.ordersTotal", { total: totalText })}
      </figcaption>
      {Chart ? (
        <Chart data={data} metric={metric} label={label} />
      ) : (
        <div className="h-56 w-full animate-pulse rounded-md bg-muted/40 sm:h-64" aria-hidden />
      )}
      {/* Screen readers get the numbers as a table instead of the drawing. */}
      <table className="sr-only">
        <caption>{label}</caption>
        <thead>
          <tr>
            <th scope="col">{t("dashboard.chart.day")}</th>
            <th scope="col">{label}</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.day}>
              <th scope="row">{shortDay(d.day)}</th>
              <td>{money(d.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
