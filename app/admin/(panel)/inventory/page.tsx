import type { Metadata } from "next";
import { PageHeader } from "@/components/admin/admin-shell";
import { LowStock } from "@/components/admin/catalog/low-stock";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listLowStock } from "@/server/services/stock";

export const metadata: Metadata = { title: "Low stock" };

// FR-A2.4: variants at or below the admin-set threshold. Staff can view; admins adjust.
export default async function InventoryPage() {
  const staff = await requireStaffPage();
  const data = listLowStock(getDb());
  return (
    <>
      <PageHeader title="Low stock" description="Variants that are running out, lowest first. Restock them before they sell out." />
      <LowStock {...data} canEdit={staff.role === "admin"} />
    </>
  );
}
