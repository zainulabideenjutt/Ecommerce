import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { app } from "@/server/app";
import { getDb } from "@/server/db/client";
import { products } from "@/server/db/schema";
import { seedAttributes } from "@/server/db/seed/attributes";
import { seedSettings } from "@/server/db/seed/settings";
import type { StorefrontFacets, StorefrontSearchResult, StorefrontSuggestResult } from "@/shared/storefront";
import { authed, createUser, signIn } from "../setup/auth";

let admin: string;

beforeEach(async () => {
  const db = getDb();
  seedSettings(db);
  seedAttributes(db);

  await createUser("admin");
  admin = await signIn("admin@zainwear.test");
});

const adminCall = (cookie: string, method: string, path: string, body?: unknown) =>
  app.request(`/api/admin${path}`, authed(cookie, { method, body: body === undefined ? undefined : JSON.stringify(body) }));

async function expectJson<T>(res: Response, status: number): Promise<T> {
  const text = await res.text();
  expect(res.status, text).toBe(status);
  return (text ? JSON.parse(text) : null) as T;
}

async function getOptionIds() {
  const data = await expectJson<{
    attributes: Array<{ slug: string; values: Array<{ id: number; value: string }> }>;
  }>(await adminCall(admin, "GET", "/attributes"), 200);
  const pick = (slug: string) =>
    Object.fromEntries(data.attributes.find((a) => a.slug === slug)!.values.map((v) => [v.value, v.id])) as Record<string, number>;
  return { size: pick("size"), colour: pick("colour") };
}

async function seedSearchFixture() {
  const opt = await getOptionIds();

  const men = await expectJson<{ id: number; slug: string }>(
    await adminCall(admin, "POST", "/categories", { name: "Men", sortOrder: 1 }),
    201,
  );
  const fleece = await expectJson<{ id: number; slug: string }>(
    await adminCall(admin, "POST", "/categories", { name: "Fleece Tracksuits", parentId: men.id, sortOrder: 1 }),
    201,
  );
  const summer = await expectJson<{ id: number; slug: string }>(
    await adminCall(admin, "POST", "/categories", { name: "Summer Wear", parentId: men.id, sortOrder: 2 }),
    201,
  );
  const women = await expectJson<{ id: number; slug: string }>(
    await adminCall(admin, "POST", "/categories", { name: "Women", sortOrder: 2 }),
    201,
  );
  const hiddenCat = await expectJson<{ id: number; slug: string }>(
    await adminCall(admin, "POST", "/categories", { name: "Hidden Cat", isActive: false }),
    201,
  );

  const zain = await expectJson<{ id: number; slug: string }>(
    await adminCall(admin, "POST", "/brands", { name: "Zain Wear" }),
    201,
  );
  const north = await expectJson<{ id: number; slug: string }>(
    await adminCall(admin, "POST", "/brands", { name: "North Peak" }),
    201,
  );

  const tagHeavy = await expectJson<{ id: number; slug: string }>(
    await adminCall(admin, "POST", "/tags", { name: "Heavyweight" }),
    201,
  );
  const tagGym = await expectJson<{ id: number; slug: string }>(
    await adminCall(admin, "POST", "/tags", { name: "Gymwear" }),
    201,
  );

  const now = Date.now();
  const hour = 3_600_000;

  const p1 = await expectJson<{ id: number; slug: string }>(
    await adminCall(admin, "POST", "/products", {
      name: "Winter Pro Fleece",
      categoryId: fleece.id,
      brandId: zain.id,
      tagIds: [tagHeavy.id],
      price: 500_000,
      salePrice: 380_000,
      saleStartsAt: now - hour,
      saleEndsAt: now + hour,
      status: "published",
      isFeatured: true,
      variants: [
        { sku: "ZW-TRK-01-M-BLK", optionValueIds: [opt.size.M!, opt.colour.Black!], stock: 6 },
        { sku: "ZW-TRK-01-L-NVY", optionValueIds: [opt.size.L!, opt.colour.Navy!], stock: 3 },
      ],
    }),
    201,
  );

  const p2 = await expectJson<{ id: number; slug: string }>(
    await adminCall(admin, "POST", "/products", {
      name: "Classic Fleece Hoodie",
      categoryId: fleece.id,
      brandId: zain.id,
      tagIds: [tagHeavy.id],
      price: 420_000,
      status: "published",
      variants: [{ sku: "ZW-HDY-02-M-GRY", optionValueIds: [opt.size.M!, opt.colour.Grey!], stock: 4 }],
    }),
    201,
  );

  const p3 = await expectJson<{ id: number; slug: string }>(
    await adminCall(admin, "POST", "/products", {
      name: "Summer Dry Tracksuit",
      categoryId: summer.id,
      brandId: north.id,
      tagIds: [tagGym.id],
      price: 290_000,
      status: "published",
      variants: [{ sku: "NP-DRY-03-S-WHT", optionValueIds: [opt.size.S!, opt.colour.White!], stock: 0 }],
    }),
    201,
  );

  const p4 = await expectJson<{ id: number; slug: string }>(
    await adminCall(admin, "POST", "/products", {
      name: "Women Fleece Lounge",
      categoryId: women.id,
      brandId: north.id,
      price: 620_000,
      status: "published",
      variants: [{ sku: "NP-WFL-04-M-BLK", optionValueIds: [opt.size.M!, opt.colour.Black!], stock: 5 }],
    }),
    201,
  );

  // Draft, hidden, and inactive-category products must never appear in search or suggest
  await expectJson(
    await adminCall(admin, "POST", "/products", {
      name: "Secret Draft Fleece",
      categoryId: fleece.id,
      brandId: zain.id,
      price: 450_000,
      status: "draft",
      variants: [{ sku: "ZW-DRAFT-99", stock: 10 }],
    }),
    201,
  );
  await expectJson(
    await adminCall(admin, "POST", "/products", {
      name: "Hidden Status Fleece",
      categoryId: fleece.id,
      price: 450_000,
      status: "hidden",
      variants: [{ sku: "ZW-HIDDEN-99", stock: 10 }],
    }),
    201,
  );
  await expectJson(
    await adminCall(admin, "POST", "/products", {
      name: "Inactive Category Fleece",
      categoryId: hiddenCat.id,
      price: 300_000,
      status: "published",
      variants: [{ sku: "ZW-INACTIVE-99", stock: 5 }],
    }),
    201,
  );

  const db = getDb();
  db.update(products).set({ createdAt: now - 4_000, soldCount: 40 }).where(eq(products.id, p1.id)).run();
  db.update(products).set({ createdAt: now - 1_000, soldCount: 80 }).where(eq(products.id, p2.id)).run();
  db.update(products).set({ createdAt: now - 3_000, soldCount: 15 }).where(eq(products.id, p3.id)).run();
  db.update(products).set({ createdAt: now - 2_000, soldCount: 60 }).where(eq(products.id, p4.id)).run();

  return { men, fleece, summer, women, zain, north, tagHeavy, tagGym, p1, p2, p3, p4 };
}

describe("GET /api/search (FR-3.1, FR-3.3)", () => {
  it("searches by name, SKU, category (parent & sub), brand, and tag, excluding draft/hidden/inactive", async () => {
    const fx = await seedSearchFixture();

    const slugsFor = async (qs: string) => {
      const res = await expectJson<StorefrontSearchResult>(await app.request(`/api/search?${qs}`), 200);
      return res.items.map((p) => p.slug);
    };

    // By name (draft, hidden, inactive-category fleece products excluded)
    const byName = await slugsFor("q=Fleece");
    expect(byName.sort()).toEqual([fx.p1.slug, fx.p2.slug, fx.p4.slug].sort());

    // By dashed SKU (both variants of p1)
    expect(await slugsFor("q=ZW-TRK-01-L-NVY")).toEqual([fx.p1.slug]);
    expect(await slugsFor("q=NP-DRY-03-S-WHT")).toEqual([fx.p3.slug]);
    expect(await slugsFor("q=ZW-DRAFT-99")).toEqual([]);

    // By parent & sub-category name
    expect((await slugsFor("q=Men")).sort()).toEqual([fx.p1.slug, fx.p2.slug, fx.p3.slug].sort());
    expect(await slugsFor("q=Summer+Wear")).toEqual([fx.p3.slug]);

    // By brand name
    expect((await slugsFor("q=North+Peak")).sort()).toEqual([fx.p3.slug, fx.p4.slug].sort());

    // By tag name
    expect((await slugsFor("q=Heavyweight")).sort()).toEqual([fx.p1.slug, fx.p2.slug].sort());
    expect(await slugsFor("q=Gymwear")).toEqual([fx.p3.slug]);
  });

  it("applies filters, sort options, and pagination on /api/search", async () => {
    const fx = await seedSearchFixture();

    // Filters: category + brand + size + color + price + inStock + onSale
    const filtered = await expectJson<StorefrontSearchResult>(
      await app.request("/api/search?q=Fleece&category=men&brand=zain-wear&size=m&color=black&min=350000&max=400000&inStock=true&onSale=true"),
      200,
    );
    expect(filtered.total).toBe(1);
    expect(filtered.items.map((p) => p.slug)).toEqual([fx.p1.slug]);

    // Multi-brand comma-separated + sorts
    const priceAsc = await expectJson<StorefrontSearchResult>(
      await app.request("/api/search?q=Fleece&brand=zain-wear,north-peak&sort=price_asc"),
      200,
    );
    expect(priceAsc.items.map((p) => p.slug)).toEqual([fx.p1.slug, fx.p2.slug, fx.p4.slug]);

    const priceDesc = await expectJson<StorefrontSearchResult>(
      await app.request("/api/search?q=Fleece&sort=price_desc"),
      200,
    );
    expect(priceDesc.items.map((p) => p.slug)).toEqual([fx.p4.slug, fx.p2.slug, fx.p1.slug]);

    const newest = await expectJson<StorefrontSearchResult>(
      await app.request("/api/search?q=Fleece&sort=newest"),
      200,
    );
    expect(newest.items.map((p) => p.slug)).toEqual([fx.p2.slug, fx.p4.slug, fx.p1.slug]);

    const bestSelling = await expectJson<StorefrontSearchResult>(
      await app.request("/api/search?q=Fleece&sort=best_selling"),
      200,
    );
    expect(bestSelling.items.map((p) => p.slug)).toEqual([fx.p2.slug, fx.p4.slug, fx.p1.slug]);

    // Pagination with 15 matching items
    for (let i = 1; i <= 15; i++) {
      await expectJson(
        await adminCall(admin, "POST", "/products", {
          name: `Paginated Jersey ${i}`,
          categoryId: fx.summer.id,
          price: 250_000,
          status: "published",
          variants: [{ sku: `PJ-${i}`, stock: 3 }],
        }),
        201,
      );
    }

    const page1 = await expectJson<StorefrontSearchResult>(
      await app.request("/api/search?q=Paginated&page=1&limit=12"),
      200,
    );
    expect({ total: page1.total, page: page1.page, limit: page1.limit, count: page1.items.length, hasMore: page1.hasMore }).toEqual({
      total: 15,
      page: 1,
      limit: 12,
      count: 12,
      hasMore: true,
    });

    const page2 = await expectJson<StorefrontSearchResult>(
      await app.request("/api/search?q=Paginated&page=2&limit=12"),
      200,
    );
    expect({ count: page2.items.length, hasMore: page2.hasMore }).toEqual({ count: 3, hasMore: false });

    // Invalid limit (< 12) returns 422 VALIDATION_ERROR
    const badLimit = await expectJson<{ error: { code: string } }>(
      await app.request("/api/search?q=Fleece&limit=5"),
      422,
    );
    expect(badLimit.error.code).toBe("VALIDATION_ERROR");
  });

  it("returns popular products on empty query and 0-match query (FR-3.3)", async () => {
    await seedSearchFixture();

    const empty = await expectJson<StorefrontSearchResult>(await app.request("/api/search"), 200);
    expect(empty.query).toBe("");
    expect(empty.items).toEqual([]);
    expect(empty.total).toBe(0);
    expect(empty.hasMore).toBe(false);
    expect(empty.popular.length).toBe(4);
    expect(empty.popular[0]!.slug).toBe("classic-fleece-hoodie");

    const noMatch = await expectJson<StorefrontSearchResult>(
      await app.request("/api/search?q=zzznomatch999"),
      200,
    );
    expect(noMatch.query).toBe("zzznomatch999");
    expect(noMatch.items).toEqual([]);
    expect(noMatch.total).toBe(0);
    expect(noMatch.popular.length).toBe(4);
  });

  it("reflects live admin mutations immediately in /api/search", async () => {
    const fx = await seedSearchFixture();

    // Rename tag via admin API -> immediately reflected
    await expectJson(await adminCall(admin, "PATCH", `/tags/${fx.tagGym.id}`, { name: "CardioFit" }), 200);
    const oldTag = await expectJson<StorefrontSearchResult>(await app.request("/api/search?q=Gymwear"), 200);
    expect(oldTag.total).toBe(0);
    const newTag = await expectJson<StorefrontSearchResult>(await app.request("/api/search?q=CardioFit"), 200);
    expect(newTag.items.map((p) => p.slug)).toEqual([fx.p3.slug]);

    // Delete product via admin API -> immediately removed
    expect((await adminCall(admin, "DELETE", `/products/${fx.p3.id}`)).status).toBe(204);
    const afterDelete = await expectJson<StorefrontSearchResult>(await app.request("/api/search?q=CardioFit"), 200);
    expect(afterDelete.total).toBe(0);
  });
});

describe("GET /api/search/facets (FR-3.1)", () => {
  it("returns accurate facet counts scoped to the search query", async () => {
    await seedSearchFixture();

    const facets = await expectJson<StorefrontFacets>(await app.request("/api/search/facets?q=Fleece"), 200);
    expect(facets.categories).toEqual([
      { slug: "men", label: "Men", count: 2 },
      { slug: "women", label: "Women", count: 1 },
    ]);
    expect(facets.brands).toEqual([
      { slug: "north-peak", label: "North Peak", count: 1 },
      { slug: "zain-wear", label: "Zain Wear", count: 2 },
    ]);
    expect(facets.sizes.map((s) => [s.slug, s.count])).toEqual([
      ["m", 3],
      ["l", 1],
    ]);
    expect(facets.colors.find((c) => c.slug === "black")).toEqual({
      slug: "black",
      label: "Black",
      count: 2,
      colorHex: "#111111",
    });
    expect(facets.priceRange).toEqual({ min: 380_000, max: 620_000 });
    expect(facets.inStockCount).toBe(3);

    // Narrowed by category=men -> priceRange and inStockCount reflect only Men's Fleece results
    const menFacets = await expectJson<StorefrontFacets>(
      await app.request("/api/search/facets?q=Fleece&category=men"),
      200,
    );
    expect(menFacets.priceRange).toEqual({ min: 380_000, max: 420_000 });
    expect(menFacets.inStockCount).toBe(2);

    // Empty query returns empty facets cleanly
    const empty = await expectJson<StorefrontFacets>(await app.request("/api/search/facets"), 200);
    expect(empty).toEqual({
      categories: [],
      brands: [],
      sizes: [],
      colors: [],
      priceRange: { min: 0, max: 0 },
      inStockCount: 0,
    });
  });
});

describe("GET /api/search/suggest (FR-3.2)", () => {
  it("returns empty suggestions for < 2 trimmed characters", async () => {
    await seedSearchFixture();

    for (const url of ["/api/search/suggest", "/api/search/suggest?q=", "/api/search/suggest?q=f", "/api/search/suggest?q=%20x%20"]) {
      const res = await expectJson<StorefrontSuggestResult>(await app.request(url), 200);
      expect(res.suggestions).toEqual([]);
    }
  });

  it("returns at most 8 relevant published suggestions with pricing, slug, and categorySlug for >= 2 chars", async () => {
    const fx = await seedSearchFixture();

    // Seed 9 more matching published fleece items so total published fleece > 8
    for (let i = 1; i <= 9; i++) {
      await expectJson(
        await adminCall(admin, "POST", "/products", {
          name: `Fleece Extra ${i}`,
          categoryId: fx.fleece.id,
          price: 350_000,
          status: "published",
          variants: [{ sku: `FEX-${i}`, stock: 2 }],
        }),
        201,
      );
    }

    const res = await expectJson<StorefrontSuggestResult>(await app.request("/api/search/suggest?q=fl"), 200);
    expect(res.query).toBe("fl");
    expect(res.suggestions.length).toBeLessThanOrEqual(8);
    expect(res.suggestions.length).toBe(8);
    expect(res.suggestions.some((s) => s.slug.includes("draft") || s.slug.includes("hidden"))).toBe(false);

    // Verify full item DTO shape including effective sale pricing & categorySlug
    const bySku = await expectJson<StorefrontSuggestResult>(
      await app.request("/api/search/suggest?q=ZW-TRK-01"),
      200,
    );
    expect(bySku.suggestions).toHaveLength(1);
    expect(bySku.suggestions[0]).toMatchObject({
      id: fx.p1.id,
      name: "Winter Pro Fleece",
      slug: "winter-pro-fleece",
      categorySlug: "fleece-tracksuits",
      categoryName: "Fleece Tracksuits",
      listPrice: 500_000,
      effectivePrice: 380_000,
      onSale: true,
      discountPercent: 24,
      inStock: true,
    });
  });
});

describe("malformed and special FTS5 query handling", () => {
  it("returns 200 gracefully for special/malformed FTS5 queries across all search endpoints", async () => {
    await seedSearchFixture();

    const payloads = [
      '"unclosed (OR NOT *',
      "***:::^^^()",
      'fleece OR "hoodie" NOT * : ^ ( )',
      "---",
      "name:fleece NEAR/2 (winter",
    ];

    for (const raw of payloads) {
      const encoded = encodeURIComponent(raw);

      const searchRes = await expectJson<StorefrontSearchResult>(
        await app.request(`/api/search?q=${encoded}`),
        200,
      );
      expect(Array.isArray(searchRes.items)).toBe(true);
      expect(Array.isArray(searchRes.popular)).toBe(true);

      const facetsRes = await expectJson<StorefrontFacets>(
        await app.request(`/api/search/facets?q=${encoded}`),
        200,
      );
      expect(Array.isArray(facetsRes.categories)).toBe(true);

      const suggestRes = await expectJson<StorefrontSuggestResult>(
        await app.request(`/api/search/suggest?q=${encoded}`),
        200,
      );
      expect(Array.isArray(suggestRes.suggestions)).toBe(true);
    }

    // Overly long query (> 100 chars) rejected cleanly with 422
    const tooLong = "a".repeat(101);
    const err = await expectJson<{ error: { code: string } }>(
      await app.request(`/api/search?q=${tooLong}`),
      422,
    );
    expect(err.error.code).toBe("VALIDATION_ERROR");
  });
});
