"use client";

import Trash2 from "lucide-react/icons/trash-2";
import { useForm } from "@tanstack/react-form";
import Pencil from "lucide-react/icons/pencil";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormField } from "@/components/admin/form-field";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import Plus from "lucide-react/icons/plus";
import Tag from "lucide-react/icons/tag";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { FormSheet } from "@/components/admin/form-sheet";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { adminFetch } from "@/client/admin-api";
import type { brands } from "@/server/db/schema";
import { brandFormSchema } from "@/shared/catalog";
import { imageUrl } from "@/shared/images";
import { SingleImagePicker } from "./image-picker";
import { schemaValidator, useFormErrors } from "./use-form-errors";

type Brand = typeof brands.$inferSelect;

export function BrandManager({ brands: list }: { brands: Brand[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<Brand | "new" | null>(null);
  return (
    <>
      <div className="mb-4 flex justify-end">
        <Button onClick={() => setEditing("new")}>
          <Plus />
          Add brand
        </Button>
      </div>
      {list.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Tag />
            </EmptyMedia>
            <EmptyTitle>No brands yet</EmptyTitle>
            <EmptyDescription>Add one if you sell more than your own label.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="divide-y rounded-xl border bg-card px-4" aria-label="Brands">
          {list.map((b) => (
            <li key={b.id} className="flex items-center gap-3 py-3">
              <div className="flex h-12 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-card">
                {b.logoPath ? <img src={imageUrl(b.logoPath, 320)} alt="" width={80} height={48} loading="lazy" className="max-h-full max-w-full object-contain" /> : <span className="text-xs text-muted-foreground">No logo</span>}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{b.name}</p>
                <p className="truncate text-xs text-muted-foreground">/{b.slug}</p>
              </div>
              <Button variant="ghost" size="icon" onClick={() => setEditing(b)} aria-label={`Edit ${b.name}`}>
                <Pencil aria-hidden />
              </Button>
              <ConfirmDialog
                trigger={
                  <Button variant="ghost" size="icon" aria-label={`Delete ${b.name}`} className="text-muted-foreground hover:text-destructive">
                    <Trash2 />
                  </Button>
                }
                title={`Delete ${b.name}?`}
                description="This can't be undone. A brand that products still use can't be deleted."
                confirmLabel="Delete brand"
                pendingLabel="Deleting…"
                danger
                onConfirm={async () => {
                  await adminFetch(`/brands/${b.id}`, { method: "DELETE" });
                  toast.success(`${b.name} deleted`);
                  router.refresh();
                }}
              />
            </li>
          ))}
        </ul>
      )}
      {editing ? <BrandDialog key={editing === "new" ? "new" : editing.id} brand={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

function BrandDialog({ brand, onClose }: { brand: Brand | null; onClose: () => void }) {
  const router = useRouter();
  const errors = useFormErrors();
  const [logoPath, setLogoPath] = useState(brand?.logoPath ?? null);
  const form = useForm({
    defaultValues: { name: brand?.name ?? "", slug: brand?.slug ?? "" },
    validators: { onSubmit: schemaValidator(brandFormSchema) },
    onSubmit: async ({ value }) => {
      errors.reset();
      const body = { name: value.name, slug: value.slug.trim() || undefined };
      try {
        if (brand) await adminFetch(`/brands/${brand.id}`, { method: "PATCH", json: body });
        else await adminFetch("/brands", { json: body });
        toast.success(brand ? "Brand saved" : "Brand added");
        onClose();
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
    <FormSheet open onOpenChange={(open) => !open && onClose()} title={brand ? `Edit ${brand.name}` : "Add brand"}>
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
          {brand ? (
            <SingleImagePicker
              label="Logo"
              src={logoPath ? imageUrl(logoPath, 320) : null}
              onUpload={async (file) => {
                const body = new FormData();
                body.append("file", file);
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
            <p className="text-sm text-muted-foreground">You can add a logo after saving.</p>
          )}
          {errors.formError ? <p role="alert" className="text-sm text-destructive">{errors.formError}</p> : null}
          <form.Subscribe selector={(s) => s.isSubmitting}>
            {(isSubmitting) => (
              <Button type="submit" disabled={isSubmitting} className="w-full">
                {isSubmitting ? "Saving…" : brand ? "Save brand" : "Add brand"}
              </Button>
            )}
          </form.Subscribe>
        </FieldGroup>
        </form>
    </FormSheet>
  );
}
