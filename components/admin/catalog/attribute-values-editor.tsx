"use client";

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import GripVertical from "lucide-react/icons/grip-vertical";
import Info from "lucide-react/icons/info";
import Pencil from "lucide-react/icons/pencil";
import Trash2 from "lucide-react/icons/trash-2";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";
import { adminFetch, ApiError } from "@/client/admin-api";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import type { AttributeValueWithUsage, AttributeWithValues } from "@/server/services/taxonomy";
import { attributeValueUpdateSchema } from "@/shared/catalog";
import { QuickAddValue } from "./attribute-manager";
import { plural } from "./attribute-helpers";

// FR-A2.6: an option type's values on its edit page. Each change (add, rename,
// recolour, reorder, delete) saves straight away.

function Swatch({ hex, className }: { hex: string | null; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("inline-block size-6 shrink-0 rounded-full ring-1 ring-foreground/20 ring-inset", className)}
      style={{ backgroundColor: hex ?? undefined }}
    />
  );
}

// Quick edit (Popover, not a form modal): rename and, for colours, change the swatch.
function EditValuePopover({ attribute, value }: { attribute: AttributeWithValues; value: AttributeValueWithUsage }) {
  const router = useRouter();
  const isColour = attribute.kind === "color";
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(value.value);
  const [hex, setHex] = useState(value.colorHex ?? "#000000");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nameId = `val-name-${value.id}`;
  const hexId = `val-hex-${value.id}`;

  useEffect(() => {
    if (!open) return;
    setName(value.value);
    setHex(value.colorHex ?? "#000000");
    setError(null);
  }, [open, value.value, value.colorHex]);

  async function save() {
    const parsed = attributeValueUpdateSchema.safeParse({ value: name, ...(isColour ? { colorHex: hex } : {}) });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Check the value.");
    setBusy(true);
    setError(null);
    try {
      await adminFetch(`/attributes/${attribute.id}/values/${value.id}`, { method: "PATCH", json: parsed.data });
      toast.success(`${parsed.data.value ?? value.value} saved`);
      setOpen(false);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "We couldn't save it. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="icon" className="size-11 lg:size-9" aria-label={`Edit ${value.value}`}>
          <Pencil aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72">
        <form
          noValidate
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={nameId}>Name</Label>
            <Input id={nameId} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
          </div>
          {isColour ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={hexId}>Colour</Label>
              <div className="flex gap-2">
                <input
                  type="color"
                  aria-label={`Pick a colour for ${value.value}`}
                  value={/^#[0-9a-fA-F]{6}$/.test(hex) ? hex : "#000000"}
                  onChange={(e) => setHex(e.target.value.toUpperCase())}
                  className="size-11 shrink-0 cursor-pointer rounded-lg border bg-background p-1.5 lg:size-9"
                />
                <Input id={hexId} value={hex} onChange={(e) => setHex(e.target.value)} className="font-mono uppercase" />
              </div>
            </div>
          ) : null}
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={busy}>
              {busy ? <Spinner /> : null}
              Save
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}

function SortableValueRow({ attribute, value }: { attribute: AttributeWithValues; value: AttributeValueWithUsage }) {
  const router = useRouter();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: value.id });
  const inUse = value.productCount > 0;
  const usage = inUse ? `Used by ${plural(value.productCount, "product")}` : "Not used yet";

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn("flex items-center justify-between gap-2 bg-card px-2 py-2 sm:gap-3 sm:px-4", isDragging && "relative z-10 opacity-60")}
    >
      <div className="flex min-w-0 items-center gap-2 sm:gap-3">
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-label={`Drag to reorder ${value.value}`}
          className="inline-flex size-11 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none active:cursor-grabbing lg:size-8"
        >
          <GripVertical aria-hidden className="size-4" />
        </button>
        {attribute.kind === "color" ? <Swatch hex={value.colorHex} /> : null}
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-medium">{value.value}</span>
          <span className="truncate text-xs text-muted-foreground">
            URL: {value.slug}
            <span className="sm:hidden"> · {usage}</span>
          </span>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1 sm:gap-2">
        <span className="hidden text-xs text-muted-foreground sm:inline">{usage}</span>
        <EditValuePopover attribute={attribute} value={value} />
        {inUse ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-11 lg:size-9"
            disabled
            aria-label={`${value.value} is used by products and can't be deleted`}
            title="Used by products. Rename it instead."
          >
            <Trash2 aria-hidden />
          </Button>
        ) : (
          <ConfirmDialog
            trigger={
              <Button type="button" variant="ghost" size="icon" className="size-11 text-muted-foreground hover:text-destructive lg:size-9" aria-label={`Delete ${value.value}`}>
                <Trash2 aria-hidden />
              </Button>
            }
            title={`Delete ${value.value}?`}
            description={`It will no longer be offered for ${attribute.name}.`}
            confirmLabel="Delete"
            pendingLabel="Deleting…"
            danger
            onConfirm={async () => {
              await adminFetch(`/attributes/${attribute.id}/values/${value.id}`, { method: "DELETE" });
              toast.success(`${value.value} deleted`);
              router.refresh();
            }}
          />
        )}
      </div>
    </li>
  );
}

export function AttributeValuesCard({ attribute }: { attribute: AttributeWithValues }) {
  const router = useRouter();
  const dndId = useId();
  const [values, setValues] = useState(attribute.values);
  const [saving, setSaving] = useState(false);

  useEffect(() => setValues(attribute.values), [attribute.values]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  async function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    const from = values.findIndex((v) => v.id === active.id);
    const to = values.findIndex((v) => v.id === over.id);
    if (from < 0 || to < 0) return;
    const previous = values;
    const next = arrayMove(values, from, to);
    setValues(next);
    setSaving(true);
    try {
      await adminFetch(`/attributes/${attribute.id}/values-order`, { method: "PATCH", json: { ids: next.map((v) => v.id) } });
      toast.success("Order saved");
      router.refresh();
    } catch (e) {
      setValues(previous);
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Values</h2>
        </CardTitle>
        <CardDescription>Drag to change the order shoppers see. Changes here save straight away.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {values.length > 0 ? (
          <DndContext id={dndId} sensors={sensors} collisionDetection={closestCenter} onDragEnd={(e) => void onDragEnd(e)}>
            <SortableContext items={values.map((v) => v.id)} strategy={verticalListSortingStrategy}>
              <ul
                aria-label={`${attribute.name} values`}
                aria-busy={saving || undefined}
                className={cn("flex flex-col divide-y overflow-hidden rounded-xl border transition-opacity", saving && "opacity-75")}
              >
                {values.map((v) => (
                  <SortableValueRow key={v.id} attribute={attribute} value={v} />
                ))}
              </ul>
            </SortableContext>
          </DndContext>
        ) : (
          <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">No values yet. Add the first one below.</p>
        )}
        <QuickAddValue attribute={attribute} />
      </CardContent>
    </Card>
  );
}

export function AttributeUsageCard({ attribute }: { attribute: AttributeWithValues }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Where it&apos;s used</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <dl className="flex flex-col divide-y text-sm">
          <div className="flex items-center justify-between gap-3 pb-3">
            <dt className="text-muted-foreground">Products using {attribute.name}</dt>
            <dd className="font-semibold tabular-nums">{attribute.productCount}</dd>
          </div>
          <div className="flex items-center justify-between gap-3 pt-3">
            <dt className="text-muted-foreground">Variants</dt>
            <dd className="font-semibold tabular-nums">{attribute.variantCount}</dd>
          </div>
        </dl>
        <p className="flex gap-2.5 rounded-lg border p-3 text-sm text-muted-foreground">
          <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
          Values in use can&apos;t be deleted. Rename them instead. Products keep their stock.
        </p>
      </CardContent>
    </Card>
  );
}
