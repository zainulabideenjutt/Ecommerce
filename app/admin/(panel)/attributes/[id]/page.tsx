import { can } from "@/shared/permissions";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { AttributeForm, DeleteAttributeButton } from "@/components/admin/catalog/attribute-form";
import { BackBar } from "@/components/admin/crumbs";
import { usageLine } from "@/components/admin/catalog/attribute-helpers";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listAttributes } from "@/server/services/taxonomy";

export const metadata: Metadata = { title: "Edit option type" };

// FR-A2.6: edit an option type and its values. Design: Stitch "Admin Edit Colour (Dark)".

export default async function EditAttributePage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaffPage();
  if (!can(staff, "catalog.attributes")) return <NoAccess />;
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const attribute = listAttributes(getDb()).find((a) => a.id === id);
  if (!attribute) notFound();

  return (
    <>
      <BackBar
        href="/admin/attributes"
        label="Back to sizes & colours"
      />
      <PageHeader
        title={`Edit ${attribute.name}`}
        description={usageLine(attribute)}
        action={<DeleteAttributeButton id={attribute.id} name={attribute.name} inUse={attribute.productCount > 0} />}
      />
      <AttributeForm attribute={attribute} />
    </>
  );
}
