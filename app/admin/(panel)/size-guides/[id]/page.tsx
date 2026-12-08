import { can } from "@/shared/permissions";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NoAccess } from "@/components/admin/admin-shell";
import { SizeGuideForm } from "@/components/admin/catalog/size-guide-form";
import { BackBar } from "@/components/admin/crumbs";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { AppError } from "@/server/lib/errors";
import { getSizeGuide, sizeAttributeValues } from "@/server/services/size-guides";

export const metadata: Metadata = { title: "Edit size guide" };

export default async function EditSizeGuidePage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaffPage();
  if (!can(staff, "catalog.attributes")) return <NoAccess />;
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const db = getDb();
  let guide;
  try {
    guide = getSizeGuide(db, id);
  } catch (e) {
    if (e instanceof AppError && e.status === 404) notFound();
    throw e;
  }
  return (
    <>
      <BackBar href="/admin/attributes?tab=size-guides" label="Back to size guides" />
      <SizeGuideForm key={guide.updatedAt} guide={guide} sizeValues={sizeAttributeValues(db)} />
    </>
  );
}
