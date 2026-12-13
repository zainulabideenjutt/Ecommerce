"use client";

import { useEffect, useState, type ComponentType } from "react";
import type { SalesRow } from "@/shared/reports";

// FR-A7.1: net sales per day or month, oldest first. Loaded client-only to keep recharts out of the Worker SSR bundle.
export function SalesChart({ rows }: { rows: SalesRow[] }) {
  const [Chart, setChart] = useState<ComponentType<{ rows: SalesRow[] }> | null>(null);

  useEffect(() => {
    let active = true;
    void import("./sales-chart-inner").then((mod) => {
      if (active) setChart(() => mod.SalesChartInner);
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <figure>
      {Chart ? (
        <Chart rows={rows} />
      ) : (
        <div className="h-56 w-full animate-pulse rounded-md bg-muted/40 sm:h-64" aria-hidden />
      )}
      {/* The table below the chart has the same numbers for screen readers. */}
    </figure>
  );
}
