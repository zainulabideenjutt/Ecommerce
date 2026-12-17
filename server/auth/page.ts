import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { resolveAdminRedirect } from "@/shared/safe-redirect";
import { getStaffFromHeaders, type StaffUser } from "./middleware";
import { currentRequestPath } from "./request-path";

// Layouts and pages render in parallel, so every admin page checks the session itself
// instead of relying on the layout's redirect. A signed-out visitor returns to the page after sign-in.
export async function requireStaffPage(): Promise<StaffUser> {
  const staff = await getStaffFromHeaders(await headers());
  if (!staff) {
    const next = resolveAdminRedirect(await currentRequestPath());
    redirect(next === "/admin" ? "/admin/login" : `/admin/login?next=${encodeURIComponent(next)}`);
  }
  return staff;
}
