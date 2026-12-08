import { can } from "@/shared/permissions";
import type { Metadata } from "next";
import Link from "next/link";
import Plus from "lucide-react/icons/plus";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { BrandManager } from "@/components/admin/catalog/brand-manager";
import { Button } from "@/components/ui/button";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listBrandsWithCounts } from "@/server/services/taxonomy";

export const metadata: Metadata = { title: "Brands" };

// FR-A2.6, FR-2.3: brands shoppers can filter by.
export default async function BrandsPage() {
  const staff = await requireStaffPage();
  if (!can(staff, "catalog.taxonomy")) return <NoAccess />;
  return (
    <>
      <PageHeader
        title="Brands"
        description="Brands you sell. Shoppers can filter products by brand."
        action={
          <Button asChild>
            <Link href="/admin/brands/new">
              <Plus />
              Add brand
            </Link>
          </Button>
        }
      />
      <BrandManager brands={listBrandsWithCounts(getDb())} canViewProducts={can(staff, "catalog.products")} />
    </>
  );
}
