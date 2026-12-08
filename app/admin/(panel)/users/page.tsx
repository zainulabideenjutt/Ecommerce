import type { Metadata } from "next";
import Link from "next/link";
import Plus from "lucide-react/icons/plus";
import Shield from "lucide-react/icons/shield";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { TeamTable } from "@/components/admin/team-table";
import { Button } from "@/components/ui/button";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listStaffUsers } from "@/server/services/staff-users";

export const metadata: Metadata = { title: "Team" };

// FR-A8.1, FR-A8.3: admins add, edit, re-role, disable and delete Admin/Staff accounts and set staff access.
export default async function TeamPage() {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;
  return (
    <>
      <PageHeader
        title="Team"
        description="Admins and staff who can sign in to the admin panel."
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
      <p className="mt-5 flex items-start gap-2.5 px-1 text-xs text-muted-foreground">
        <Shield aria-hidden className="mt-0.5 size-4 shrink-0" />
        Staff only see the sections they have permission for. Settings, Reports, Team and Activity log are always admin only.
      </p>
    </>
  );
}
