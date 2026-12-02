import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { AttributeForm, DeleteAttributeButton } from "@/components/admin/catalog/attribute-form";
import { BackBar } from "@/components/admin/crumbs";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listAttributes } from "@/server/services/taxonomy";

export const metadata: Metadata = { title: "Edit option type" };

export default async function EditAttributePage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const attribute = listAttributes(getDb()).find((a) => a.id === id);
  if (!attribute) notFound();

  return (
    <>
      <BackBar
        href="/admin/attributes"
        label="Back to sizes & colours"
        crumbs={[{ label: "Sizes & colours", href: "/admin/attributes" }, { label: attribute.name }]}
      />
      <PageHeader
        title={`Edit ${attribute.name}`}
        description={`${attribute.values.length} ${attribute.values.length === 1 ? "value" : "values"}`}
        action={<DeleteAttributeButton id={attribute.id} name={attribute.name} />}
      />
      <AttributeForm attribute={attribute} />
    </>
  );
}
