"use client";

import { createColumnHelper, tableFeatures, useTable } from "@tanstack/react-table";
import Link from "next/link";
import Package from "lucide-react/icons/package";
import Plus from "lucide-react/icons/plus";
import { DataTable } from "@/components/admin/data-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import type { listProducts } from "@/server/services/products";
import { imageUrl } from "@/shared/images";
import { formatPKR } from "@/shared/money";

type Item = ReturnType<typeof listProducts>["items"][number];

const statusLabel = { draft: "Draft", published: "Published", hidden: "Hidden" } as const;
const features = tableFeatures({});
const helper = createColumnHelper<typeof features, Item>();

function Thumb({ item }: { item: Item }) {
  return (
    <div className="size-12 shrink-0 overflow-hidden rounded-md border bg-muted">
      {item.thumbKey ? <img src={imageUrl(item.thumbKey, 320)} alt="" width={48} height={48} loading="lazy" className="size-full object-cover" /> : null}
    </div>
  );
}

function Price({ item }: { item: Item }) {
  return (
    <span className="tabular-nums">
      {item.salePrice ? (
        <>
          <span className="text-sale">{formatPKR(item.salePrice)}</span> <s className="text-sm text-muted-foreground">{formatPKR(item.price)}</s>
        </>
      ) : (
        formatPKR(item.minPrice || item.price)
      )}
    </span>
  );
}

function Stock({ item }: { item: Item }) {
  return item.totalStock === 0 ? <Badge variant="destructive">Out of stock</Badge> : <span className="tabular-nums">{item.totalStock} in stock</span>;
}

const columns = helper.columns([
  helper.accessor("name", {
    header: "Product",
    cell: (info) => (
      <Link href={`/admin/products/${info.row.original.id}`} className="group flex items-center gap-3">
        <Thumb item={info.row.original} />
        <span>
          <span className="block font-medium underline-offset-4 group-hover:underline">{info.getValue()}</span>
          <span className="block text-xs text-muted-foreground">
            {info.row.original.categoryName} · {info.row.original.variantCount} {info.row.original.variantCount === 1 ? "variant" : "variants"}
          </span>
        </span>
      </Link>
    ),
  }),
  helper.accessor("status", {
    header: "Status",
    cell: (info) => (
      <span className="flex flex-wrap gap-1">
        <Badge variant={info.getValue() === "published" ? "success" : info.getValue() === "hidden" ? "outline" : "secondary"}>{statusLabel[info.getValue()]}</Badge>
        {info.row.original.isFeatured ? <Badge variant="highlight">Featured</Badge> : null}
      </span>
    ),
  }),
  helper.display({ id: "price", header: "Price", cell: (info) => <Price item={info.row.original} /> }),
  helper.accessor("totalStock", { header: "Stock", cell: (info) => <Stock item={info.row.original} /> }),
]);

export function ProductsTable({ items, query }: { items: Item[]; query?: string }) {
  const table = useTable({ features, columns, data: items, getRowId: (r) => String(r.id) });
  if (items.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Package />
          </EmptyMedia>
          <EmptyTitle>{query ? "No matching products" : "No products yet"}</EmptyTitle>
          <EmptyDescription>{query ? <>Nothing matches “{query}”. Check the spelling or search by SKU.</> : "Add your first product to start building the catalog."}</EmptyDescription>
        </EmptyHeader>
        {query ? null : (
          <EmptyContent>
            <Button asChild>
              <Link href="/admin/products/new">
                <Plus />
                Add your first product
              </Link>
            </Button>
          </EmptyContent>
        )}
      </Empty>
    );
  }
  return (
    <>
      <DataTable table={table} label="Products" className="hidden lg:block" />
      <ul className="flex flex-col gap-2 lg:hidden" aria-label="Products">
        {items.map((item) => (
          <li key={item.id}>
            <Link href={`/admin/products/${item.id}`} className="flex gap-3 rounded-xl border bg-card p-3">
              <Thumb item={item} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{item.name}</p>
                <p className="truncate text-xs text-muted-foreground">{item.categoryName}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  <Badge variant={item.status === "published" ? "success" : item.status === "hidden" ? "outline" : "secondary"}>{statusLabel[item.status]}</Badge>
                  <Price item={item} />
                  <Stock item={item} />
                </div>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
