import { headers } from "next/headers";
import { AccountShell } from "@/components/store/account/account-shell";
import { getUserFromHeaders } from "@/server/auth/middleware";
import { isStaffRole } from "@/server/auth/permissions";

// One account sidebar for Overview, My orders, Saved addresses and Wishlist. A layout keeps it
// mounted while customers switch sections, so only the right-hand content reloads.
// Guests only reach the wishlist here (the other pages redirect to sign-in), and see it without the sidebar.
export default async function AccountPortalLayout({ children }: { children: React.ReactNode }) {
  const user = await getUserFromHeaders(await headers());
  if (!user) return children;
  // FR-A8.4: team accounts are shown a banner with a link to the admin panel.
  return <AccountShell teamRole={isStaffRole(user.role) ? user.role : null}>{children}</AccountShell>;
}
