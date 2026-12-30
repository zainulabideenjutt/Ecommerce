import { NextResponse, type NextRequest } from "next/server";
import { REQUEST_PATH_HEADER } from "@/server/auth/request-path";

// Tells server pages which URL was opened, so a signed-out visitor is sent to sign-in with
// ?next=<that page> and comes back to it afterwards (requireStaffPage, requireCustomerPage).
// Always overwritten here, so a value sent by the browser is never trusted.
export function proxy(request: NextRequest) {
  const url = request.nextUrl;
  url.searchParams.delete("_rsc"); // client navigation's cache-busting value, not part of the page URL
  const headers = new Headers(request.headers);
  headers.set(REQUEST_PATH_HEADER, url.pathname + url.search);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  // Pages only: not the API, uploads, build assets or files with an extension.
  matcher: ["/((?!api/|uploads/|_next/|.*\\.[a-zA-Z0-9]+$).*)"],
};
