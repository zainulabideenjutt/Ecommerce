import { can } from "@/shared/permissions";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { BrandForm, DeleteBrandButton } from "@/components/admin/catalog/brand-form";
import { BackBar } from "@/components/admin/crumbs";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listBrands } from "@/server/services/taxonomy";

export const metadata: Metadata = { title: "Edit brand" };

export default async function EditBrandPage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaffPage();
  if (!can(staff, "catalog.taxonomy")) return <NoAccess />;
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const brand = listBrands(getDb()).find((b) => b.id === id);
  if (!brand) notFound();

  return (
    <>
      <BackBar href="/admin/brands" label="Back to brands" />
      <PageHeader title={brand.name} description={`/${brand.slug}`} action={<DeleteBrandButton id={brand.id} name={brand.name} />} />
      <BrandForm brand={brand} />
    </>
  );
}
