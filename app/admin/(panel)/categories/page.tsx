import type { Metadata } from "next";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { CategoryManager } from "@/components/admin/catalog/category-manager";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listCategoryTree } from "@/server/services/taxonomy";

export const metadata: Metadata = { title: "Categories" };

// FR-A2.6, FR-2.1: categories with one level of sub-categories and a photo.
export default async function CategoriesPage() {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;
  return (
    <>
      <PageHeader title="Categories" description="How products are grouped in the shop. A main category can have sub-categories, one level deep." />
      <CategoryManager tree={listCategoryTree(getDb())} />
    </>
  );
}
