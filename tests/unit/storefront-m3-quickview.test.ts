import { describe, expect, it } from "vitest";
import {
  findVariantForSelection,
  formatVariantLabel,
  isOptionInStock,
  optionsMapFromVariant,
  pickInitialVariant,
} from "@/components/store/catalog/variant-utils";
import {
  CARD_NEW_FOR_MS,
  getProductCardDefaultVariantId,
  resolveProductCardBadge,
  sliceProductCardSwatches,
} from "@/components/store/product-card-helpers";
import { seedSettings } from "@/server/db/seed/settings";
import * as productSvc from "@/server/services/products";
import { getStorefrontProductDetail } from "@/server/services/storefront-catalog";
import { createCategory } from "@/server/services/taxonomy";
import { productInputSchema } from "@/shared/catalog";
import type { StorefrontProductVariant } from "@/shared/storefront";
import { makeActor, seedOptions } from "../setup/catalog";
import { createTestDb } from "../setup/db";

function makeVariant(
  id: number,
  colorId: number,
  colorVal: string,
  sizeId: number,
  sizeVal: string,
  stock: number,
  isDefault = false,
): StorefrontProductVariant {
  return {
    id,
    sku: `ZW-${id}`,
    listPrice: 499_900,
    effectivePrice: 399_900,
    onSale: true,
    discountPercent: 20,
    stock,
    isDefault,
    options: [
      {
        attributeId: 1,
        attributeName: "Colour",
        attributeSlug: "colour",
        attributeKind: "color",
        valueId: colorId,
        value: colorVal,
        slug: colorVal.toLowerCase(),
        colorHex: colorVal === "Black" ? "#111111" : "#1f2a44",
      },
      {
        attributeId: 2,
        attributeName: "Size",
        attributeSlug: "size",
        attributeKind: "size",
        valueId: sizeId,
        value: sizeVal,
        slug: sizeVal.toLowerCase(),
        colorHex: null,
      },
    ],
  };
}

describe("Quick View & PDP variant selection helpers", () => {
  const variants: StorefrontProductVariant[] = [
    makeVariant(1, 10, "Black", 20, "S", 0, true),
    makeVariant(2, 10, "Black", 21, "M", 4, false),
    makeVariant(3, 11, "Navy", 21, "M", 0, false),
    makeVariant(4, 11, "Navy", 22, "L", 3, false),
  ];

  it("picks preferred color in-stock variant or falls back to in-stock default", () => {
    expect(pickInitialVariant(variants)?.id).toBe(2);
    expect(pickInitialVariant(variants, "Navy")?.id).toBe(4);
    expect(pickInitialVariant(variants, "navy")?.id).toBe(4);
    expect(pickInitialVariant([])).toBeNull();
  });

  it("resolves exact variant match and gracefully falls back to in-stock when combo does not exist", () => {
    const initial = pickInitialVariant(variants)!;
    const selection = optionsMapFromVariant(initial);
    expect(selection).toEqual({ 1: 10, 2: 21 });

    // Switching size to S (id 20) with Black (10) matches variant 1 (OOS)
    const blackS = findVariantForSelection(variants, { 1: 10, 2: 20 }, 2, 20);
    expect(blackS?.id).toBe(1);

    // Switching colour to Navy (11) while Size S (20) is selected (no Navy/S exists) falls back to in-stock Navy/L (4)
    const navyFallback = findVariantForSelection(variants, { 1: 11, 2: 20 }, 1, 11);
    expect(navyFallback?.id).toBe(4);
  });

  it("computes combo-aware option availability and formatted variant labels", () => {
    expect(isOptionInStock(variants, { 1: 10, 2: 21 }, 2, 20)).toBe(false);
    expect(isOptionInStock(variants, { 1: 10, 2: 21 }, 2, 21)).toBe(true);
    expect(isOptionInStock(variants, { 1: 10, 2: 21 }, 2, 22)).toBe(true);

    expect(formatVariantLabel(variants[1]!)).toBe("Black / M");
    expect(formatVariantLabel(null)).toBeNull();
  });
});

describe("ProductCard badge, swatch, and default-variant helpers", () => {
  const NOW = 1_750_000_000_000;

  it("enforces badge priority: Out of stock > Sale % > New > null", () => {
    expect(
      resolveProductCardBadge(
        { inStock: false, onSale: true, discountPercent: 25, createdAt: NOW - 1000 },
        NOW,
      ),
    ).toEqual({ kind: "out_of_stock" });

    expect(
      resolveProductCardBadge(
        { inStock: true, onSale: true, discountPercent: 20, createdAt: NOW - 1000 },
        NOW,
      ),
    ).toEqual({ kind: "sale", discountPercent: 20 });

    expect(
      resolveProductCardBadge(
        { inStock: true, onSale: false, discountPercent: 0, createdAt: NOW - 1000 },
        NOW,
      ),
    ).toEqual({ kind: "new" });

    expect(
      resolveProductCardBadge(
        { inStock: true, onSale: false, discountPercent: 0, createdAt: NOW - CARD_NEW_FOR_MS - 1 },
        NOW,
      ),
    ).toBeNull();
  });

  it("picks default variantId for Wishlist quick-save and caps visible swatches at 4", () => {
    expect(
      getProductCardDefaultVariantId({
        quickAdd: { kind: "single", variantId: 42, stock: 5 },
      }),
    ).toBe(42);

    expect(
      getProductCardDefaultVariantId({
        quickAdd: {
          kind: "options",
          attributeName: "Size",
          options: [
            { label: "S", variantId: 11, stock: 0 },
            { label: "M", variantId: 12, stock: 3 },
          ],
        },
      }),
    ).toBe(12);

    expect(
      getProductCardDefaultVariantId({ quickAdd: { kind: "none" } }),
    ).toBeNull();

    expect(sliceProductCardSwatches([{ label: "Black", colorHex: "#111111" }])).toEqual({
      visible: [],
      moreCount: 0,
    });

    const five = [
      { label: "Black", colorHex: "#111111" },
      { label: "Navy", colorHex: "#1f2a44" },
      { label: "Grey", colorHex: "#9ca3af" },
      { label: "Olive", colorHex: "#556b2f" },
      { label: "White", colorHex: "#ffffff" },
    ];
    expect(sliceProductCardSwatches(five)).toEqual({
      visible: five.slice(0, 4),
      moreCount: 1,
    });

    expect(
      sliceProductCardSwatches([
        { label: "Black", colorHex: "#111111" },
        { label: " black ", colorHex: "#111111" },
      ]),
    ).toEqual({
      visible: [],
      moreCount: 0,
    });

    expect(
      sliceProductCardSwatches([
        { label: "Black", colorHex: "#111111" },
        { label: "black", colorHex: "#111111" },
        { label: "Navy", colorHex: "#1f2a44" },
        { label: "Grey", colorHex: "#9ca3af" },
        { label: "Olive", colorHex: "#556b2f" },
        { label: "White", colorHex: "#ffffff" },
      ]),
    ).toEqual({
      visible: five.slice(0, 4),
      moreCount: 1,
    });
  });

  it("integrates with getStorefrontProductDetail for Quick View & PDP variant resolution", () => {
    const db = createTestDb();
    seedSettings(db, NOW);
    const actor = makeActor(db);
    const opt = seedOptions(db);
    const men = createCategory(db, actor, { name: "Men", sortOrder: 1 });

    const created = productSvc.createProduct(
      db,
      actor,
      productInputSchema.parse({
        name: "Zain Pro Fleece Tracksuit",
        categoryId: men.id,
        price: 499_900,
        salePrice: 399_900,
        status: "published",
        variants: [
          { sku: "ZPF-S-BLK", optionValueIds: [opt.size.S!, opt.colour.Black!], stock: 0 },
          { sku: "ZPF-M-BLK", optionValueIds: [opt.size.M!, opt.colour.Black!], stock: 3 },
          { sku: "ZPF-L-NVY", optionValueIds: [opt.size.L!, opt.colour.Navy!], stock: 5 },
        ],
      }),
    );

    const detail = getStorefrontProductDetail(db, created.slug, NOW);
    expect(detail).not.toBeNull();
    expect(detail!.ratingCount).toBe(0); // Rating summary stays hidden unless real reviews exist

    const initial = pickInitialVariant(detail!.variants);
    expect(initial?.sku).toBe("ZPF-M-BLK");
    expect(formatVariantLabel(initial)).toBe("M / Black");

    const navyPicked = pickInitialVariant(detail!.variants, "Navy");
    expect(navyPicked?.sku).toBe("ZPF-L-NVY");
  });
});
