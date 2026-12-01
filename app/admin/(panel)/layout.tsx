import { AdminShell } from "@/components/admin/admin-shell";
import { requireStaffPage } from "@/server/auth/page";

// Every admin page needs a signed-in Admin or Staff; the API enforces the same rule.
export const dynamic = "force-dynamic";

export default async function AdminPanelLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const staff = await requireStaffPage();
  return <AdminShell staff={staff}>{children}</AdminShell>;
}
