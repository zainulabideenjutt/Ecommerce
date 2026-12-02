import type { Metadata } from "next";
import { AddTeamMemberForm } from "@/components/admin/add-team-member";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { BackBar } from "@/components/admin/crumbs";
import { requireStaffPage } from "@/server/auth/page";

export const metadata: Metadata = { title: "Add team member" };

export default async function NewTeamMemberPage() {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;
  return (
    <>
      <BackBar href="/admin/users" label="Back to team" crumbs={[{ label: "Team", href: "/admin/users" }, { label: "Add team member" }]} />
      <PageHeader title="Add team member" description="Create an Admin or Staff account for the admin panel." />
      <AddTeamMemberForm />
    </>
  );
}
