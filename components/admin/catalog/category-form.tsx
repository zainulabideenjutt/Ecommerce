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
import { OptionSelect, SwitchField } from "@/components/admin/fields";
import { FormField } from "@/components/admin/form-field";
import { SearchResultPreview } from "@/components/admin/seo-preview";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { t } from "@/i18n";
import type { CategoryRow, CategoryTreeNode } from "@/server/services/taxonomy";
import { categoryFormSchema } from "@/shared/catalog";
import { imageUrl } from "@/shared/images";
import { slugify } from "@/shared/slug";
import { DraftImagePicker, SingleImagePicker } from "./image-picker";
import { schemaValidator, useFormErrors } from "./use-form-errors";

export function DeleteCategoryButton({ id, name }: { id: number; name: string }) {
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
      description="This can't be undone. Categories with products or sub-categories can't be deleted; hide them instead."
      confirmLabel="Delete category"
      pendingLabel="Deleting…"
      danger
      onConfirm={async () => {
        await adminFetch(`/categories/${id}`, { method: "DELETE" });
        toast.success(`${name} deleted`);
        router.push("/admin/categories");
        router.refresh();
      }}
    />
  );
}

export function CategoryForm({
  category,
  host,
  defaultParentId = null,
  tree,
  sizeGuides = [],
}: {
  category?: CategoryRow;
  /** The site's host, for the search result preview. */
  host: string;
  defaultParentId?: number | null;
  tree: CategoryTreeNode[];
  /** FR-A2.7: guides to pick from. */
  sizeGuides?: { id: number; name: string }[];
}) {
  const router = useRouter();
  const errors = useFormErrors();
  const [imagePath, setImagePath] = useState(category?.imagePath ?? null);
  const [draftFile, setDraftFile] = useState<File | null>(null);
  const hasChildren = category ? tree.some((p) => p.id === category.id && p.children.length > 0) : false;
  const parentOptions = [
    { value: "none", label: "None, this is a main category" },
    ...tree.filter((p) => p.id !== category?.id).map((p) => ({ value: String(p.id), label: p.name })),
  ];

  const form = useForm({
    defaultValues: {
      name: category?.name ?? "",
      slug: category?.slug ?? "",
      parentId: category ? category.parentId : defaultParentId,
      sizeGuideId: category?.sizeGuideId ?? null,
      isActive: category?.isActive ?? true,
      sortOrder: category?.sortOrder ?? 0,
      metaTitle: category?.metaTitle ?? "",
      metaDescription: category?.metaDescription ?? "",
    },
    validators: { onSubmit: schemaValidator(categoryFormSchema) },
    onSubmit: async ({ value }) => {
      errors.reset();
      const body = { ...value, slug: value.slug.trim() || undefined };
      try {
        if (category) {
          await adminFetch(`/categories/${category.id}`, { method: "PATCH", json: body });
          toast.success("Category saved");
        } else {
          const created = await adminFetch<{ id: number }>("/categories", { json: body });
          if (draftFile) {
            const fd = new FormData();
            fd.append("file", await prepareUploadImage(draftFile, { maxWidth: 640 }));
            try {
              await adminFetch(`/categories/${created.id}/image`, { body: fd });
              toast.success("Category added with photo", { description: "The photo will appear in a few seconds." });
            } catch (uploadErr) {
              toast.warning("Category added, but photo upload failed", { description: (uploadErr as Error).message });
            }
          } else {
            toast.success("Category added");
          }
        }
        router.push("/admin/categories");
        router.refresh();
      } catch (e) {
        errors.fromError(e);
      }
    },
  });

  async function refreshImage() {
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      const { categories } = await adminFetch<{ categories: CategoryTreeNode[] }>("/categories");
      const found = categories.flatMap((c) => [c, ...c.children]).find((c) => c.id === category!.id);
      if (found?.imagePath && found.imagePath !== imagePath) {
        setImagePath(found.imagePath);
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
                  <FormField id="cat-name" label="Name" errors={errors.errorsFor("name", field.state.meta.errors)}>
                    <Input id="cat-name" autoComplete="off" value={field.state.value} onBlur={field.handleBlur} onChange={(e) => field.handleChange(e.target.value)} />
                  </FormField>
                )}
              </form.Field>
              <form.Field name="slug">
                {(field) => (
                  <FormField id="cat-slug" label="URL name" hint="Leave empty to make one from the name." errors={errors.errorsFor("slug", field.state.meta.errors)}>
                    <Input id="cat-slug" autoComplete="off" autoCapitalize="none" placeholder="e.g. mens-tracksuits" value={field.state.value} onBlur={field.handleBlur} onChange={(e) => field.handleChange(e.target.value)} />
                  </FormField>
                )}
              </form.Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              {hasChildren ? null : (
                <form.Field name="parentId">
                  {(field) => (
                    <div className="flex flex-col gap-1.5">
                      <OptionSelect
                        id="sel-inside"
                        label="Inside"
                        options={parentOptions}
                        value={field.state.value === null ? "none" : String(field.state.value)}
                        onValueChange={(v) => field.handleChange(!v || v === "none" ? null : Number(v))}
                      />
                      {errors.errorsFor("parentId").length ? <p role="alert" className="text-sm text-destructive">{String(errors.errorsFor("parentId")[0])}</p> : null}
                    </div>
                  )}
                </form.Field>
              )}
              <form.Field name="sortOrder">
                {(field) => (
                  <FormField id="cat-sort" label="Position" hint="Lower numbers show first." errors={errors.errorsFor("sortOrder", field.state.meta.errors)}>
                    <Input id="cat-sort" inputMode="numeric" value={String(field.state.value)} onChange={(e) => field.handleChange(Number(e.target.value.replace(/\D/g, "") || 0))} />
                  </FormField>
                )}
              </form.Field>
            </div>

            <form.Field name="sizeGuideId">
              {(field) => (
                <OptionSelect
                  id="sel-size-guide"
                  label="Size guide"
                  hint={
                    <>
                      Its products show this under &quot;Size guide&quot;. Sub-categories use it unless they have their own.{" "}
                      <Link href="/admin/attributes?tab=size-guides" className="text-brand underline-offset-4 hover:underline">
                        Manage size guides
                      </Link>
                    </>
                  }
                  options={[
                    { value: "none", label: field.form.state.values.parentId ? "None (use the parent category's)" : "None" },
                    ...sizeGuides.map((g) => ({ value: String(g.id), label: g.name })),
                  ]}
                  value={field.state.value == null ? "none" : String(field.state.value)}
                  onValueChange={(v) => field.handleChange(!v || v === "none" ? null : Number(v))}
                />
              )}
            </form.Field>

            <form.Field name="isActive">
              {(field) => <SwitchField id="sw-active" label="Show in the shop" hint="Turn off to hide it without deleting." checked={field.state.value} onCheckedChange={field.handleChange} />}
            </form.Field>

            {category ? (
              <SingleImagePicker
                label="Photo"
                src={imagePath ? imageUrl(imagePath, 320) : null}
                onUpload={async (file) => {
                  const body = new FormData();
                  body.append("file", await prepareUploadImage(file, { maxWidth: 640 }));
                  await adminFetch(`/categories/${category.id}/image`, { body });
                  toast("Photo uploaded", { description: "It appears here in a few seconds." });
                  void refreshImage();
                }}
                onRemove={async () => {
                  await adminFetch(`/categories/${category.id}/image`, { method: "DELETE" });
                  setImagePath(null);
                  router.refresh();
                }}
              />
            ) : (
              <DraftImagePicker label="Photo (optional)" file={draftFile} onChange={setDraftFile} />
            )}
          </FieldGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Search engine listing</h2>
          </CardTitle>
          <CardDescription>Optional. Leave empty to use the category name.</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              <form.Field name="metaTitle">
                {(field) => (
                  <FormField id="cat-mt" label="Title" errors={errors.errorsFor("metaTitle", field.state.meta.errors)}>
                    <Input id="cat-mt" maxLength={70} value={field.state.value ?? ""} onChange={(e) => field.handleChange(e.target.value)} />
                  </FormField>
                )}
              </form.Field>
              <form.Field name="metaDescription">
                {(field) => (
                  <FormField id="cat-md" label="Description" errors={errors.errorsFor("metaDescription", field.state.meta.errors)}>
                    <Input id="cat-md" maxLength={170} value={field.state.value ?? ""} onChange={(e) => field.handleChange(e.target.value)} />
                  </FormField>
                )}
              </form.Field>
            </div>
          </FieldGroup>
        </CardContent>
      </Card>

      <form.Subscribe selector={(s) => s.values}>
        {(values) => (
          <SearchResultPreview
            listing={{
              host,
              path: [slugify(values.slug || values.name) || "category"],
              title: values.metaTitle?.trim() || values.name.trim() || "Category name",
              description: values.metaDescription?.trim() || t("store.tagline"),
            }}
          />
        )}
      </form.Subscribe>

      <div className="sticky bottom-0 z-20 -mx-4 bg-card shadow-card px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:bottom-4 md:mx-0 md:rounded-xl">
        <div className="flex items-center justify-between gap-3">
          <p role={errors.formError ? "alert" : undefined} className={errors.formError ? "text-sm text-destructive" : "hidden text-sm text-muted-foreground sm:block"}>
            {errors.formError ?? (category ? "Changes are kept only after you save." : "Pick an optional photo and save.")}
          </p>
          <div className="ms-auto flex items-center gap-2">
            <Button type="button" variant="outline" asChild>
              <Link href="/admin/categories">Cancel</Link>
            </Button>
            <form.Subscribe selector={(s) => s.isSubmitting}>
              {(isSubmitting) => (
                <Button type="submit" disabled={isSubmitting}>
                  {isSubmitting ? <Spinner /> : null}
                  {isSubmitting ? "Saving…" : category ? "Save category" : "Add category"}
                </Button>
              )}
            </form.Subscribe>
          </div>
        </div>
      </div>
    </form>
  );
}
