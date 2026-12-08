import { can } from "@/shared/permissions";
import type { Metadata } from "next";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { CategoryForm } from "@/components/admin/catalog/category-form";
import { BackBar } from "@/components/admin/crumbs";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { env } from "@/server/lib/env";
import { sizeGuideOptions } from "@/server/services/size-guides";
import { listCategoryTree } from "@/server/services/taxonomy";

export const metadata: Metadata = { title: "Add category" };

export default async function NewCategoryPage({ searchParams }: { searchParams: Promise<{ parentId?: string }> }) {
  const staff = await requireStaffPage();
  if (!can(staff, "catalog.taxonomy")) return <NoAccess />;
  const tree = listCategoryTree(getDb());
  const rawParent = Number((await searchParams).parentId);
  const parent = Number.isInteger(rawParent) && rawParent > 0 ? tree.find((c) => c.id === rawParent) : undefined;
  return (
    <>
      <BackBar
        href="/admin/categories"
        label="Back to categories"
      />
      <PageHeader
        title={parent ? `Add sub-category inside ${parent.name}` : "Add category"}
        description="Add the category details and an optional photo, then save."
      />
      <CategoryForm host={new URL(env().appUrl).host} tree={tree} defaultParentId={parent?.id ?? null} sizeGuides={sizeGuideOptions(getDb())} />
    </>
  );
}
