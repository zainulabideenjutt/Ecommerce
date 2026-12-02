import type { Metadata } from "next";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { HomeSectionsManager } from "@/components/admin/home/home-sections-manager";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listHomeSections } from "@/server/services/home";

export const metadata: Metadata = { title: "Home sections" };

// FR-A5.2: Manage home page sections (order, headings, active toggle, item counts).
export default async function HomeSectionsPage() {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;

  return (
    <>
      <PageHeader
        title={t("admin.homeSections.title")}
        description={t("admin.homeSections.subtitle")}
      />
      <HomeSectionsManager sections={listHomeSections(getDb())} />
    </>
  );
}
