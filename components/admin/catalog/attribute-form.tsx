"use client";

import { useForm } from "@tanstack/react-form";
import Trash2 from "lucide-react/icons/trash-2";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { adminFetch } from "@/client/admin-api";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { OptionSelect } from "@/components/admin/fields";
import { FormField } from "@/components/admin/form-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import type { AttributeWithValues } from "@/server/services/taxonomy";
import { attributeFormSchema, attributeValueInputSchema, type AttributeKind } from "@/shared/catalog";
import { schemaValidator, useFormErrors } from "./use-form-errors";

type Value = AttributeWithValues["values"][number];

const kindOptions = [
  { value: "size", label: "Size" },
  { value: "color", label: "Colour (with a swatch)" },
  { value: "other", label: "Other (e.g. Fit, Material)" },
];

export function DeleteAttributeButton({ id, name }: { id: number; name: string }) {
  const router = useRouter();
  return (
    <ConfirmDialog
      trigger={
        <Button type="button" variant="outline" className="text-destructive hover:text-destructive">
          <Trash2 aria-hidden />
          Delete
        </Button>
      }
      title={`Delete ${name}?`}
      description="This removes the option type and all its values. It can't be deleted while products use it."
      confirmLabel={`Delete ${name}`}
      pendingLabel="Deleting…"
      danger
      onConfirm={async () => {
        await adminFetch(`/attributes/${id}`, { method: "DELETE" });
        toast.success(`${name} deleted`);
        router.push("/admin/attributes");
        router.refresh();
      }}
    />
  );
}

export function AttributeForm({ attribute }: { attribute?: AttributeWithValues }) {
  const router = useRouter();
  const errors = useFormErrors();

  const form = useForm({
    defaultValues: {
      name: attribute?.name ?? "",
      slug: attribute?.slug ?? "",
      kind: (attribute?.kind ?? "other") as AttributeKind,
    },
    validators: { onSubmit: schemaValidator(attributeFormSchema) },
    onSubmit: async ({ value }) => {
      errors.reset();
      const body = { ...value, slug: value.slug.trim() || undefined };
      try {
        if (attribute) {
          await adminFetch(`/attributes/${attribute.id}`, { method: "PATCH", json: body });
          toast.success("Option type saved");
        } else {
          await adminFetch("/attributes", { json: body });
          toast.success(`${value.name} added`);
        }
        router.push("/admin/attributes");
        router.refresh();
      } catch (e) {
        errors.fromError(e);
      }
    },
  });

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void form.handleSubmit();
      }}
      className="flex flex-col gap-6"
    >
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Details</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              <form.Field name="name">
                {(field) => (
                  <FormField id="attr-name" label="Name" hint="Shoppers see this, e.g. Size or Colour." errors={errors.errorsFor("name", field.state.meta.errors)}>
                    <Input id="attr-name" autoComplete="off" value={field.state.value} onChange={(e) => field.handleChange(e.target.value)} />
                  </FormField>
                )}
              </form.Field>
              <form.Field name="kind">
                {(field) => (
                  <OptionSelect
                    id="sel-type"
                    label="Type"
                    options={kindOptions}
                    value={field.state.value}
                    onValueChange={(v) => v && field.handleChange(v as AttributeKind)}
                  />
                )}
              </form.Field>
            </div>
          </FieldGroup>
        </CardContent>
      </Card>

      <div className="sticky bottom-0 z-20 -mx-4 border-t bg-background/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur md:bottom-4 md:mx-0 md:rounded-xl md:border md:shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <p role={errors.formError ? "alert" : undefined} className={errors.formError ? "text-sm text-destructive" : "hidden text-sm text-muted-foreground sm:block"}>
            {errors.formError ?? (attribute ? "Changes are kept only after you save." : "Add the option type, then add its values.")}
          </p>
          <div className="ms-auto flex items-center gap-2">
            <Button type="button" variant="outline" asChild>
              <Link href="/admin/attributes">Cancel</Link>
            </Button>
            <form.Subscribe selector={(s) => s.isSubmitting}>
              {(isSubmitting) => (
                <Button type="submit" disabled={isSubmitting}>
                  {isSubmitting ? <Spinner /> : null}
                  {isSubmitting ? "Saving…" : attribute ? "Save changes" : "Add option type"}
                </Button>
              )}
            </form.Subscribe>
          </div>
        </div>
      </div>
    </form>
  );
}

export function DeleteAttributeValueButton({ attributeId, valueId, label }: { attributeId: number; valueId: number; label: string }) {
  const router = useRouter();
  return (
    <ConfirmDialog
      trigger={
        <Button type="button" variant="outline" className="text-destructive hover:text-destructive">
          <Trash2 aria-hidden />
          Delete
        </Button>
      }
      title={`Delete ${label}?`}
      description="It can't be deleted while product variants use it."
      confirmLabel="Delete"
      pendingLabel="Deleting…"
      danger
      onConfirm={async () => {
        await adminFetch(`/attributes/${attributeId}/values/${valueId}`, { method: "DELETE" });
        toast.success(`${label} deleted`);
        router.push("/admin/attributes");
        router.refresh();
      }}
    />
  );
}

export function AttributeValueForm({ attribute, value }: { attribute: AttributeWithValues; value: Value }) {
  const router = useRouter();
  const errors = useFormErrors();
  const isColour = attribute.kind === "color";

  const form = useForm({
    defaultValues: {
      value: value.value,
      colorHex: value.colorHex ?? (isColour ? "#000000" : null),
      sortOrder: value.sortOrder,
    },
    validators: { onSubmit: schemaValidator(attributeValueInputSchema) },
    onSubmit: async ({ value: v }) => {
      errors.reset();
      try {
        await adminFetch(`/attributes/${attribute.id}/values/${value.id}`, { method: "PATCH", json: v });
        toast.success("Option saved");
        router.push("/admin/attributes");
        router.refresh();
      } catch (e) {
        errors.fromError(e);
      }
    },
  });

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void form.handleSubmit();
      }}
      className="flex flex-col gap-6"
    >
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Details</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <div className={isColour ? "grid gap-4 sm:grid-cols-2" : "flex flex-col gap-4"}>
              <form.Field name="value">
                {(field) => (
                  <FormField
                    id="val-name"
                    label="Name"
                    hint={attribute.kind === "size" ? "e.g. M, L, 32" : isColour ? "e.g. Black, Navy" : undefined}
                    errors={errors.errorsFor("value", field.state.meta.errors)}
                  >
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
            </div>
          </FieldGroup>
        </CardContent>
      </Card>

      <div className="sticky bottom-0 z-20 -mx-4 border-t bg-background/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur md:bottom-4 md:mx-0 md:rounded-xl md:border md:shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <p role={errors.formError ? "alert" : undefined} className={errors.formError ? "text-sm text-destructive" : "hidden text-sm text-muted-foreground sm:block"}>
            {errors.formError ?? "Changes are kept only after you save."}
          </p>
          <div className="ms-auto flex items-center gap-2">
            <Button type="button" variant="outline" asChild>
              <Link href="/admin/attributes">Cancel</Link>
            </Button>
            <form.Subscribe selector={(s) => s.isSubmitting}>
              {(isSubmitting) => (
                <Button type="submit" disabled={isSubmitting}>
                  {isSubmitting ? <Spinner /> : null}
                  {isSubmitting ? "Saving…" : "Save changes"}
                </Button>
              )}
            </form.Subscribe>
          </div>
        </div>
      </div>
    </form>
  );
}
