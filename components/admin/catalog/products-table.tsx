"use client";

import { createColumnHelper, tableFeatures, useTable } from "@tanstack/react-table";
import Copy from "lucide-react/icons/copy";
import MoreHorizontal from "lucide-react/icons/more-horizontal";
import Package from "lucide-react/icons/package";
import Pencil from "lucide-react/icons/pencil";
import Plus from "lucide-react/icons/plus";
import Trash2 from "lucide-react/icons/trash-2";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { adminFetch } from "@/client/admin-api";
import { DataTable } from "@/components/admin/data-table";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import type { listProducts } from "@/server/services/products";
import type { CategoryTreeNode } from "@/server/services/taxonomy";
import { imageUrl } from "@/shared/images";
import { formatPKR } from "@/shared/money";
import { ProductQuickEditPopover } from "./product-quick-edit-popover";

type Item = ReturnType<typeof listProducts>["items"][number];

const statusLabel = { draft: "Draft", published: "Published", hidden: "Hidden" } as const;
const features = tableFeatures({});
const helper = createColumnHelper<typeof features, Item>();

export function ProductsCategoryFilter({
  categories,
  activeCategoryId,
  q,
  status,
  brandId,
  tagId,
}: {
  categories: CategoryTreeNode[];
  activeCategoryId?: number;
  q?: string;
  status?: string;
  brandId?: number;
  tagId?: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const options = categories.flatMap((c) => [
    { value: String(c.id), label: c.name },
    ...c.children.map((child) => ({ value: String(child.id), label: `${c.name} › ${child.name}` })),
  ]);

  return (
    <Select
      value={activeCategoryId ? String(activeCategoryId) : "all"}
      disabled={pending}
      onValueChange={(next) => {
        const sp = new URLSearchParams();
        if (q) sp.set("q", q);
        if (status) sp.set("status", status);
        if (brandId) sp.set("brandId", String(brandId));
        if (tagId) sp.set("tagId", String(tagId));
        if (next !== "all") sp.set("categoryId", next);
        const s = sp.toString();
        startTransition(() => router.push(`/admin/products${s ? `?${s}` : ""}`));
      }}
    >
      <SelectTrigger aria-label="Filter by category" className="min-h-11 w-full bg-surface-lowest shadow-card sm:w-52 lg:min-h-10">
        <SelectValue placeholder="All categories" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">All categories</SelectItem>
        {options.map((opt) => (
          <SelectItem key={opt.value} value={opt.value}>
            {opt.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function Thumb({ item }: { item: Item }) {
  return (
    <div className="aspect-[4/5] w-11 shrink-0 overflow-hidden rounded-lg bg-surface-mid">
      {item.thumbKey ? (
        <img
          src={imageUrl(item.thumbKey, 320)}
          alt=""
          width={40}
          height={50}
          loading="lazy"
          className="size-full object-cover"
        />
      ) : (
        <span className="flex size-full items-center justify-center text-muted-foreground">
          <Package aria-hidden className="size-4" />
        </span>
      )}
    </div>
  );
}

function Price({ item }: { item: Item }) {
  return (
    <span className="inline-flex flex-col tabular-nums whitespace-nowrap">
      {item.salePrice ? (
        <>
          <span className="font-semibold text-sale">{formatPKR(item.salePrice)}</span>
          <s className="text-xs text-muted-foreground">{formatPKR(item.price)}</s>
        </>
      ) : (
        <span className="font-medium">{formatPKR(item.minPrice || item.price)}</span>
      )}
    </span>
  );
}

function StockPill({ item }: { item: Item }) {
  if (item.totalStock === 0) {
    return <Badge variant="destructive">Out of stock</Badge>;
  }
  if (item.totalStock <= 5) {
    return (
      <Badge variant="warning" className="tabular-nums">
        {item.totalStock} low stock
      </Badge>
    );
  }
  return (
    <Badge variant="brand" className="bg-brand-container text-brand-container-foreground tabular-nums">
      {item.totalStock} in stock
    </Badge>
  );
}

function ProductRowActions({ item }: { item: Item }) {
  const router = useRouter();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function duplicate() {
    setBusy(true);
    try {
      const copy = await adminFetch<{ id: number }>(`/products/${item.id}/duplicate`, { method: "POST" });
      toast.success("Copy made", { description: "It's a draft with new SKUs and no stock." });
      router.push(`/admin/products/${copy.id}`);
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(false);
    }
  }

  async function confirmDelete() {
    setBusy(true);
    try {
      await adminFetch(`/products/${item.id}`, { method: "DELETE" });
      toast.success(`${item.name} deleted`);
      setDeleteOpen(false);
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="inline-flex items-center justify-end gap-1 whitespace-nowrap">
      <Button variant="ghost" size="sm" asChild className="h-8 px-2.5 text-brand hover:text-brand">
        <Link href={`/admin/products/${item.id}`}>Edit</Link>
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={`More actions for ${item.name}`}>
            <MoreHorizontal aria-hidden className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem asChild>
            <Link href={`/admin/products/${item.id}`}>
              <Pencil aria-hidden />
              Edit product
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem disabled={busy} onSelect={() => void duplicate()}>
            <Copy aria-hidden />
            Duplicate
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" disabled={busy} onSelect={() => setDeleteOpen(true)}>
            <Trash2 aria-hidden />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <AlertDialog open={deleteOpen} onOpenChange={(next) => !busy && setDeleteOpen(next)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {item.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              It&apos;s removed from the shop and admin lists. Past orders keep its details.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={busy}
              onClick={() => void confirmDelete()}
            >
              {busy ? <Spinner /> : null}
              {busy ? "Deleting…" : "Delete product"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function ProductsTable({ items, query }: { items: Item[]; query?: string }) {
  const [openingId, setOpeningId] = useState<number | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  const selectedCount = items.filter((i) => selected.has(i.id)).length;
  const columns = helper.columns([
    helper.display({
      id: "select",
      header: () => (
        <Checkbox
          className="data-checked:border-brand data-checked:bg-brand"
          checked={items.length > 0 && selectedCount === items.length ? true : selectedCount > 0 ? "indeterminate" : false}
          onCheckedChange={(on) => setSelected(on === true ? new Set(items.map((i) => i.id)) : new Set())}
          aria-label="Select all products"
        />
      ),
      cell: (info) => {
        const item = info.row.original;
        return (
          <Checkbox
            className="data-checked:border-brand data-checked:bg-brand"
            checked={selected.has(item.id)}
            onCheckedChange={(on) =>
              setSelected((prev) => {
                const next = new Set(prev);
                if (on === true) next.add(item.id);
                else next.delete(item.id);
                return next;
              })
            }
            aria-label={`Select ${item.name}`}
          />
        );
      },
    }),
    helper.accessor("name", {
      header: "Product",
      cell: (info) => {
        const item = info.row.original;
        const opening = openingId === item.id;
        return (
          <Link
            href={`/admin/products/${item.id}`}
            onClick={() => setOpeningId(item.id)}
            aria-busy={opening || undefined}
            className="group flex max-w-[220px] items-center gap-3 xl:max-w-[260px]"
          >
            <Thumb item={item} />
            <span className="flex min-w-0 flex-col items-start gap-1">
              <span className="flex max-w-full items-center gap-1.5 font-medium underline-offset-4 group-hover:underline">
                <span className="truncate">{info.getValue()}</span>
                {opening ? <Spinner className="size-3.5 shrink-0 text-muted-foreground" /> : null}
              </span>
              {item.isFeatured ? (
                <Badge variant="highlight" className="text-[10px] tracking-wide uppercase">
                  Featured
                </Badge>
              ) : null}
            </span>
          </Link>
        );
      },
    }),
    helper.accessor("sku", {
      header: "SKU",
      cell: (info) => <span className="font-mono text-xs whitespace-nowrap text-muted-foreground">{info.getValue() ?? "—"}</span>,
    }),
    helper.accessor("categoryName", {
      header: "Category",
      cell: (info) => {
        const item = info.row.original;
        return (
          <span className="text-xs text-muted-foreground">
            {item.parentCategoryName ? `${item.parentCategoryName} > ${item.categoryName}` : item.categoryName}
          </span>
        );
      },
    }),
    helper.display({
      id: "price",
      header: "Price (Rs.)",
      cell: (info) => <Price item={info.row.original} />,
    }),
    helper.accessor("totalStock", {
      header: "Stock",
      cell: (info) => {
        const item = info.row.original;
        return (
          <div className="inline-flex items-center gap-1 whitespace-nowrap">
            <StockPill item={item} />
            <ProductQuickEditPopover
              productId={item.id}
              productName={item.name}
              initialPrice={item.price}
              initialSalePrice={item.salePrice}
              totalStock={item.totalStock}
            />
          </div>
        );
      },
    }),
    helper.accessor("status", {
      header: "Status",
      cell: (info) => (
        <Badge
          variant={info.getValue() === "hidden" ? "outline" : "secondary"}
          className={info.getValue() === "published" ? "bg-brand-container text-brand-container-foreground" : undefined}
        >
          {statusLabel[info.getValue()]}
        </Badge>
      ),
    }),
    helper.display({
      id: "actions",
      header: () => <span className="block text-right">Actions</span>,
      cell: (info) => <div className="text-right"><ProductRowActions item={info.row.original} /></div>,
    }),
  ]);
  const table = useTable({ features, columns, data: items, getRowId: (r) => String(r.id) });

  if (items.length === 0) {
    return (
      <Empty className="bg-surface">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Package />
          </EmptyMedia>
          <EmptyTitle>{query ? "No matching products" : "No products yet"}</EmptyTitle>
          <EmptyDescription>
            {query ? <>Nothing matches “{query}”. Check the spelling or search by SKU.</> : "Add your first product to start building the catalog."}
          </EmptyDescription>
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
      <DataTable
        table={table}
        label="Products"
        className="hidden lg:block [&_td]:px-2.5 [&_td]:py-3 [&_th]:px-2.5"
      />
      <ul className="flex flex-col gap-2.5 lg:hidden" aria-label="Products">
        {items.map((item) => {
          const opening = openingId === item.id;
          return (
            <li key={item.id} className="flex flex-col gap-3 rounded-xl bg-card shadow-card p-3.5">
              <div className="flex items-start gap-3">
                <Link
                  href={`/admin/products/${item.id}`}
                  onClick={() => setOpeningId(item.id)}
                  aria-busy={opening || undefined}
                  className="flex min-w-0 flex-1 gap-3"
                >
                  <Thumb item={item} />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 text-sm font-medium">
                      <span className="truncate">{item.name}</span>
                      {opening ? <Spinner className="size-3.5 shrink-0 text-muted-foreground" /> : null}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {item.categoryName} · {item.variantCount} {item.variantCount === 1 ? "variant" : "variants"}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-sm">
                      <Badge variant={item.status === "published" ? "success" : item.status === "hidden" ? "outline" : "secondary"}>
                        {statusLabel[item.status]}
                      </Badge>
                      <Price item={item} />
                    </div>
                  </div>
                </Link>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-1.5">
                  <StockPill item={item} />
                  <ProductQuickEditPopover
                    productId={item.id}
                    productName={item.name}
                    initialPrice={item.price}
                    initialSalePrice={item.salePrice}
                    totalStock={item.totalStock}
                  />
                </div>
                <Button variant="outline" size="sm" asChild className="min-h-11 px-4">
                  <Link href={`/admin/products/${item.id}`}>Edit</Link>
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
