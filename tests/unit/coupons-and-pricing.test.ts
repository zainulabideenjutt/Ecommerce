import { beforeEach, describe, expect, it } from "vitest";
import type { DB } from "@/server/db/client";
import { couponRedemptions, coupons, orders } from "@/server/db/schema";
import { seedSettings } from "@/server/db/seed/settings";
import { createAdminCoupon } from "@/server/services/admin-coupons";
import { quoteCart } from "@/server/services/pricing";
import * as productSvc from "@/server/services/products";
import { setSettings } from "@/server/services/settings";
import { createCategory } from "@/server/services/taxonomy";
import { cartQuoteRequestSchema } from "@/shared/cart";
import { productInputSchema, type ProductInput } from "@/shared/catalog";
import { couponInputSchema } from "@/shared/coupons";
import { makeActor, seedOptions } from "../setup/catalog";
import { createTestDb } from "../setup/db";

const NOW = 1_750_000_000_000;
const HOUR = 3_600_000;

let db: DB;
let actor: ReturnType<typeof makeActor>;
let menId: number;
let fleeceId: number;
let womenId: number;

function addProduct(input: Partial<ProductInput> & { name: string }) {
  return productSvc.createProduct(
    db,
    actor,
    productInputSchema.parse({
      categoryId: fleeceId,
      price: 400_000, // Rs. 4,000
      status: "published",
      variants: [{ sku: `SKU-${Math.random().toString(36).slice(2, 8).toUpperCase()}`, stock: 10 }],
      ...input,
    }),
  );
}

beforeEach(() => {
  db = createTestDb();
  seedSettings(db, NOW);
  actor = makeActor(db);
  seedOptions(db);
  menId = createCategory(db, actor, { name: "Men", sortOrder: 1 }).id;
  fleeceId = createCategory(db, actor, { name: "Fleece Tracksuits", parentId: menId, sortOrder: 1 }).id;
  womenId = createCategory(db, actor, { name: "Women", sortOrder: 2 }).id;
});

describe("coupons & D6 pricing rules", () => {
  it("applies percentage coupon with maxDiscountPaisa cap and keeps D6 free delivery evaluated on subtotal before coupon", () => {
    setSettings(db, {
      "delivery.charge_enabled": true,
      "delivery.free_above_enabled": true,
      "delivery.free_above_amount": 350_000, // Rs. 3,500 threshold
    });
    const prod = addProduct({ name: "Winter Fleece", price: 400_000 }); // Rs. 4,000
    const variantId = prod.variants[0]!.id;

    createAdminCoupon(
      db,
      { id: actor.id, name: actor.name, email: "admin@zainwear.test", role: "admin", permissions: [] },
      couponInputSchema.parse({
        code: "winter20",
        type: "percent",
        value: 2000, // 20% = Rs. 800 off -> payable Rs. 3,200 (< Rs. 3,500!)
        maxDiscountPaisa: 70_000, // capped at Rs. 700 -> payable Rs. 3,300 (< Rs. 3,500!)
      }),
      { now: NOW },
    );

    const q = quoteCart(
      db,
      cartQuoteRequestSchema.parse({ items: [{ variantId, quantity: 1 }], couponCode: " WINTER20 " }),
      NOW,
    );
    expect(q.subtotal).toBe(400_000);
    expect(q.discountTotal).toBe(70_000);
    expect(q.appliedCoupon).toMatchObject({ code: "WINTER20", type: "percent", value: 2000, discountPaisa: 70_000 });
    expect(q.couponError).toBeNull();
    // D6: subtotal (Rs. 4,000) >= free_above_amount (Rs. 3,500), even though payable (Rs. 3,300) < Rs. 3,500!
    expect(q.delivery.isFree).toBe(true);
    expect(q.deliveryFee).toBe(0);
    expect(q.grandTotal).toBe(330_000);
  });

  it("caps fixed coupon discount at eligible subtotal and rejects below minOrderPaisa", () => {
    const prod = addProduct({ name: "Mesh Tracksuit", price: 200_000 });
    const variantId = prod.variants[0]!.id;

    createAdminCoupon(
      db,
      { id: actor.id, name: actor.name, email: "admin@zainwear.test", role: "admin", permissions: [] },
      couponInputSchema.parse({
        code: "FLAT500",
        type: "fixed",
        value: 50_000,
        minOrderPaisa: 300_000,
      }),
      { now: NOW },
    );

    const tooLow = quoteCart(db, { items: [{ variantId, quantity: 1 }], couponCode: "FLAT500" }, NOW);
    expect(tooLow.discountTotal).toBe(0);
    expect(tooLow.appliedCoupon).toBeNull();
    expect(tooLow.couponError).toContain("Rs. 3,000");

    const ok = quoteCart(db, { items: [{ variantId, quantity: 2 }], couponCode: "FLAT500" }, NOW);
    expect(ok.subtotal).toBe(400_000);
    expect(ok.discountTotal).toBe(50_000);
    expect(ok.grandTotal).toBe(350_000);
  });

  it("validates startsAt, endsAt, isActive, usageLimit, and perCustomerLimit", () => {
    const prod = addProduct({ name: "Terry Set", price: 300_000 });
    const variantId = prod.variants[0]!.id;
    const staff = { id: actor.id, name: actor.name, email: "admin@zainwear.test", role: "admin" as const, permissions: [] };

    createAdminCoupon(
      db,
      staff,
      couponInputSchema.parse({
        code: "WINDOW10",
        type: "percent",
        value: 1000,
        startsAt: NOW + HOUR,
        endsAt: NOW + 2 * HOUR,
        usageLimit: 1,
        perCustomerLimit: 1,
      }),
      { now: NOW },
    );

    expect(quoteCart(db, { items: [{ variantId, quantity: 1 }], couponCode: "WINDOW10" }, NOW).couponError).toContain(
      "isn't active yet",
    );
    expect(
      quoteCart(db, { items: [{ variantId, quantity: 1 }], couponCode: "WINDOW10" }, NOW + 3 * HOUR).couponError,
    ).toContain("expired");
    expect(
      quoteCart(db, { items: [{ variantId, quantity: 1 }], couponCode: "WINDOW10" }, NOW + HOUR + 1000).discountTotal,
    ).toBe(30_000);

    // Exhaust perCustomerLimit via couponRedemptions row
    const couponRow = db.select().from(coupons).all()[0]!;
    const orderRow = db
      .insert(orders)
      .values({
        orderNumber: "10001",
        status: "pending_confirmation",
        paymentMethod: "cod",
        paymentStatus: "unpaid",
        customerName: "Ali",
        phone: "+923001112233",
        cityName: "Lahore",
        province: "Punjab",
        addressLine: "123 Mall Road Lahore",
        subtotal: 300_000,
        grandTotal: 270_000,
        createdAt: NOW,
        updatedAt: NOW,
      })
      .returning()
      .get();
    db.insert(couponRedemptions)
      .values({
        couponId: couponRow.id,
        orderId: orderRow.id,
        userId: null,
        phone: "+923001112233",
        discountPaisa: 30_000,
        createdAt: NOW,
      })
      .run();

    const repeat = quoteCart(
      db,
      { items: [{ variantId, quantity: 1 }], couponCode: "WINDOW10" },
      NOW + HOUR + 1000,
      { phone: "+923001112233" },
    );
    expect(repeat.discountTotal).toBe(0);
    expect(repeat.couponError).toContain("already used");
  });

  it("scopes product-targeted and parent-category-targeted coupons (including child categories)", () => {
    const menFleece = addProduct({ name: "Men Fleece", categoryId: fleeceId, price: 400_000 });
    const womenSet = addProduct({ name: "Women Set", categoryId: womenId, price: 200_000 });
    const staff = { id: actor.id, name: actor.name, email: "admin@zainwear.test", role: "admin" as const, permissions: [] };

    createAdminCoupon(
      db,
      staff,
      couponInputSchema.parse({
        code: "MENONLY",
        type: "percent",
        value: 1000, // 10%
        appliesTo: "categories",
        categoryIds: [menId], // Parent category should cover fleeceId child
      }),
      { now: NOW },
    );

    const qCat = quoteCart(
      db,
      {
        items: [
          { variantId: menFleece.variants[0]!.id, quantity: 1 },
          { variantId: womenSet.variants[0]!.id, quantity: 1 },
        ],
        couponCode: "MENONLY",
      },
      NOW,
    );
    // 10% only on Men Fleece (Rs. 4,000) -> Rs. 400
    expect(qCat.discountTotal).toBe(40_000);

    createAdminCoupon(
      db,
      staff,
      couponInputSchema.parse({
        code: "WOMENPROD",
        type: "fixed",
        value: 50_000,
        appliesTo: "products",
        productIds: [womenSet.id],
      }),
      { now: NOW },
    );
    const notEligible = quoteCart(
      db,
      { items: [{ variantId: menFleece.variants[0]!.id, quantity: 1 }], couponCode: "WOMENPROD" },
      NOW,
    );
    expect(notEligible.discountTotal).toBe(0);
    expect(notEligible.couponError).toContain("does not apply");
  });

  it("scales tax proportionally on GST-exclusive carts when a coupon applies", () => {
    setSettings(db, { "tax.prices_include_tax": false });
    const prod = addProduct({ name: "Taxed Suit", price: 100_000, gstPercent: 18 });
    const variantId = prod.variants[0]!.id;
    const staff = { id: actor.id, name: actor.name, email: "admin@zainwear.test", role: "admin" as const, permissions: [] };
    createAdminCoupon(
      db,
      staff,
      couponInputSchema.parse({ code: "HALF", type: "percent", value: 5000 }),
      { now: NOW },
    );
    const q = quoteCart(db, { items: [{ variantId, quantity: 1 }], couponCode: "HALF" }, NOW);
    expect(q.subtotal).toBe(100_000);
    expect(q.discountTotal).toBe(50_000);
    expect(q.taxTotal).toBe(9_000); // 18% of Rs. 500
    expect(q.grandTotal).toBe(59_000);
  });
});
