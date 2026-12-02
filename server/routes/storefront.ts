import { Hono } from "hono";
import { z } from "zod";
import {
  storefrontFacetsQuerySchema,
  storefrontProductQuerySchema,
  storefrontSearchFacetsQuerySchema,
  storefrontSearchQuerySchema,
  storefrontSuggestQuerySchema,
} from "@/shared/storefront";
import { getDb } from "../db/client";
import { notFound } from "../lib/errors";
import { validate } from "../lib/validate";
import { getStorefrontHome } from "../services/home";
import { getSearchFacets, searchStorefrontProducts, suggestProducts } from "../services/search";
import {
  getPublicCategoryBySlug,
  getRelatedProducts,
  getStorefrontFacets,
  getStorefrontProductDetail,
  listPublicBrands,
  listPublicCategories,
  listStorefrontProducts,
} from "../services/storefront-catalog";

// Public storefront catalog & home endpoints (docs/PLAN.md §2.1 & §2.2).
// Mounted at "/" on the /api Hono app.

const slugParam = validate("param", z.object({ slug: z.string().trim().min(1).max(100) }));
const relatedQuery = validate("query", z.object({ limit: z.coerce.number().int().min(1).max(12).default(4) }));

export const storefrontRoutes = new Hono()
  .get("/home", (c) => {
    c.header("Cache-Control", "public, max-age=30");
    return c.json(getStorefrontHome(getDb()), 200);
  })
  .get("/categories", (c) => {
    c.header("Cache-Control", "public, max-age=60");
    return c.json({ categories: listPublicCategories(getDb()) }, 200);
  })
  .get("/categories/:slug", slugParam, (c) => {
    const category = getPublicCategoryBySlug(getDb(), c.req.valid("param").slug);
    if (!category) throw notFound("That category doesn't exist.");
    c.header("Cache-Control", "public, max-age=60");
    return c.json(category, 200);
  })
  .get("/brands", (c) => {
    c.header("Cache-Control", "public, max-age=60");
    return c.json({ brands: listPublicBrands(getDb()) }, 200);
  })
  .get("/products", validate("query", storefrontProductQuerySchema), (c) =>
    c.json(listStorefrontProducts(getDb(), c.req.valid("query")), 200),
  )
  .get("/products/facets", validate("query", storefrontFacetsQuerySchema), (c) =>
    c.json(getStorefrontFacets(getDb(), c.req.valid("query")), 200),
  )
  .get("/products/:slug/related", slugParam, relatedQuery, (c) =>
    c.json({ products: getRelatedProducts(getDb(), c.req.valid("param").slug, c.req.valid("query").limit) }, 200),
  )
  .get("/products/:slug", slugParam, (c) => {
    const product = getStorefrontProductDetail(getDb(), c.req.valid("param").slug);
    if (!product) throw notFound("That product doesn't exist.");
    return c.json(product, 200);
  })
  .get("/search", validate("query", storefrontSearchQuerySchema), (c) =>
    c.json(searchStorefrontProducts(getDb(), c.req.valid("query")), 200),
  )
  .get("/search/facets", validate("query", storefrontSearchFacetsQuerySchema), (c) =>
    c.json(getSearchFacets(getDb(), c.req.valid("query")), 200),
  )
  .get("/search/suggest", validate("query", storefrontSuggestQuerySchema), (c) =>
    c.json(suggestProducts(getDb(), c.req.valid("query").q), 200),
  );
