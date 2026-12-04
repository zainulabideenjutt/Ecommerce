import { beforeEach, describe, expect, it } from "vitest";
import {
  GUEST_WISHLIST_STORAGE_KEY,
  addGuestWishlistItem,
  clearGuestWishlist,
  getGuestWishlistItems,
  guestWishlistCollection,
  removeGuestWishlistItem,
} from "@/client/wishlist-store";
import { WISHLIST_MAX_ITEMS } from "@/shared/wishlist";

describe("client/wishlist-store (guest localStorage collection)", () => {
  beforeEach(() => {
    clearGuestWishlist();
  });

  it("adds, updates variantId, lists, and removes guest wishlist items", () => {
    expect(GUEST_WISHLIST_STORAGE_KEY).toBe("zainwear_guest_wishlist_v1");
    expect(getGuestWishlistItems()).toEqual([]);

    expect(addGuestWishlistItem(10, 101)).toBe(true);
    expect(addGuestWishlistItem(20)).toBe(true);
    expect(guestWishlistCollection.has(10)).toBe(true);
    expect(guestWishlistCollection.has(20)).toBe(true);

    // Updating variant on existing product does not duplicate
    expect(addGuestWishlistItem(10, 102)).toBe(true);
    const items = getGuestWishlistItems();
    expect(items).toHaveLength(2);
    expect(items.find((i) => i.productId === 10)?.variantId).toBe(102);
    expect(items.find((i) => i.productId === 20)?.variantId).toBeNull();

    removeGuestWishlistItem(10);
    expect(guestWishlistCollection.has(10)).toBe(false);
    expect(getGuestWishlistItems()).toHaveLength(1);
  });

  it("ignores invalid productIds and enforces WISHLIST_MAX_ITEMS", () => {
    expect(addGuestWishlistItem(0)).toBe(false);
    expect(addGuestWishlistItem(-5)).toBe(false);
    expect(addGuestWishlistItem(1.5)).toBe(false);

    for (let i = 1; i <= WISHLIST_MAX_ITEMS; i++) {
      expect(addGuestWishlistItem(i)).toBe(true);
    }
    expect(addGuestWishlistItem(WISHLIST_MAX_ITEMS + 1)).toBe(false);
    expect(getGuestWishlistItems()).toHaveLength(WISHLIST_MAX_ITEMS);
  });
});
