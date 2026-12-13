"use client";

import { Bar, BarChart, CartesianGrid, Cell, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { t } from "@/i18n";
import { formatPKR } from "@/shared/money";

const dayLabel = new Intl.DateTimeFormat("en-PK", { day: "numeric", month: "short", timeZone: "UTC" });
function shortDay(day: string) {
  return dayLabel.format(new Date(`${day}T00:00:00Z`));
}

export interface DashboardChartPoint {
  day: string;
  value: number;
}

export function DashboardChartInner({
  data,
  metric,
  label,
}: {
  data: DashboardChartPoint[];
  metric: "sales" | "orders";
  label: string;
}) {
  const config = {
    value: { label, color: "var(--chart-1)" },
  } satisfies ChartConfig;
  const money = (v: number) => (metric === "sales" ? formatPKR(v) : String(v));
  const compact = (v: number) => {
    if (metric !== "sales") return String(v);
    const rupees = v / 100;
    return rupees >= 1000 ? `${Math.round(rupees / 1000)}k` : String(Math.round(rupees));
  };

  return (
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
                  <span className="text-muted-foreground">{label}</span>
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
  );
}
