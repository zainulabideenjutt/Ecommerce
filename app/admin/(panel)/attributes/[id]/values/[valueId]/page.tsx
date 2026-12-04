import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { AttributeValueForm, DeleteAttributeValueButton } from "@/components/admin/catalog/attribute-form";
import { BackBar } from "@/components/admin/crumbs";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listAttributes } from "@/server/services/taxonomy";

export const metadata: Metadata = { title: "Edit option value" };

export default async function EditAttributeValuePage({
  params,
}: {
  params: Promise<{ id: string; valueId: string }>;
}) {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;
  const raw = await params;
  const id = Number(raw.id);
  const valueId = Number(raw.valueId);
  if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(valueId) || valueId <= 0) notFound();
  const attribute = listAttributes(getDb()).find((a) => a.id === id);
  const value = attribute?.values.find((v) => v.id === valueId);
  if (!attribute || !value) notFound();

  return (
    <>
      <BackBar
        href="/admin/attributes"
        label="Back to sizes & colours"
      />
      <PageHeader
        title={`Edit ${value.value}`}
        description={`Option inside ${attribute.name}`}
        action={<DeleteAttributeValueButton attributeId={attribute.id} valueId={value.id} label={value.value} />}
      />
      <AttributeValueForm attribute={attribute} value={value} />
    </>
  );
}
