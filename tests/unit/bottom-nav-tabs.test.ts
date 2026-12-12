import { describe, expect, it } from "vitest";
import { tabForPath } from "@/components/store/bottom-nav-tabs";

const categories = ["tracksuits", "fleece-tracksuits"];

describe("tabForPath (phone tab bar)", () => {
  it.each([
    ["/", "home"],
    ["/shop", "shop"],
    ["/search", "shop"],
    ["/tracksuits", "shop"],
    ["/fleece-tracksuits", "shop"],
    ["/account/wishlist", "wishlist"],
    ["/cart", "bag"],
    ["/account", "account"],
    ["/account/login", "account"],
    ["/account/register", "account"],
    ["/account/forgot-password", "account"],
    ["/account/orders", "account"],
    ["/orders/track", "account"],
    ["/orders/recent", "account"],
    ["/account/", "account"],
  ] as const)("%s lights %s", (path, tab) => {
    expect(tabForPath(path, categories)).toBe(tab);
  });

  it.each(["/contact", "/faqs", "/pages/privacy-policy", "/order-received", "/accounts", "/shopping"])(
    "%s lights no tab",
    (path) => {
      expect(tabForPath(path, categories)).toBeNull();
    },
  );
});
