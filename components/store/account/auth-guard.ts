import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getUserFromHeaders, type AuthenticatedUser } from "@/server/auth/middleware";
import { resolveSafeRedirect } from "./auth-helpers";

export async function requireCustomerPage(returnTo: string): Promise<AuthenticatedUser> {
  const user = await getUserFromHeaders(await headers());
  if (!user) {
    const safeNext = resolveSafeRedirect(returnTo);
    redirect(`/account/login?next=${encodeURIComponent(safeNext)}`);
  }
  return user;
}
