import type { Metadata } from "next";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { Crumbs } from "@/components/admin/crumbs";
import { editorLookups } from "@/components/admin/catalog/lookups";
import { ProductEditor } from "@/components/admin/catalog/product-editor";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";

export const metadata: Metadata = { title: "Add product" };

export default async function NewProductPage() {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;
  return (
    <>
      <Crumbs items={[{ label: "Products", href: "/admin/products" }, { label: "Add product" }]} />
      <PageHeader title="Add product" description="Fill in the details and save. You'll add photos on the next screen." />
      <ProductEditor lookups={editorLookups(getDb())} />
    </>
  );
}
