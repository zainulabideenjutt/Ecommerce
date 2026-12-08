import { can } from "@/shared/permissions";
import type { Metadata } from "next";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { AttributeForm } from "@/components/admin/catalog/attribute-form";
import { BackBar } from "@/components/admin/crumbs";
import { requireStaffPage } from "@/server/auth/page";

export const metadata: Metadata = { title: "Add option type" };

export default async function NewAttributePage() {
  const staff = await requireStaffPage();
  if (!can(staff, "catalog.attributes")) return <NoAccess />;
  return (
    <>
      <BackBar
        href="/admin/attributes"
        label="Back to sizes & colours"
      />
      <PageHeader title="Add option type" description="Create a new product option type such as Size, Colour, Fit or Material." />
      <AttributeForm />
    </>
  );
}
