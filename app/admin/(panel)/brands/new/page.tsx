import type { Metadata } from "next";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { BrandForm } from "@/components/admin/catalog/brand-form";
import { BackBar } from "@/components/admin/crumbs";
import { requireStaffPage } from "@/server/auth/page";

export const metadata: Metadata = { title: "Add brand" };

export default async function NewBrandPage() {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;
  return (
    <>
      <BackBar href="/admin/brands" label="Back to brands" crumbs={[{ label: "Brands", href: "/admin/brands" }, { label: "Add brand" }]} />
      <PageHeader title="Add brand" description="Add the brand details and an optional logo, then save." />
      <BrandForm />
    </>
  );
}
