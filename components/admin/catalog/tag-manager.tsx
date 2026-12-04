"use client";

import Pencil from "lucide-react/icons/pencil";
import Plus from "lucide-react/icons/plus";
import Tags from "lucide-react/icons/tags";
import Trash2 from "lucide-react/icons/trash-2";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { adminFetch, ApiError } from "@/client/admin-api";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import type { TagWithCount } from "@/server/services/taxonomy";

// FR-A2.6: tags are created inside the product editor; this page renames and removes them.
// Quick controls only (inline add, Popover rename), per the no-form-modal rule.

function errorText(err: unknown): string {
  if (err instanceof ApiError) return err.fields.name?.[0] ?? err.message;
  return "That didn't work. Try again.";
}

function AddTag() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      await adminFetch("/tags", { json: { name } });
      toast.success(`Tag "${name.trim()}" added`);
      setName("");
      router.refresh();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-start" aria-label="Add a tag">
      <div className="flex flex-1 flex-col gap-1">
        <Label htmlFor="new-tag" className="sr-only">
          New tag name
        </Label>
        <Input id="new-tag" value={name} onChange={(e) => setName(e.target.value)} placeholder="New tag, e.g. Winter" maxLength={40} aria-invalid={error ? true : undefined} />
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
      </div>
      <Button type="submit" disabled={pending || name.trim().length === 0}>
        <Plus />
        {pending ? "Adding…" : "Add tag"}
      </Button>
    </form>
  );
}

function RenameTag({ tag }: { tag: TagWithCount }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(tag.name);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      await adminFetch(`/tags/${tag.id}`, { method: "PATCH", json: { name } });
      toast.success("Tag renamed");
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setName(tag.name);
          setError(null);
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="icon" aria-label={`Rename ${tag.name}`}>
          <Pencil aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="max-h-(--radix-popover-content-available-height) w-72 max-w-[calc(100vw-2rem)] overflow-y-auto">
        <PopoverHeader>
          <PopoverTitle>Rename tag</PopoverTitle>
          <PopoverDescription>Products keep the tag; only its name changes.</PopoverDescription>
        </PopoverHeader>
        <form onSubmit={submit} className="mt-3 flex flex-col gap-2">
          <Label htmlFor={`tag-name-${tag.id}`}>Name</Label>
          <Input id={`tag-name-${tag.id}`} value={name} onChange={(e) => setName(e.target.value)} maxLength={40} aria-invalid={error ? true : undefined} />
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <Button type="submit" disabled={pending || name.trim().length === 0}>
            {pending ? "Saving…" : "Save name"}
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}

export function TagManager({ tags }: { tags: TagWithCount[] }) {
  const router = useRouter();
  return (
    <>
      <AddTag />
      {tags.length === 0 ? (
        <Empty className="bg-surface">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Tags />
            </EmptyMedia>
            <EmptyTitle>No tags yet</EmptyTitle>
            <EmptyDescription>Tags help shoppers find products in search. Add them here or in the product editor.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="divide-y rounded-xl bg-card shadow-card px-4" aria-label="Tags">
          {tags.map((tag) => (
            <li key={tag.id} data-testid={`tag-row-${tag.slug}`} className="flex items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{tag.name}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {tag.productCount === 1 ? "1 product" : `${tag.productCount} products`}
                </p>
              </div>
              <RenameTag tag={tag} />
              <ConfirmDialog
                trigger={
                  <Button type="button" variant="ghost" size="icon" aria-label={`Delete ${tag.name}`} className="text-muted-foreground hover:text-destructive">
                    <Trash2 />
                  </Button>
                }
                title={`Delete ${tag.name}?`}
                description={
                  tag.productCount > 0
                    ? `It's removed from ${tag.productCount === 1 ? "1 product" : `${tag.productCount} products`}. The products themselves stay.`
                    : "This can't be undone."
                }
                confirmLabel="Delete tag"
                pendingLabel="Deleting…"
                danger
                onConfirm={async () => {
                  await adminFetch(`/tags/${tag.id}`, { method: "DELETE" });
                  toast.success(`${tag.name} deleted`);
                  router.refresh();
                }}
              />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
