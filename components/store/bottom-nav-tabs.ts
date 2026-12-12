import { routes } from "./links";

export type TabId = "home" | "shop" | "wishlist" | "bag" | "account";

function isAt(path: string, base: string): boolean {
  return path === base || path.startsWith(`${base}/`);
}

/**
 * The phone tab bar item a storefront path belongs to. Sub-pages keep their tab lit, as in an app:
 * category and search pages sit under Shop; sign-in, account pages and order tracking under Account.
 * Returns null for pages that belong to no tab (policies, contact, order received).
 */
export function tabForPath(pathname: string, categorySlugs: readonly string[]): TabId | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (path === routes.home) return "home";
  if (path === routes.cart) return "bag";
  if (isAt(path, routes.wishlist)) return "wishlist";
  if (isAt(path, routes.account) || isAt(path, "/orders")) return "account";
  if (isAt(path, routes.shop) || path === routes.search) return "shop";
  const firstSegment = path.split("/")[1] ?? "";
  return categorySlugs.includes(firstSegment) ? "shop" : null;
}
