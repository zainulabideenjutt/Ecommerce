import { beforeEach, describe, expect, it } from "vitest";
import {
  buildBrowserSearchUrl,
  buildCatalogApiParams,
  buildCatalogBrowserUrl,
  buildSearchApiParams,
  countActiveCatalogFilters,
  parseStorefrontProductQuery,
  parseStorefrontSearchQuery,
  toggleSlug,
  type ActiveCatalogFilters,
} from "@/components/store/catalog/catalog-url";
import { companyLinks, helpLinks, routes } from "@/components/store/links";
import type { DB } from "@/server/db/client";
import { seedSettings } from "@/server/db/seed/settings";
import * as productSvc from "@/server/services/products";
import { getSearchFacets, searchStorefrontProducts } from "@/server/services/search";
import { getStorefrontFacets, listStorefrontProducts } from "@/server/services/storefront-catalog";
import { createCategory } from "@/server/services/taxonomy";
import { productInputSchema } from "@/shared/catalog";
import { makeActor, seedOptions } from "../setup/catalog";
import { createTestDb } from "../setup/db";

const EMPTY_FILTERS: ActiveCatalogFilters = {
  brand: [],
  size: [],
  color: [],
  min: undefined,
  max: undefined,
  inStock: false,
  onSale: false,
  featured: false,
};

describe("storefront links compatibility", () => {
  it("preserves legacy shell routes and exposes M3 shop/wishlist/merchandised routes", () => {
    expect(routes.home).toBe("/");
    expect(routes.search).toBe("/search");
    expect(routes.cart).toBe("/cart");
    expect(routes.account).toBe("/account");
    expect(routes.trackOrder).toBe("/orders/track");
    expect(routes.recentOrders).toBe("/orders/recent");
    expect(routes.checkout).toBe("/checkout");
    expect(routes.contact).toBe("/contact");
    expect(routes.faqs).toBe("/faqs");
    expect(routes.page("shipping-policy")).toBe("/pages/shipping-policy");

    expect(routes.shop).toBe("/shop");
    expect(routes.wishlist).toBe("/account/wishlist");
    expect(routes.newArrivals).toBe("/shop?sort=newest");
    expect(routes.onSale).toBe("/shop?onSale=1");

    expect(helpLinks.length).toBeGreaterThanOrEqual(6);
    expect(companyLinks).toHaveLength(3);
  });
});

describe("catalog & search URL / filter helpers", () => {
  it("toggles slugs cleanly without duplicates", () => {
    expect(toggleSlug([], "m")).toEqual(["m"]);
    expect(toggleSlug(["s", "m"], "m")).toEqual(["s"]);
    expect(toggleSlug(["s"], "l")).toEqual(["s", "l"]);
  });

  it("builds /shop browser URLs with category, onSale, featured, and sort parameters", () => {
    expect(buildCatalogBrowserUrl(undefined, undefined, EMPTY_FILTERS, "newest")).toBe("/shop");

    const url = buildCatalogBrowserUrl(
      undefined,
      "men",
      {
        ...EMPTY_FILTERS,
        brand: ["zain-wear"],
        size: ["m", "l"],
        inStock: true,
        onSale: true,
        featured: true,
      },
      "price_asc",
    );
    expect(url).toBe(
      "/shop?category=men&brand=zain-wear&size=m%2Cl&inStock=true&onSale=1&featured=1&sort=price_asc",
    );
  });

  it("builds /[category] browser URLs without duplicating category query param", () => {
    const url = buildCatalogBrowserUrl(
      "men",
      "men",
      { ...EMPTY_FILTERS, onSale: true, color: ["black"] },
      "newest",
    );
    expect(url).toBe("/men?color=black&onSale=1");
  });

  it("builds API params for /api/products and /api/search including onSale and pagination", () => {
    const prodParams = buildCatalogApiParams(
      undefined,
      { ...EMPTY_FILTERS, onSale: true, featured: true, min: 200_000 },
      "best_selling",
      2,
      12,
    );
    expect(prodParams.get("category")).toBeNull();
    expect(prodParams.get("onSale")).toBe("true");
    expect(prodParams.get("featured")).toBe("true");
    expect(prodParams.get("min")).toBe("200000");
    expect(prodParams.get("sort")).toBe("best_selling");
    expect(prodParams.get("page")).toBe("2");
    expect(prodParams.get("limit")).toBe("12");

    const searchApi = buildSearchApiParams(
      "fleece",
      "men",
      { ...EMPTY_FILTERS, onSale: true, inStock: true },
      "relevance",
      1,
      12,
    );
    expect(searchApi.get("q")).toBe("fleece");
    expect(searchApi.get("category")).toBe("men");
    expect(searchApi.get("onSale")).toBe("true");
    expect(searchApi.get("inStock")).toBe("true");

    const searchUrl = buildBrowserSearchUrl(
      "fleece",
      undefined,
      { ...EMPTY_FILTERS, onSale: true },
      "price_desc",
    );
    expect(searchUrl).toBe("/search?q=fleece&onSale=1&sort=price_desc");
  });

  it("counts active catalog filters including selectedCategory, onSale, and featured", () => {
    expect(countActiveCatalogFilters(EMPTY_FILTERS)).toBe(0);
    expect(
      countActiveCatalogFilters(
        {
          brand: ["zain-wear"],
          size: ["m", "l"],
          color: [],
          min: 100_000,
          max: undefined,
          inStock: true,
          onSale: true,
          featured: true,
        },
        "men",
      ),
    ).toBe(8);
  });
});

describe("/shop unscoped catalog listing + onSale / featured DB integration", () => {
  const NOW = 1_750_000_000_000;
  let db: DB;

  beforeEach(() => {
    db = createTestDb();
    seedSettings(db, NOW);
    const actor = makeActor(db);
    const opt = seedOptions(db);
    const men = createCategory(db, actor, { name: "Men", sortOrder: 1 });
    const women = createCategory(db, actor, { name: "Women", sortOrder: 2 });

    productSvc.createProduct(
      db,
      actor,
      productInputSchema.parse({
        name: "Men Sale Tracksuit",
        categoryId: men.id,
        price: 499_900,
        salePrice: 399_900,
        status: "published",
        isFeatured: true,
        variants: [{ sku: "MS-1", optionValueIds: [opt.size.M!, opt.colour.Black!], stock: 5 }],
      }),
    );

    productSvc.createProduct(
      db,
      actor,
      productInputSchema.parse({
        name: "Women Everyday Tracksuit",
        categoryId: women.id,
        price: 380_000,
        status: "published",
        isFeatured: false,
        variants: [{ sku: "WE-1", optionValueIds: [opt.size.S!, opt.colour.Grey!], stock: 4 }],
      }),
    );
  });

  it("lists all categories on /shop and filters by onSale and featured", () => {
    const all = listStorefrontProducts(db, {}, NOW);
    expect(all.total).toBe(2);

    const onSaleOnly = listStorefrontProducts(db, { onSale: true }, NOW);
    expect(onSaleOnly.items.map((p) => p.name)).toEqual(["Men Sale Tracksuit"]);

    const featuredOnly = listStorefrontProducts(db, { featured: true }, NOW);
    expect(featuredOnly.items.map((p) => p.name)).toEqual(["Men Sale Tracksuit"]);

    const facets = getStorefrontFacets(db, {}, NOW);
    expect(facets.categories.map((c) => c.slug)).toEqual(["men", "women"]);
  });

  it("matches /search facets with minPrice and maxPrice aliases", () => {
    const query = parseStorefrontSearchQuery({
      q: "Tracksuit",
      minPrice: "390000",
      maxPrice: "450000",
      page: "0",
    });
    expect(query.minPrice).toBe(390_000);
    expect(query.maxPrice).toBe(450_000);
    expect(query.page).toBe(1);

    const results = searchStorefrontProducts(db, query, NOW);
    const facets = getSearchFacets(
      db,
      {
        q: query.q,
        category: query.category,
        brand: query.brand,
        size: query.size,
        color: query.color,
        min: query.min ?? query.minPrice,
        max: query.max ?? query.maxPrice,
        inStock: query.inStock,
        onSale: query.onSale,
      },
      NOW,
    );

    expect(results.total).toBe(1);
    expect(facets.inStockCount).toBe(1);
  });
});

describe("resilient SSR query parsing", () => {
  it("preserves valid /shop filters when sibling query params are malformed or out of range", () => {
    const parsed = parseStorefrontProductQuery({
      onSale: "1",
      category: "men",
      brand: "zain-wear",
      sort: "price_asc",
      min: "not-a-number",
      limit: "100",
      page: "0",
      inStock: "maybe",
    });

    expect(parsed).toMatchObject({
      category: "men",
      brand: ["zain-wear"],
      onSale: true,
      sort: "price_asc",
      page: 1,
      limit: 12,
    });
    expect(parsed.min).toBeUndefined();
    expect(parsed.inStock).toBeUndefined();
  });

  it("pins fixed category slug on /[category] even when query params override or fail", () => {
    const parsed = parseStorefrontProductQuery(
      {
        category: "women",
        featured: "true",
        sort: "bogus",
        limit: "5",
      },
      "men",
    );

    expect(parsed).toMatchObject({
      category: "men",
      featured: true,
      sort: "newest",
      page: 1,
      limit: 12,
    });
  });

  it("preserves valid /search filters and falls back safely if q is invalid", () => {
    const parsedValidQ = parseStorefrontSearchQuery({
      q: "fleece",
      onSale: "1",
      inStock: "true",
      page: "-2",
      limit: "99",
    });
    expect(parsedValidQ).toMatchObject({
      q: "fleece",
      onSale: true,
      inStock: true,
      sort: "relevance",
      page: 1,
      limit: 12,
    });

    const parsedTooLongQ = parseStorefrontSearchQuery({
      q: "x".repeat(150),
      sort: "invalid",
    });
    expect(parsedTooLongQ).toEqual({
      q: "",
      sort: "relevance",
      page: 1,
      limit: 12,
    });
  });
});
