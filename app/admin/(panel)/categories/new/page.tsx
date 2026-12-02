import type { Metadata } from "next";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { CategoryForm } from "@/components/admin/catalog/category-form";
import { BackBar } from "@/components/admin/crumbs";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listCategoryTree } from "@/server/services/taxonomy";

export const metadata: Metadata = { title: "Add category" };

export default async function NewCategoryPage({ searchParams }: { searchParams: Promise<{ parentId?: string }> }) {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;
  const tree = listCategoryTree(getDb());
  const rawParent = Number((await searchParams).parentId);
  const parent = Number.isInteger(rawParent) && rawParent > 0 ? tree.find((c) => c.id === rawParent) : undefined;
  return (
    <>
      <BackBar
        href="/admin/categories"
        label="Back to categories"
        crumbs={[{ label: "Categories", href: "/admin/categories" }, { label: parent ? `New inside ${parent.name}` : "Add category" }]}
      />
      <PageHeader
        title={parent ? `Add sub-category inside ${parent.name}` : "Add category"}
        description="Add the category details and an optional photo, then save."
      />
      <CategoryForm tree={tree} defaultParentId={parent?.id ?? null} />
    </>
  );
}
