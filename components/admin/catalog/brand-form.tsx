"use client";

import { useForm } from "@tanstack/react-form";
import Trash2 from "lucide-react/icons/trash-2";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { adminFetch } from "@/client/admin-api";
import { prepareUploadImage } from "@/client/image-webp";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { FormField } from "@/components/admin/form-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import type { brands } from "@/server/db/schema";
import { brandFormSchema } from "@/shared/catalog";
import { imageUrl } from "@/shared/images";
import { DraftImagePicker, SingleImagePicker } from "./image-picker";
import { schemaValidator, useFormErrors } from "./use-form-errors";

type Brand = typeof brands.$inferSelect;

export function DeleteBrandButton({ id, name }: { id: number; name: string }) {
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
      description="This can't be undone. A brand that products still use can't be deleted."
      confirmLabel="Delete brand"
      pendingLabel="Deleting…"
      danger
      onConfirm={async () => {
        await adminFetch(`/brands/${id}`, { method: "DELETE" });
        toast.success(`${name} deleted`);
        router.push("/admin/brands");
        router.refresh();
      }}
    />
  );
}

export function BrandForm({ brand }: { brand?: Brand }) {
  const router = useRouter();
  const errors = useFormErrors();
  const [logoPath, setLogoPath] = useState(brand?.logoPath ?? null);
  const [draftLogo, setDraftLogo] = useState<File | null>(null);

  const form = useForm({
    defaultValues: { name: brand?.name ?? "", slug: brand?.slug ?? "" },
    validators: { onSubmit: schemaValidator(brandFormSchema) },
    onSubmit: async ({ value }) => {
      errors.reset();
      const body = { name: value.name, slug: value.slug.trim() || undefined };
      try {
        if (brand) {
          await adminFetch(`/brands/${brand.id}`, { method: "PATCH", json: body });
          toast.success("Brand saved");
        } else {
          const created = await adminFetch<{ id: number }>("/brands", { json: body });
          if (draftLogo) {
            const fd = new FormData();
            fd.append("file", await prepareUploadImage(draftLogo, { maxWidth: 320 }));
            try {
              await adminFetch(`/brands/${created.id}/logo`, { body: fd });
              toast.success("Brand added with logo", { description: "The logo will appear in a few seconds." });
            } catch (uploadErr) {
              toast.warning("Brand added, but logo upload failed", { description: (uploadErr as Error).message });
            }
          } else {
            toast.success("Brand added");
          }
        }
        router.push("/admin/brands");
        router.refresh();
      } catch (e) {
        errors.fromError(e);
      }
    },
  });

  async function waitForLogo() {
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      const { brands: all } = await adminFetch<{ brands: Brand[] }>("/brands");
      const found = all.find((b) => b.id === brand!.id);
      if (found?.logoPath && found.logoPath !== logoPath) {
        setLogoPath(found.logoPath);
        router.refresh();
        return;
      }
    }
  }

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
                  <FormField id="brand-name" label="Name" errors={errors.errorsFor("name", field.state.meta.errors)}>
                    <Input id="brand-name" autoComplete="off" value={field.state.value} onBlur={field.handleBlur} onChange={(e) => field.handleChange(e.target.value)} />
                  </FormField>
                )}
              </form.Field>
              <form.Field name="slug">
                {(field) => (
                  <FormField id="brand-slug" label="URL name" hint="Leave empty to make one from the name." errors={errors.errorsFor("slug", field.state.meta.errors)}>
                    <Input id="brand-slug" autoComplete="off" autoCapitalize="none" value={field.state.value} onChange={(e) => field.handleChange(e.target.value)} />
                  </FormField>
                )}
              </form.Field>
            </div>

            {brand ? (
              <SingleImagePicker
                label="Logo"
                emptyLabel="No logo"
                src={logoPath ? imageUrl(logoPath, 320) : null}
                onUpload={async (file) => {
                  const body = new FormData();
                  body.append("file", await prepareUploadImage(file, { maxWidth: 320 }));
                  await adminFetch(`/brands/${brand.id}/logo`, { body });
                  toast("Logo uploaded", { description: "It appears here in a few seconds." });
                  void waitForLogo();
                }}
                onRemove={async () => {
                  await adminFetch(`/brands/${brand.id}/logo`, { method: "DELETE" });
                  setLogoPath(null);
                  router.refresh();
                }}
              />
            ) : (
              <DraftImagePicker label="Logo (optional)" emptyLabel="No logo" file={draftLogo} onChange={setDraftLogo} />
            )}
          </FieldGroup>
        </CardContent>
      </Card>

      <div className="sticky bottom-0 z-20 -mx-4 bg-card shadow-card px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:bottom-4 md:mx-0 md:rounded-xl">
        <div className="flex items-center justify-between gap-3">
          <p role={errors.formError ? "alert" : undefined} className={errors.formError ? "text-sm text-destructive" : "hidden text-sm text-muted-foreground sm:block"}>
            {errors.formError ?? (brand ? "Changes are kept only after you save." : "Pick an optional logo and save.")}
          </p>
          <div className="ms-auto flex items-center gap-2">
            <Button type="button" variant="outline" asChild>
              <Link href="/admin/brands">Cancel</Link>
            </Button>
            <form.Subscribe selector={(s) => s.isSubmitting}>
              {(isSubmitting) => (
                <Button type="submit" disabled={isSubmitting}>
                  {isSubmitting ? <Spinner /> : null}
                  {isSubmitting ? "Saving…" : brand ? "Save brand" : "Add brand"}
                </Button>
              )}
            </form.Subscribe>
          </div>
        </div>
      </div>
    </form>
  );
}
