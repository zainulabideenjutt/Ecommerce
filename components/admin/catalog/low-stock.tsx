"use client";

import { createColumnHelper, tableFeatures, useTable } from "@tanstack/react-table";
import Package from "lucide-react/icons/package";
import PackageCheck from "lucide-react/icons/package-check";
import SearchX from "lucide-react/icons/search-x";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { adminFetch } from "@/client/admin-api";
import { DataTable } from "@/components/admin/data-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import type { listLowStock } from "@/server/services/stock";
import { imageUrl } from "@/shared/images";
import { FilterSelect, ListPager, ListSearch } from "./list-controls";
import { StockAdjustButton } from "./stock-adjust";
import { StockHistoryButton } from "./stock-history";
import { paginate, useUrlFilters } from "./use-url-filters";

type Item = ReturnType<typeof listLowStock>["items"][number];

/** A category the list can be narrowed to; a parent's `ids` include its subcategories. */
export interface LowStockCategory {
  id: number;
  label: string;
  ids: number[];
}

const features = tableFeatures({});
const helper = createColumnHelper<typeof features, Item>();

const statusLabel = {
  published: "catalogList.stock.published",
  draft: "catalogList.stock.draft",
  hidden: "catalogList.stock.hidden",
} as const;

const compare: Record<string, (a: Item, b: Item) => number> = {
  // The server already sends lowest stock first, then by name.
  lowest: (a, b) => a.stock - b.stock,
  highest: (a, b) => b.stock - a.stock,
  name: (a, b) => a.productName.localeCompare(b.productName),
};

function StockBadge({ stock }: { stock: number }) {
  return stock === 0 ? (
    <Badge variant="destructive">{t("catalogList.stock.soldOut")}</Badge>
  ) : (
    <Badge variant="warning" className="tabular-nums">
      {t("catalogList.stock.left", { count: stock })}
    </Badge>
  );
}

function StatusBadge({ status }: { status: Item["productStatus"] }) {
  return (
    <Badge variant={status === "hidden" ? "outline" : "secondary"} className={status === "published" ? "bg-brand-container text-brand-container-foreground" : undefined}>
      {t(statusLabel[status])}
    </Badge>
  );
}

function Thumb({ thumbKey }: { thumbKey: string | null }) {
  return (
    <span className="flex aspect-[4/5] w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-surface-mid text-muted-foreground">
      {thumbKey ? (
        <img src={imageUrl(thumbKey, 320)} alt="" width={44} height={55} loading="lazy" className="size-full object-cover" />
      ) : (
        <Package aria-hidden className="size-4" />
      )}
    </span>
  );
}

// Staff who can't adjust stock get the name as plain text.
function ProductName({ item, canEdit }: { item: Item; canEdit: boolean }) {
  return (
    <span className="flex min-w-0 flex-col items-start">
      {canEdit ? (
        <Link href={`/admin/products/${item.productId}`} className="inline-flex min-h-11 items-center text-sm font-medium underline-offset-4 hover:underline lg:min-h-0">
          {item.productName}
        </Link>
      ) : (
        <span className="text-sm font-medium text-foreground">{item.productName}</span>
      )}
      {item.variantLabel ? <span className="text-xs text-muted-foreground">{item.variantLabel}</span> : null}
    </span>
  );
}

function RowActions({ item, canEdit }: { item: Item; canEdit: boolean }) {
  const router = useRouter();
  return (
    <div className="flex shrink-0 items-center justify-end gap-1">
      <StockHistoryButton variantId={item.variantId} label={item.sku} />
      {canEdit ? <StockAdjustButton variantId={item.variantId} label={item.sku} stock={item.stock} onDone={() => router.refresh()} /> : null}
    </div>
  );
}

function StatFilter({ label, value, dot, tone, pressed, onClick }: { label: string; value: number; dot: string; tone?: string; pressed: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "flex min-w-0 flex-col gap-1 rounded-xl bg-card p-3 text-left shadow-card outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:p-4",
        pressed && "ring-2 ring-brand",
      )}
    >
      <span className="flex w-full items-start justify-between gap-1">
        <span className={cn("text-xs font-medium", pressed ? "text-brand" : "text-muted-foreground")}>{label}</span>
        <span aria-hidden className={cn("mt-1 size-2 shrink-0 rounded-full", dot)} />
      </span>
      <span className={cn("text-2xl font-bold tabular-nums", tone)}>{value}</span>
    </button>
  );
}

function ThresholdCard({ threshold, canEdit }: { threshold: number; canEdit: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState(String(threshold));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const shell = "col-span-3 flex flex-col justify-center gap-1.5 rounded-xl bg-surface p-3 sm:p-4 xl:col-span-1";

  if (!canEdit) {
    return (
      <div className={shell}>
        <p className="text-xs font-medium text-muted-foreground">{t("catalogList.stock.threshold")}</p>
        <p className="text-sm font-medium">{t("catalogList.stock.thresholdValue", { count: threshold })}</p>
      </div>
    );
  }

  return (
    <form
      noValidate
      className={shell}
      onSubmit={async (e) => {
        e.preventDefault();
        const n = Number(value);
        if (value.trim() === "" || !Number.isInteger(n) || n < 0) return setError(t("catalogList.stock.thresholdInvalid"));
        setBusy(true);
        setError(null);
        try {
          await adminFetch("/inventory/threshold", { method: "PATCH", json: { threshold: n } });
          toast.success(t("catalogList.stock.thresholdSaved", { count: n }));
          router.refresh();
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <Label htmlFor="threshold" className="text-xs font-medium text-muted-foreground">
        {t("catalogList.stock.threshold")}
      </Label>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          id="threshold"
          inputMode="numeric"
          value={value}
          onChange={(e) => setValue(e.target.value.replace(/\D/g, ""))}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "threshold-error" : "threshold-hint"}
          className="w-20"
        />
        <span id="threshold-hint" className="text-xs text-muted-foreground">
          {t("catalogList.stock.orFewer")}
        </span>
        <Button type="submit" className="ml-auto" disabled={busy}>
          {busy ? t("catalogList.saving") : t("catalogList.save")}
        </Button>
      </div>
      {error ? (
        <p id="threshold-error" role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </form>
  );
}

export function LowStock({ threshold, items, categories, canEdit }: { threshold: number; items: Item[]; categories: LowStockCategory[]; canEdit: boolean }) {
  const { values, active, set, reset } = useUrlFilters({ q: "", stock: "all", category: "all", status: "all", sort: "lowest" });
  const terms = values.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const categoryLabels = new Map(categories.map((c) => [c.id, c.label]));
  const categoryOptions = categories.filter((c) => items.some((i) => c.ids.includes(i.categoryId)) || String(c.id) === values.category);
  const categoryIds = categories.find((c) => String(c.id) === values.category)?.ids;
  const soldOut = items.filter((i) => i.stock === 0).length;

  const filtered = items
    .filter((i) => (values.stock === "out" ? i.stock === 0 : values.stock === "low" ? i.stock > 0 : true))
    .filter((i) => !categoryIds || categoryIds.includes(i.categoryId))
    .filter((i) => values.status === "all" || i.productStatus === values.status)
    .filter((i) => {
      const text = `${i.productName} ${i.variantLabel} ${i.sku}`.toLowerCase();
      return terms.every((term) => text.includes(term));
    })
    .sort(compare[values.sort] ?? compare.lowest);
  const { rows, page, pages } = paginate(filtered, values.page);
  const categoryOf = (item: Item) => categoryLabels.get(item.categoryId) ?? item.categoryName;

  const columns = helper.columns([
    helper.accessor("productName", {
      header: t("catalogList.stock.colProduct"),
      cell: (info) => (
        <div className="flex min-w-48 items-center gap-3 whitespace-normal">
          <Thumb thumbKey={info.row.original.thumbKey} />
          <ProductName item={info.row.original} canEdit={canEdit} />
        </div>
      ),
    }),
    helper.accessor("sku", { header: t("catalogList.stock.colSku"), cell: (info) => <span className="font-mono text-xs text-muted-foreground">{info.getValue()}</span> }),
    helper.accessor("categoryName", {
      header: t("catalogList.stock.colCategory"),
      cell: (info) => <span className="text-xs whitespace-normal text-muted-foreground">{categoryOf(info.row.original)}</span>,
    }),
    helper.accessor("productStatus", { header: t("catalogList.stock.colStatus"), cell: (info) => <StatusBadge status={info.getValue()} /> }),
    helper.accessor("stock", { header: t("catalogList.stock.colStock"), cell: (info) => <StockBadge stock={info.getValue()} /> }),
    helper.display({
      id: "actions",
      header: () => <span className="block text-right">{t("catalogList.actions")}</span>,
      cell: (info) => <RowActions item={info.row.original} canEdit={canEdit} />,
    }),
  ]);
  const table = useTable({ features, columns, data: rows, getRowId: (r) => String(r.variantId) });

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-3 gap-2 sm:gap-4 xl:grid-cols-4">
        <StatFilter label={t("catalogList.stock.allLow")} value={items.length} dot="bg-brand" pressed={values.stock === "all"} onClick={() => set({ stock: "all" })} />
        <StatFilter label={t("catalogList.stock.soldOut")} value={soldOut} dot="bg-destructive" tone="text-destructive" pressed={values.stock === "out"} onClick={() => set({ stock: "out" })} />
        <StatFilter label={t("catalogList.stock.runningLow")} value={items.length - soldOut} dot="bg-warning" tone="text-warning-soft-foreground" pressed={values.stock === "low"} onClick={() => set({ stock: "low" })} />
        <ThresholdCard threshold={threshold} canEdit={canEdit} />
      </div>
      {items.length === 0 ? (
        <Empty className="bg-surface">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <PackageCheck />
            </EmptyMedia>
            <EmptyTitle>{t("catalogList.stock.emptyTitle")}</EmptyTitle>
            <EmptyDescription>{t("catalogList.stock.emptyBody", { count: threshold })}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-card p-3 shadow-card xl:flex xl:items-center">
            <ListSearch label={t("catalogList.stock.search")} value={values.q} onChange={(v) => set({ q: v })} className="col-span-2 xl:flex-1" />
            <FilterSelect
              label={t("catalogList.stock.category")}
              value={values.category}
              onChange={(v) => set({ category: v })}
              className="xl:w-48"
              options={[{ value: "all", label: t("catalogList.stock.allCategories") }, ...categoryOptions.map((c) => ({ value: String(c.id), label: c.label }))]}
            />
            <FilterSelect
              label={t("catalogList.stock.status")}
              value={values.status}
              onChange={(v) => set({ status: v })}
              className="xl:w-36"
              options={[
                { value: "all", label: t("catalogList.stock.allStatuses") },
                { value: "published", label: t("catalogList.stock.published") },
                { value: "draft", label: t("catalogList.stock.draft") },
                { value: "hidden", label: t("catalogList.stock.hidden") },
              ]}
            />
            <FilterSelect
              label={t("catalogList.sort")}
              value={values.sort in compare ? values.sort : "lowest"}
              onChange={(v) => set({ sort: v })}
              className="xl:w-40"
              options={[
                { value: "lowest", label: t("catalogList.stock.sortLowest") },
                { value: "highest", label: t("catalogList.stock.sortHighest") },
                { value: "name", label: t("catalogList.stock.sortName") },
              ]}
            />
            <Button type="button" variant="ghost" className="text-brand hover:text-brand" disabled={!active} onClick={reset}>
              {t("catalogList.clear")}
            </Button>
          </div>
          {filtered.length === 0 ? (
            <Empty className="bg-surface">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <SearchX />
                </EmptyMedia>
                <EmptyTitle>{t("catalogList.stock.noMatchTitle")}</EmptyTitle>
                <EmptyDescription>{t("catalogList.noMatchBody")}</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button type="button" variant="outline" onClick={reset}>
                  {t("catalogList.clear")}
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            <>
              {/* Between lg and xl there is no room for the category column. */}
              <DataTable
                table={table}
                label={t("catalogList.stock.listLabel")}
                className="hidden lg:block [&_td]:px-3 [&_th]:px-3 lg:max-xl:[&_td:nth-child(3)]:hidden lg:max-xl:[&_th:nth-child(3)]:hidden"
              />
              <ul className="flex flex-col gap-2.5 lg:hidden" aria-label={t("catalogList.stock.listLabel")}>
                {rows.map((item) => (
                  <li key={item.variantId} className="flex flex-col gap-2 rounded-xl bg-card p-3 shadow-card">
                    <div className="flex items-start gap-3">
                      <Thumb thumbKey={item.thumbKey} />
                      <div className="min-w-0 flex-1">
                        <ProductName item={item} canEdit={canEdit} />
                        <p className="truncate font-mono text-xs text-muted-foreground">{item.sku}</p>
                        <p className="text-xs text-muted-foreground">{categoryOf(item)}</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <StockBadge stock={item.stock} />
                        <StatusBadge status={item.productStatus} />
                      </div>
                      <RowActions item={item} canEdit={canEdit} />
                    </div>
                  </li>
                ))}
              </ul>
              <ListPager
                label={t("catalogList.stock.pages")}
                summary={t("catalogList.stock.showing", { shown: rows.length, total: filtered.length })}
                page={page}
                pages={pages}
                onPage={(n) => set({ page: String(n) })}
              />
            </>
          )}
        </>
      )}
    </div>
  );
}
