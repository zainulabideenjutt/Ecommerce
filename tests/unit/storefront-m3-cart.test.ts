import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  COUPON_STORAGE_KEY,
  clearStoredCouponCode,
  getStoredCouponCode,
  setStoredCouponCode,
} from "@/components/store/cart/coupon-storage";
import { seedSettings } from "@/server/db/seed/settings";
import { createAdminCoupon } from "@/server/services/admin-coupons";
import * as productSvc from "@/server/services/products";
import { quoteCart } from "@/server/services/pricing";
import { setSettings } from "@/server/services/settings";
import { createCategory } from "@/server/services/taxonomy";
import { productInputSchema } from "@/shared/catalog";
import { couponInputSchema } from "@/shared/coupons";
import { makeActor } from "../setup/catalog";
import { createTestDb } from "../setup/db";

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

describe("components/store/cart/coupon-storage", () => {
  beforeEach(() => {
    vi.stubGlobal("window", { sessionStorage: createMemoryStorage() });
    clearStoredCouponCode();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("normalizes, stores, retrieves, and clears coupon codes in sessionStorage", () => {
    expect(getStoredCouponCode()).toBeNull();

    setStoredCouponCode("  winter15  ");
    expect(getStoredCouponCode()).toBe("WINTER15");
    expect(window.sessionStorage.getItem(COUPON_STORAGE_KEY)).toBe("WINTER15");

    setStoredCouponCode("   ");
    expect(getStoredCouponCode()).toBeNull();
    expect(window.sessionStorage.getItem(COUPON_STORAGE_KEY)).toBeNull();

    setStoredCouponCode("save500");
    expect(getStoredCouponCode()).toBe("SAVE500");
    clearStoredCouponCode();
    expect(getStoredCouponCode()).toBeNull();
  });

  it("falls back safely when sessionStorage throws or window is undefined", () => {
    vi.stubGlobal("window", {
      sessionStorage: {
        getItem() {
          throw new Error("blocked");
        },
        setItem() {
          throw new Error("blocked");
        },
        removeItem() {
          throw new Error("blocked");
        },
      },
    });
    setStoredCouponCode("zain10");
    expect(getStoredCouponCode()).toBe("ZAIN10");
    clearStoredCouponCode();
    expect(getStoredCouponCode()).toBeNull();

    vi.stubGlobal("window", undefined);
    setStoredCouponCode("ssr10");
    expect(getStoredCouponCode()).toBe("SSR10");
    clearStoredCouponCode();
    expect(getStoredCouponCode()).toBeNull();
  });

  it("does not let stale sessionStorage shadow memoryCouponCode after QuotaExceededError", () => {
    const base = createMemoryStorage();
    base.setItem(COUPON_STORAGE_KEY, "OLDCOUPON");

    let failWrite = true;
    let failRemove = true;
    const flakyStorage: Storage = {
      get length() {
        return base.length;
      },
      clear() {
        base.clear();
      },
      getItem(key: string) {
        return base.getItem(key);
      },
      key(index: number) {
        return base.key(index);
      },
      removeItem(key: string) {
        if (failRemove) throw new Error("QuotaExceededError");
        base.removeItem(key);
      },
      setItem(key: string, value: string) {
        if (failWrite) throw new Error("QuotaExceededError");
        base.setItem(key, value);
      },
    };

    vi.stubGlobal("window", { sessionStorage: flakyStorage });

    // Even when both setItem and removeItem throw, memoryCouponCode must win over stale "OLDCOUPON".
    setStoredCouponCode("new500");
    expect(getStoredCouponCode()).toBe("NEW500");

    // Clearing also stays consistent even if removeItem throws.
    clearStoredCouponCode();
    expect(getStoredCouponCode()).toBeNull();

    // Once storage recovers, persistence resumes cleanly.
    failWrite = false;
    failRemove = false;
    setStoredCouponCode("fresh20");
    expect(getStoredCouponCode()).toBe("FRESH20");
    expect(base.getItem(COUPON_STORAGE_KEY)).toBe("FRESH20");
  });
});

describe("D6 cart quote coupon & pre-coupon free-delivery threshold", () => {
  it("evaluates free-delivery threshold on subtotal BEFORE coupon discount", () => {
    const now = 1_750_000_000_000;
    const db = createTestDb();
    seedSettings(db, now);
    const actor = makeActor(db);
    setSettings(db, {
      "delivery.charge_enabled": true,
      "delivery.free_above_enabled": true,
      "delivery.free_above_amount": 300_000, // Rs. 3,000
    });

    const cat = createCategory(db, actor, { name: "Tracksuits" });
    const prod = productSvc.createProduct(
      db,
      actor,
      productInputSchema.parse({
        name: "Winter Tracksuit",
        categoryId: cat.id,
        price: 350_000, // Rs. 3,500
        status: "published",
        variants: [{ sku: "D6-1", stock: 10 }],
      }),
    );

    createAdminCoupon(
      db,
      { id: actor.id, name: actor.name, email: "admin@zainwear.test", role: "admin", permissions: [] },
      couponInputSchema.parse({
        code: "WINTER1000",
        type: "fixed",
        value: 100_000, // Rs. 1,000 off -> discounted total Rs. 2,500 (< Rs. 3,000)
        minSubtotal: 0,
        isActive: true,
      }),
      { now },
    );

    const quote = quoteCart(db, { items: [{ variantId: prod.variants[0]!.id, quantity: 1 }], couponCode: "WINTER1000" }, now);
    expect(quote.subtotal).toBe(350_000);
    expect(quote.discountTotal).toBe(100_000);
    expect(quote.appliedCoupon?.code).toBe("WINTER1000");
    expect(quote.couponError).toBeNull();
    // D6: subtotal Rs. 3,500 >= Rs. 3,000 unlocks free delivery even though discounted total is Rs. 2,500
    expect(quote.delivery.isFree).toBe(true);
    expect(quote.delivery.freeDeliveryRemaining).toBe(0);
    expect(quote.grandTotal).toBe(250_000);
  });
});
