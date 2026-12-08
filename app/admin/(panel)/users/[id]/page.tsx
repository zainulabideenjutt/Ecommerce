import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { DeleteTeamMemberButton, EditTeamMemberForm } from "@/components/admin/add-team-member";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { BackBar } from "@/components/admin/crumbs";
import { Badge } from "@/components/ui/badge";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listStaffUsers } from "@/server/services/staff-users";

export const metadata: Metadata = { title: "Edit team member" };

export default async function EditTeamMemberPage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;
  const { id } = await params;
  const member = listStaffUsers(getDb()).find((u) => u.id === id);
  if (!member) notFound();
  // FR-A8.4: your own details live on My profile.
  if (member.id === staff.id) redirect("/admin/profile");
  const isSelf = false;

  return (
    <>
      <BackBar href="/admin/users" label="Back to team" />
      <PageHeader
        title={member.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span>{member.email}</span>
            {member.disabled ? <Badge variant="destructive">Disabled</Badge> : <Badge variant="success">Active</Badge>}
            <Badge variant="outline">{member.role === "admin" ? "Admin" : "Staff"}</Badge>
          </span>
        }
        action={isSelf ? undefined : <DeleteTeamMemberButton id={member.id} name={member.name} />}
      />
      <EditTeamMemberForm member={member} isSelf={isSelf} />
    </>
  );
}
