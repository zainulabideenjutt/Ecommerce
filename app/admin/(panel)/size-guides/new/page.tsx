import { can } from "@/shared/permissions";
import type { Metadata } from "next";
import { NoAccess } from "@/components/admin/admin-shell";
import { SizeGuideForm } from "@/components/admin/catalog/size-guide-form";
import { BackBar } from "@/components/admin/crumbs";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { sizeAttributeValues } from "@/server/services/size-guides";

export const metadata: Metadata = { title: "New size guide" };

export default async function NewSizeGuidePage() {
  const staff = await requireStaffPage();
  if (!can(staff, "catalog.attributes")) return <NoAccess />;
  return (
    <>
      <BackBar href="/admin/attributes?tab=size-guides" label="Back to size guides" />
      <SizeGuideForm sizeValues={sizeAttributeValues(getDb())} />
    </>
  );
}
