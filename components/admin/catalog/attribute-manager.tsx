"use client";

import Pencil from "lucide-react/icons/pencil";
import Plus from "lucide-react/icons/plus";
import Ruler from "lucide-react/icons/ruler";
import Trash2 from "lucide-react/icons/trash-2";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { adminFetch } from "@/client/admin-api";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import type { AttributeWithValues } from "@/server/services/taxonomy";
import { attributeValueInputSchema } from "@/shared/catalog";

export function AttributeManager({ attributes }: { attributes: AttributeWithValues[] }) {
  const router = useRouter();

  if (attributes.length === 0) {
    return (
      <Empty className="bg-surface">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Ruler />
          </EmptyMedia>
          <EmptyTitle>No option types yet</EmptyTitle>
          <EmptyDescription>Add Size and Colour to start.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button asChild>
            <Link href="/admin/attributes/new">
              <Plus />
              Add your first option type
            </Link>
          </Button>
        </EmptyContent>
      </Empty>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {attributes.map((a) => (
        <section key={a.id} aria-labelledby={`attr-${a.id}`} className="rounded-xl bg-card shadow-card p-4 shadow-xs sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id={`attr-${a.id}`} className="flex items-center gap-2 font-semibold">
              <Link href={`/admin/attributes/${a.id}`} className="underline-offset-4 hover:underline">
                {a.name}
              </Link>
              {(() => {
                const kindLabel = a.kind === "size" ? "Size" : a.kind === "color" ? "Colour" : "Other";
                return kindLabel.toLowerCase() === a.name.toLowerCase() ? null : (
                  <Badge variant="secondary" className="font-normal">
                    {kindLabel}
                  </Badge>
                );
              })()}
            </h2>
            <div className="flex gap-1">
              <Button variant="ghost" size="sm" asChild>
                <Link href={`/admin/attributes/${a.id}`}>
                  <Pencil aria-hidden />
                  Edit
                </Link>
              </Button>
              <ConfirmDialog
                trigger={
                  <Button type="button" variant="ghost" size="icon" aria-label={`Delete ${a.name}`} className="text-muted-foreground hover:text-destructive">
                    <Trash2 />
                  </Button>
                }
                title={`Delete ${a.name}?`}
                description="This removes the option type and all its values. It can't be deleted while products use it."
                confirmLabel={`Delete ${a.name}`}
                pendingLabel="Deleting…"
                danger
                onConfirm={async () => {
                  await adminFetch(`/attributes/${a.id}`, { method: "DELETE" });
                  toast.success(`${a.name} deleted`);
                  router.refresh();
                }}
              />
            </div>
          </div>

          <ul className="mt-3 flex flex-wrap gap-2" aria-label={`${a.name} values`}>
            {a.values.map((v) => (
              <li key={v.id}>
                <Link
                  href={`/admin/attributes/${a.id}/values/${v.id}`}
                  aria-label={`Edit ${v.value}`}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg border bg-background px-3 text-sm transition-colors hover:bg-muted lg:min-h-8 lg:min-w-8"
                >
                  {v.colorHex ? <span aria-hidden className="size-4 rounded-full ring-1 ring-foreground/15 ring-inset" style={{ backgroundColor: v.colorHex }} /> : null}
                  {v.value}
                </Link>
              </li>
            ))}
          </ul>

          <QuickAddValue attribute={a} />
        </section>
      ))}
    </div>
  );
}

// Fast add: type a size (or pick a colour) and press Enter.
function QuickAddValue({ attribute }: { attribute: AttributeWithValues }) {
  const router = useRouter();
  const isColour = attribute.kind === "color";
  const noun = attribute.kind === "size" ? "size" : isColour ? "colour" : "value";
  const [value, setValue] = useState("");
  const [hex, setHex] = useState("#1F2937");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = `add-${attribute.id}`;

  async function add() {
    const parsed = attributeValueInputSchema.safeParse({ value, colorHex: isColour ? hex : null, sortOrder: attribute.values.length });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Check the value.");
    setBusy(true);
    setError(null);
    try {
      await adminFetch(`/attributes/${attribute.id}/values`, { json: parsed.data });
      toast.success(`${parsed.data.value} added`);
      setValue("");
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      noValidate
      className="mt-4 flex flex-col gap-1.5 border-t pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        void add();
      }}
    >
      <label htmlFor={id} className="sr-only">
        New {noun} for {attribute.name}
      </label>
      <div className="flex gap-2">
        {isColour ? (
          <input
            type="color"
            aria-label={`Swatch for the new ${noun}`}
            value={hex}
            onChange={(e) => setHex(e.target.value)}
            className="size-11 shrink-0 cursor-pointer rounded-lg border bg-background p-1 lg:size-9"
          />
        ) : null}
        <Input id={id} placeholder={`Add a ${noun}, e.g. ${attribute.kind === "size" ? "XL" : isColour ? "Navy" : "Slim fit"}`} value={value} onChange={(e) => setValue(e.target.value)} aria-invalid={Boolean(error) || undefined} className="max-w-xs" />
        <Button type="submit" variant="secondary" disabled={busy || !value.trim()}>
          <Plus aria-hidden />
          Add
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </form>
  );
}
