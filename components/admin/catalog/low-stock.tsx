"use client";

import { createColumnHelper, tableFeatures, useTable } from "@tanstack/react-table";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormField } from "@/components/admin/form-field";
import PackageCheck from "lucide-react/icons/package-check";
import { DataTable } from "@/components/admin/data-table";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { adminFetch } from "@/client/admin-api";
import { StockAdjustButton } from "./stock-adjust";
import { StockHistoryButton } from "./stock-history";

interface Item {
  variantId: number;
  sku: string;
  stock: number;
  productId: number;
  productName: string;
  productStatus: string;
}

const features = tableFeatures({});
const helper = createColumnHelper<typeof features, Item>();

function StockBadge({ stock }: { stock: number }) {
  return stock === 0 ? <Badge variant="destructive">Sold out</Badge> : <Badge variant="warning">{stock} left</Badge>;
}

export function LowStock({ threshold, items, canEdit }: { threshold: number; items: Item[]; canEdit: boolean }) {
  const router = useRouter();
  const columns = helper.columns([
    helper.accessor("productName", {
      header: "Product",
      cell: (info) =>
        canEdit ? (
          <Link href={`/admin/products/${info.row.original.productId}`} className="inline-flex min-h-11 items-center font-medium underline-offset-4 hover:underline lg:min-h-0">
            {info.getValue()}
          </Link>
        ) : (
          <span className="font-medium text-foreground">{info.getValue()}</span>
        ),
    }),
    helper.accessor("sku", { header: "SKU", cell: (info) => <span className="font-mono text-xs text-muted-foreground">{info.getValue()}</span> }),
    helper.accessor("stock", { header: "Stock", cell: (info) => <StockBadge stock={info.getValue()} /> }),
    helper.display({
      id: "actions",
      header: () => <span className="sr-only">Actions</span>,
      cell: (info) => (
        <div className="flex items-center justify-end gap-1">
          <StockHistoryButton variantId={info.row.original.variantId} label={info.row.original.sku} />
          {canEdit ? <StockAdjustButton variantId={info.row.original.variantId} label={info.row.original.sku} stock={info.row.original.stock} onDone={() => router.refresh()} /> : null}
        </div>
      ),
    }),
  ]);
  const table = useTable({ features, columns, data: items, getRowId: (r) => String(r.variantId) });

  return (
    <div className="flex flex-col gap-4">
      {canEdit ? <ThresholdForm threshold={threshold} /> : <p className="text-sm text-muted-foreground">Shown when stock is {threshold} or less.</p>}
      {items.length === 0 ? (
        <Empty className="bg-surface">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <PackageCheck />
            </EmptyMedia>
            <EmptyTitle>Nothing is low on stock</EmptyTitle>
            <EmptyDescription>Variants with {threshold} or fewer left will show here.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          <DataTable table={table} label="Low stock variants" className="hidden lg:block" />
          <ul className="flex flex-col gap-3 lg:hidden" aria-label="Low stock variants">
            {items.map((i) => (
              <li key={i.variantId} className="flex items-center justify-between gap-3 rounded-xl bg-card shadow-card p-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{i.productName}</p>
                  <p className="truncate font-mono text-xs text-muted-foreground">{i.sku}</p>
                  <div className="mt-2">
                    <StockBadge stock={i.stock} />
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <StockHistoryButton variantId={i.variantId} label={i.sku} />
                  {canEdit ? <StockAdjustButton variantId={i.variantId} label={i.sku} stock={i.stock} onDone={() => router.refresh()} /> : null}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function ThresholdForm({ threshold }: { threshold: number }) {
  const router = useRouter();
  const [value, setValue] = useState(String(threshold));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Card>
      <CardContent>
    <form
      noValidate
      className="flex flex-wrap items-end gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const n = Number(value);
        if (value.trim() === "" || !Number.isInteger(n) || n < 0) return setError("Enter 0 or a whole number above it.");
        setBusy(true);
        setError(null);
        try {
          await adminFetch("/inventory/threshold", { method: "PATCH", json: { threshold: n } });
          toast.success(`Low stock now means ${n} or fewer`);
          router.refresh();
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="w-40">
        <FormField id="threshold" label="Low stock at" errors={error ? [error] : []}>
          <Input id="threshold" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value.replace(/\D/g, ""))} />
        </FormField>
      </div>
      <Button type="submit" variant="outline" disabled={busy}>
        {busy ? "Saving…" : "Save"}
      </Button>
      <p className="basis-full text-sm text-muted-foreground">Variants with this many or fewer left are listed below.</p>
    </form>
      </CardContent>
    </Card>
  );
}
