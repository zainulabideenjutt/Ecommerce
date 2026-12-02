"use client";

import Copy from "lucide-react/icons/copy";
import Trash2 from "lucide-react/icons/trash-2";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { toast } from "sonner";
import { adminFetch } from "@/client/admin-api";

// FR-A2.1: duplicate (as a draft) and delete (kept for order history).
export function ProductActions({ id, name }: { id: number; name: string }) {
  const router = useRouter();
  const [copying, setCopying] = useState(false);
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        variant="outline"
        disabled={copying}
        onClick={async () => {
          setCopying(true);
          try {
            const copy = await adminFetch<{ id: number }>(`/products/${id}/duplicate`, { method: "POST" });
            toast.success("Copy made", { description: "It's a draft with new SKUs and no stock." });
            router.push(`/admin/products/${copy.id}`);
          } catch (e) {
            toast.error((e as Error).message);
            setCopying(false);
          }
        }}
      >
        <Copy aria-hidden />
        {copying ? "Copying…" : "Duplicate"}
      </Button>
      <ConfirmDialog
        trigger={
          <Button variant="outline" className="text-destructive hover:text-destructive">
            <Trash2 aria-hidden />
            Delete
          </Button>
        }
        title={`Delete ${name}?`}
        description="It's removed from the shop and the admin lists. Past orders keep its details."
        confirmLabel="Delete product"
        pendingLabel="Deleting…"
        danger
        onConfirm={async () => {
          await adminFetch(`/products/${id}`, { method: "DELETE" });
          toast.success(`${name} deleted`);
          router.push("/admin/products");
        }}
      />
    </div>
  );
}
