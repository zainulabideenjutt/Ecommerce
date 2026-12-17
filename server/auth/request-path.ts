import { headers } from "next/headers";

/** Set by proxy.ts on every page request: the path and query the visitor opened. */
export const REQUEST_PATH_HEADER = "x-store-request-path";

/** The page URL (path + query) being rendered, or undefined outside a page request. */
export async function currentRequestPath(): Promise<string | undefined> {
  return (await headers()).get(REQUEST_PATH_HEADER) ?? undefined;
}
