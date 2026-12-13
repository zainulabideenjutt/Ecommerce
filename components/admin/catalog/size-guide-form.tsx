"use client";

import { DndContext, KeyboardSensor, PointerSensor, TouchSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import GripVertical from "lucide-react/icons/grip-vertical";
import Plus from "lucide-react/icons/plus";
import Ruler from "lucide-react/icons/ruler";
import Trash2 from "lucide-react/icons/trash-2";
import WandSparkles from "lucide-react/icons/wand-sparkles";
import X from "lucide-react/icons/x";
import Link from "next/link";
import { prepareUploadImage } from "@/client/image-webp";
import { useRouter } from "next/navigation";
import { useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { adminFetch, ApiError } from "@/client/admin-api";
import { PageHeader } from "@/components/admin/admin-shell";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { FormField } from "@/components/admin/form-field";
import { RichTextEditor } from "@/components/admin/rich-text-editor";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { imageUrl } from "@/shared/images";
import {
  SIZE_GUIDE_MAX_COLUMNS,
  SIZE_GUIDE_MAX_ROWS,
  formatMeasurement,
  sizeGuideInputSchema,
  type SizeGuideDetail,
  type SizeUnit,
} from "@/shared/size-guides";
import { DraftImagePicker, SingleImagePicker } from "./image-picker";

// FR-A2.7. Stitch: "Admin Edit Size Guide" (e213d29e…). Measurements are typed in cm.

interface Col {
  key: string;
  name: string;
}
interface Row {
  key: string;
  size: string;
  values: Record<string, string>;
}

let seq = 0;
const newKey = () => `k${++seq}`;

const DEFAULT_COLUMNS = ["Chest", "Length", "Waist"];

function initialState(guide?: SizeGuideDetail) {
  const columns: Col[] = (guide?.columns ?? DEFAULT_COLUMNS).map((name) => ({ key: newKey(), name }));
  const rows: Row[] = (guide?.rows ?? [{ size: "", values: [] }]).map((r) => ({
    key: newKey(),
    size: r.size,
    values: Object.fromEntries(columns.map((c, i) => [c.key, r.values[i] == null ? "" : String(r.values[i])])),
  }));
  return { columns, rows };
}

function toNumber(v: string): number | null {
  const s = v.trim().replace(",", ".");
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : Number.NaN;
}

export function DeleteSizeGuideButton({ id, name }: { id: number; name: string }) {
  const router = useRouter();
  return (
    <ConfirmDialog
      trigger={
        <Button type="button" variant="outline" className="border-destructive/40 text-destructive hover:text-destructive">
          <Trash2 aria-hidden />
          Delete
        </Button>
      }
      title={`Delete ${name}?`}
      description="Categories and products using it fall back to their parent category's guide, or show no size guide."
      confirmLabel="Delete size guide"
      pendingLabel="Deleting…"
      danger
      onConfirm={async () => {
        await adminFetch(`/size-guides/${id}`, { method: "DELETE" });
        toast.success(`${name} deleted`);
        router.push("/admin/attributes?tab=size-guides");
        router.refresh();
      }}
    />
  );
}

function SortableSizeRow({
  row,
  columns,
  index,
  errors,
  onSize,
  onValue,
  onRemove,
  canRemove,
}: {
  row: Row;
  columns: Col[];
  index: number;
  errors: Record<string, string>;
  onSize: (v: string) => void;
  onValue: (col: string, v: string) => void;
  onRemove: () => void;
  canRemove: boolean;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: row.key });
  const sizeError = errors[`rows.${index}.size`];
  const label = row.size || `row ${index + 1}`;
  return (
    <tr ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cn("border-t bg-card", isDragging && "relative z-10 opacity-70")}>
      <td className="w-10 py-2 ps-1">
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-label={`Drag size ${label}`}
          className="inline-flex size-11 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none active:cursor-grabbing lg:size-8"
        >
          <GripVertical aria-hidden className="size-4" />
        </button>
      </td>
      <td className="px-1.5 py-2 align-top">
        <Input
          aria-label={`Size name, row ${index + 1}`}
          aria-invalid={sizeError ? true : undefined}
          value={row.size}
          onChange={(e) => onSize(e.target.value)}
          placeholder="M"
          className="w-20 font-semibold"
          autoComplete="off"
        />
        {sizeError ? <p className="mt-1 max-w-24 text-xs text-destructive">{sizeError}</p> : null}
      </td>
      {columns.map((c, ci) => (
        <td key={c.key} className="px-1.5 py-2 align-top">
          <Input
            aria-label={`${c.name || `Measurement ${ci + 1}`} for ${label} (cm)`}
            inputMode="decimal"
            value={row.values[c.key] ?? ""}
            onChange={(e) => onValue(c.key, e.target.value)}
            className="w-24 tabular-nums"
            autoComplete="off"
          />
        </td>
      ))}
      <td className="w-12 py-2 pe-1 text-right">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          disabled={!canRemove}
          aria-label={`Remove size ${label}`}
          onClick={onRemove}
          className="text-muted-foreground hover:text-destructive"
        >
          <Trash2 aria-hidden />
        </Button>
      </td>
    </tr>
  );
}

export function SizeGuideForm({ guide, sizeValues }: { guide?: SizeGuideDetail; sizeValues: string[] }) {
  const router = useRouter();
  const formId = useId();
  const initial = useMemo(() => initialState(guide), [guide]);
  const [name, setName] = useState(guide?.name ?? "");
  const [fitNote, setFitNote] = useState(guide?.fitNote ?? "");
  const [howTo, setHowTo] = useState(guide?.howToMeasureHtml ?? "");
  const [columns, setColumns] = useState<Col[]>(initial.columns);
  const [rows, setRows] = useState<Row[]>(initial.rows);
  const [imageKey, setImageKey] = useState(guide?.imageKey ?? null);
  const [draftImage, setDraftImage] = useState<File | null>(null);
  const [unit, setUnit] = useState<SizeUnit>("cm");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const lastColumnInput = useRef<HTMLInputElement>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const payload = () => ({
    name,
    fitNote,
    howToMeasureHtml: howTo,
    columns: columns.map((c) => c.name),
    rows: rows.map((r) => ({ size: r.size, values: columns.map((c) => toNumber(r.values[c.key] ?? "")) })),
  });

  // Preview of what shoppers see (valid numbers only).
  const preview = useMemo(
    () =>
      rows
        .filter((r) => r.size.trim())
        .map((r) => ({
          size: r.size.trim(),
          values: columns.map((c) => {
            const n = toNumber(r.values[c.key] ?? "");
            return n === null || Number.isNaN(n) ? null : n;
          }),
        })),
    [rows, columns],
  );

  function addSize() {
    setRows((rs) => [...rs, { key: newKey(), size: "", values: {} }]);
  }
  function addColumn() {
    setColumns((cs) => [...cs, { key: newKey(), name: "" }]);
    requestAnimationFrame(() => lastColumnInput.current?.focus());
  }
  function fillSizes() {
    const have = new Set(rows.map((r) => r.size.trim().toLowerCase()).filter(Boolean));
    const add = sizeValues.filter((s) => !have.has(s.toLowerCase()));
    if (add.length === 0) {
      toast("Every size is already in the table");
      return;
    }
    setRows((rs) => [...rs.filter((r) => r.size.trim() || Object.values(r.values).some((v) => v.trim())), ...add.map((size) => ({ key: newKey(), size, values: {} }))].slice(0, SIZE_GUIDE_MAX_ROWS));
  }
  function onDragEnd(e: DragEndEvent) {
    if (!e.over || e.active.id === e.over.id) return;
    setRows((rs) => {
      const from = rs.findIndex((r) => r.key === e.active.id);
      const to = rs.findIndex((r) => r.key === e.over!.id);
      return arrayMove(rs, from, to);
    });
  }

  async function waitForImage(id: number) {
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      const fresh = await adminFetch<SizeGuideDetail>(`/size-guides/${id}`);
      if (fresh.imageKey && fresh.imageKey !== imageKey) {
        setImageKey(fresh.imageKey);
        return;
      }
    }
  }

  async function save() {
    setFormError(null);
    const body = payload();
    const badNumber = body.rows.some((r) => r.values.some((v) => Number.isNaN(v)));
    const parsed = sizeGuideInputSchema.safeParse({ ...body, rows: body.rows.map((r) => ({ ...r, values: r.values.map((v) => (Number.isNaN(v) ? null : v)) })) });
    const next: Record<string, string> = {};
    if (!parsed.success) for (const issue of parsed.error.issues) next[issue.path.map(String).join(".")] ??= issue.message;
    if (badNumber) next.table = "Use numbers only for measurements, like 96 or 68.5.";
    setErrors(next);
    if (Object.keys(next).length) {
      setFormError("Please check the highlighted fields.");
      return;
    }
    setSaving(true);
    try {
      if (guide) {
        await adminFetch(`/size-guides/${guide.id}`, { method: "PATCH", json: parsed.data });
        toast.success("Size guide saved");
        router.refresh();
      } else {
        const created = await adminFetch<{ id: number }>("/size-guides", { json: parsed.data });
        if (draftImage) {
          const fd = new FormData();
          fd.append("file", await prepareUploadImage(draftImage, { maxWidth: 960 }));
          try {
            await adminFetch(`/size-guides/${created.id}/image`, { body: fd });
          } catch (uploadErr) {
            toast.warning("Size guide added, but the picture didn't upload", { description: (uploadErr as Error).message });
          }
        }
        toast.success("Size guide added", { description: "Attach it to a category or product to show it in the shop." });
        router.push(`/admin/size-guides/${created.id}`);
        router.refresh();
      }
    } catch (e) {
      if (e instanceof ApiError) {
        setErrors(Object.fromEntries(Object.entries(e.fields).map(([k, v]) => [k, v[0] ?? ""])));
        setFormError(Object.keys(e.fields).length ? "Please check the highlighted fields." : e.message);
      } else {
        setFormError("That didn't work. Check your connection and try again.");
      }
    } finally {
      setSaving(false);
    }
  }

  const tableError =
    errors.table ?? errors.columns ?? errors.rows ?? Object.entries(errors).find(([k]) => /^(columns\.\d+|rows\.\d+\.values)/.test(k))?.[1];

  return (
    <>
      <PageHeader
        title={guide ? guide.name : "New size guide"}
        description={guide ? undefined : "Build the table in cm. Shoppers can switch to inches."}
        action={
          <div className="flex items-center gap-2">
            {guide ? <DeleteSizeGuideButton id={guide.id} name={guide.name} /> : null}
            <Button type="submit" form={formId} disabled={saving}>
              {saving ? <Spinner /> : null}
              {saving ? "Saving…" : guide ? "Save changes" : "Add size guide"}
            </Button>
          </div>
        }
      />
      <form
        id={formId}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]"
      >
        <div className="flex min-w-0 flex-col gap-6">
          {formError ? (
            <p role="alert" className="rounded-lg bg-destructive/10 px-4 py-3 text-sm text-destructive">
              {formError}
            </p>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Details</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <FieldGroup>
                <FormField id="sg-name" label="Name" hint="Only you see this, e.g. Men's Tracksuit." errors={errors.name ? [errors.name] : []}>
                  <Input id="sg-name" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
                </FormField>
                <FormField id="sg-fit" label="Fit note (optional)" hint="Shown under the table." errors={errors.fitNote ? [errors.fitNote] : []}>
                  <Textarea id="sg-fit" rows={2} value={fitNote} onChange={(e) => setFitNote(e.target.value)} placeholder="Regular fit. Size up for a relaxed look." />
                </FormField>
              </FieldGroup>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Size table</h2>
              </CardTitle>
              <CardDescription>Enter measurements in cm. Shoppers can switch to inches.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" onClick={addSize} disabled={rows.length >= SIZE_GUIDE_MAX_ROWS}>
                  <Plus aria-hidden />
                  Add size
                </Button>
                <Button type="button" variant="outline" onClick={addColumn} disabled={columns.length >= SIZE_GUIDE_MAX_COLUMNS}>
                  <Ruler aria-hidden />
                  Add measurement
                </Button>
                {sizeValues.length ? (
                  <Button type="button" variant="outline" onClick={fillSizes}>
                    <WandSparkles aria-hidden />
                    Fill sizes from Size attribute
                  </Button>
                ) : null}
              </div>

              <div className="relative overflow-x-auto rounded-lg border">
                <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
                  <table className="w-full text-sm">
                    <thead className="bg-surface">
                      <tr>
                        <th scope="col" className="w-10">
                          <span className="sr-only">Order</span>
                        </th>
                        <th scope="col" className="px-1.5 py-2.5 text-left font-semibold text-muted-foreground">
                          Size
                        </th>
                        {columns.map((c, ci) => (
                          <th key={c.key} scope="col" className="px-1.5 py-2.5 align-top">
                            <div className="flex w-24 items-center rounded-md border bg-card focus-within:ring-3 focus-within:ring-ring/50">
                              <input
                                ref={ci === columns.length - 1 ? lastColumnInput : undefined}
                                aria-label={`Measurement ${ci + 1} name`}
                                aria-invalid={errors[`columns.${ci}`] ? true : undefined}
                                value={c.name}
                                placeholder="Chest"
                                onChange={(e) => setColumns((cs) => cs.map((x) => (x.key === c.key ? { ...x, name: e.target.value } : x)))}
                                className="h-9 min-w-0 flex-1 bg-transparent ps-2 text-sm font-semibold outline-none"
                              />
                              <button
                                type="button"
                                disabled={columns.length <= 1}
                                aria-label={`Remove measurement ${c.name || ci + 1}`}
                                onClick={() => setColumns((cs) => cs.filter((x) => x.key !== c.key))}
                                className="inline-flex size-8 shrink-0 items-center justify-center text-muted-foreground hover:text-destructive disabled:opacity-40"
                              >
                                <X aria-hidden className="size-3.5" />
                              </button>
                            </div>
                          </th>
                        ))}
                        <th scope="col" className="w-12">
                          <span className="sr-only">Remove</span>
                        </th>
                      </tr>
                    </thead>
                    <SortableContext items={rows.map((r) => r.key)} strategy={verticalListSortingStrategy}>
                      <tbody>
                        {rows.map((r, i) => (
                          <SortableSizeRow
                            key={r.key}
                            row={r}
                            columns={columns}
                            index={i}
                            errors={errors}
                            canRemove={rows.length > 1}
                            onSize={(v) => setRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, size: v } : x)))}
                            onValue={(col, v) => setRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, values: { ...x.values, [col]: v } } : x)))}
                            onRemove={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                          />
                        ))}
                      </tbody>
                    </SortableContext>
                  </table>
                </DndContext>
              </div>
              {tableError ? (
                <p role="alert" className="text-sm text-destructive">
                  {tableError}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">Leave a box empty if a size has no value. Drag rows to reorder.</p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>How to measure</h2>
              </CardTitle>
              <CardDescription>Optional. A short list and a picture help shoppers pick the right size.</CardDescription>
            </CardHeader>
            <CardContent>
              <FieldGroup>
                <RichTextEditor id="sg-howto" label="Instructions" value={howTo} onChange={setHowTo} />
                {guide ? (
                  <SingleImagePicker
                    label="Picture"
                    emptyLabel="No picture"
                    src={imageKey ? imageUrl(imageKey, 480) : null}
                    onUpload={async (file) => {
                      const body = new FormData();
                      body.append("file", await prepareUploadImage(file, { maxWidth: 960 }));
                      await adminFetch(`/size-guides/${guide.id}/image`, { body });
                      toast("Picture uploaded", { description: "It appears here in a few seconds." });
                      void waitForImage(guide.id);
                    }}
                    onRemove={async () => {
                      await adminFetch(`/size-guides/${guide.id}/image`, { method: "DELETE" });
                      setImageKey(null);
                    }}
                  />
                ) : (
                  <DraftImagePicker label="Picture (optional)" emptyLabel="No picture" file={draftImage} onChange={setDraftImage} />
                )}
              </FieldGroup>
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-col gap-6 lg:sticky lg:top-20">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-3">
              <CardTitle>
                <h2>Preview</h2>
              </CardTitle>
              <ToggleGroup type="single" value={unit} onValueChange={(v) => v && setUnit(v as SizeUnit)} aria-label="Preview units" className="rounded-lg bg-surface p-1">
                <ToggleGroupItem value="cm" className="h-8 rounded-md px-2.5 data-[state=on]:bg-background data-[state=on]:text-brand data-[state=on]:shadow-sm">
                  cm
                </ToggleGroupItem>
                <ToggleGroupItem value="in" className="h-8 rounded-md px-2.5 data-[state=on]:bg-background data-[state=on]:text-brand data-[state=on]:shadow-sm">
                  inches
                </ToggleGroupItem>
              </ToggleGroup>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {preview.length ? (
                <div className="relative overflow-x-auto rounded-lg border">
                  <table className="w-full text-xs tabular-nums">
                    <thead className="bg-surface text-muted-foreground">
                      <tr>
                        <th scope="col" className="px-2.5 py-2 text-left font-semibold">
                          Size
                        </th>
                        {columns.map((c) => (
                          <th key={c.key} scope="col" className="px-2.5 py-2 text-right font-semibold">
                            {c.name || "–"}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {preview.map((r, i) => (
                        <tr key={`${r.size}-${i}`} className="border-t">
                          <th scope="row" className="px-2.5 py-2 text-left font-semibold">
                            {r.size}
                          </th>
                          {r.values.map((v, vi) => (
                            <td key={vi} className="px-2.5 py-2 text-right">
                              {formatMeasurement(v, unit)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">Add a size to see the preview.</p>
              )}
              {fitNote.trim() ? <p className="text-xs text-muted-foreground">{fitNote.trim()}</p> : null}
            </CardContent>
          </Card>

          {guide ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>Used by</h2>
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-1">
                {guide.usedBy.categories.length + guide.usedBy.products.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Not used yet.</p>
                ) : (
                  <ul className="divide-y text-sm">
                    {guide.usedBy.categories.map((c) => (
                      <li key={`c${c.id}`}>
                        <Link href={`/admin/categories/${c.id}`} className="block truncate py-2.5 font-medium text-brand underline-offset-4 hover:underline">
                          {c.parentName ? `${c.parentName} > ${c.name}` : c.name} (category)
                        </Link>
                      </li>
                    ))}
                    {guide.usedBy.products.map((p) => (
                      <li key={`p${p.id}`}>
                        <Link href={`/admin/products/${p.id}`} className="block truncate py-2.5 font-medium text-brand underline-offset-4 hover:underline">
                          {p.name} (product override)
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="border-t pt-3 text-xs text-muted-foreground">Assign from a category or product page.</p>
              </CardContent>
            </Card>
          ) : null}
        </div>
      </form>
    </>
  );
}
