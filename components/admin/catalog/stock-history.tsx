"use client";

import History from "lucide-react/icons/history";
import { useCallback, useState } from "react";
import { adminFetch } from "@/client/admin-api";
import { FormSheet } from "@/components/admin/form-sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { t, type MessageKey } from "@/i18n";
import type { StockMovementReason } from "@/shared/catalog";
import { formatDateTime } from "@/shared/format";

interface StockMovementItem {
  id: number;
  variantId: number;
  delta: number;
  stockAfter: number;
  reason: StockMovementReason;
  note: string | null;
  orderId: number | null;
  actorUserId: string | null;
  actorName: string | null;
  createdAt: number;
}

const reasonKeys: Record<StockMovementReason, MessageKey> = {
  initial: "admin.stockHistory.reason.initial",
  admin_adjust: "admin.stockHistory.reason.admin_adjust",
  order_reserved: "admin.stockHistory.reason.order_reserved",
  order_cancelled: "admin.stockHistory.reason.order_cancelled",
  order_edited: "admin.stockHistory.reason.order_edited",
  return_restocked: "admin.stockHistory.reason.return_restocked",
  csv_import: "admin.stockHistory.reason.csv_import",
};

// FR-A2.2 / FR-A2.4: inspect the audit trail of stock movements for a variant.
export function StockHistoryButton({ variantId, label }: { variantId: number; label: string }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<StockMovementItem[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminFetch<{ movements: StockMovementItem[] }>(`/variants/${variantId}/stock-movements`);
      setItems(res.movements);
    } catch {
      setError(t("admin.stockHistory.error"));
    } finally {
      setLoading(false);
    }
  }, [variantId]);

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (next) void load();
  }

  return (
    <FormSheet
      open={open}
      onOpenChange={handleOpenChange}
      title={t("admin.stockHistory.title")}
      description={t("admin.stockHistory.description", { sku: label, limit: 50 })}
      trigger={
        <Button type="button" variant="ghost" size="icon-sm" aria-label={t("admin.stockHistory.buttonAria", { sku: label })}>
          <History aria-hidden />
        </Button>
      }
    >
      {loading && !items ? (
        <div role="status" aria-label={t("admin.stockHistory.loading")} className="flex flex-col divide-y rounded-xl bg-card shadow-card">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex flex-col gap-2 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Skeleton className="h-5 w-10 rounded-full" />
                  <Skeleton className="h-4 w-28" />
                </div>
                <Skeleton className="h-3.5 w-16" />
              </div>
              <Skeleton className="h-3.5 w-44" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="flex flex-col items-start gap-3 py-4">
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
          <Button type="button" variant="outline" size="sm" onClick={() => void load()}>
            {t("admin.stockHistory.retry")}
          </Button>
        </div>
      ) : items && items.length === 0 ? (
        <Empty className="bg-surface">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <History />
            </EmptyMedia>
            <EmptyTitle>{t("admin.stockHistory.emptyTitle")}</EmptyTitle>
            <EmptyDescription>{t("admin.stockHistory.emptyBody")}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : items ? (
        <ul aria-label={t("admin.stockHistory.title")} className="flex flex-col divide-y rounded-xl bg-card shadow-card">
          {items.map((m) => (
            <li key={m.id} className="flex flex-col gap-1.5 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={m.delta > 0 ? "success" : "destructive"} className="tabular-nums">
                    {m.delta > 0 ? `+${m.delta}` : m.delta}
                  </Badge>
                  <span className="text-sm font-medium">{t(reasonKeys[m.reason])}</span>
                </div>
                <span className="shrink-0 text-xs font-medium text-muted-foreground tabular-nums">
                  {t("admin.stockHistory.stockAfter", { count: m.stockAfter })}
                </span>
              </div>
              {m.note ? <p className="text-sm text-foreground">{m.note}</p> : null}
              <p className="text-xs text-muted-foreground">
                {formatDateTime(m.createdAt)} · {t("admin.stockHistory.by", { name: m.actorName ?? t("admin.stockHistory.system") })}
              </p>
            </li>
          ))}
        </ul>
      ) : null}
    </FormSheet>
  );
}
