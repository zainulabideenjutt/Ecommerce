import type { Metadata } from "next";
import { AddTeamMember } from "@/components/admin/add-team-member";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { TeamTable } from "@/components/admin/team-table";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listStaffUsers } from "@/server/services/staff-users";

export const metadata: Metadata = { title: "Team" };

// FR-A8.1: admins add Admin/Staff accounts, change roles and disable access.
export default async function TeamPage() {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;
  return (
    <>
      <PageHeader
        title="Team"
        description="People who can sign in to the admin panel. Staff process orders; admins can do everything."
        action={<AddTeamMember />}
      />
      <TeamTable members={listStaffUsers(getDb())} currentUserId={staff.id} />
    </>
  );
}
