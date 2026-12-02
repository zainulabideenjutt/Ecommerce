import type { Metadata } from "next";
import { notFound } from "next/navigation";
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
  const isSelf = member.id === staff.id;

  return (
    <>
      <BackBar href="/admin/users" label="Back to team" crumbs={[{ label: "Team", href: "/admin/users" }, { label: member.name }]} />
      <PageHeader
        title={member.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span>{member.email}</span>
            {member.disabled ? <Badge variant="destructive">Disabled</Badge> : <Badge variant="success">Active</Badge>}
          </span>
        }
        action={isSelf ? undefined : <DeleteTeamMemberButton id={member.id} name={member.name} />}
      />
      <EditTeamMemberForm member={member} isSelf={isSelf} />
    </>
  );
}
