"use client";

import { Bar, BarChart, CartesianGrid, Cell, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { t } from "@/i18n";
import type { DashboardResult } from "@/shared/content";
import { formatPKR } from "@/shared/money";

const dayLabel = new Intl.DateTimeFormat("en-PK", { day: "numeric", month: "short", timeZone: "UTC" });
/** "2026-12-02" → "2 Dec" (the day is already an Asia/Karachi calendar day). */
function shortDay(day: string) {
  return dayLabel.format(new Date(`${day}T00:00:00Z`));
}

// FR-A1.1: 30 daily bars, oldest first. Admin sees sales (rupees); Staff sees order counts only.
export function DashboardChart({ chart, metric }: { chart: DashboardResult["chart"]; metric: "sales" | "orders" }) {
  const config = {
    value: { label: metric === "sales" ? t("dashboard.chart.salesSeries") : t("dashboard.chart.ordersSeries"), color: "var(--chart-1)" },
  } satisfies ChartConfig;
  const data = chart.map((d) => ({ day: d.day, value: metric === "sales" ? (d.sales ?? 0) : d.orders }));
  const total = data.reduce((sum, d) => sum + d.value, 0);
  const totalText = metric === "sales" ? formatPKR(total) : String(total);
  const money = (v: number) => (metric === "sales" ? formatPKR(v) : String(v));
  const compact = (v: number) => {
    if (metric !== "sales") return String(v);
    const rupees = v / 100;
    return rupees >= 1000 ? `${Math.round(rupees / 1000)}k` : String(Math.round(rupees));
  };

  return (
    <figure className="flex flex-col gap-3">
      <figcaption className="inline-flex w-fit items-center rounded-md bg-surface px-3 py-1.5 text-xs font-medium text-muted-foreground tabular-nums sm:self-end">
        {t(metric === "sales" ? "dashboard.chart.salesTotal" : "dashboard.chart.ordersTotal", { total: totalText })}
      </figcaption>
      <ChartContainer config={config} className="aspect-auto h-56 w-full sm:h-64" aria-hidden>
        <BarChart data={data} margin={{ left: 0, right: 4, top: 8 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="day" tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} tickFormatter={shortDay} />
          <YAxis tickLine={false} axisLine={false} width={40} allowDecimals={false} tickFormatter={compact} />
          <ChartTooltip
            cursor={false}
            content={
              <ChartTooltipContent
                labelFormatter={(_, payload) => shortDay(String(payload?.[0]?.payload?.day ?? ""))}
                formatter={(v) => (
                  <span className="flex w-full justify-between gap-3">
                    <span className="text-muted-foreground">{config.value.label}</span>
                    <span className="font-mono font-medium tabular-nums">{money(Number(v))}</span>
                  </span>
                )}
              />
            }
          />
          <Bar dataKey="value" fill="var(--color-value)" radius={[4, 4, 0, 0]}>
            {/* Today, the last bar, is the solid one. */}
            {data.map((d, i) => (
              <Cell key={d.day} fillOpacity={i === data.length - 1 ? 1 : 0.45} />
            ))}
          </Bar>
        </BarChart>
      </ChartContainer>
      {/* Screen readers get the numbers as a table instead of the drawing. */}
      <table className="sr-only">
        <caption>{config.value.label}</caption>
        <thead>
          <tr>
            <th scope="col">{t("dashboard.chart.day")}</th>
            <th scope="col">{config.value.label}</th>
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
