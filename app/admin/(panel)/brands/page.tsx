import type { Metadata } from "next";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { BrandManager } from "@/components/admin/catalog/brand-manager";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listBrands } from "@/server/services/taxonomy";

export const metadata: Metadata = { title: "Brands" };

// FR-A2.6, FR-2.3: brands shoppers can filter by.
export default async function BrandsPage() {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;
  return (
    <>
      <PageHeader title="Brands" description="Brands you sell. Shoppers can filter products by brand." />
      <BrandManager brands={listBrands(getDb())} />
    </>
  );
}
