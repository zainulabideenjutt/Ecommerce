import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { DB } from "@/server/db/client";
import { productImages, products, productTags, productVariants, tags, variantOptionValues } from "@/server/db/schema";
import { seedSettings } from "@/server/db/seed/settings";
import * as productSvc from "@/server/services/products";
import {
  buildFtsQuery,
  getSearchFacets,
  rebuildAllProductsFts,
  searchStorefrontProducts,
  suggestProducts,
} from "@/server/services/search";
import {
  createBrand,
  createCategory,
  createTag,
  deleteTag,
  updateBrand,
  updateCategory,
  updateTag,
} from "@/server/services/taxonomy";
import { productInputSchema, type ProductInput } from "@/shared/catalog";
import { storefrontSearchQuerySchema } from "@/shared/storefront";
import { makeActor, seedOptions } from "../setup/catalog";
import { createTestDb } from "../setup/db";

const NOW = 1_750_000_000_000;
const HOUR = 3_600_000;

let db: DB;
let actor: ReturnType<typeof makeActor>;
let opt: ReturnType<typeof seedOptions>;
let menId: number;
let fleeceId: number;
let summerId: number;
let womenId: number;
let inactiveCatId: number;
let brandZainId: number;
let brandNorthId: number;
let tagWinterId: number;
let tagGymId: number;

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

  menId = createCategory(db, actor, { name: "Men", sortOrder: 1 }).id;
  fleeceId = createCategory(db, actor, { name: "Fleece Tracksuits", parentId: menId, sortOrder: 1 }).id;
  summerId = createCategory(db, actor, { name: "Summer Activewear", parentId: menId, sortOrder: 2 }).id;
  womenId = createCategory(db, actor, { name: "Women", sortOrder: 2 }).id;
  inactiveCatId = createCategory(db, actor, { name: "Hidden Vault", parentId: menId, isActive: false }).id;

  brandZainId = createBrand(db, actor, { name: "Zain Wear" }).id;
  brandNorthId = createBrand(db, actor, { name: "North Peak" }).id;

  tagWinterId = createTag(db, actor, { name: "Heavyweight" }).id;
  tagGymId = createTag(db, actor, { name: "Gymwear" }).id;
});

describe("buildFtsQuery", () => {
  it("tokenizes normal words with optional prefix matching", () => {
    expect(buildFtsQuery("fleece hoodie")).toBe('"fleece"* "hoodie"*');
    expect(buildFtsQuery("  Winter   Tracksuit  ", true)).toBe('"Winter"* "Tracksuit"*');
    expect(buildFtsQuery("fleece hoodie", false)).toBe('"fleece" "hoodie"');
  });

  it("splits dashed SKUs cleanly into safe tokens", () => {
    expect(buildFtsQuery("ZW-TRK-01")).toBe('"ZW"* "TRK"* "01"*');
    expect(buildFtsQuery("PERF-SKU-05000", false)).toBe('"PERF" "SKU" "05000"');
  });

  it("neutralizes FTS5 operators and special punctuation", () => {
    expect(buildFtsQuery('"quoted"')).toBe('"quoted"*');
    expect(buildFtsQuery("foo OR bar")).toBe('"foo"* "OR"* "bar"*');
    expect(buildFtsQuery('NOT * : ^ ( ) name:fleece NEAR/3 "unclosed')).toBe(
      '"NOT"* "name"* "fleece"* "NEAR"* "3"* "unclosed"*',
    );
  });

  it("returns null for empty, whitespace-only, or punctuation-only input", () => {
    expect(buildFtsQuery("")).toBeNull();
    expect(buildFtsQuery("    ")).toBeNull();
    expect(buildFtsQuery('*** : ^ ( ) " - + ~ !')).toBeNull();
  });

  it("caps output at 12 tokens", () => {
    const many = Array.from({ length: 20 }, (_, i) => `word${i + 1}`).join(" ");
    const result = buildFtsQuery(many);
    expect(result?.split(" ")).toHaveLength(12);
    expect(result).toContain('"word1"*');
    expect(result).toContain('"word12"*');
    expect(result).not.toContain('"word13"*');
  });
});

describe("FR-3.1: search by name, SKU, category, brand, and tag", () => {
  it("finds products across name, single & multi-variant dashed SKUs, parent/sub categories, brand, and tag", () => {
    const hoodie = addProduct({
      name: "Thermal Zip Hoodie",
      categoryId: fleeceId,
      brandId: brandZainId,
      tagIds: [tagWinterId],
      variants: [
        { sku: "ZW-TRK-01-M-BLK", optionValueIds: [opt.size.M!, opt.colour.Black!], stock: 5 },
        { sku: "ZW-TRK-01-L-NVY", optionValueIds: [opt.size.L!, opt.colour.Navy!], stock: 3 },
      ],
    });
    const jogger = addProduct({
      name: "DryFit Jogger",
      categoryId: summerId,
      brandId: brandNorthId,
      tagIds: [tagGymId],
      sku: "NP-JGR-99",
    });
    const lounge = addProduct({
      name: "Velour Lounge Set",
      categoryId: womenId,
      brandId: null,
      sku: "WL-SET-42",
    });

    // Deactivate second variant on hoodie and verify its SKU is excluded after sync.
    productSvc.updateProduct(db, actor, hoodie.id, {
      variants: [
        { id: hoodie.variants[0]!.id, sku: "ZW-TRK-01-M-BLK", optionValueIds: [opt.size.M!, opt.colour.Black!], stock: 5, isActive: true },
        { id: hoodie.variants[1]!.id, sku: "ZW-TRK-01-L-NVY", optionValueIds: [opt.size.L!, opt.colour.Navy!], stock: 3, isActive: false },
      ],
    });

    const ids = (q: string) => searchStorefrontProducts(db, { q }, NOW).items.map((p) => p.id);

    // Name (exact + prefix)
    expect(ids("Thermal")).toEqual([hoodie.id]);
    expect(ids("velour")).toEqual([lounge.id]);
    expect(ids("DryF")).toEqual([jogger.id]);

    // Single-variant & multi-variant dashed SKU
    expect(ids("NP-JGR-99")).toEqual([jogger.id]);
    expect(ids("ZW-TRK-01-M-BLK")).toEqual([hoodie.id]);
    expect(ids("ZW-TRK-01")).toEqual([hoodie.id]);
    // Inactive variant SKU should not match
    expect(ids("ZW-TRK-01-L-NVY")).toEqual([]);

    // Category: sub-category name & parent category name
    expect(ids("Fleece Tracksuits")).toEqual([hoodie.id]);
    expect(ids("Summer Activewear")).toEqual([jogger.id]);
    expect(ids("Men").sort()).toEqual([hoodie.id, jogger.id].sort());
    expect(ids("Women")).toEqual([lounge.id]);

    // Brand
    expect(ids("Zain Wear")).toEqual([hoodie.id]);
    expect(ids("North Peak")).toEqual([jogger.id]);

    // Tag
    expect(ids("Heavyweight")).toEqual([hoodie.id]);
    expect(ids("Gymwear")).toEqual([jogger.id]);
  });
});

describe("live FTS5 index sync on product and taxonomy mutations", () => {
  it("syncs products_fts on create, update, publish, hide, draft, duplicate, and soft-delete", () => {
    // Draft & hidden never appear in search or suggest
    const draft = addProduct({ name: "Stealth Draft Parka", status: "draft", sku: "SDP-01" });
    addProduct({ name: "Stealth Hidden Parka", status: "hidden", sku: "SHP-01" });
    addProduct({ name: "Stealth Inactive Cat Parka", categoryId: inactiveCatId, status: "published", sku: "SICP-01" });

    expect(searchStorefrontProducts(db, { q: "Stealth" }, NOW).total).toBe(0);
    expect(suggestProducts(db, "Stealth", 8, NOW).suggestions).toEqual([]);

    // Publishing makes it immediately searchable and suggestable
    productSvc.updateProduct(db, actor, draft.id, { status: "published" });
    expect(searchStorefrontProducts(db, { q: "Stealth" }, NOW).items.map((p) => p.id)).toEqual([draft.id]);
    expect(suggestProducts(db, "Stealth", 8, NOW).suggestions.map((s) => s.id)).toEqual([draft.id]);

    // Renaming product + changing SKU updates index immediately
    productSvc.updateProduct(db, actor, draft.id, {
      name: "Alpine Thermal Jacket",
      variants: [{ id: draft.variants[0]!.id, sku: "ATJ-777", optionValueIds: [], stock: 5, isActive: true }],
    });
    expect(searchStorefrontProducts(db, { q: "Stealth" }, NOW).total).toBe(0);
    expect(searchStorefrontProducts(db, { q: "SDP-01" }, NOW).total).toBe(0);
    expect(searchStorefrontProducts(db, { q: "Alpine" }, NOW).items.map((p) => p.id)).toEqual([draft.id]);
    expect(searchStorefrontProducts(db, { q: "ATJ-777" }, NOW).items.map((p) => p.id)).toEqual([draft.id]);

    // Duplicating creates a draft copy -> does NOT appear in search or suggest
    const copy = productSvc.duplicateProduct(db, actor, draft.id);
    expect(copy.status).toBe("draft");
    expect(searchStorefrontProducts(db, { q: "Alpine" }, NOW).items.map((p) => p.id)).toEqual([draft.id]);
    expect(suggestProducts(db, "Alpine", 8, NOW).suggestions.map((s) => s.id)).toEqual([draft.id]);

    // Hiding removes it from search & suggest
    productSvc.updateProduct(db, actor, draft.id, { status: "hidden" });
    expect(searchStorefrontProducts(db, { q: "Alpine" }, NOW).total).toBe(0);
    expect(suggestProducts(db, "Alpine", 8, NOW).suggestions).toEqual([]);

    // Re-publish, then change to draft -> removed
    productSvc.updateProduct(db, actor, draft.id, { status: "published" });
    expect(searchStorefrontProducts(db, { q: "Alpine" }, NOW).total).toBe(1);
    productSvc.updateProduct(db, actor, draft.id, { status: "draft" });
    expect(searchStorefrontProducts(db, { q: "Alpine" }, NOW).total).toBe(0);

    // Re-publish, then soft-delete -> removed
    productSvc.updateProduct(db, actor, draft.id, { status: "published" });
    expect(searchStorefrontProducts(db, { q: "Alpine" }, NOW).total).toBe(1);
    productSvc.deleteProduct(db, actor, draft.id);
    expect(searchStorefrontProducts(db, { q: "Alpine" }, NOW).total).toBe(0);
    expect(suggestProducts(db, "Alpine", 8, NOW).suggestions).toEqual([]);
  });

  it("syncs products_fts when renaming/hiding categories, renaming brands, and renaming/deleting tags", () => {
    const prod = addProduct({
      name: "Core Runner Set",
      categoryId: fleeceId,
      brandId: brandZainId,
      tagIds: [tagWinterId],
      sku: "CRS-100",
    });

    // Rename sub-category
    updateCategory(db, actor, fleeceId, { name: "Polar Knitwear" });
    expect(searchStorefrontProducts(db, { q: "Fleece" }, NOW).total).toBe(0);
    expect(searchStorefrontProducts(db, { q: "Polar Knitwear" }, NOW).items.map((p) => p.id)).toEqual([prod.id]);

    // Rename parent category
    updateCategory(db, actor, menId, { name: "Gents Apparel" });
    expect(searchStorefrontProducts(db, { q: "Men" }, NOW).total).toBe(0);
    expect(searchStorefrontProducts(db, { q: "Gents Apparel" }, NOW).items.map((p) => p.id)).toEqual([prod.id]);

    // Hide sub-category -> disappears; unhide -> reappears
    updateCategory(db, actor, fleeceId, { isActive: false });
    expect(searchStorefrontProducts(db, { q: "Core Runner" }, NOW).total).toBe(0);
    expect(suggestProducts(db, "Core", 8, NOW).suggestions).toEqual([]);
    updateCategory(db, actor, fleeceId, { isActive: true });
    expect(searchStorefrontProducts(db, { q: "Core Runner" }, NOW).items.map((p) => p.id)).toEqual([prod.id]);

    // Hide parent category -> child's products disappear; unhide -> reappear
    updateCategory(db, actor, menId, { isActive: false });
    expect(searchStorefrontProducts(db, { q: "Core Runner" }, NOW).total).toBe(0);
    updateCategory(db, actor, menId, { isActive: true });
    expect(searchStorefrontProducts(db, { q: "Core Runner" }, NOW).items.map((p) => p.id)).toEqual([prod.id]);

    // Rename brand
    updateBrand(db, actor, brandZainId, { name: "Lahore Athletics" });
    expect(searchStorefrontProducts(db, { q: "Zain Wear" }, NOW).total).toBe(0);
    expect(searchStorefrontProducts(db, { q: "Lahore Athletics" }, NOW).items.map((p) => p.id)).toEqual([prod.id]);

    // Rename tag
    updateTag(db, actor, tagWinterId, { name: "ThermalPro" });
    expect(searchStorefrontProducts(db, { q: "Heavyweight" }, NOW).total).toBe(0);
    expect(searchStorefrontProducts(db, { q: "ThermalPro" }, NOW).items.map((p) => p.id)).toEqual([prod.id]);

    // Delete tag -> tag term removed, product still searchable by name
    deleteTag(db, actor, tagWinterId);
    expect(searchStorefrontProducts(db, { q: "ThermalPro" }, NOW).total).toBe(0);
    expect(searchStorefrontProducts(db, { q: "Core Runner" }, NOW).items.map((p) => p.id)).toEqual([prod.id]);
  });
});

describe("FR-3.2: suggestProducts", () => {
  it("ignores fewer than 2 trimmed characters and punctuation-only queries", () => {
    addProduct({ name: "Fleece Essential", sku: "FE-01" });

    expect(suggestProducts(db, "", 8, NOW)).toEqual({ query: "", suggestions: [] });
    expect(suggestProducts(db, "   ", 8, NOW)).toEqual({ query: "", suggestions: [] });
    expect(suggestProducts(db, "f", 8, NOW)).toEqual({ query: "f", suggestions: [] });
    expect(suggestProducts(db, "  x  ", 8, NOW)).toEqual({ query: "x", suggestions: [] });
    expect(suggestProducts(db, "---", 8, NOW)).toEqual({ query: "---", suggestions: [] });
  });

  it("returns at most 8 relevant published suggestions with pricing, category, stock, and ready image", () => {
    const featured = addProduct({
      name: "Fleece Champion Set",
      categoryId: fleeceId,
      brandId: brandZainId,
      tagIds: [tagWinterId],
      price: 500_000,
      salePrice: 400_000,
      saleStartsAt: NOW - HOUR,
      saleEndsAt: NOW + HOUR,
      sku: "FCS-900",
    });

    // Attach processing + ready images to verify only ready primary image is returned
    db.insert(productImages)
      .values([
        {
          productId: featured.id,
          storageKey: `products/${featured.id}/pending`,
          originalKey: `originals/${featured.id}/pending.jpg`,
          status: "processing",
          sortOrder: 0,
          createdAt: NOW,
          updatedAt: NOW,
        },
        {
          productId: featured.id,
          storageKey: `products/${featured.id}/main`,
          originalKey: `originals/${featured.id}/main.jpg`,
          status: "ready",
          sortOrder: 1,
          createdAt: NOW,
          updatedAt: NOW,
        },
      ])
      .run();

    for (let i = 1; i <= 10; i++) {
      addProduct({ name: `Fleece Runner ${i}`, sku: `FRUN-${i}` });
    }
    addProduct({ name: "Fleece Draft Item", status: "draft", sku: "FDR-1" });

    // Prefix on name -> capped at 8
    const byName = suggestProducts(db, "fl", 8, NOW);
    expect(byName.query).toBe("fl");
    expect(byName.suggestions).toHaveLength(8);
    expect(byName.suggestions.some((s) => s.name === "Fleece Draft Item")).toBe(false);

    // Prefix on SKU
    const bySku = suggestProducts(db, "FCS-", 8, NOW);
    expect(bySku.suggestions).toHaveLength(1);
    expect(bySku.suggestions[0]).toMatchObject({
      id: featured.id,
      name: "Fleece Champion Set",
      slug: featured.slug,
      categorySlug: "fleece-tracksuits",
      categoryName: "Fleece Tracksuits",
      listPrice: 500_000,
      effectivePrice: 400_000,
      onSale: true,
      discountPercent: 20,
      inStock: true,
    });
    expect(bySku.suggestions[0]!.image?.src).toBe(`/uploads/products/${featured.id}/main-640.webp`);

    // Prefix on category & tag
    expect(suggestProducts(db, "Trac", 8, NOW).suggestions.length).toBeGreaterThan(0);
    expect(suggestProducts(db, "Heav", 8, NOW).suggestions.map((s) => s.id)).toEqual([featured.id]);
  });
});

describe("FR-3.1 & FR-3.3: searchStorefrontProducts & getSearchFacets", () => {
  it("applies all filters (category, brand, size, color, min, max, inStock, onSale)", () => {
    addProduct({
      name: "Pro Tracksuit Winter",
      categoryId: fleeceId,
      brandId: brandZainId,
      price: 500_000,
      salePrice: 350_000,
      saleStartsAt: NOW - HOUR,
      saleEndsAt: NOW + HOUR,
      variants: [
        { sku: "PTW-M-BLK", optionValueIds: [opt.size.M!, opt.colour.Black!], stock: 4 },
        { sku: "PTW-L-NVY", optionValueIds: [opt.size.L!, opt.colour.Navy!], stock: 2 },
      ],
    });
    addProduct({
      name: "Pro Tracksuit Summer",
      categoryId: summerId,
      brandId: brandNorthId,
      price: 300_000,
      salePrice: 210_000,
      saleStartsAt: NOW + HOUR, // future -> not on sale at NOW
      saleEndsAt: NOW + 4 * HOUR,
      variants: [{ sku: "PTS-M-GRY", optionValueIds: [opt.size.M!, opt.colour.Grey!], stock: 0 }],
    });
    addProduct({
      name: "Pro Tracksuit Women",
      categoryId: womenId,
      brandId: brandZainId,
      price: 600_000,
      salePrice: 400_000,
      saleStartsAt: NOW - 5 * HOUR, // expired -> not on sale at NOW
      saleEndsAt: NOW - HOUR,
      variants: [{ sku: "PTWM-S-BLK", optionValueIds: [opt.size.S!, opt.colour.Black!], stock: 6 }],
    });
    addProduct({
      name: "Pro Tracksuit Basic",
      categoryId: menId,
      brandId: null,
      price: 250_000,
      variants: [{ sku: "PTB-XL-WHT", optionValueIds: [opt.size.XL!, opt.colour.White!], stock: 3 }],
    });

    const names = (q: Parameters<typeof searchStorefrontProducts>[1]) =>
      searchStorefrontProducts(db, { q: "Tracksuit", ...q }, NOW).items.map((p) => p.name).sort();

    // Category (parent includes subs; sub scopes to self; missing returns empty + popular)
    expect(names({ category: "men" })).toEqual(["Pro Tracksuit Basic", "Pro Tracksuit Summer", "Pro Tracksuit Winter"]);
    expect(names({ category: "fleece-tracksuits" })).toEqual(["Pro Tracksuit Winter"]);
    const badCat = searchStorefrontProducts(db, { q: "Tracksuit", category: "nonexistent" }, NOW);
    expect(badCat.total).toBe(0);
    expect(badCat.popular.length).toBeGreaterThan(0);

    // Brand (single & comma-separated)
    expect(names({ brand: ["zain-wear"] })).toEqual(["Pro Tracksuit Winter", "Pro Tracksuit Women"]);
    const multiBrand = storefrontSearchQuerySchema.parse({ q: "Tracksuit", brand: "zain-wear,north-peak" });
    expect(names(multiBrand)).toEqual(["Pro Tracksuit Summer", "Pro Tracksuit Winter", "Pro Tracksuit Women"]);

    // Size & color (and same-variant requirement)
    expect(names({ size: ["m"] })).toEqual(["Pro Tracksuit Summer", "Pro Tracksuit Winter"]);
    expect(names({ color: ["black"] })).toEqual(["Pro Tracksuit Winter", "Pro Tracksuit Women"]);
    expect(names({ size: ["m"], color: ["black"] })).toEqual(["Pro Tracksuit Winter"]);
    expect(names({ size: ["m"], color: ["navy"] })).toEqual([]);

    // Price range (uses effective price: 350k, 300k, 600k, 250k)
    expect(names({ min: 280_000, max: 360_000 })).toEqual(["Pro Tracksuit Summer", "Pro Tracksuit Winter"]);
    expect(names({ min: 500_000 })).toEqual(["Pro Tracksuit Women"]);

    // inStock & onSale
    expect(names({ inStock: true })).toEqual(["Pro Tracksuit Basic", "Pro Tracksuit Winter", "Pro Tracksuit Women"]);
    expect(names({ onSale: true })).toEqual(["Pro Tracksuit Winter"]);
  });

  it("sorts by relevance (BM25), newest, price_asc, price_desc, and best_selling", () => {
    const tagStorm = createTag(db, actor, { name: "Storm" });
    const nameMatch = addProduct({
      name: "Storm Jacket",
      price: 500_000,
      salePrice: 220_000, // effective 220k
      sku: "SRT-1",
    });
    const tagOnlyMatch = addProduct({
      name: "Everyday Coat",
      tagIds: [tagStorm.id],
      price: 350_000, // effective 350k
      sku: "SRT-2",
    });
    const thirdMatch = addProduct({
      name: "Storm Fleece Pullover",
      price: 700_000, // effective 700k
      sku: "SRT-3",
    });

    db.update(products).set({ createdAt: NOW - 3_000, soldCount: 50 }).where(eq(products.id, nameMatch.id)).run();
    db.update(products).set({ createdAt: NOW - 1_000, soldCount: 10 }).where(eq(products.id, tagOnlyMatch.id)).run();
    db.update(products).set({ createdAt: NOW - 2_000, soldCount: 90 }).where(eq(products.id, thirdMatch.id)).run();

    const order = (sort: "relevance" | "newest" | "price_asc" | "price_desc" | "best_selling") =>
      searchStorefrontProducts(db, { q: "Storm", sort }, NOW).items.map((p) => p.name);

    // BM25 weights name (10.0) above tags (5.0): name matches rank ahead of tag-only match
    const byRelevance = order("relevance");
    expect(byRelevance).toHaveLength(3);
    expect(byRelevance[2]).toBe("Everyday Coat");

    expect(order("newest")).toEqual(["Everyday Coat", "Storm Fleece Pullover", "Storm Jacket"]);
    expect(order("price_asc")).toEqual(["Storm Jacket", "Everyday Coat", "Storm Fleece Pullover"]);
    expect(order("price_desc")).toEqual(["Storm Fleece Pullover", "Everyday Coat", "Storm Jacket"]);
    expect(order("best_selling")).toEqual(["Storm Fleece Pullover", "Storm Jacket", "Everyday Coat"]);
  });

  it("paginates accurately with page, limit, total, and hasMore", () => {
    for (let i = 1; i <= 26; i++) {
      const p = addProduct({
        name: `Velvet Tracksuit ${String(i).padStart(2, "0")}`,
        price: 150_000 + i * 1_000,
        sku: `VEL-${i}`,
      });
      db.update(products).set({ createdAt: NOW + i * 1_000 }).where(eq(products.id, p.id)).run();
    }

    const p1 = searchStorefrontProducts(db, { q: "Velvet", sort: "newest", page: 1, limit: 12 }, NOW);
    expect({ total: p1.total, page: p1.page, limit: p1.limit, count: p1.items.length, hasMore: p1.hasMore }).toEqual({
      total: 26,
      page: 1,
      limit: 12,
      count: 12,
      hasMore: true,
    });
    expect(p1.popular).toEqual([]);
    expect(p1.items[0]!.name).toBe("Velvet Tracksuit 26");

    const p2 = searchStorefrontProducts(db, { q: "Velvet", sort: "newest", page: 2, limit: 12 }, NOW);
    expect({ count: p2.items.length, hasMore: p2.hasMore }).toEqual({ count: 12, hasMore: true });

    const p3 = searchStorefrontProducts(db, { q: "Velvet", sort: "newest", page: 3, limit: 12 }, NOW);
    expect({ count: p3.items.length, hasMore: p3.hasMore }).toEqual({ count: 2, hasMore: false });
    expect(p3.items[1]!.name).toBe("Velvet Tracksuit 01");

    const p4 = searchStorefrontProducts(db, { q: "Velvet", sort: "newest", page: 4, limit: 12 }, NOW);
    expect({ total: p4.total, count: p4.items.length, hasMore: p4.hasMore, popular: p4.popular.length }).toEqual({
      total: 26,
      count: 0,
      hasMore: false,
      popular: 0,
    });

    const bigPage = searchStorefrontProducts(db, { q: "Velvet", sort: "newest", page: 1, limit: 24 }, NOW);
    expect({ count: bigPage.items.length, hasMore: bigPage.hasMore }).toEqual({ count: 24, hasMore: true });
  });

  it("returns popular products on empty query, punctuation-only query, and 0-match query (FR-3.3)", () => {
    const outOfStock = addProduct({ name: "Sold Out Hoodie", variants: [{ sku: "SOH-1", stock: 0 }] });
    const bestSeller = addProduct({ name: "Best Seller Hoodie", variants: [{ sku: "BSH-1", stock: 10 }] });
    const featured = addProduct({ name: "Featured Hoodie", isFeatured: true, variants: [{ sku: "FH-1", stock: 5 }] });
    addProduct({ name: "Draft Popular", status: "draft", sku: "DP-1" });

    db.update(products).set({ soldCount: 200 }).where(eq(products.id, outOfStock.id)).run();
    db.update(products).set({ soldCount: 80 }).where(eq(products.id, bestSeller.id)).run();
    db.update(products).set({ soldCount: 10 }).where(eq(products.id, featured.id)).run();

    for (const q of ["", "   ", "*** ()", "nonexistentxyz123"]) {
      const res = searchStorefrontProducts(db, { q }, NOW);
      expect(res.items).toEqual([]);
      expect(res.total).toBe(0);
      expect(res.hasMore).toBe(false);
      // In-stock items rank before out-of-stock even if out-of-stock had higher soldCount; draft excluded
      expect(res.popular.map((p) => p.name)).toEqual(["Best Seller Hoodie", "Featured Hoodie", "Sold Out Hoodie"]);
    }
  });

  it("computes search facets scoped to query and preserves sibling filter options", () => {
    addProduct({
      name: "Aero Tracksuit Fleece",
      categoryId: fleeceId,
      brandId: brandZainId,
      price: 500_000,
      salePrice: 400_000,
      variants: [
        { sku: "ATF-M-BLK", optionValueIds: [opt.size.M!, opt.colour.Black!], stock: 5 },
        { sku: "ATF-L-BLK", optionValueIds: [opt.size.L!, opt.colour.Black!], stock: 2 },
      ],
    });
    addProduct({
      name: "Aero Tracksuit Summer",
      categoryId: summerId,
      brandId: brandNorthId,
      price: 260_000,
      variants: [{ sku: "ATS-S-NVY", optionValueIds: [opt.size.S!, opt.colour.Navy!], stock: 0 }],
    });
    addProduct({
      name: "Aero Tracksuit Women",
      categoryId: womenId,
      brandId: brandZainId,
      price: 750_000,
      variants: [{ sku: "ATW-M-WHT", optionValueIds: [opt.size.M!, opt.colour.White!], stock: 4 }],
    });
    // Non-matching product should never affect "Aero" facets
    addProduct({
      name: "Cotton Polo Shirt",
      categoryId: womenId,
      brandId: brandNorthId,
      price: 100_000,
      variants: [{ sku: "CPS-XL-GRY", optionValueIds: [opt.size.XL!, opt.colour.Grey!], stock: 9 }],
    });

    const facets = getSearchFacets(db, { q: "Aero" }, NOW);
    expect(facets.categories).toEqual([
      { slug: "men", label: "Men", count: 2 },
      { slug: "women", label: "Women", count: 1 },
    ]);
    expect(facets.brands).toEqual([
      { slug: "north-peak", label: "North Peak", count: 1 },
      { slug: "zain-wear", label: "Zain Wear", count: 2 },
    ]);
    expect(facets.sizes).toEqual([
      { slug: "s", label: "S", count: 1 },
      { slug: "m", label: "M", count: 2 },
      { slug: "l", label: "L", count: 1 },
    ]);
    expect(facets.colors).toEqual([
      { slug: "black", label: "Black", count: 1, colorHex: "#111111" },
      { slug: "white", label: "White", count: 1, colorHex: "#FFFFFF" },
      { slug: "navy", label: "Navy", count: 1, colorHex: "#1F2A44" },
    ]);
    expect(facets.priceRange).toEqual({ min: 260_000, max: 750_000 });
    expect(facets.inStockCount).toBe(2);

    // Selecting brand keeps sibling brands visible; selecting category keeps root categories visible
    const narrowed = getSearchFacets(db, { q: "Aero", category: "men", brand: ["zain-wear"] }, NOW);
    expect(narrowed.categories).toEqual([
      { slug: "men", label: "Men", count: 1 },
      { slug: "women", label: "Women", count: 1 },
    ]);
    expect(narrowed.brands).toEqual([
      { slug: "north-peak", label: "North Peak", count: 1 },
      { slug: "zain-wear", label: "Zain Wear", count: 1 },
    ]);
    expect(narrowed.priceRange).toEqual({ min: 400_000, max: 400_000 });

    // Empty / no-match queries return zeroed facets
    expect(getSearchFacets(db, { q: "" }, NOW)).toEqual({
      categories: [],
      brands: [],
      sizes: [],
      colors: [],
      priceRange: { min: 0, max: 0 },
      inStockCount: 0,
    });
  });
});

describe("NFR-5 performance benchmark (10,000 products FTS5 < 500 ms)", () => {
  it("runs text search, SKU search, 2-char autocomplete, and search facets under 500 ms each on 10,000 products", () => {
    const benchDb = createTestDb();
    const benchActor = makeActor(benchDb);
    const benchOpt = seedOptions(benchDb);

    // 4 parent categories x 3 subcategories = 12 active subcategories + 5 brands + 4 tags.
    const subIds: number[] = [];
    for (let p = 0; p < 4; p++) {
      const parent = createCategory(benchDb, benchActor, { name: `Collection ${p + 1}`, sortOrder: p });
      for (let s = 0; s < 3; s++) {
        const sub = createCategory(benchDb, benchActor, { name: `Line ${p + 1}-${s + 1}`, parentId: parent.id, sortOrder: s });
        subIds.push(sub.id);
      }
    }
    const brandIds = Array.from({ length: 5 }, (_, i) => createBrand(benchDb, benchActor, { name: `Brand ${i + 1}` }).id);
    const tagIds = ["Winter", "Summer", "Gym", "Premium"].map((name) => createTag(benchDb, benchActor, { name }).id);
    const sizeIds = Object.values(benchOpt.size);
    const colorIds = Object.values(benchOpt.colour);

    const TOTAL = 10_000;
    const CHUNK = 500;
    const baseTime = NOW - TOTAL * 1_000;
    const styles = ["Fleece Tracksuit", "Cotton Hoodie", "Summer Jogger", "Athletic Jacket"] as const;

    // Bulk-seed 10,000 published products + 10,000 variants + options + tags in one SQLite transaction.
    benchDb.transaction((tx) => {
      for (let start = 0; start < TOTAL; start += CHUNK) {
        const prodBatch: Array<typeof products.$inferInsert> = [];
        for (let i = start; i < start + CHUNK; i++) {
          const price = 150_000 + (i % 50) * 15_000;
          const hasSale = i % 5 === 0;
          const stock = i % 10 === 0 ? 0 : (i % 20) + 1;
          const ts = baseTime + i * 1_000;
          const style = styles[i % styles.length]!;
          prodBatch.push({
            name: `${style} Model ${i + 1}`,
            slug: `perf-product-${i + 1}`,
            categoryId: subIds[Math.floor(i / styles.length) % subIds.length]!,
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
        const insertedProducts = tx
          .insert(products)
          .values(prodBatch)
          .returning({ id: products.id, totalStock: products.totalStock })
          .all();

        const variantBatch: Array<typeof productVariants.$inferInsert> = insertedProducts.map((p, idx) => ({
          productId: p.id,
          sku: `PERF-SKU-${String(start + idx + 1).padStart(5, "0")}`,
          stock: p.totalStock,
          isDefault: true,
          isActive: true,
          sortOrder: 0,
          createdAt: NOW,
          updatedAt: NOW,
        }));
        const insertedVariants = tx.insert(productVariants).values(variantBatch).returning({ id: productVariants.id }).all();

        const optBatch: Array<typeof variantOptionValues.$inferInsert> = [];
        const tagBatch: Array<typeof productTags.$inferInsert> = [];
        for (let j = 0; j < insertedVariants.length; j++) {
          const vId = insertedVariants[j]!.id;
          const pId = insertedProducts[j]!.id;
          optBatch.push({ variantId: vId, attributeValueId: sizeIds[(start + j) % sizeIds.length]! });
          optBatch.push({ variantId: vId, attributeValueId: colorIds[(start + j) % colorIds.length]! });
          tagBatch.push({ productId: pId, tagId: tagIds[Math.floor((start + j) / styles.length) % tagIds.length]! });
        }
        tx.insert(variantOptionValues).values(optBatch).run();
        tx.insert(productTags).values(tagBatch).run();
      }
    });

    // Sanity check tags seeded & rebuild FTS5 index in one pass
    expect(benchDb.select({ id: tags.id }).from(tags).all()).toHaveLength(4);
    const indexed = rebuildAllProductsFts(benchDb);
    expect(indexed).toBe(TOTAL);

    // 1. Full-text search across 2,500 matching "fleece" products
    const t0 = performance.now();
    const fleeceRes = searchStorefrontProducts(benchDb, { q: "fleece", page: 1, limit: 24 }, NOW);
    const fleeceMs = performance.now() - t0;

    expect(fleeceRes.total).toBe(2_500);
    expect(fleeceRes.items).toHaveLength(24);
    expect(fleeceRes.hasMore).toBe(true);
    expect(fleeceMs, `10k FTS search ("fleece") took ${fleeceMs.toFixed(1)} ms`).toBeLessThan(500);

    // 2. Exact dashed SKU search
    const t1 = performance.now();
    const skuRes = searchStorefrontProducts(benchDb, { q: "PERF-SKU-05000", page: 1, limit: 12 }, NOW);
    const skuMs = performance.now() - t1;

    expect(skuRes.total).toBe(1);
    expect(skuRes.items).toHaveLength(1);
    expect(skuRes.items[0]!.slug).toBe("perf-product-5000");
    expect(skuMs, `10k SKU search ("PERF-SKU-05000") took ${skuMs.toFixed(1)} ms`).toBeLessThan(500);

    // 3. 2-char prefix autocomplete
    const t2 = performance.now();
    const suggestRes = suggestProducts(benchDb, "fl", 8, NOW);
    const suggestMs = performance.now() - t2;

    expect(suggestRes.suggestions).toHaveLength(8);
    expect(suggestMs, `10k 2-char suggest ("fl") took ${suggestMs.toFixed(1)} ms`).toBeLessThan(500);

    // 4. Search facets scoped to "fleece"
    const t3 = performance.now();
    const facetsRes = getSearchFacets(benchDb, { q: "fleece" }, NOW);
    const facetsMs = performance.now() - t3;

    expect(facetsRes.categories).toHaveLength(4);
    expect(facetsRes.brands).toHaveLength(5);
    expect(facetsRes.sizes.length).toBeGreaterThan(0);
    expect(facetsRes.colors.length).toBeGreaterThan(0);
    expect(facetsRes.inStockCount).toBeGreaterThan(0);
    expect(facetsRes.priceRange.max).toBeGreaterThan(facetsRes.priceRange.min);
    expect(facetsMs, `10k search facets ("fleece") took ${facetsMs.toFixed(1)} ms`).toBeLessThan(500);
  }, 20_000);
});
