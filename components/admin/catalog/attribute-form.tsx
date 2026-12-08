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
import { attributeFormSchema, type AttributeKind } from "@/shared/catalog";
import { AttributeUsageCard, AttributeValuesCard } from "./attribute-values-editor";
import { schemaValidator, useFormErrors } from "./use-form-errors";

// FR-A2.6: add / edit an option type. Edit shows Details, the Values list and
// "Where it's used" (Stitch "Admin Edit Colour (Dark)"). Details save with the
// bottom bar; value changes save straight away.

const kindOptions = [
  { value: "size", label: "Size" },
  { value: "color", label: "Colour with a swatch" },
  { value: "other", label: "Other (e.g. Fit, Material)" },
];

const FORM_ID = "attribute-details-form";

export function DeleteAttributeButton({ id, name, inUse }: { id: number; name: string; inUse: boolean }) {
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
      description={
        inUse
          ? `Products use ${name}, so it can't be deleted. Remove it from those products first.`
          : "This removes the option type and all its values."
      }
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
          router.refresh();
        } else {
          // Straight on to its page, where its values are added.
          const created = await adminFetch<{ id: number }>("/attributes", { json: body });
          toast.success(`${value.name} added. Now add its values.`);
          router.push(`/admin/attributes/${created.id}`);
        }
      } catch (e) {
        errors.fromError(e);
      }
    },
  });

  const details = (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Details</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form
          id={FORM_ID}
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void form.handleSubmit();
          }}
        >
          <FieldGroup>
            <form.Field name="name">
              {(field) => (
                <FormField id="attr-name" label="Name" hint="Shoppers see this on the product page, e.g. Size or Colour." errors={errors.errorsFor("name", field.state.meta.errors)}>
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
            <form.Field name="slug">
              {(field) => (
                <FormField
                  id="attr-slug"
                  label="URL name"
                  hint={`Used in shop filters, e.g. ?${field.state.value || "color"}=${attribute?.values[0]?.slug ?? "navy"}. Leave empty to make one from the name.`}
                  errors={errors.errorsFor("slug", field.state.meta.errors)}
                >
                  <Input id="attr-slug" autoComplete="off" value={field.state.value} onChange={(e) => field.handleChange(e.target.value)} />
                </FormField>
              )}
            </form.Field>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );

  return (
    <div className="flex flex-col gap-6">
      {attribute ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="flex min-w-0 flex-col gap-6 lg:col-span-8">
            {details}
            <AttributeValuesCard attribute={attribute} />
          </div>
          <aside className="min-w-0 lg:col-span-4">
            <AttributeUsageCard attribute={attribute} />
          </aside>
        </div>
      ) : (
        details
      )}

      <div className="sticky bottom-0 z-20 -mx-4 border-t bg-background/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur md:bottom-4 md:mx-0 md:rounded-xl md:border">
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
                <Button type="submit" form={FORM_ID} disabled={isSubmitting}>
                  {isSubmitting ? <Spinner /> : null}
                  {isSubmitting ? "Saving…" : attribute ? "Save changes" : "Add option type"}
                </Button>
              )}
            </form.Subscribe>
          </div>
        </div>
      </div>
    </div>
  );
}
