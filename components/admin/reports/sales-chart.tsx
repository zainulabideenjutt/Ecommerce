"use client";

import { Bar, BarChart, CartesianGrid, Cell, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { t } from "@/i18n";
import { formatPKR } from "@/shared/money";
import { periodLabel, shortPeriodLabel, type SalesRow } from "@/shared/reports";

// FR-A7.1: net sales per day or month, oldest first. The newest bar is the solid one.
export function SalesChart({ rows }: { rows: SalesRow[] }) {
  const config = { value: { label: t("reports.ui.chart.series"), color: "var(--chart-1)" } } satisfies ChartConfig;
  const data = [...rows].reverse().map((r) => ({ period: r.period, value: r.netSales }));
  const compact = (v: number) => {
    const rupees = v / 100;
    if (rupees >= 100_000) return `${Math.round(rupees / 1000)}k`;
    if (rupees >= 1000) return `${(rupees / 1000).toFixed(rupees >= 10_000 ? 0 : 1)}k`;
    return String(Math.round(rupees));
  };

  return (
    <figure>
      <ChartContainer config={config} className="aspect-auto h-56 w-full sm:h-64" aria-hidden>
        <BarChart data={data} margin={{ left: 0, right: 4, top: 8 }}>
          <CartesianGrid vertical={false} strokeDasharray="4 4" />
          <XAxis dataKey="period" tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} tickFormatter={shortPeriodLabel} />
          <YAxis tickLine={false} axisLine={false} width={44} allowDecimals={false} tickFormatter={compact} />
          <ChartTooltip
            cursor={false}
            content={
              <ChartTooltipContent
                labelFormatter={(_, payload) => periodLabel(String(payload?.[0]?.payload?.period ?? ""))}
                formatter={(v) => (
                  <span className="flex w-full justify-between gap-3">
                    <span className="text-muted-foreground">{config.value.label}</span>
                    <span className="font-mono font-medium tabular-nums">{formatPKR(Number(v))}</span>
                  </span>
                )}
              />
            }
          />
          <Bar dataKey="value" fill="var(--color-value)" radius={[3, 3, 0, 0]} isAnimationActive={false}>
            {data.map((d, i) => (
              <Cell key={d.period} fillOpacity={i === data.length - 1 ? 1 : 0.85} />
            ))}
          </Bar>
        </BarChart>
      </ChartContainer>
      {/* The table below the chart has the same numbers for screen readers. */}
    </figure>
  );
}
