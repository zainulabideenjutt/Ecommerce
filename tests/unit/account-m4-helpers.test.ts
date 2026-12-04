import { describe, expect, it } from "vitest";
import {
  buildOrderTimeline,
  collectMovableItems,
  getDefaultWishlistVariantId,
  isTerminalOrderStatus,
  resolveWishlistSelection,
} from "@/components/store/account/account-helpers";
import { addressInputSchema, changePasswordSchema, updateProfileSchema } from "@/shared/account";
import type { StorefrontProductCard } from "@/shared/storefront";
import type { WishlistItemDTO } from "@/shared/wishlist";

function makeProduct(overrides: Partial<StorefrontProductCard> = {}): StorefrontProductCard {
  return {
    id: 1,
    name: "Zain Pro Fleece Tracksuit",
    slug: "zain-pro-fleece-tracksuit",
    category: { id: 1, name: "Men", slug: "men-tracksuits" },
    brand: { id: 1, name: "Zain Pro", slug: "zain-pro" },
    listPrice: 499900,
    effectivePrice: 399900,
    onSale: true,
    discountPercent: 20,
    inStock: true,
    totalStock: 10,
    isFeatured: true,
    soldCount: 5,
    ratingAvg: 4.8,
    ratingCount: 12,
    image: null,
    hoverImage: null,
    swatches: [],
    quickAdd: {
      kind: "options",
      attributeName: "Size",
      options: [
        { label: "S", variantId: 101, stock: 0 },
        { label: "M", variantId: 102, stock: 4 },
        { label: "L", variantId: 103, stock: 6 },
      ],
    },
    createdAt: 1_700_000_000_000,
    ...overrides,
  };
}

describe("M4 Account Helpers — Order Timeline", () => {
  it("classifies terminal order statuses", () => {
    expect(isTerminalOrderStatus("cancelled")).toBe(true);
    expect(isTerminalOrderStatus("returned")).toBe(true);
    expect(isTerminalOrderStatus("refunded")).toBe(true);
    expect(isTerminalOrderStatus("shipped")).toBe(false);
    expect(isTerminalOrderStatus("delivered")).toBe(false);
  });

  it("maps 5-step progress accurately for in-progress and delivered orders", () => {
    const shippedTimeline = buildOrderTimeline({
      status: "shipped",
      createdAt: 1000,
      history: [
        { fromStatus: null, toStatus: "pending_confirmation", toStatusLabel: "Pending", note: null, createdAt: 1000 },
        { fromStatus: "pending_confirmation", toStatus: "confirmed", toStatusLabel: "Confirmed", note: null, createdAt: 2000 },
        { fromStatus: "confirmed", toStatus: "packed", toStatusLabel: "Packed", note: null, createdAt: 3000 },
        { fromStatus: "packed", toStatus: "shipped", toStatusLabel: "Shipped", note: null, createdAt: 4000 },
      ],
    });

    expect(shippedTimeline.isTerminal).toBe(false);
    expect(shippedTimeline.steps.map((s) => s.state)).toEqual([
      "done",
      "done",
      "done",
      "current",
      "upcoming",
    ]);
    expect(shippedTimeline.steps[3]?.timestamp).toBe(4000);
    expect(shippedTimeline.steps[4]?.timestamp).toBeNull();

    const deliveredTimeline = buildOrderTimeline({
      status: "delivered",
      createdAt: 1000,
      history: [
        { fromStatus: null, toStatus: "pending_confirmation", toStatusLabel: "Pending", note: null, createdAt: 1000 },
        { fromStatus: "shipped", toStatus: "delivered", toStatusLabel: "Delivered", note: null, createdAt: 5000 },
      ],
    });
    expect(deliveredTimeline.steps.every((s) => s.state === "done")).toBe(true);

    const cancelledTimeline = buildOrderTimeline({
      status: "cancelled",
      createdAt: 1000,
      history: [],
    });
    expect(cancelledTimeline.isTerminal).toBe(true);
  });
});

describe("M4 Account Helpers — Wishlist Selection & Bulk Move", () => {
  it("resolves size options, single variants, multi-attribute fallback, and OOS items", () => {
    const optionItem: WishlistItemDTO = {
      productId: 1,
      variantId: 101, // S is OOS (stock 0), should fall back to M (102)
      addedAt: 1000,
      product: makeProduct(),
    };
    expect(getDefaultWishlistVariantId(optionItem)).toBe(102);
    expect(resolveWishlistSelection(optionItem)).toEqual({
      kind: "direct",
      variantId: 102,
      stock: 4,
    });
    expect(resolveWishlistSelection(optionItem, 103)).toEqual({
      kind: "direct",
      variantId: 103,
      stock: 6,
    });

    const singleItem: WishlistItemDTO = {
      productId: 2,
      variantId: null,
      addedAt: 1000,
      product: makeProduct({
        id: 2,
        quickAdd: { kind: "single", variantId: 201, stock: 3 },
      }),
    };
    expect(resolveWishlistSelection(singleItem)).toEqual({
      kind: "direct",
      variantId: 201,
      stock: 3,
    });

    const chooseItem: WishlistItemDTO = {
      productId: 3,
      variantId: null,
      addedAt: 1000,
      product: makeProduct({
        id: 3,
        slug: "multi-attr-suit",
        quickAdd: { kind: "none" },
      }),
    };
    expect(resolveWishlistSelection(chooseItem)).toEqual({
      kind: "choose",
      href: "/men-tracksuits/multi-attr-suit",
    });

    const oosItem: WishlistItemDTO = {
      productId: 4,
      variantId: 401,
      addedAt: 1000,
      product: makeProduct({ id: 4, inStock: false, totalStock: 0 }),
    };
    expect(resolveWishlistSelection(oosItem)).toEqual({ kind: "outOfStock" });

    const movable = collectMovableItems([optionItem, singleItem, chooseItem, oosItem], {
      1: 103,
    });
    expect(movable).toEqual([
      { productId: 1, productName: "Zain Pro Fleece Tracksuit", variantId: 103, stock: 6 },
      { productId: 2, productName: "Zain Pro Fleece Tracksuit", variantId: 201, stock: 3 },
    ]);
  });
});

describe("M4 Shared Account Schemas", () => {
  it("validates profile, password, and Pakistani address inputs", () => {
    const profileOk = updateProfileSchema.safeParse({
      name: "Bilal Raza",
      phoneNumber: "0300 1234567",
    });
    expect(profileOk.success).toBe(true);
    if (profileOk.success) {
      expect(profileOk.data.phoneNumber).toBe("+923001234567");
    }

    const passFail = changePasswordSchema.safeParse({
      currentPassword: "old-password",
      newPassword: "short",
    });
    expect(passFail.success).toBe(false);

    const addrOk = addressInputSchema.safeParse({
      label: "Home",
      fullName: "Bilal Raza",
      phone: "0321-4567890",
      cityId: 1,
      addressLine: "House 42, Block 6, PECHS, Karachi",
      isDefault: true,
    });
    expect(addrOk.success).toBe(true);
    if (addrOk.success) {
      expect(addrOk.data.phone).toBe("+923214567890");
    }

    const addrBad = addressInputSchema.safeParse({
      fullName: "Bilal Raza",
      phone: "03214567890",
      cityId: 1,
      addressLine: "Short",
    });
    expect(addrBad.success).toBe(false);
  });
});
