"use client";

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
import { attributeNoun, kindLabel, usageLine } from "./attribute-helpers";

// FR-A2.6: the "Options" tab of Sizes & colours. One card per option type with
// its values (and how many products use each), plus a quick add row.
// Layout follows the Stitch screen "Admin Sizes & Colours (Dark)".

export const SIZE_GUIDES_TAB_HREF = "/admin/attributes?tab=size-guides";

export function AttributeManager({ attributes, sizeGuideCount }: { attributes: AttributeWithValues[]; sizeGuideCount: number }) {
  const router = useRouter();

  if (attributes.length === 0) {
    return (
      <Empty className="rounded-xl border">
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
    <div className="flex flex-col gap-5">
      {attributes.map((a) => (
        <section key={a.id} aria-labelledby={`attr-${a.id}`} className="flex flex-col gap-4 rounded-xl border bg-card p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
              <h2 id={`attr-${a.id}`} className="text-lg font-semibold">
                <Link href={`/admin/attributes/${a.id}`} className="underline-offset-4 hover:underline">
                  {a.name}
                </Link>
              </h2>
              <Badge variant="outline">{kindLabel(a.kind)}</Badge>
              <span className="text-sm text-muted-foreground">{usageLine(a)}</span>
            </div>
            <div className="flex items-center gap-1">
              <Button variant="outline" asChild>
                <Link href={`/admin/attributes/${a.id}`} aria-label={`Edit ${a.name}`}>
                  Edit
                </Link>
              </Button>
              <ConfirmDialog
                trigger={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Delete ${a.name}`}
                    className="size-11 text-muted-foreground hover:text-destructive lg:size-9"
                  >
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

          {a.values.length > 0 ? (
            <ul className="flex flex-wrap gap-2" aria-label={`${a.name} values`}>
              {a.values.map((v) => (
                <li
                  key={v.id}
                  className="inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm font-medium lg:min-h-9"
                >
                  {a.kind === "color" ? (
                    <span
                      aria-hidden
                      className="size-3.5 rounded-full ring-1 ring-foreground/20 ring-inset"
                      style={{ backgroundColor: v.colorHex ?? undefined }}
                    />
                  ) : null}
                  {v.value}
                  <span className="text-xs font-normal text-muted-foreground tabular-nums" title={`Used by ${v.productCount} products`}>
                    <span className="sr-only">, used by </span>
                    {v.productCount}
                    <span className="sr-only"> products</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No values yet. Add the first one below.</p>
          )}

          <QuickAddValue attribute={a} />

          {a.kind === "size" ? (
            <div className="border-t pt-4">
              <Link
                href={SIZE_GUIDES_TAB_HREF}
                className="inline-flex min-h-11 items-center gap-2 text-sm text-brand underline-offset-4 hover:underline lg:min-h-0"
              >
                <Ruler aria-hidden className="size-4" />
                Size guides: {sizeGuideCount} {sizeGuideCount === 1 ? "table" : "tables"}
              </Link>
            </div>
          ) : null}
        </section>
      ))}
    </div>
  );
}

// Fast add: type a value (or pick a colour) and press Enter. Saves straight away.
export function QuickAddValue({ attribute, className }: { attribute: AttributeWithValues; className?: string }) {
  const router = useRouter();
  const isColour = attribute.kind === "color";
  const noun = attributeNoun(attribute);
  const [value, setValue] = useState("");
  const [hex, setHex] = useState("#1F2937");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = `add-${attribute.id}`;
  const example = attribute.kind === "size" ? "XL" : isColour ? "Navy" : "Oversized";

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
      className={className ?? "flex flex-col gap-1.5"}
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
            className="size-11 shrink-0 cursor-pointer rounded-lg border bg-background p-1.5 lg:size-10"
          />
        ) : null}
        <Input
          id={id}
          placeholder={`Add a ${noun}, e.g. ${example}`}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-invalid={Boolean(error) || undefined}
          className="h-11 min-w-0 flex-1 sm:max-w-sm lg:h-10"
        />
        <Button type="submit" variant="outline" className="h-11 lg:h-10" disabled={busy || !value.trim()}>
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
