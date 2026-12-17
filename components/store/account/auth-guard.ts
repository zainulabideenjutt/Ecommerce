import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getUserFromHeaders, type AuthenticatedUser } from "@/server/auth/middleware";
import { currentRequestPath } from "@/server/auth/request-path";
import { resolveSafeRedirect } from "./auth-helpers";

/**
 * Signed-out visitors go to sign-in and come back to the page they opened, query included
 * (e.g. /account/orders?status=shipped). `returnTo` is the fallback when the URL isn't known.
 */
export async function requireCustomerPage(returnTo: string): Promise<AuthenticatedUser> {
  const user = await getUserFromHeaders(await headers());
  if (!user) {
    const opened = await currentRequestPath();
    const path = opened?.split("?", 1)[0] === returnTo.split("?", 1)[0] ? opened : returnTo;
    redirect(`/account/login?next=${encodeURIComponent(resolveSafeRedirect(path))}`);
  }
  return user;
}
