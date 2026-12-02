import type { Metadata } from "next";
import Link from "next/link";
import Plus from "lucide-react/icons/plus";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { TeamTable } from "@/components/admin/team-table";
import { Button } from "@/components/ui/button";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listStaffUsers } from "@/server/services/staff-users";

export const metadata: Metadata = { title: "Team" };

// FR-A8.1: admins add, edit, re-role, disable and delete Admin/Staff accounts.
export default async function TeamPage() {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;
  return (
    <>
      <PageHeader
        title="Team"
        description="People who can sign in to the admin panel. Staff process orders; admins can do everything."
        action={
          <Button asChild>
            <Link href="/admin/users/new">
              <Plus />
              Add team member
            </Link>
          </Button>
        }
      />
      <TeamTable members={listStaffUsers(getDb())} currentUserId={staff.id} />
    </>
  );
}
