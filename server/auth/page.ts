import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getStaffFromHeaders, type StaffUser } from "./middleware";

// Layouts and pages render in parallel, so every admin page checks the session itself
// instead of relying on the layout's redirect.
export async function requireStaffPage(): Promise<StaffUser> {
  const staff = await getStaffFromHeaders(await headers());
  if (!staff) redirect("/admin/login");
  return staff;
}
