"use client";

import Trash2 from "lucide-react/icons/trash-2";
import { useForm } from "@tanstack/react-form";
import Plus from "lucide-react/icons/plus";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { OptionSelect } from "@/components/admin/fields";
import { FormField } from "@/components/admin/form-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import Ruler from "lucide-react/icons/ruler";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { FormSheet } from "@/components/admin/form-sheet";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { adminFetch } from "@/client/admin-api";
import type { AttributeWithValues } from "@/server/services/taxonomy";
import { attributeFormSchema, attributeValueInputSchema, type AttributeKind } from "@/shared/catalog";
import { schemaValidator, useFormErrors } from "./use-form-errors";

type Value = AttributeWithValues["values"][number];
type Editing =
  | { kind: "attribute"; attribute: AttributeWithValues | null }
  | { kind: "value"; attribute: AttributeWithValues; value: Value | null };

const kindOptions = [
  { value: "size", label: "Size" },
  { value: "color", label: "Colour (with a swatch)" },
  { value: "other", label: "Other (e.g. Fit, Material)" },
];

export function AttributeManager({ attributes }: { attributes: AttributeWithValues[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<Editing | null>(null);
  return (
    <>
      <div className="mb-4 flex justify-end">
        <Button variant="outline" onClick={() => setEditing({ kind: "attribute", attribute: null })}>
          <Plus />
          Add option type
        </Button>
      </div>
      <div className="flex flex-col gap-4">
        {attributes.map((a) => (
          <section key={a.id} aria-labelledby={`attr-${a.id}`} className="rounded-xl border bg-card p-4 shadow-xs sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id={`attr-${a.id}`} className="flex items-center gap-2 font-semibold">
                {a.name}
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
                <Button variant="ghost" onClick={() => setEditing({ kind: "attribute", attribute: a })}>
                  Rename
                </Button>
                <ConfirmDialog
                  trigger={
                  <Button variant="ghost" size="icon" aria-label={`Delete ${a.name}`} className="text-muted-foreground hover:text-destructive">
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
                  <button
                    type="button"
                    onClick={() => setEditing({ kind: "value", attribute: a, value: v })}
                    aria-label={`Edit ${v.value}`}
                    className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg border bg-background px-3 text-sm transition-colors hover:bg-muted lg:min-h-8 lg:min-w-8"
                  >
                    {v.colorHex ? <span aria-hidden className="size-4 rounded-full ring-1 ring-foreground/15 ring-inset" style={{ backgroundColor: v.colorHex }} /> : null}
                    {v.value}
                  </button>
                </li>
              ))}
            </ul>
            <QuickAddValue attribute={a} />
          </section>
        ))}
        {attributes.length === 0 ? (
          <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Ruler />
            </EmptyMedia>
            <EmptyTitle>No option types yet</EmptyTitle>
            <EmptyDescription>Add Size and Colour to start.</EmptyDescription>
          </EmptyHeader>
        </Empty>
        ) : null}
      </div>
      {editing?.kind === "attribute" ? <AttributeDialog key={editing.attribute?.id ?? "new"} attribute={editing.attribute} onClose={() => setEditing(null)} /> : null}
      {editing?.kind === "value" ? <ValueDialog key={`${editing.attribute.id}-${editing.value?.id ?? "new"}`} attribute={editing.attribute} value={editing.value} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

function AttributeDialog({ attribute, onClose }: { attribute: AttributeWithValues | null; onClose: () => void }) {
  const router = useRouter();
  const errors = useFormErrors();
  const form = useForm({
    defaultValues: { name: attribute?.name ?? "", slug: attribute?.slug ?? "", kind: (attribute?.kind ?? "other") as AttributeKind },
    validators: { onSubmit: schemaValidator(attributeFormSchema) },
    onSubmit: async ({ value }) => {
      errors.reset();
      const body = { ...value, slug: value.slug.trim() || undefined };
      try {
        if (attribute) await adminFetch(`/attributes/${attribute.id}`, { method: "PATCH", json: body });
        else await adminFetch("/attributes", { json: body });
        toast.success(attribute ? "Saved" : `${value.name} added`);
        onClose();
        router.refresh();
      } catch (e) {
        errors.fromError(e);
      }
    },
  });
  return (
    <FormSheet open onOpenChange={(open) => !open && onClose()} title={attribute ? `Rename ${attribute.name}` : "Add option type"}>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void form.handleSubmit();
          }}
        >
        <FieldGroup>
          <form.Field name="name">
            {(field) => (
              <FormField id="attr-name" label="Name" hint="Shoppers see this, e.g. Size or Colour." errors={errors.errorsFor("name", field.state.meta.errors)}>
                <Input id="attr-name" autoComplete="off" value={field.state.value} onChange={(e) => field.handleChange(e.target.value)} />
              </FormField>
            )}
          </form.Field>
          <form.Field name="kind">
            {(field) => <OptionSelect id="sel-type" label="Type" options={kindOptions} value={field.state.value} onValueChange={(v) => v && field.handleChange(v as AttributeKind)} />}
          </form.Field>
          {errors.formError ? <p role="alert" className="text-sm text-destructive">{errors.formError}</p> : null}
          <form.Subscribe selector={(s) => s.isSubmitting}>
            {(isSubmitting) => (
              <Button type="submit" disabled={isSubmitting} className="w-full">
                {isSubmitting ? "Saving…" : attribute ? "Save" : "Add option type"}
              </Button>
            )}
          </form.Subscribe>
        </FieldGroup>
        </form>
    </FormSheet>
  );
}

// Inline add: type a size (or pick a colour) and press Enter — no panel needed.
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

function ValueDialog({ attribute, value, onClose }: { attribute: AttributeWithValues; value: Value | null; onClose: () => void }) {
  const router = useRouter();
  const errors = useFormErrors();
  const isColour = attribute.kind === "color";
  const form = useForm({
    defaultValues: { value: value?.value ?? "", colorHex: value?.colorHex ?? (isColour ? "#000000" : null), sortOrder: value?.sortOrder ?? attribute.values.length },
    validators: { onSubmit: schemaValidator(attributeValueInputSchema) },
    onSubmit: async ({ value: v }) => {
      errors.reset();
      try {
        if (value) await adminFetch(`/attributes/${attribute.id}/values/${value.id}`, { method: "PATCH", json: v });
        else await adminFetch(`/attributes/${attribute.id}/values`, { json: v });
        toast.success(value ? "Saved" : `${v.value} added`);
        onClose();
        router.refresh();
      } catch (e) {
        errors.fromError(e);
      }
    },
  });
  return (
    <FormSheet open onOpenChange={(open) => !open && onClose()} title={value ? `Edit ${value.value}` : `Add to ${attribute.name}`}>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void form.handleSubmit();
          }}
        >
        <FieldGroup>
          <form.Field name="value">
            {(field) => (
              <FormField id="val-name" label="Name" hint={attribute.kind === "size" ? "e.g. M, L, 32" : isColour ? "e.g. Black, Navy" : undefined} errors={errors.errorsFor("value", field.state.meta.errors)}>
                <Input id="val-name" autoComplete="off" value={field.state.value} onChange={(e) => field.handleChange(e.target.value)} />
              </FormField>
            )}
          </form.Field>
          {isColour ? (
            <form.Field name="colorHex">
              {(field) => (
                <FormField id="val-hex" label="Swatch colour" hint="A hex code like #1F2A44." errors={errors.errorsFor("colorHex", field.state.meta.errors)}>
                  <div className="flex items-center gap-3">
                    <input
                      type="color"
                      aria-label="Pick a swatch colour"
                      value={/^#[0-9a-f]{6}$/i.test(field.state.value ?? "") ? field.state.value! : "#000000"}
                      onChange={(e) => field.handleChange(e.target.value.toUpperCase())}
                      className="size-11 shrink-0 cursor-pointer rounded-lg border bg-background p-1 lg:size-9"
                    />
                    <Input id="val-hex" autoComplete="off" autoCapitalize="none" value={field.state.value ?? ""} onChange={(e) => field.handleChange(e.target.value)} />
                  </div>
                </FormField>
              )}
            </form.Field>
          ) : null}
          {errors.formError ? <p role="alert" className="text-sm text-destructive">{errors.formError}</p> : null}
          <form.Subscribe selector={(s) => s.isSubmitting}>
            {(isSubmitting) => (
              <Button type="submit" disabled={isSubmitting} className="w-full">
                {isSubmitting ? "Saving…" : value ? "Save" : "Add"}
              </Button>
            )}
          </form.Subscribe>
          {value ? (
            <ConfirmDialog
              trigger={
                <Button type="button" variant="outline" className="w-full text-destructive hover:text-destructive">
                  <Trash2 />
                  Delete {value.value}
                </Button>
              }
              title={`Delete ${value.value}?`}
              description="It can't be deleted while product variants use it."
              confirmLabel="Delete"
              pendingLabel="Deleting…"
              danger
              onConfirm={async () => {
                await adminFetch(`/attributes/${attribute.id}/values/${value.id}`, { method: "DELETE" });
                toast.success(`${value.value} deleted`);
                onClose();
                router.refresh();
              }}
            />
          ) : null}
        </FieldGroup>
        </form>
    </FormSheet>
  );
}
