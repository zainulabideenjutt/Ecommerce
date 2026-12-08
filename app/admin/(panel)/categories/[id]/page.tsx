import { can } from "@/shared/permissions";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { CategoryForm, DeleteCategoryButton } from "@/components/admin/catalog/category-form";
import { BackBar } from "@/components/admin/crumbs";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { env } from "@/server/lib/env";
import { sizeGuideOptions } from "@/server/services/size-guides";
import { listCategoryTree } from "@/server/services/taxonomy";

export const metadata: Metadata = { title: "Edit category" };

export default async function EditCategoryPage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaffPage();
  if (!can(staff, "catalog.taxonomy")) return <NoAccess />;
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const tree = listCategoryTree(getDb());
  const category = tree.flatMap((c) => [c, ...c.children]).find((c) => c.id === id);
  if (!category) notFound();

  return (
    <>
      <BackBar
        href="/admin/categories"
        label="Back to categories"
      />
      <PageHeader
        title={category.name}
        description={`/${category.slug} · ${category.productCount} ${category.productCount === 1 ? "product" : "products"}`}
        action={<DeleteCategoryButton id={category.id} name={category.name} />}
      />
      <CategoryForm host={new URL(env().appUrl).host} category={category} tree={tree} sizeGuides={sizeGuideOptions(getDb())} />
    </>
  );
}
