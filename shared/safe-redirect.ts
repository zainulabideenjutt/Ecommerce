/**
 * Validates a post-sign-in return path so open redirects (other sites, protocol-relative URLs,
 * backslashes, control characters) and sign-in self-redirect loops fall back to `fallback`.
 * `within` limits the path to one section of the site, e.g. "/admin".
 */
export function safeRedirectPath(
  candidate: string | null | undefined,
  { fallback, within, loopPaths = [] }: { fallback: string; within?: string; loopPaths?: readonly string[] },
): string {
  const path = (candidate ?? "").trim();
  if (!path.startsWith("/")) return fallback;
  if (path.startsWith("//") || path.includes("\\") || path.includes("://")) return fallback;
  for (let i = 0; i < path.length; i++) {
    const code = path.charCodeAt(i);
    if (code < 32 || code === 127) return fallback;
  }
  const pathname = path.split(/[?#]/, 1)[0]?.replace(/\/+$/, "") || "/";
  // "." and ".." segments (also %2e-encoded) would let /admin/../account leave the section.
  if (pathname.split("/").some((segment) => /^(\.|%2e){1,2}$/i.test(segment))) return fallback;
  if (within && pathname !== within && !pathname.startsWith(`${within}/`)) return fallback;
  if (loopPaths.includes(pathname)) return fallback;
  return path;
}

/** Returns true when `candidate` is a safe internal path within `/admin`. */
export function isAdminPath(candidate: string | null | undefined): boolean {
  return safeRedirectPath(candidate, { fallback: "", within: "/admin" }) !== "";
}

/** Where an Admin or Staff member goes after signing in: an /admin page, never the login page itself. */
export function resolveAdminRedirect(next?: string | null): string {
  return safeRedirectPath(next, { fallback: "/admin", within: "/admin", loopPaths: ["/admin/login"] });
}
