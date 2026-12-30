import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getUserFromHeaders, type AuthenticatedUser } from "@/server/auth/middleware";
import { currentRequestPath } from "@/server/auth/request-path";
import { resolveSafeRedirect } from "./auth-helpers";

// Customer pages check the session themselves. A signed-out visitor goes to sign-in and comes back
// to the page they opened, query included (e.g. /account/orders?status=shipped).
export async function requireCustomerPage(): Promise<AuthenticatedUser> {
  const user = await getUserFromHeaders(await headers());
  if (!user) {
    const next = resolveSafeRedirect(await currentRequestPath());
    redirect(next === "/account" ? "/account" : `/account?next=${encodeURIComponent(next)}`);
  }
  return user;
}
