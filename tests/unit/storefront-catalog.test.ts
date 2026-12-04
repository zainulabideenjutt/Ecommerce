import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { DB } from "@/server/db/client";
import { productImages, products, productVariants, variantOptionValues } from "@/server/db/schema";
import { seedSettings } from "@/server/db/seed/settings";
import * as productSvc from "@/server/services/products";
import { getPopularProducts, searchStorefrontProducts, syncProductFts } from "@/server/services/search";
import {
  computeEffectivePrice,
  getPublicCategoryBySlug,
  getRelatedProducts,
  getStorefrontFacets,
  getStorefrontProductDetail,
  listPublicBrands,
  listPublicCategories,
  listStorefrontProducts,
} from "@/server/services/storefront-catalog";
import { createBrand, createCategory, createTag, updateCategory } from "@/server/services/taxonomy";
import { productInputSchema, type ProductInput } from "@/shared/catalog";
import { storefrontProductQuerySchema } from "@/shared/storefront";
import { makeActor, seedOptions } from "../setup/catalog";
import { createTestDb } from "../setup/db";

const NOW = 1_750_000_000_000; // Fixed UTC timestamp for deterministic sale-window tests.
const HOUR = 3_600_000;

let db: DB;
let actor: ReturnType<typeof makeActor>;
let opt: ReturnType<typeof seedOptions>;
let menId: number;
let fleeceId: number;
let summerId: number;
let womenId: number;
let inactiveCatId: number;
let inactiveParentId: number;
let orphanActiveChildId: number;
let brandZainId: number;
let brandNorthId: number;

function addProduct(input: Partial<ProductInput> & { name: string; sku?: string }) {
  const { sku, ...rest } = input;
  return productSvc.createProduct(
    db,
    actor,
    productInputSchema.parse({
      categoryId: fleeceId,
      price: 499_900,
      status: "published",
      variants: [{ sku: sku ?? `SKU-${Math.random().toString(36).slice(2, 8).toUpperCase()}`, stock: 5 }],
      ...rest,
    }),
  );
}

beforeEach(() => {
  db = createTestDb();
  seedSettings(db, NOW);
  actor = makeActor(db);
  opt = seedOptions(db);

  menId = createCategory(db, actor, { name: "Men", sortOrder: 1, metaTitle: "Men Tracksuits", metaDescription: "Best men tracksuits" }).id;
  fleeceId = createCategory(db, actor, { name: "Fleece Tracksuits", parentId: menId, sortOrder: 1 }).id;
  summerId = createCategory(db, actor, { name: "Summer Tracksuits", parentId: menId, sortOrder: 2 }).id;
  womenId = createCategory(db, actor, { name: "Women", sortOrder: 2 }).id;

  inactiveCatId = createCategory(db, actor, { name: "Hidden Sub", parentId: menId, isActive: false }).id;
  inactiveParentId = createCategory(db, actor, { name: "Archived", isActive: true }).id;
  orphanActiveChildId = createCategory(db, actor, { name: "Orphan Child", parentId: inactiveParentId, isActive: true }).id;
  updateCategory(db, actor, inactiveParentId, { isActive: false });

  brandZainId = createBrand(db, actor, { name: "Zain Wear" }).id;
  brandNorthId = createBrand(db, actor, { name: "North Peak" }).id;
});

describe("computeEffectivePrice", () => {
  it("returns list price when there is no sale or salePrice >= listPrice", () => {
    expect(computeEffectivePrice({ price: 499_900, salePrice: null, saleStartsAt: null, saleEndsAt: null }, NOW)).toEqual({
      listPrice: 499_900,
      effectivePrice: 499_900,
      onSale: false,
      discountPercent: 0,
    });
    expect(computeEffectivePrice({ price: 499_900, salePrice: 499_900, saleStartsAt: null, saleEndsAt: null }, NOW)).toEqual({
      listPrice: 499_900,
      effectivePrice: 499_900,
      onSale: false,
      discountPercent: 0,
    });
    expect(computeEffectivePrice({ price: 499_900, salePrice: 550_000, saleStartsAt: null, saleEndsAt: null }, NOW)).toEqual({
      listPrice: 499_900,
      effectivePrice: 499_900,
      onSale: false,
      discountPercent: 0,
    });
  });

  it("applies active sale price within start/end bounds (inclusive) and with open bounds", () => {
    expect(
      computeEffectivePrice({ price: 500_000, salePrice: 375_000, saleStartsAt: null, saleEndsAt: null }, NOW),
    ).toEqual({
      listPrice: 500_000,
      effectivePrice: 375_000,
      onSale: true,
      discountPercent: 25,
    });

    expect(
      computeEffectivePrice({ price: 500_000, salePrice: 400_000, saleStartsAt: NOW - HOUR, saleEndsAt: NOW + HOUR }, NOW),
    ).toEqual({
      listPrice: 500_000,
      effectivePrice: 400_000,
      onSale: true,
      discountPercent: 20,
    });

    // Exact boundary instants are inclusive.
    expect(
      computeEffectivePrice({ price: 500_000, salePrice: 400_000, saleStartsAt: NOW, saleEndsAt: NOW + HOUR }, NOW).onSale,
    ).toBe(true);
    expect(
      computeEffectivePrice({ price: 500_000, salePrice: 400_000, saleStartsAt: NOW - HOUR, saleEndsAt: NOW }, NOW).onSale,
    ).toBe(true);
  });

  it("ignores sale not started yet (saleStartsAt > now) and expired sale (saleEndsAt < now)", () => {
    expect(
      computeEffectivePrice({ price: 500_000, salePrice: 350_000, saleStartsAt: NOW + 1, saleEndsAt: NOW + HOUR }, NOW),
    ).toEqual({
      listPrice: 500_000,
      effectivePrice: 500_000,
      onSale: false,
      discountPercent: 0,
    });

    expect(
      computeEffectivePrice({ price: 500_000, salePrice: 350_000, saleStartsAt: NOW - 2 * HOUR, saleEndsAt: NOW - 1 }, NOW),
    ).toEqual({
      listPrice: 500_000,
      effectivePrice: 500_000,
      onSale: false,
      discountPercent: 0,
    });
  });

  it("rounds discount percentage to the nearest integer", () => {
    // 100000 / 300000 = 33.333% -> 33
    expect(
      computeEffectivePrice({ price: 300_000, salePrice: 200_000, saleStartsAt: null, saleEndsAt: null }, NOW).discountPercent,
    ).toBe(33);
    // 200000 / 300000 = 66.666% -> 67
    expect(
      computeEffectivePrice({ price: 300_000, salePrice: 100_000, saleStartsAt: null, saleEndsAt: null }, NOW).discountPercent,
    ).toBe(67);
    // 100000 / 499900 = 20.004% -> 20
    expect(
      computeEffectivePrice({ price: 499_900, salePrice: 399_900, saleStartsAt: null, saleEndsAt: null }, NOW).discountPercent,
    ).toBe(20);
  });
});

describe("listPublicCategories & getPublicCategoryBySlug", () => {
  it("returns active tree only, hides inactive categories, and counts published non-deleted products", () => {
    addProduct({ name: "Men Root Item", categoryId: menId, sku: "MR-1" });
    addProduct({ name: "Fleece Published 1", categoryId: fleeceId, sku: "FP-1" });
    addProduct({ name: "Fleece Published 2", categoryId: fleeceId, sku: "FP-2" });
    addProduct({ name: "Fleece Draft", categoryId: fleeceId, status: "draft", sku: "FD-1" });
    addProduct({ name: "Fleece Hidden", categoryId: fleeceId, status: "hidden", sku: "FH-1" });
    const toDelete = addProduct({ name: "Fleece Deleted", categoryId: fleeceId, sku: "FDEL-1" });
    productSvc.deleteProduct(db, actor, toDelete.id);

    addProduct({ name: "Summer Item", categoryId: summerId, sku: "SI-1" });
    addProduct({ name: "Inactive Sub Item", categoryId: inactiveCatId, sku: "IS-1" });
    addProduct({ name: "Orphan Child Item", categoryId: orphanActiveChildId, sku: "OC-1" });

    const tree = listPublicCategories(db);
    expect(tree.map((c) => c.slug)).toEqual(["men", "women"]);

    const men = tree[0]!;
    expect(men.productCount).toBe(4); // 1 direct + 2 fleece + 1 summer (inactive sub excluded)
    expect(men.children?.map((c) => ({ slug: c.slug, count: c.productCount }))).toEqual([
      { slug: "fleece-tracksuits", count: 2 },
      { slug: "summer-tracksuits", count: 1 },
    ]);
    expect(tree[1]!.productCount).toBe(0);

    const menDetail = getPublicCategoryBySlug(db, "MEN");
    expect(menDetail).toMatchObject({
      slug: "men",
      productCount: 4,
      parent: null,
      metaTitle: "Men Tracksuits",
      metaDescription: "Best men tracksuits",
    });
    expect(menDetail?.children.map((c) => c.slug)).toEqual(["fleece-tracksuits", "summer-tracksuits"]);

    const fleeceDetail = getPublicCategoryBySlug(db, "fleece-tracksuits");
    expect(fleeceDetail).toMatchObject({
      slug: "fleece-tracksuits",
      productCount: 2,
      parent: { id: menId, name: "Men", slug: "men" },
      children: [],
    });

    expect(getPublicCategoryBySlug(db, "hidden-sub")).toBeNull();
    expect(getPublicCategoryBySlug(db, "archived")).toBeNull();
    expect(getPublicCategoryBySlug(db, "orphan-child")).toBeNull();
    expect(getPublicCategoryBySlug(db, "does-not-exist")).toBeNull();
  });
});

describe("listStorefrontProducts", () => {
  it("excludes draft, hidden, soft-deleted, and inactive-category products", () => {
    addProduct({ name: "Visible Fleece", categoryId: fleeceId, sku: "VF-1" });
    addProduct({ name: "Draft Fleece", categoryId: fleeceId, status: "draft", sku: "DF-1" });
    addProduct({ name: "Hidden Fleece", categoryId: fleeceId, status: "hidden", sku: "HF-1" });
    const del = addProduct({ name: "Deleted Fleece", categoryId: fleeceId, sku: "DLF-1" });
    productSvc.deleteProduct(db, actor, del.id);
    addProduct({ name: "Inactive Cat Item", categoryId: inactiveCatId, sku: "IC-1" });
    addProduct({ name: "Orphan Active Child Item", categoryId: orphanActiveChildId, sku: "OAC-1" });

    const res = listStorefrontProducts(db, {}, NOW);
    expect(res.total).toBe(1);
    expect(res.items.map((p) => p.name)).toEqual(["Visible Fleece"]);
  });

  it("applies category, brand, size, color, price range, inStock, onSale (date window), and featured filters", () => {
    const p1 = addProduct({
      name: "Winter Pro Fleece",
      categoryId: fleeceId,
      brandId: brandZainId,
      price: 500_000,
      salePrice: 350_000,
      saleStartsAt: NOW - HOUR,
      saleEndsAt: NOW + HOUR,
      isFeatured: true,
      variants: [
        { sku: "WPF-M-BLK", optionValueIds: [opt.size.M!, opt.colour.Black!], stock: 4 },
        { sku: "WPF-L-NVY", optionValueIds: [opt.size.L!, opt.colour.Navy!], stock: 2 },
      ],
    });

    const p2 = addProduct({
      name: "Summer Dry Fit",
      categoryId: summerId,
      brandId: brandNorthId,
      price: 300_000,
      // Future sale -> NOT on sale at NOW
      salePrice: 220_000,
      saleStartsAt: NOW + HOUR,
      saleEndsAt: NOW + 5 * HOUR,
      variants: [{ sku: "SDF-M-GRY", optionValueIds: [opt.size.M!, opt.colour.Grey!], stock: 0 }],
    });

    const p3 = addProduct({
      name: "Women Lounge Set",
      categoryId: womenId,
      brandId: brandZainId,
      price: 600_000,
      // Expired sale -> NOT on sale at NOW
      salePrice: 400_000,
      saleStartsAt: NOW - 5 * HOUR,
      saleEndsAt: NOW - HOUR,
      variants: [{ sku: "WLS-S-BLK", optionValueIds: [opt.size.S!, opt.colour.Black!], stock: 6 }],
    });

    const p4 = addProduct({
      name: "Men Basic Tracksuit",
      categoryId: menId,
      brandId: null,
      price: 250_000,
      variants: [{ sku: "MBT-XL-WHT", optionValueIds: [opt.size.XL!, opt.colour.White!], stock: 3 }],
    });

    const names = (q: Parameters<typeof listStorefrontProducts>[1]) =>
      listStorefrontProducts(db, q, NOW).items.map((p) => p.name).sort();

    // Category: parent includes direct + sub-categories; sub-category only its own
    expect(names({ category: "men" })).toEqual(["Men Basic Tracksuit", "Summer Dry Fit", "Winter Pro Fleece"]);
    expect(names({ category: "fleece-tracksuits" })).toEqual(["Winter Pro Fleece"]);
    expect(names({ category: "summer-tracksuits" })).toEqual(["Summer Dry Fit"]);
    expect(names({ category: "nonexistent" })).toEqual([]);

    // Brand: single & comma-separated (via query schema)
    expect(names({ brand: ["zain-wear"] })).toEqual(["Winter Pro Fleece", "Women Lounge Set"]);
    const multiBrand = storefrontProductQuerySchema.parse({ brand: "zain-wear,north-peak" });
    expect(names(multiBrand)).toEqual(["Summer Dry Fit", "Winter Pro Fleece", "Women Lounge Set"]);

    // Size & Color (individually & combined on same variant)
    expect(names({ size: ["m"] })).toEqual(["Summer Dry Fit", "Winter Pro Fleece"]);
    expect(names({ color: ["black"] })).toEqual(["Winter Pro Fleece", "Women Lounge Set"]);
    expect(names({ size: ["m"], color: ["black"] })).toEqual(["Winter Pro Fleece"]);
    // p1 has M+Black and L+Navy, NOT M+Navy -> should not match!
    expect(names({ size: ["m"], color: ["navy"] })).toEqual([]);

    // Price range (uses effective price: p1=350k, p2=300k, p3=600k, p4=250k)
    expect(names({ min: 280_000, max: 360_000 })).toEqual(["Summer Dry Fit", "Winter Pro Fleece"]);
    expect(names({ min: 500_000 })).toEqual(["Women Lounge Set"]);

    // inStock
    expect(names({ inStock: true })).toEqual(["Men Basic Tracksuit", "Winter Pro Fleece", "Women Lounge Set"]);

    // onSale respects date window (only p1 is within start/end at NOW)
    expect(names({ onSale: true })).toEqual(["Winter Pro Fleece"]);

    // featured
    expect(names({ featured: true })).toEqual(["Winter Pro Fleece"]);

    // Sanity check brand counts helper too
    const publicBrands = listPublicBrands(db);
    expect(publicBrands.map((b) => [b.slug, b.productCount])).toEqual([
      ["north-peak", 1],
      ["zain-wear", 2],
    ]);

    expect([p1.id, p2.id, p3.id, p4.id].every((id) => id > 0)).toBe(true);
  });

  it("with inStock, a size/colour filter needs that variant itself in stock", () => {
    addProduct({
      name: "Navy Sold Out",
      categoryId: menId,
      price: 300_000,
      variants: [
        { sku: "NSO-M-BLK", optionValueIds: [opt.size.M!, opt.colour.Black!], stock: 5 },
        { sku: "NSO-L-NVY", optionValueIds: [opt.size.L!, opt.colour.Navy!], stock: 0 },
      ],
    });
    const names = (q: Parameters<typeof listStorefrontProducts>[1]) =>
      listStorefrontProducts(db, q, NOW).items.map((p) => p.name).sort();
    expect(names({ color: ["navy"] })).toEqual(["Navy Sold Out"]); // sold out, still listed without inStock
    expect(names({ color: ["navy"], inStock: true })).toEqual([]);
    expect(names({ size: ["l"], inStock: true })).toEqual([]);
    expect(names({ size: ["l"], color: ["navy"], inStock: true })).toEqual([]);
    expect(names({ color: ["black"], inStock: true })).toEqual(["Navy Sold Out"]);
  });

  it("sorts by newest, price_asc, price_desc, and best_selling", () => {
    const a = addProduct({ name: "Alpha", price: 500_000, salePrice: 200_000, sku: "S-A" }); // effective 200k
    const b = addProduct({ name: "Beta", price: 350_000, sku: "S-B" }); // effective 350k
    const c = addProduct({ name: "Gamma", price: 700_000, sku: "S-C" }); // effective 700k

    db.update(products).set({ createdAt: NOW - 3_000, soldCount: 50 }).where(eq(products.id, a.id)).run();
    db.update(products).set({ createdAt: NOW - 1_000, soldCount: 10 }).where(eq(products.id, b.id)).run();
    db.update(products).set({ createdAt: NOW - 2_000, soldCount: 90 }).where(eq(products.id, c.id)).run();

    const order = (sort: "newest" | "price_asc" | "price_desc" | "best_selling") =>
      listStorefrontProducts(db, { sort }, NOW).items.map((p) => p.name);

    expect(order("newest")).toEqual(["Beta", "Gamma", "Alpha"]);
    expect(order("price_asc")).toEqual(["Alpha", "Beta", "Gamma"]);
    expect(order("price_desc")).toEqual(["Gamma", "Beta", "Alpha"]);
    expect(order("best_selling")).toEqual(["Gamma", "Alpha", "Beta"]);
  });

  it("paginates accurately with page, limit (12–24), total, and hasMore", () => {
    for (let i = 1; i <= 26; i++) {
      const p = addProduct({ name: `Tracksuit ${String(i).padStart(2, "0")}`, price: 100_000 + i * 1000, sku: `PG-${i}` });
      db.update(products).set({ createdAt: NOW + i * 1000 }).where(eq(products.id, p.id)).run();
    }

    const p1 = listStorefrontProducts(db, { page: 1, limit: 12, sort: "newest" }, NOW);
    expect({ total: p1.total, page: p1.page, limit: p1.limit, count: p1.items.length, hasMore: p1.hasMore }).toEqual({
      total: 26,
      page: 1,
      limit: 12,
      count: 12,
      hasMore: true,
    });
    expect(p1.items[0]!.name).toBe("Tracksuit 26");

    const p2 = listStorefrontProducts(db, { page: 2, limit: 12, sort: "newest" }, NOW);
    expect({ count: p2.items.length, hasMore: p2.hasMore }).toEqual({ count: 12, hasMore: true });

    const p3 = listStorefrontProducts(db, { page: 3, limit: 12, sort: "newest" }, NOW);
    expect({ count: p3.items.length, hasMore: p3.hasMore }).toEqual({ count: 2, hasMore: false });
    expect(p3.items[1]!.name).toBe("Tracksuit 01");

    const p4 = listStorefrontProducts(db, { page: 4, limit: 12, sort: "newest" }, NOW);
    expect({ total: p4.total, count: p4.items.length, hasMore: p4.hasMore }).toEqual({ total: 26, count: 0, hasMore: false });

    const bigPage = listStorefrontProducts(db, { page: 1, limit: 24, sort: "newest" }, NOW);
    expect({ count: bigPage.items.length, hasMore: bigPage.hasMore }).toEqual({ count: 24, hasMore: true });
  });
});

describe("getStorefrontFacets", () => {
  it("returns subcategories, brands, sizes, colors with colorHex, priceRange, and inStockCount", () => {
    addProduct({
      name: "Fleece One",
      categoryId: fleeceId,
      brandId: brandZainId,
      price: 500_000,
      salePrice: 400_000,
      variants: [
        { sku: "FO-M-BLK", optionValueIds: [opt.size.M!, opt.colour.Black!], stock: 5 },
        { sku: "FO-L-BLK", optionValueIds: [opt.size.L!, opt.colour.Black!], stock: 2 },
      ],
    });
    addProduct({
      name: "Summer Two",
      categoryId: summerId,
      brandId: brandNorthId,
      price: 250_000,
      variants: [{ sku: "ST-S-NVY", optionValueIds: [opt.size.S!, opt.colour.Navy!], stock: 0 }],
    });
    addProduct({
      name: "Women Three",
      categoryId: womenId,
      brandId: brandZainId,
      price: 800_000,
      variants: [{ sku: "WT-M-WHT", optionValueIds: [opt.size.M!, opt.colour.White!], stock: 3 }],
    });

    // Scoped to parent category "men" -> shows subcategories (fleece, summer)
    const menFacets = getStorefrontFacets(db, { category: "men" }, NOW);
    expect(menFacets.categories).toEqual([
      { slug: "fleece-tracksuits", label: "Fleece Tracksuits", count: 1 },
      { slug: "summer-tracksuits", label: "Summer Tracksuits", count: 1 },
    ]);
    expect(menFacets.brands).toEqual([
      { slug: "north-peak", label: "North Peak", count: 1 },
      { slug: "zain-wear", label: "Zain Wear", count: 1 },
    ]);
    expect(menFacets.sizes).toEqual([
      { slug: "s", label: "S", count: 1 },
      { slug: "m", label: "M", count: 1 },
      { slug: "l", label: "L", count: 1 },
    ]);
    expect(menFacets.colors).toEqual([
      { slug: "black", label: "Black", count: 1, colorHex: "#111111" },
      { slug: "navy", label: "Navy", count: 1, colorHex: "#1F2A44" },
    ]);
    expect(menFacets.priceRange).toEqual({ min: 250_000, max: 400_000 }); // Uses effective price (400k sale)
    expect(menFacets.inStockCount).toBe(1);

    // Unfiltered -> shows root categories
    const allFacets = getStorefrontFacets(db, {}, NOW);
    expect(allFacets.categories).toEqual([
      { slug: "men", label: "Men", count: 2 },
      { slug: "women", label: "Women", count: 1 },
    ]);
    expect(allFacets.priceRange).toEqual({ min: 250_000, max: 800_000 });
    expect(allFacets.inStockCount).toBe(2);

    // Brand facet keeps sibling brands selectable even when a brand filter is active
    const brandFiltered = getStorefrontFacets(db, { category: "men", brand: ["zain-wear"] }, NOW);
    expect(brandFiltered.brands.map((b) => b.slug)).toEqual(["north-peak", "zain-wear"]);
  });
});

describe("getStorefrontProductDetail & getRelatedProducts", () => {
  it("returns ready images only, active variants with effective price & options, grouped attributes, delivery, and openParcelText", () => {
    const tag = createTag(db, actor, { name: "Winter" });
    const created = addProduct({
      name: "Premium Winter Tracksuit",
      categoryId: fleeceId,
      brandId: brandZainId,
      tagIds: [tag.id],
      price: 500_000,
      salePrice: 400_000,
      saleStartsAt: NOW - HOUR,
      saleEndsAt: NOW + HOUR,
      descriptionHtml: "<p>Heavy 320 GSM fleece.</p>",
      specifications: [{ label: "Fabric", value: "320 GSM Cotton Fleece" }],
      variants: [
        { sku: "PWT-M-BLK", optionValueIds: [opt.size.M!, opt.colour.Black!], stock: 5 },
        { sku: "PWT-L-BLK", optionValueIds: [opt.size.L!, opt.colour.Black!], price: 550_000, salePrice: 440_000, stock: 2 },
        { sku: "PWT-XL-NVY", optionValueIds: [opt.size.XL!, opt.colour.Navy!], stock: 0 },
      ],
    });

    // Mark third variant inactive so detail omits it.
    const inactiveVar = created.variants.find((v) => v.sku === "PWT-XL-NVY")!;
    db.update(productVariants).set({ isActive: false }).where(eq(productVariants.id, inactiveVar.id)).run();

    // Insert ready, processing, and failed images.
    db.insert(productImages)
      .values([
        {
          productId: created.id,
          storageKey: `products/${created.id}/second`,
          originalKey: `originals/products/${created.id}/second.jpg`,
          status: "ready",
          width: 1024,
          height: 1280,
          alt: "Back view",
          sortOrder: 2,
          createdAt: NOW,
          updatedAt: NOW,
        },
        {
          productId: created.id,
          storageKey: `products/${created.id}/first`,
          originalKey: `originals/products/${created.id}/first.jpg`,
          status: "ready",
          width: 1024,
          height: 1280,
          alt: "Front view",
          sortOrder: 0,
          createdAt: NOW,
          updatedAt: NOW,
        },
        {
          productId: created.id,
          storageKey: `products/${created.id}/pending`,
          originalKey: `originals/products/${created.id}/pending.jpg`,
          status: "processing",
          sortOrder: 1,
          createdAt: NOW,
          updatedAt: NOW,
        },
        {
          productId: created.id,
          storageKey: `products/${created.id}/broken`,
          originalKey: `originals/products/${created.id}/broken.jpg`,
          status: "failed",
          sortOrder: 3,
          createdAt: NOW,
          updatedAt: NOW,
        },
      ])
      .run();

    const detail = getStorefrontProductDetail(db, "premium-winter-tracksuit", NOW);
    expect(detail).not.toBeNull();
    expect(detail!.category).toEqual({
      id: fleeceId,
      name: "Fleece Tracksuits",
      slug: "fleece-tracksuits",
      parent: { id: menId, name: "Men", slug: "men" },
    });
    expect(detail!.brand).toEqual({ id: brandZainId, name: "Zain Wear", slug: "zain-wear" });
    expect(detail!.tags.map((t) => t.name)).toEqual(["Winter"]);
    expect(detail!.specifications).toEqual([{ label: "Fabric", value: "320 GSM Cotton Fleece" }]);

    // Ready images only, ordered by sortOrder
    expect(detail!.images.map((i) => i.alt)).toEqual(["Front view", "Back view"]);
    expect(detail!.images[0]!.src).toBe(`/uploads/products/${created.id}/first-640.webp`);

    // Active variants only with computed effective pricing
    expect(detail!.variants).toHaveLength(2);
    expect(detail!.variants[0]).toMatchObject({
      sku: "PWT-M-BLK",
      listPrice: 500_000,
      effectivePrice: 400_000,
      onSale: true,
      discountPercent: 20,
      stock: 5,
    });
    expect(detail!.variants[1]).toMatchObject({
      sku: "PWT-L-BLK",
      listPrice: 550_000,
      effectivePrice: 440_000,
      onSale: true,
      discountPercent: 20,
      stock: 2,
    });

    // Grouped attributes only include values from active variants
    expect(detail!.attributes.map((a) => ({ slug: a.slug, values: a.values.map((v) => v.value) }))).toEqual([
      { slug: "size", values: ["M", "L"] },
      { slug: "colour", values: ["Black"] },
    ]);

    // Delivery + open-parcel info from store config
    expect(detail!.delivery).toMatchObject({
      chargeEnabled: false,
      message: "Free delivery all over Pakistan",
    });
    expect(detail!.openParcelText.length).toBeGreaterThan(10);
    expect(detail!.sizeChartHref).toBe("/pages/size-chart");

    // Draft / missing / inactive-category products return null
    addProduct({ name: "Draft One", categoryId: fleeceId, status: "draft", sku: "DR-1" });
    expect(getStorefrontProductDetail(db, "draft-one", NOW)).toBeNull();
    expect(getStorefrontProductDetail(db, "does-not-exist", NOW)).toBeNull();
  });

  it("returns same-category related products excluding self, with sibling fallback", () => {
    const main = addProduct({ name: "Main Fleece", categoryId: fleeceId, sku: "REL-1" });
    const same1 = addProduct({ name: "Fleece Sibling 1", categoryId: fleeceId, isFeatured: true, sku: "REL-2" });
    const same2 = addProduct({ name: "Fleece Sibling 2", categoryId: fleeceId, sku: "REL-3" });
    addProduct({ name: "Fleece Draft", categoryId: fleeceId, status: "draft", sku: "REL-DRAFT" });
    const family = addProduct({ name: "Summer Fallback", categoryId: summerId, sku: "REL-4" });
    addProduct({ name: "Unrelated Women", categoryId: womenId, sku: "REL-5" });

    const related = getRelatedProducts(db, main.slug, 4, NOW);
    expect(related.map((p) => p.id)).toEqual([same1.id, same2.id, family.id]);
    expect(related.some((p) => p.id === main.id)).toBe(false);

    // Limit respected
    const top2 = getRelatedProducts(db, main.slug, 2, NOW);
    expect(top2.map((p) => p.id)).toEqual([same1.id, same2.id]);

    // Unknown or draft slug -> []
    expect(getRelatedProducts(db, "fleece-draft", 4, NOW)).toEqual([]);
    expect(getRelatedProducts(db, "unknown-slug", 4, NOW)).toEqual([]);
  });
});

describe("NFR-5 performance benchmark (10,000 products < 500 ms)", () => {
  it("runs unfiltered listing, filtered+sorted listing, and facets under 500 ms each on 10,000 products", () => {
    const benchDb = createTestDb();
    const benchActor = makeActor(benchDb);
    const benchOpt = seedOptions(benchDb);

    // Seed 4 parent categories x 3 subcategories = 12 active subcategories + 5 brands.
    const parentIds: number[] = [];
    const subIds: number[] = [];
    for (let p = 0; p < 4; p++) {
      const parent = createCategory(benchDb, benchActor, { name: `Collection ${p + 1}`, sortOrder: p });
      parentIds.push(parent.id);
      for (let s = 0; s < 3; s++) {
        const sub = createCategory(benchDb, benchActor, { name: `Line ${p + 1}-${s + 1}`, parentId: parent.id, sortOrder: s });
        subIds.push(sub.id);
      }
    }
    const brandIds = Array.from({ length: 5 }, (_, i) => createBrand(benchDb, benchActor, { name: `Brand ${i + 1}` }).id);
    const sizeIds = Object.values(benchOpt.size);
    const colorIds = Object.values(benchOpt.colour);

    // Bulk seed 10,000 published products + 10,000 default variants in one transaction.
    const TOTAL = 10_000;
    const CHUNK = 500;
    const baseTime = NOW - TOTAL * 1_000;

    benchDb.transaction((tx) => {
      for (let start = 0; start < TOTAL; start += CHUNK) {
        const prodBatch: Array<typeof products.$inferInsert> = [];
        for (let i = start; i < start + CHUNK; i++) {
          const price = 150_000 + (i % 50) * 15_000; // Rs. 1,500 .. Rs. 8,850
          const hasSale = i % 5 === 0;
          const stock = i % 10 === 0 ? 0 : (i % 20) + 1;
          const ts = baseTime + i * 1_000;
          prodBatch.push({
            name: `Benchmark Tracksuit ${i + 1}`,
            slug: `benchmark-tracksuit-${i + 1}`,
            categoryId: subIds[i % subIds.length]!,
            brandId: brandIds[i % brandIds.length]!,
            price,
            salePrice: hasSale ? price - 30_000 : null,
            saleStartsAt: hasSale ? NOW - HOUR : null,
            saleEndsAt: hasSale ? NOW + HOUR : null,
            status: "published",
            isFeatured: i % 25 === 0,
            minPrice: price,
            totalStock: stock,
            soldCount: (i * 7) % 500,
            createdAt: ts,
            updatedAt: ts,
          });
        }
        const insertedProducts = tx.insert(products).values(prodBatch).returning({ id: products.id, price: products.price, totalStock: products.totalStock }).all();

        const variantBatch: Array<typeof productVariants.$inferInsert> = insertedProducts.map((p, idx) => ({
          productId: p.id,
          sku: `BENCH-${start + idx + 1}`,
          stock: p.totalStock,
          isDefault: true,
          isActive: true,
          sortOrder: 0,
          createdAt: NOW,
          updatedAt: NOW,
        }));
        const insertedVariants = tx.insert(productVariants).values(variantBatch).returning({ id: productVariants.id }).all();

        const optBatch: Array<typeof variantOptionValues.$inferInsert> = [];
        for (let j = 0; j < insertedVariants.length; j++) {
          const vId = insertedVariants[j]!.id;
          optBatch.push({ variantId: vId, attributeValueId: sizeIds[(start + j) % sizeIds.length]! });
          optBatch.push({ variantId: vId, attributeValueId: colorIds[(start + j) % colorIds.length]! });
        }
        tx.insert(variantOptionValues).values(optBatch).run();
      }
    });

    // 1. Unfiltered listing
    const t0 = performance.now();
    const unfiltered = listStorefrontProducts(benchDb, { sort: "newest", page: 1, limit: 24 }, NOW);
    const unfilteredMs = performance.now() - t0;

    expect(unfiltered.total).toBe(TOTAL);
    expect(unfiltered.items).toHaveLength(24);
    expect(unfiltered.hasMore).toBe(true);
    expect(unfilteredMs, `Unfiltered 10k listing took ${unfilteredMs.toFixed(1)} ms`).toBeLessThan(500);

    // 2. Filtered + sorted listing
    const t1 = performance.now();
    const filtered = listStorefrontProducts(
      benchDb,
      { category: "collection-1", inStock: true, min: 200_000, max: 600_000, sort: "price_asc", page: 1, limit: 24 },
      NOW,
    );
    const filteredMs = performance.now() - t1;

    expect(filtered.total).toBeGreaterThan(0);
    expect(filtered.items).toHaveLength(24);
    for (let i = 1; i < filtered.items.length; i++) {
      expect(filtered.items[i]!.effectivePrice).toBeGreaterThanOrEqual(filtered.items[i - 1]!.effectivePrice);
    }
    expect(filteredMs, `Filtered+sorted 10k listing took ${filteredMs.toFixed(1)} ms`).toBeLessThan(500);

    // 3. Facets on category scope
    const t2 = performance.now();
    const facets = getStorefrontFacets(benchDb, { category: "collection-1" }, NOW);
    const facetsMs = performance.now() - t2;

    expect(facets.categories).toHaveLength(3);
    expect(facets.brands).toHaveLength(5);
    expect(facets.sizes.length).toBeGreaterThan(0);
    expect(facets.colors.length).toBeGreaterThan(0);
    expect(facets.inStockCount).toBeGreaterThan(0);
    expect(facets.priceRange.max).toBeGreaterThan(facets.priceRange.min);
    expect(facetsMs, `10k facets took ${facetsMs.toFixed(1)} ms`).toBeLessThan(500);
  }, 15_000);
});

describe("StorefrontProductCard hoverImage, swatches, and quickAdd", () => {
  it("populates hoverImage from the second ready image in sortOrder and ignores non-ready images", () => {
    const pOne = addProduct({ name: "Single Photo Tracksuit" });
    const pTwo = addProduct({ name: "Rollover Tracksuit" });

    db.insert(productImages)
      .values([
        { productId: pOne.id, storageKey: "products/one-a", originalKey: "originals/one-a.jpg", alt: "Front", sortOrder: 0, status: "ready", createdAt: NOW, updatedAt: NOW },
        { productId: pOne.id, storageKey: "products/one-pending", originalKey: "originals/one-pending.jpg", alt: "Pending", sortOrder: 1, status: "processing", createdAt: NOW, updatedAt: NOW },
        { productId: pTwo.id, storageKey: "products/two-second", originalKey: "originals/two-second.jpg", alt: "Back", sortOrder: 2, status: "ready", createdAt: NOW, updatedAt: NOW },
        { productId: pTwo.id, storageKey: "products/two-first", originalKey: "originals/two-first.jpg", alt: "Front", sortOrder: 0, status: "ready", createdAt: NOW, updatedAt: NOW },
        { productId: pTwo.id, storageKey: "products/two-third", originalKey: "originals/two-third.jpg", alt: "Detail", sortOrder: 5, status: "ready", createdAt: NOW, updatedAt: NOW },
      ])
      .run();

    const { items } = listStorefrontProducts(db, { limit: 12 }, NOW);
    const cardOne = items.find((c) => c.id === pOne.id)!;
    const cardTwo = items.find((c) => c.id === pTwo.id)!;

    expect(cardOne.image?.src).toContain("products/one-a");
    expect(cardOne.hoverImage).toBeNull();

    expect(cardTwo.image?.src).toContain("products/two-first");
    expect(cardTwo.hoverImage?.src).toContain("products/two-second");
    expect(cardTwo.hoverImage?.alt).toBe("Back");
  });

  it("derives swatches from distinct active-variant colours and quickAdd kind (single / options / none)", () => {
    // 1. Single active variant → quickAdd.kind === "single"
    const pSingle = addProduct({
      name: "One Size Jogger",
      variants: [{ sku: "SINGLE-1", stock: 7, optionValueIds: [opt.colour.Black!] }],
    });

    // 2. Single varying attribute (Size) with fixed colour + an inactive variant → quickAdd.kind === "options"
    const pSized = addProduct({
      name: "Fleece Zip-Up Tracksuit",
      variants: [
        { sku: "FZ-S", stock: 3, optionValueIds: [opt.size.S!, opt.colour.Black!] },
        { sku: "FZ-M", stock: 0, optionValueIds: [opt.size.M!, opt.colour.Black!] },
        { sku: "FZ-L", stock: 8, optionValueIds: [opt.size.L!, opt.colour.Black!] },
        { sku: "FZ-INACTIVE", stock: 5, isActive: false, optionValueIds: [opt.size.XL!, opt.colour.Navy!] },
      ],
    });

    // 3. Two varying attributes (Size × Colour) → quickAdd.kind === "none", swatches has all active colours
    const pMulti = addProduct({
      name: "Essential 2-Piece Tracksuit",
      variants: [
        { sku: "E2-S-BLK", stock: 4, optionValueIds: [opt.size.S!, opt.colour.Black!] },
        { sku: "E2-M-BLK", stock: 2, optionValueIds: [opt.size.M!, opt.colour.Black!] },
        { sku: "E2-S-NVY", stock: 5, optionValueIds: [opt.size.S!, opt.colour.Navy!] },
        { sku: "E2-M-GRY", stock: 1, optionValueIds: [opt.size.M!, opt.colour.Grey!] },
      ],
    });

    const { items } = listStorefrontProducts(db, { limit: 12 }, NOW);
    const singleCard = items.find((c) => c.id === pSingle.id)!;
    const sizedCard = items.find((c) => c.id === pSized.id)!;
    const multiCard = items.find((c) => c.id === pMulti.id)!;

    expect(singleCard.quickAdd).toEqual({
      kind: "single",
      variantId: pSingle.variants[0]!.id,
      stock: 7,
    });
    expect(singleCard.swatches).toEqual([{ label: "Black", colorHex: expect.any(String) }]);

    expect(sizedCard.quickAdd).toEqual({
      kind: "options",
      attributeName: "Size",
      options: [
        { label: "S", variantId: pSized.variants[0]!.id, stock: 3 },
        { label: "M", variantId: pSized.variants[1]!.id, stock: 0 },
        { label: "L", variantId: pSized.variants[2]!.id, stock: 8 },
      ],
    });
    // Inactive Navy variant must be excluded from swatches.
    expect(sizedCard.swatches.map((s) => s.label)).toEqual(["Black"]);

    expect(multiCard.quickAdd).toEqual({ kind: "none" });
    expect(multiCard.swatches.map((s) => s.label)).toEqual(["Black", "Grey", "Navy"]);
    expect(multiCard.swatches.every((s) => typeof s.colorHex === "string" && s.colorHex.startsWith("#"))).toBe(true);
  });

  it("populates hoverImage, swatches, and quickAdd identically in search and popular results", () => {
    const p = addProduct({
      name: "Searchable Tracksuit Alpha",
      variants: [
        { sku: "SRCH-S", stock: 2, optionValueIds: [opt.size.S!, opt.colour.Black!] },
        { sku: "SRCH-M", stock: 6, optionValueIds: [opt.size.M!, opt.colour.Black!] },
      ],
    });
    db.insert(productImages)
      .values([
        { productId: p.id, storageKey: "products/srch-1", originalKey: "originals/srch-1.jpg", alt: "Main", sortOrder: 0, status: "ready", createdAt: NOW, updatedAt: NOW },
        { productId: p.id, storageKey: "products/srch-2", originalKey: "originals/srch-2.jpg", alt: "Hover", sortOrder: 1, status: "ready", createdAt: NOW, updatedAt: NOW },
      ])
      .run();
    syncProductFts(db, p.id);

    const searchRes = searchStorefrontProducts(db, { q: "Searchable" }, NOW);
    expect(searchRes.items).toHaveLength(1);
    const searchCard = searchRes.items[0]!;
    expect(searchCard.hoverImage?.src).toContain("products/srch-2");
    expect(searchCard.swatches.map((s) => s.label)).toEqual(["Black"]);
    expect(searchCard.quickAdd).toEqual({
      kind: "options",
      attributeName: "Size",
      options: [
        { label: "S", variantId: p.variants[0]!.id, stock: 2 },
        { label: "M", variantId: p.variants[1]!.id, stock: 6 },
      ],
    });

    const popular = getPopularProducts(db, 4, NOW);
    const popCard = popular.find((c) => c.id === p.id)!;
    expect(popCard.hoverImage).toEqual(searchCard.hoverImage);
    expect(popCard.swatches).toEqual(searchCard.swatches);
    expect(popCard.quickAdd).toEqual(searchCard.quickAdd);
  });
});
