import { can } from "@/shared/permissions";
import type { Metadata } from "next";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { TagManager } from "@/components/admin/catalog/tag-manager";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listTagsWithCounts } from "@/server/services/taxonomy";

export const metadata: Metadata = { title: "Tags" };

// FR-A2.6: rename or remove the tags used for search.
export default async function TagsPage() {
  const staff = await requireStaffPage();
  if (!can(staff, "catalog.attributes")) return <NoAccess />;
  return (
    <>
      <PageHeader title="Tags" description="Words that help shoppers find products in search, e.g. Winter or Fleece." />
      <TagManager tags={listTagsWithCounts(getDb())} canViewProducts={can(staff, "catalog.products")} />
    </>
  );
}
