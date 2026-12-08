"use client";

import MoreHorizontal from "lucide-react/icons/more-horizontal";
import Pencil from "lucide-react/icons/pencil";
import Plus from "lucide-react/icons/plus";
import Ruler from "lucide-react/icons/ruler";
import Trash2 from "lucide-react/icons/trash-2";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { adminFetch } from "@/client/admin-api";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import { formatDate } from "@/shared/format";
import type { SizeGuideSummary } from "@/shared/size-guides";

// FR-A2.7. Stitch: "Admin Size Guides" (6a1218a5…).

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function sizesLabel(g: SizeGuideSummary) {
  const range = g.sizes.length > 1 ? `${g.sizes[0]}–${g.sizes[g.sizes.length - 1]}` : (g.sizes[0] ?? "");
  return `${range} · ${g.sizes.length}`;
}

function usedByLabel(g: SizeGuideSummary) {
  if (g.categoryCount === 0 && g.productCount === 0) return "Not used yet";
  return `${plural(g.categoryCount, "category", "categories")} · ${plural(g.productCount, "product", "products")}`;
}

function RowActions({ guide }: { guide: SizeGuideSummary }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function confirmDelete() {
    setBusy(true);
    try {
      await adminFetch(`/size-guides/${guide.id}`, { method: "DELETE" });
      toast.success(`${guide.name} deleted`);
      setOpen(false);
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="ghost" size="icon" aria-label={`More actions for ${guide.name}`}>
            <MoreHorizontal aria-hidden className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem asChild>
            <Link href={`/admin/size-guides/${guide.id}`}>
              <Pencil aria-hidden />
              Edit
            </Link>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setOpen(true)}>
            <Trash2 aria-hidden />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {guide.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Categories and products using it fall back to their parent category&apos;s guide, or show no size guide.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <Button variant="destructive" disabled={busy} onClick={() => void confirmDelete()}>
              {busy ? <Spinner /> : null}
              {busy ? "Deleting…" : "Delete size guide"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export function SizeGuideList({ guides }: { guides: SizeGuideSummary[] }) {
  if (guides.length === 0) {
    return (
      <Empty className="bg-surface">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Ruler />
          </EmptyMedia>
          <EmptyTitle>No size guides yet</EmptyTitle>
          <EmptyDescription>Make one, then attach it to a category so its products show a Size guide link.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button asChild>
            <Link href="/admin/size-guides/new">
              <Plus />
              New size guide
            </Link>
          </Button>
        </EmptyContent>
      </Empty>
    );
  }

  return (
    <>
      {/* Phones and tablets: stacked cards. */}
      <ul className="divide-y rounded-xl bg-card px-4 shadow-card lg:hidden" aria-label="Size guides">
        {guides.map((g) => (
          <li key={g.id} className="flex items-start gap-2 py-3">
            <Link href={`/admin/size-guides/${g.id}`} className="group flex min-w-0 flex-1 flex-col gap-1.5 py-1">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-medium underline-offset-4 group-hover:underline">{g.name}</span>
                <Badge variant="secondary" className="tabular-nums">
                  {sizesLabel(g)}
                </Badge>
              </span>
              <span className="truncate text-sm text-muted-foreground">{g.columns.join(", ")}</span>
              <span className="text-xs text-muted-foreground">
                {usedByLabel(g)} · Updated {formatDate(g.updatedAt)}
              </span>
            </Link>
            <RowActions guide={g} />
          </li>
        ))}
      </ul>

      {/* Desktop: table. */}
      <div className="hidden overflow-hidden rounded-xl bg-card shadow-card lg:block">
        <table className="w-full text-sm">
          <thead className="border-b bg-surface text-left text-xs font-semibold text-muted-foreground">
            <tr>
              <th scope="col" className="px-5 py-3">Name</th>
              <th scope="col" className="px-5 py-3">Sizes</th>
              <th scope="col" className="px-5 py-3">Measurements</th>
              <th scope="col" className="px-5 py-3">Used by</th>
              <th scope="col" className="px-5 py-3">Updated</th>
              <th scope="col" className="px-5 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {guides.map((g) => (
              <tr key={g.id} className="hover:bg-surface/60">
                <td className="px-5 py-3.5 font-medium">
                  <Link href={`/admin/size-guides/${g.id}`} className="underline-offset-4 hover:underline">
                    {g.name}
                  </Link>
                </td>
                <td className="px-5 py-3.5">
                  <Badge variant="secondary" className="tabular-nums">
                    {sizesLabel(g)}
                  </Badge>
                </td>
                <td className="px-5 py-3.5 text-muted-foreground">{g.columns.join(", ")}</td>
                <td className="px-5 py-3.5 text-muted-foreground">{usedByLabel(g)}</td>
                <td className="px-5 py-3.5 text-muted-foreground tabular-nums">{formatDate(g.updatedAt)}</td>
                <td className="px-5 py-2 text-right">
                  <RowActions guide={g} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
