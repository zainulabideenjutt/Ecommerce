"use client";

import Trash2 from "lucide-react/icons/trash-2";
import { useForm } from "@tanstack/react-form";
import Pencil from "lucide-react/icons/pencil";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { OptionSelect, SwitchField } from "@/components/admin/fields";
import { FormField } from "@/components/admin/form-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import FolderTree from "lucide-react/icons/folder-tree";
import Plus from "lucide-react/icons/plus";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { FormSheet } from "@/components/admin/form-sheet";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { adminFetch } from "@/client/admin-api";
import type { CategoryRow, CategoryTreeNode } from "@/server/services/taxonomy";
import { categoryFormSchema } from "@/shared/catalog";
import { imageUrl } from "@/shared/images";
import { SingleImagePicker } from "./image-picker";
import { schemaValidator, useFormErrors } from "./use-form-errors";

type Editing = { mode: "new"; parentId: number | null } | { mode: "edit"; category: CategoryRow };

function Thumb({ path, size = 48 }: { path: string | null; size?: number }) {
  return (
    <div className="shrink-0 overflow-hidden rounded-lg border bg-muted" style={{ width: size, height: size }}>
      {path ? <img src={imageUrl(path, 320)} alt="" width={size} height={size} loading="lazy" className="size-full object-cover" /> : null}
    </div>
  );
}

function Row({ category, sub, onEdit, onAddSub }: { category: CategoryRow; sub?: boolean; onEdit: () => void; onAddSub?: () => void }) {
  const router = useRouter();
  return (
    <div className={sub ? "flex flex-wrap items-center gap-x-3 gap-y-1 py-3 ps-6 sm:ps-14" : "flex flex-wrap items-center gap-x-3 gap-y-1 py-3"}>
      <Thumb path={category.imagePath} size={sub ? 40 : 48} />
      <div className="min-w-0 flex-1 basis-40">
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
          {category.name}
          {!category.isActive ? <Badge variant="outline">Hidden</Badge> : null}
        </p>
        <p className="truncate text-xs text-muted-foreground">
          /{category.slug} · {category.productCount} {category.productCount === 1 ? "product" : "products"}
        </p>
      </div>
      <div className="ms-auto flex shrink-0 items-center gap-1">
        {onAddSub ? (
          <Button variant="ghost" onClick={onAddSub}>
            <Plus />
            Sub-category
          </Button>
        ) : null}
        <Button variant="ghost" size="icon" onClick={onEdit} aria-label={`Edit ${category.name}`}>
          <Pencil aria-hidden />
        </Button>
        <ConfirmDialog
          trigger={
                  <Button variant="ghost" size="icon" aria-label={`Delete ${category.name}`} className="text-muted-foreground hover:text-destructive">
                    <Trash2 />
                  </Button>
                }
          title={`Delete ${category.name}?`}
          description="This can't be undone. Categories with products or sub-categories can't be deleted; hide them instead."
          confirmLabel="Delete category"
          pendingLabel="Deleting…"
          danger
          onConfirm={async () => {
            await adminFetch(`/categories/${category.id}`, { method: "DELETE" });
            toast.success(`${category.name} deleted`);
            router.refresh();
          }}
        />
      </div>
    </div>
  );
}

export function CategoryManager({ tree }: { tree: CategoryTreeNode[] }) {
  const [editing, setEditing] = useState<Editing | null>(null);
  return (
    <>
      <div className="mb-4 flex justify-end">
        <Button onClick={() => setEditing({ mode: "new", parentId: null })}>
          <Plus />
          Add category
        </Button>
      </div>
      {tree.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FolderTree />
            </EmptyMedia>
            <EmptyTitle>No categories yet</EmptyTitle>
            <EmptyDescription>Add your first one, like “Men” or “Tracksuits”.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="divide-y rounded-xl border bg-card px-4" aria-label="Categories">
          {tree.map((parent) => (
            <li key={parent.id}>
              <Row category={parent} onEdit={() => setEditing({ mode: "edit", category: parent })} onAddSub={() => setEditing({ mode: "new", parentId: parent.id })} />
              {parent.children.length ? (
                <ul aria-label={`Sub-categories of ${parent.name}`} className="divide-y border-t">
                  {parent.children.map((child) => (
                    <li key={child.id}>
                      <Row category={child} sub onEdit={() => setEditing({ mode: "edit", category: child })} />
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {editing ? <CategoryDialog key={editing.mode === "edit" ? editing.category.id : `new-${editing.parentId}`} editing={editing} tree={tree} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

function CategoryDialog({ editing, tree, onClose }: { editing: Editing; tree: CategoryTreeNode[]; onClose: () => void }) {
  const router = useRouter();
  const errors = useFormErrors();
  const current = editing.mode === "edit" ? editing.category : null;
  const [imagePath, setImagePath] = useState(current?.imagePath ?? null);
  const hasChildren = current ? tree.some((p) => p.id === current.id && p.children.length > 0) : false;
  const parentOptions = [
    { value: "none", label: "None, this is a main category" },
    ...tree.filter((p) => p.id !== current?.id).map((p) => ({ value: String(p.id), label: p.name })),
  ];

  const form = useForm({
    defaultValues: {
      name: current?.name ?? "",
      slug: current?.slug ?? "",
      parentId: current ? current.parentId : editing.mode === "new" ? editing.parentId : null,
      isActive: current?.isActive ?? true,
      sortOrder: current?.sortOrder ?? 0,
      metaTitle: current?.metaTitle ?? "",
      metaDescription: current?.metaDescription ?? "",
    },
    validators: { onSubmit: schemaValidator(categoryFormSchema) },
    onSubmit: async ({ value }) => {
      errors.reset();
      const body = { ...value, slug: value.slug.trim() || undefined };
      try {
        if (current) await adminFetch(`/categories/${current.id}`, { method: "PATCH", json: body });
        else await adminFetch("/categories", { json: body });
        toast.success(current ? "Category saved" : "Category added");
        onClose();
        router.refresh();
      } catch (e) {
        errors.fromError(e);
      }
    },
  });

  // The photo appears once the background job has made the WebP sizes.
  async function refreshImage() {
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      const { categories } = await adminFetch<{ categories: CategoryTreeNode[] }>("/categories");
      const found = categories.flatMap((c) => [c, ...c.children]).find((c) => c.id === current!.id);
      if (found?.imagePath && found.imagePath !== imagePath) {
        setImagePath(found.imagePath);
        router.refresh();
        return;
      }
    }
  }

  return (
    <FormSheet open onOpenChange={(open) => !open && onClose()} title={current ? `Edit ${current.name}` : "Add category"} className="w-[min(32rem,calc(100vw-2rem))]">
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
          {hasChildren ? null : (
            <form.Field name="parentId">
              {(field) => (
                <div className="flex flex-col gap-1.5">
                  <OptionSelect id="sel-inside"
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
          <form.Field name="isActive">
            {(field) => <SwitchField id="sw-show-in-the-shop" label="Show in the shop" hint="Turn off to hide it without deleting." checked={field.state.value} onCheckedChange={field.handleChange} />}
          </form.Field>

          {current ? (
            <SingleImagePicker
              label="Photo"
              src={imagePath ? imageUrl(imagePath, 320) : null}
              onUpload={async (file) => {
                const body = new FormData();
                body.append("file", file);
                await adminFetch(`/categories/${current.id}/image`, { body });
                toast("Photo uploaded", { description: "It appears here in a few seconds." });
                void refreshImage();
              }}
              onRemove={async () => {
                await adminFetch(`/categories/${current.id}/image`, { method: "DELETE" });
                setImagePath(null);
                router.refresh();
              }}
            />
          ) : (
            <p className="text-sm text-muted-foreground">You can add a photo after saving.</p>
          )}

          <fieldset className="flex flex-col gap-4 border-t border-border pt-4">
            <legend className="sr-only">Search engines</legend>
            <p className="text-sm font-medium text-foreground">Search engine listing (optional)</p>
            <form.Field name="metaTitle">
              {(field) => (
                <FormField id="cat-mt" label="Title" errors={errors.errorsFor("metaTitle", field.state.meta.errors)}>
                  <Input id="cat-mt" value={field.state.value ?? ""} onChange={(e) => field.handleChange(e.target.value)} />
                </FormField>
              )}
            </form.Field>
            <form.Field name="metaDescription">
              {(field) => (
                <FormField id="cat-md" label="Description" errors={errors.errorsFor("metaDescription", field.state.meta.errors)}>
                  <Input id="cat-md" value={field.state.value ?? ""} onChange={(e) => field.handleChange(e.target.value)} />
                </FormField>
              )}
            </form.Field>
          </fieldset>

          {errors.formError ? <p role="alert" className="text-sm text-destructive">{errors.formError}</p> : null}
          <form.Subscribe selector={(s) => s.isSubmitting}>
            {(isSubmitting) => (
              <Button type="submit" disabled={isSubmitting} className="w-full">
                {isSubmitting ? "Saving…" : current ? "Save category" : "Add category"}
              </Button>
            )}
          </form.Subscribe>
        </FieldGroup>
        </form>
    </FormSheet>
  );
}

