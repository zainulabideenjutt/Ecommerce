import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { DB } from "@/server/db/client";
import { productVariants } from "@/server/db/schema";
import { seedSettings } from "@/server/db/seed/settings";
import { computeDeliveryQuote, computeLineTax, quoteCart } from "@/server/services/pricing";
import * as productSvc from "@/server/services/products";
import { setSettings } from "@/server/services/settings";
import { createCategory, updateCategory } from "@/server/services/taxonomy";
import { cartQuoteRequestSchema } from "@/shared/cart";
import { productInputSchema, type ProductInput } from "@/shared/catalog";
import { makeActor, seedOptions } from "../setup/catalog";
import { createTestDb } from "../setup/db";

// Phase 6: FR-5.2, FR-5.4, FR-S.3, FR-T.1, D6, D10, NFR-15.

const NOW = 1_750_000_000_000;
const HOUR = 3_600_000;

let db: DB;
let actor: ReturnType<typeof makeActor>;
let opt: ReturnType<typeof seedOptions>;
let menId: number;
let fleeceId: number;

function addProduct(input: Partial<ProductInput> & { name: string }) {
  return productSvc.createProduct(
    db,
    actor,
    productInputSchema.parse({
      categoryId: fleeceId,
      price: 400_000,
      status: "published",
      variants: [{ sku: `SKU-${Math.random().toString(36).slice(2, 8).toUpperCase()}`, stock: 5 }],
      ...input,
    }),
  );
}

const quote = (items: { variantId: number; quantity: number }[], now = NOW) =>
  quoteCart(db, cartQuoteRequestSchema.parse({ items }), now);

const setStock = (variantId: number, stock: number) =>
  db.update(productVariants).set({ stock }).where(eq(productVariants.id, variantId)).run();

beforeEach(() => {
  db = createTestDb();
  seedSettings(db, NOW);
  actor = makeActor(db);
  opt = seedOptions(db);
  menId = createCategory(db, actor, { name: "Men", sortOrder: 1 }).id;
  fleeceId = createCategory(db, actor, { name: "Fleece Tracksuits", parentId: menId, sortOrder: 1 }).id;
});

describe("computeLineTax (D10, FR-T.1)", () => {
  it("extracts GST from tax-inclusive prices", () => {
    // Rs. 1,180 incl. 18% GST → Rs. 180 tax.
    expect(computeLineTax(118_000, 18, true)).toBe(18_000);
    expect(computeLineTax(100_000, 17, true)).toBe(Math.round((100_000 * 17) / 117));
  });

  it("adds GST on top of tax-exclusive prices", () => {
    expect(computeLineTax(100_000, 18, false)).toBe(18_000);
  });

  it("returns 0 with no GST or no amount", () => {
    expect(computeLineTax(100_000, null, true)).toBe(0);
    expect(computeLineTax(100_000, 0, false)).toBe(0);
    expect(computeLineTax(0, 18, true)).toBe(0);
  });
});

describe("computeDeliveryQuote (FR-S.0–S.3, D6)", () => {
  it("is free while delivery charges are off", () => {
    const d = computeDeliveryQuote(50_000, { chargeEnabled: false, freeAboveEnabled: false, freeAboveAmount: null });
    expect(d).toMatchObject({ isFree: true, fee: 0, label: "Free", pendingCity: false, freeDeliveryRemaining: null });
    expect(d.message).toBe("Free delivery all over Pakistan");
  });

  it("shows how much more is needed for free delivery, based on subtotal before coupon", () => {
    const rule = { chargeEnabled: true, freeAboveEnabled: true, freeAboveAmount: 300_000 };
    expect(computeDeliveryQuote(250_000, rule)).toMatchObject({
      isFree: false,
      pendingCity: true,
      freeDeliveryRemaining: 50_000,
    });
    // Exactly at the threshold qualifies.
    expect(computeDeliveryQuote(300_000, rule)).toMatchObject({ isFree: true, fee: 0, freeDeliveryRemaining: 0 });
  });

  it("defers the fee to checkout when charging without a free threshold", () => {
    const d = computeDeliveryQuote(900_000, { chargeEnabled: true, freeAboveEnabled: false, freeAboveAmount: null });
    expect(d).toMatchObject({ isFree: false, pendingCity: true, label: "Calculated at checkout", freeDeliveryRemaining: null });
  });

  it("charges the chosen city's fee; without a city it shows the lowest one", () => {
    const rule = { chargeEnabled: true, freeAboveEnabled: true, freeAboveAmount: 300_000, fees: { min: 15_000, max: 35_000 } };
    expect(computeDeliveryQuote(250_000, rule)).toMatchObject({ pendingCity: true, fee: 0, label: "From Rs. 150" });
    expect(computeDeliveryQuote(250_000, rule, 35_000)).toMatchObject({
      pendingCity: false,
      isFree: false,
      fee: 35_000,
      label: "Rs. 350",
      freeDeliveryRemaining: 50_000,
    });
    // One paisa below the threshold still pays; at the threshold it's free in every city.
    expect(computeDeliveryQuote(299_999, rule, 35_000)).toMatchObject({ fee: 35_000, freeDeliveryRemaining: 1 });
    expect(computeDeliveryQuote(300_000, rule, 35_000)).toMatchObject({ isFree: true, fee: 0, freeDeliveryRemaining: 0 });
    // A city whose zone is free has nothing left to unlock.
    expect(computeDeliveryQuote(100_000, rule, 0)).toMatchObject({ isFree: true, fee: 0, freeDeliveryRemaining: null });
  });

  it("knows the fee before a city is chosen when every city pays the same", () => {
    const rule = { chargeEnabled: true, freeAboveEnabled: false, freeAboveAmount: null, fees: { min: 20_000, max: 20_000 } };
    expect(computeDeliveryQuote(100_000, rule)).toMatchObject({ pendingCity: false, fee: 20_000, label: "Rs. 200" });
  });
});

describe("quoteCart", () => {
  it("prices lines on the server with sale windows and builds totals (FR-5.2)", () => {
    const onSale = addProduct({
      name: "Winter Fleece",
      price: 500_000,
      salePrice: 380_000,
      saleStartsAt: NOW - HOUR,
      saleEndsAt: NOW + HOUR,
      variants: [{ sku: "ZW-WF-M", optionValueIds: [opt.size.M!, opt.colour.Black!], stock: 10 }],
    });
    const plain = addProduct({ name: "Classic Hoodie", price: 250_000, variants: [{ sku: "ZW-CH-L", stock: 10 }] });

    const q = quote([
      { variantId: onSale.variants[0]!.id, quantity: 2 },
      { variantId: plain.variants[0]!.id, quantity: 1 },
    ]);

    expect(q.lines).toHaveLength(2);
    const [a, b] = q.lines;
    expect(a).toMatchObject({ unitPrice: 380_000, listPrice: 500_000, onSale: true, quantity: 2, lineTotal: 760_000 });
    expect(a!.discountPercent).toBe(24);
    expect(a!.variantLabel).toContain("M");
    expect(a!.variantLabel).toContain("Black");
    expect(a!.categorySlug).toBe("fleece-tracksuits");
    expect(b).toMatchObject({ unitPrice: 250_000, onSale: false, lineTotal: 250_000 });
    expect(q.subtotal).toBe(1_010_000);
    expect(q.itemCount).toBe(3);
    expect(q.discountTotal).toBe(0);
    expect(q.delivery.label).toBe("Free");
    expect(q.grandTotal).toBe(1_010_000);
    expect(q.canCheckout).toBe(true);
    expect(q.warnings).toEqual([]);
  });

  it("ignores the sale price outside its window", () => {
    const p = addProduct({
      name: "Expired Sale",
      price: 500_000,
      salePrice: 300_000,
      saleStartsAt: NOW - 3 * HOUR,
      saleEndsAt: NOW - HOUR,
    });
    const future = addProduct({ name: "Future Sale", price: 500_000, salePrice: 300_000, saleStartsAt: NOW + HOUR });
    const q = quote([
      { variantId: p.variants[0]!.id, quantity: 1 },
      { variantId: future.variants[0]!.id, quantity: 1 },
    ]);
    expect(q.lines.map((l) => l.unitPrice)).toEqual([500_000, 500_000]);
    expect(q.lines.every((l) => !l.onSale)).toBe(true);
  });

  it("uses variant price overrides", () => {
    const p = addProduct({
      name: "Sized Price",
      price: 400_000,
      variants: [
        { sku: "SP-M", optionValueIds: [opt.size.M!], stock: 5 },
        { sku: "SP-XXL", optionValueIds: [opt.size.XXL!], price: 450_000, stock: 5 },
      ],
    });
    const q = quote([{ variantId: p.variants[1]!.id, quantity: 1 }]);
    expect(q.lines[0]!.unitPrice).toBe(450_000);
  });

  it("keeps GST inside tax-inclusive totals and adds it for exclusive pricing (D10)", () => {
    const p = addProduct({ name: "Taxed", price: 118_000, gstPercent: 18 });
    const inclusive = quote([{ variantId: p.variants[0]!.id, quantity: 2 }]);
    expect(inclusive.pricesIncludeTax).toBe(true);
    expect(inclusive.taxTotal).toBe(36_000);
    expect(inclusive.grandTotal).toBe(236_000);

    setSettings(db, { "tax.prices_include_tax": false });
    const exclusive = quote([{ variantId: p.variants[0]!.id, quantity: 2 }]);
    expect(exclusive.pricesIncludeTax).toBe(false);
    expect(exclusive.taxTotal).toBe(Math.round((236_000 * 18) / 100));
    expect(exclusive.grandTotal).toBe(236_000 + exclusive.taxTotal);
  });

  it("caps quantity at stock with an 'Only X left' warning (FR-5.4)", () => {
    const p = addProduct({ name: "Few Left", variants: [{ sku: "FL-1", stock: 3 }] });
    const q = quote([{ variantId: p.variants[0]!.id, quantity: 5 }]);
    expect(q.lines[0]).toMatchObject({
      requestedQuantity: 5,
      quantity: 3,
      availableStock: 3,
      atMaxStock: true,
      lowStock: true,
      wasAdjusted: true,
      lineTotal: 1_200_000,
    });
    expect(q.warnings).toHaveLength(1);
    expect(q.warnings[0]).toMatchObject({ code: "STOCK_LOWERED", adjustedQuantity: 3 });
    expect(q.warnings[0]!.message).toContain("Only 3 left");
  });

  it("lowers the quantity when stock drops after the item was added", () => {
    const p = addProduct({ name: "Dropping", variants: [{ sku: "DR-1", stock: 8 }] });
    const id = p.variants[0]!.id;
    expect(quote([{ variantId: id, quantity: 4 }]).lines[0]!.quantity).toBe(4);
    setStock(id, 2);
    const after = quote([{ variantId: id, quantity: 4 }]);
    expect(after.lines[0]).toMatchObject({ quantity: 2, wasAdjusted: true });
    expect(after.warnings[0]!.code).toBe("STOCK_LOWERED");
  });

  it("flags out-of-stock lines and blocks checkout", () => {
    const p = addProduct({ name: "Sold Out", variants: [{ sku: "SO-1", stock: 0 }] });
    const ok = addProduct({ name: "In Stock" });
    const q = quote([
      { variantId: p.variants[0]!.id, quantity: 1 },
      { variantId: ok.variants[0]!.id, quantity: 1 },
    ]);
    expect(q.lines[0]).toMatchObject({ outOfStock: true, quantity: 0, lineTotal: 0 });
    expect(q.warnings.map((w) => w.code)).toEqual(["OUT_OF_STOCK"]);
    expect(q.subtotal).toBe(400_000);
    expect(q.canCheckout).toBe(false);
  });

  it("removes unavailable items: draft, deleted, inactive variant, inactive category, unknown", () => {
    const draft = addProduct({ name: "Draft One", status: "draft" });
    const deleted = addProduct({ name: "Deleted One" });
    productSvc.deleteProduct(db, actor, deleted.id);
    const multi = addProduct({
      name: "Variant Off",
      variants: [
        { sku: "VO-1", optionValueIds: [opt.size.M!], stock: 5 },
        { sku: "VO-2", optionValueIds: [opt.size.L!], stock: 5, isActive: false },
      ],
    });
    const hiddenCat = createCategory(db, actor, { name: "Hidden", parentId: menId }).id;
    const inHidden = addProduct({ name: "In Hidden", categoryId: hiddenCat });
    updateCategory(db, actor, hiddenCat, { isActive: false });

    const ids = [draft.variants[0]!.id, deleted.variants[0]!.id, multi.variants[1]!.id, inHidden.variants[0]!.id, 987_654];
    const q = quote(ids.map((variantId) => ({ variantId, quantity: 1 })));
    expect(q.lines).toEqual([]);
    expect(q.removedVariantIds.sort()).toEqual([...ids].sort());
    expect(q.warnings.every((w) => w.code === "UNAVAILABLE")).toBe(true);
    expect(q.warnings.find((w) => w.variantId === draft.variants[0]!.id)!.message).toContain("Draft One");
    expect(q.itemCount).toBe(0);
    expect(q.canCheckout).toBe(false);
  });

  it("also removes items whose parent category is disabled", () => {
    const p = addProduct({ name: "Parent Off" });
    updateCategory(db, actor, menId, { isActive: false });
    expect(quote([{ variantId: p.variants[0]!.id, quantity: 1 }]).removedVariantIds).toEqual([p.variants[0]!.id]);
  });

  it("merges duplicate lines for the same variant", () => {
    const p = addProduct({ name: "Dupe", variants: [{ sku: "DU-1", stock: 20 }] });
    const id = p.variants[0]!.id;
    const q = quote([
      { variantId: id, quantity: 2 },
      { variantId: id, quantity: 3 },
    ]);
    expect(q.lines).toHaveLength(1);
    expect(q.lines[0]!.quantity).toBe(5);
  });

  it("ignores prices and totals sent by the client (NFR-15)", () => {
    const p = addProduct({ name: "Tamper", price: 400_000 });
    const parsed = cartQuoteRequestSchema.parse({
      items: [{ variantId: p.variants[0]!.id, quantity: 1, price: 1, unitPrice: 1, lineTotal: 1 }],
      subtotal: 1,
      total: 1,
    });
    expect(parsed.items[0]).toEqual({ variantId: p.variants[0]!.id, quantity: 1 });
    const q = quoteCart(db, parsed, NOW);
    expect(q.lines[0]!.unitPrice).toBe(400_000);
    expect(q.grandTotal).toBe(400_000);
  });

  it("returns an empty zero quote for an empty bag", () => {
    const q = quote([]);
    expect(q).toMatchObject({ lines: [], itemCount: 0, subtotal: 0, grandTotal: 0, canCheckout: false });
    expect(q.openParcelText.length).toBeGreaterThan(0);
  });

  it("reports free-delivery progress from the subtotal when charges are on (D6)", () => {
    setSettings(db, {
      "delivery.charge_enabled": true,
      "delivery.free_above_enabled": true,
      "delivery.free_above_amount": 1_000_000,
    });
    const p = addProduct({ name: "Threshold", price: 400_000, variants: [{ sku: "TH-1", stock: 10 }] });
    const below = quote([{ variantId: p.variants[0]!.id, quantity: 2 }]);
    expect(below.delivery).toMatchObject({ isFree: false, freeDeliveryRemaining: 200_000 });
    const above = quote([{ variantId: p.variants[0]!.id, quantity: 3 }]);
    expect(above.delivery).toMatchObject({ isFree: true, freeDeliveryRemaining: 0 });
  });

  it("flags COD-disabled products", () => {
    const p = addProduct({ name: "No COD", codDisabled: true });
    const q = quote([{ variantId: p.variants[0]!.id, quantity: 1 }]);
    expect(q.hasCodDisabledItem).toBe(true);
    expect(q.lines[0]!.codDisabled).toBe(true);
  });
});
