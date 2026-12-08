import { can } from "@/shared/permissions";
import type { Metadata } from "next";
import { PageHeader, NoAccess } from "@/components/admin/admin-shell";
import { LowStock } from "@/components/admin/catalog/low-stock";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listLowStock } from "@/server/services/stock";
import { listCategoryTree } from "@/server/services/taxonomy";

export const metadata: Metadata = { title: "Low stock" };

// FR-A2.4: variants at or below the admin-set threshold. Staff can view; admins adjust.
export default async function InventoryPage() {
  const staff = await requireStaffPage();
  if (!can(staff, "inventory.view", "inventory.adjust")) return <NoAccess />;
  const db = getDb();
  const data = listLowStock(db);
  const categories = listCategoryTree(db).flatMap((c) => [
    { id: c.id, label: c.name, ids: [c.id, ...c.children.map((child) => child.id)] },
    ...c.children.map((child) => ({ id: child.id, label: `${c.name} › ${child.name}`, ids: [child.id] })),
  ]);
  return (
    <>
      <PageHeader title="Low stock" description="Variants that are running out, lowest first." />
      <LowStock {...data} categories={categories} canEdit={can(staff, "inventory.adjust")} />
    </>
  );
}
