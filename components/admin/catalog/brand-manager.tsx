"use client";

import Pencil from "lucide-react/icons/pencil";
import Plus from "lucide-react/icons/plus";
import Tag from "lucide-react/icons/tag";
import Trash2 from "lucide-react/icons/trash-2";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { adminFetch } from "@/client/admin-api";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import type { brands } from "@/server/db/schema";
import { imageUrl } from "@/shared/images";

type Brand = typeof brands.$inferSelect;

export function BrandManager({ brands: list }: { brands: Brand[] }) {
  const router = useRouter();

  if (list.length === 0) {
    return (
      <Empty className="bg-surface">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Tag />
          </EmptyMedia>
          <EmptyTitle>No brands yet</EmptyTitle>
          <EmptyDescription>Add one if you sell more than your own label.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button asChild>
            <Link href="/admin/brands/new">
              <Plus />
              Add your first brand
            </Link>
          </Button>
        </EmptyContent>
      </Empty>
    );
  }

  return (
    <ul className="divide-y rounded-xl bg-card shadow-card px-4" aria-label="Brands">
      {list.map((b) => (
        <li key={b.id} className="flex items-center gap-3 py-3">
          <Link href={`/admin/brands/${b.id}`} className="group flex min-w-0 flex-1 items-center gap-3">
            <div className="flex h-12 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-card shadow-card">
              {b.logoPath ? (
                <img src={imageUrl(b.logoPath, 320)} alt="" width={80} height={48} loading="lazy" className="max-h-full max-w-full object-contain" />
              ) : (
                <span className="text-xs text-muted-foreground">No logo</span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium underline-offset-4 group-hover:underline">{b.name}</p>
              <p className="truncate text-xs text-muted-foreground">/{b.slug}</p>
            </div>
          </Link>
          <Button variant="ghost" size="icon" asChild>
            <Link href={`/admin/brands/${b.id}`} aria-label={`Edit ${b.name}`}>
              <Pencil aria-hidden />
            </Link>
          </Button>
          <ConfirmDialog
            trigger={
              <Button type="button" variant="ghost" size="icon" aria-label={`Delete ${b.name}`} className="text-muted-foreground hover:text-destructive">
                <Trash2 />
              </Button>
            }
            title={`Delete ${b.name}?`}
            description="This can't be undone. A brand that products still use can't be deleted."
            confirmLabel="Delete brand"
            pendingLabel="Deleting…"
            danger
            onConfirm={async () => {
              await adminFetch(`/brands/${b.id}`, { method: "DELETE" });
              toast.success(`${b.name} deleted`);
              router.refresh();
            }}
          />
        </li>
      ))}
    </ul>
  );
}
