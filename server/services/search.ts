import { and, asc, count, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { imageSources, type ImageSources } from "@/shared/images";
import {
  storefrontSearchFacetsQuerySchema,
  storefrontSearchQuerySchema,
  type SearchSuggestionItem,
  type StorefrontFacets,
  type StorefrontProductCard,
  type StorefrontSearchFacetsQueryInput,
  type StorefrontSearchQueryInput,
  type StorefrontSearchResult,
  type StorefrontSuggestResult,
} from "@/shared/storefront";
import { rowsChanged, type Conn } from "../db/client";
import {
  attributes,
  attributeValues,
  brands,
  categories,
  productImages,
  products,
  productVariants,
  variantOptionValues,
} from "../db/schema";
import {
  buildProductWhere,
  cardColumns,
  computeEffectivePrice,
  effectivePriceSql,
  hydrateProductCards,
  loadActiveCategories,
  resolveFilters,
  type BuildWhereOptions,
} from "./storefront-catalog";

// Storefront full-text search, autocomplete, and FTS5 index maintenance (FR-3.1–3.3, NFR-5).
// All queries execute against SQLite FTS5 (`products_fts`, created by custom migration).

/**
 * Local Drizzle table reference for the FTS5 virtual table `products_fts`.
 * Intentionally NOT exported from server/db/schema/index.ts so drizzle-kit never
 * attempts to drop or recreate the hand-migrated virtual table.
 */
const productsFts = sqliteTable("products_fts", {
  rowid: integer("rowid").primaryKey(),
  name: text("name").notNull(),
  sku: text("sku").notNull(),
  category: text("category").notNull(),
  brand: text("brand").notNull(),
  tags: text("tags").notNull(),
});

const MAX_FTS_TOKENS = 12;
const FTS_SYNC_CHUNK_SIZE = 400;

/**
 * BM25 column weights matching `products_fts(name, sku, category, brand, tags)`.
 * Lower (more negative) BM25 scores indicate higher relevance in SQLite FTS5.
 */
const bm25OrderSql = () => sql`bm25(products_fts, 10.0, 8.0, 4.0, 3.0, 5.0) ASC`;

// ── Query sanitization ──────────────────────────────────────────────────────

/**
 * Converts arbitrary user input into a safe SQLite FTS5 MATCH expression.
 * Extracts Unicode letter/digit tokens, caps at 12 tokens, and double-quotes each token
 * so FTS5 operators (`OR`, `NOT`, `AND`, `NEAR`, `*`, `:`, `^`, quotes, parens, dashes)
 * can never trigger syntax errors. Returns `null` when no searchable tokens remain.
 */
export function buildFtsQuery(raw: string, prefix = true): string | null {
  const matches = raw.match(/[\p{L}\p{N}]+/gu);
  if (!matches || matches.length === 0) return null;
  const tokens = matches.slice(0, MAX_FTS_TOKENS);
  return tokens.map((token) => (prefix ? `"${token}"*` : `"${token}"`)).join(" ");
}

// ── FTS5 index maintenance ──────────────────────────────────────────────────

/** Deletes a single product entry from `products_fts`. */
export function removeProductFts(conn: Conn, productId: number): void {
  conn.run(sql`DELETE FROM products_fts WHERE rowid = ${productId}`);
}

/**
 * Re-indexes a single product in `products_fts`.
 * Only published, non-deleted products in active categories (with active parent, if any)
 * are kept in the index; ineligible products are removed.
 */
export function syncProductFts(conn: Conn, productId: number): void {
  conn.run(sql`DELETE FROM products_fts WHERE rowid = ${productId}`);
  conn.run(sql`
    INSERT INTO products_fts (rowid, name, sku, category, brand, tags)
    SELECT
      p.id,
      p.name,
      COALESCE((
        SELECT group_concat(pv.sku, ' ')
        FROM product_variants pv
        WHERE pv.product_id = p.id AND pv.is_active = 1
      ), ''),
      CASE
        WHEN parent.name IS NOT NULL AND parent.name != '' THEN c.name || ' ' || parent.name
        ELSE c.name
      END,
      COALESCE(b.name, ''),
      COALESCE((
        SELECT group_concat(t.name, ' ')
        FROM product_tags pt
        INNER JOIN tags t ON t.id = pt.tag_id
        WHERE pt.product_id = p.id
      ), '')
    FROM products p
    INNER JOIN categories c ON c.id = p.category_id AND c.is_active = 1
    LEFT JOIN categories parent ON parent.id = c.parent_id
    LEFT JOIN brands b ON b.id = p.brand_id
    WHERE p.id = ${productId}
      AND p.status = 'published'
      AND p.deleted_at IS NULL
      AND (parent.id IS NULL OR parent.is_active = 1)
  `);
}

function syncProductsFtsByIds(conn: Conn, productIds: number[]): void {
  const unique = Array.from(new Set(productIds));
  if (unique.length === 0) return;

  for (let i = 0; i < unique.length; i += FTS_SYNC_CHUNK_SIZE) {
    const chunk = unique.slice(i, i + FTS_SYNC_CHUNK_SIZE);
    const idList = sql.join(
      chunk.map((id) => sql`${id}`),
      sql`, `,
    );
    conn.run(sql`DELETE FROM products_fts WHERE rowid IN (${idList})`);
    conn.run(sql`
      INSERT INTO products_fts (rowid, name, sku, category, brand, tags)
      SELECT
        p.id,
        p.name,
        COALESCE((
          SELECT group_concat(pv.sku, ' ')
          FROM product_variants pv
          WHERE pv.product_id = p.id AND pv.is_active = 1
        ), ''),
        CASE
          WHEN parent.name IS NOT NULL AND parent.name != '' THEN c.name || ' ' || parent.name
          ELSE c.name
        END,
        COALESCE(b.name, ''),
        COALESCE((
          SELECT group_concat(t.name, ' ')
          FROM product_tags pt
          INNER JOIN tags t ON t.id = pt.tag_id
          WHERE pt.product_id = p.id
        ), '')
      FROM products p
      INNER JOIN categories c ON c.id = p.category_id AND c.is_active = 1
      LEFT JOIN categories parent ON parent.id = c.parent_id
      LEFT JOIN brands b ON b.id = p.brand_id
      WHERE p.id IN (${idList})
        AND p.status = 'published'
        AND p.deleted_at IS NULL
        AND (parent.id IS NULL OR parent.is_active = 1)
    `);
  }
}

/** Re-syncs all non-deleted products in `categoryId` and any direct sub-categories. */
export function syncCategoryProductsFts(conn: Conn, categoryId: number): void {
  const childIds = conn
    .select({ id: categories.id })
    .from(categories)
    .where(eq(categories.parentId, categoryId))
    .all()
    .map((r) => r.id);
  const categoryIds = [categoryId, ...childIds];
  const affected = conn
    .select({ id: products.id })
    .from(products)
    .where(and(inArray(products.categoryId, categoryIds), isNull(products.deletedAt)))
    .all()
    .map((r) => r.id);
  syncProductsFtsByIds(conn, affected);
}

/** Re-syncs all non-deleted products assigned to `brandId`. */
export function syncBrandProductsFts(conn: Conn, brandId: number): void {
  const affected = conn
    .select({ id: products.id })
    .from(products)
    .where(and(eq(products.brandId, brandId), isNull(products.deletedAt)))
    .all()
    .map((r) => r.id);
  syncProductsFtsByIds(conn, affected);
}

/** Re-syncs products affected by a tag rename or deletion. */
export function syncTagProductsFts(conn: Conn, productIds: number[]): void {
  syncProductsFtsByIds(conn, productIds);
}

/**
 * Clears and repopulates `products_fts` in a single bulk SQL pass.
 * Returns the number of indexed products.
 */
export function rebuildAllProductsFts(conn: Conn): number {
  conn.run(sql`DELETE FROM products_fts`);
  const result = conn.run(sql`
    INSERT INTO products_fts (rowid, name, sku, category, brand, tags)
    SELECT
      p.id,
      p.name,
      COALESCE((
        SELECT group_concat(pv.sku, ' ')
        FROM product_variants pv
        WHERE pv.product_id = p.id AND pv.is_active = 1
      ), ''),
      CASE
        WHEN parent.name IS NOT NULL AND parent.name != '' THEN c.name || ' ' || parent.name
        ELSE c.name
      END,
      COALESCE(b.name, ''),
      COALESCE((
        SELECT group_concat(t.name, ' ')
        FROM product_tags pt
        INNER JOIN tags t ON t.id = pt.tag_id
        WHERE pt.product_id = p.id
      ), '')
    FROM products p
    INNER JOIN categories c ON c.id = p.category_id AND c.is_active = 1
    LEFT JOIN categories parent ON parent.id = c.parent_id
    LEFT JOIN brands b ON b.id = p.brand_id
    WHERE p.status = 'published'
      AND p.deleted_at IS NULL
      AND (parent.id IS NULL OR parent.is_active = 1)
  `);
  return rowsChanged(result);
}

// ── Public search queries (FR-3.1–3.3, NFR-5) ───────────────────────────────

/**
 * FR-3.3: Popular published products fallback when search is empty or returns 0 matches.
 * Prioritises in-stock products, then best-selling, featured, and newest.
 */
export function getPopularProducts(conn: Conn, limit = 8, now = Date.now()): StorefrontProductCard[] {
  const safeLimit = Math.max(1, Math.min(24, limit));
  const cats = loadActiveCategories(conn);
  if (cats.activeIds.length === 0) return [];

  const rows = conn
    .select(cardColumns)
    .from(products)
    .where(and(eq(products.status, "published"), isNull(products.deletedAt), inArray(products.categoryId, cats.activeIds)))
    .orderBy(
      sql`CASE WHEN ${products.totalStock} > 0 THEN 0 ELSE 1 END ASC`,
      desc(products.soldCount),
      desc(products.isFeatured),
      desc(products.createdAt),
      desc(products.id),
    )
    .limit(safeLimit)
    .all();

  return hydrateProductCards(conn, rows, cats, now);
}

/**
 * FR-3.2: Fast autocomplete suggestions after at least 2 characters.
 * Returns immediately with no DB query when trimmed input has fewer than 2 characters.
 */
export function suggestProducts(
  conn: Conn,
  rawQuery: string,
  limit = 8,
  now = Date.now(),
): StorefrontSuggestResult {
  const trimmed = rawQuery.trim();
  if (trimmed.length < 2) {
    return { query: trimmed, suggestions: [] };
  }

  const ftsQuery = buildFtsQuery(trimmed, true);
  if (!ftsQuery) {
    return { query: trimmed, suggestions: [] };
  }

  const cats = loadActiveCategories(conn);
  if (cats.activeIds.length === 0) {
    return { query: trimmed, suggestions: [] };
  }

  const safeLimit = Math.max(1, Math.min(20, limit));
  const rows = conn
    .select({
      id: products.id,
      name: products.name,
      slug: products.slug,
      categoryId: products.categoryId,
      price: products.price,
      minPrice: products.minPrice,
      salePrice: products.salePrice,
      saleStartsAt: products.saleStartsAt,
      saleEndsAt: products.saleEndsAt,
      totalStock: products.totalStock,
    })
    .from(productsFts)
    .innerJoin(products, eq(products.id, productsFts.rowid))
    .where(
      and(
        sql`products_fts MATCH ${ftsQuery}`,
        eq(products.status, "published"),
        isNull(products.deletedAt),
        inArray(products.categoryId, cats.activeIds),
      ),
    )
    .orderBy(bm25OrderSql(), desc(products.soldCount), desc(products.id))
    .limit(safeLimit)
    .all();

  if (rows.length === 0) {
    return { query: trimmed, suggestions: [] };
  }

  // Batched primary ready image lookup (single query, no N+1).
  const productIds = rows.map((r) => r.id);
  const imageMap = new Map<number, ImageSources>();
  const imgRows = conn
    .select({
      productId: productImages.productId,
      storageKey: productImages.storageKey,
    })
    .from(productImages)
    .where(and(inArray(productImages.productId, productIds), eq(productImages.status, "ready")))
    .orderBy(asc(productImages.sortOrder), asc(productImages.id))
    .all();
  for (const img of imgRows) {
    if (!imageMap.has(img.productId)) {
      imageMap.set(img.productId, imageSources(img.storageKey, "product"));
    }
  }

  const suggestions: SearchSuggestionItem[] = rows.map((row) => {
    const cat = cats.byId.get(row.categoryId);
    const listPrice = row.minPrice > 0 ? row.minPrice : row.price;
    const pricing = computeEffectivePrice(
      {
        price: listPrice,
        salePrice: row.salePrice,
        saleStartsAt: row.saleStartsAt,
        saleEndsAt: row.saleEndsAt,
      },
      now,
    );
    return {
      id: row.id,
      name: row.name,
      slug: row.slug,
      categorySlug: cat?.slug ?? "",
      categoryName: cat?.name ?? "",
      effectivePrice: pricing.effectivePrice,
      listPrice: pricing.listPrice,
      onSale: pricing.onSale,
      discountPercent: pricing.onSale && pricing.discountPercent > 0 ? pricing.discountPercent : null,
      inStock: row.totalStock > 0,
      image: imageMap.get(row.id) ?? null,
    };
  });

  return { query: trimmed, suggestions };
}

/**
 * FR-3.1, FR-3.3, NFR-5: Full-text product search across name, SKU, category, brand, and tags
 * with filters, sorting (default BM25 relevance), pagination, and popular fallback on empty/no results.
 */
export function searchStorefrontProducts(
  conn: Conn,
  query: StorefrontSearchQueryInput = {},
  now = Date.now(),
): StorefrontSearchResult {
  const parsed = storefrontSearchQuerySchema.parse(query);
  const ftsQuery = buildFtsQuery(parsed.q, true);

  if (parsed.q === "" || !ftsQuery) {
    return {
      query: parsed.q,
      items: [],
      total: 0,
      page: 1,
      limit: parsed.limit,
      hasMore: false,
      popular: getPopularProducts(conn, 8, now),
    };
  }

  const cats = loadActiveCategories(conn);
  const filters = resolveFilters(conn, cats, parsed);
  if (filters.impossible) {
    return {
      query: parsed.q,
      items: [],
      total: 0,
      page: parsed.page,
      limit: parsed.limit,
      hasMore: false,
      popular: getPopularProducts(conn, 8, now),
    };
  }

  const searchWhere = and(sql`products_fts MATCH ${ftsQuery}`, buildProductWhere(filters, cats.activeIds, now))!;
  const total =
    conn
      .select({ n: count() })
      .from(productsFts)
      .innerJoin(products, eq(products.id, productsFts.rowid))
      .where(searchWhere)
      .get()?.n ?? 0;

  if (total === 0) {
    return {
      query: parsed.q,
      items: [],
      total: 0,
      page: parsed.page,
      limit: parsed.limit,
      hasMore: false,
      popular: getPopularProducts(conn, 8, now),
    };
  }

  const offset = (parsed.page - 1) * parsed.limit;
  if (offset >= total) {
    return {
      query: parsed.q,
      items: [],
      total,
      page: parsed.page,
      limit: parsed.limit,
      hasMore: false,
      popular: [],
    };
  }

  const orderBy =
    parsed.sort === "price_asc"
      ? [asc(effectivePriceSql(now)), desc(products.id)]
      : parsed.sort === "price_desc"
        ? [desc(effectivePriceSql(now)), desc(products.id)]
        : parsed.sort === "best_selling"
          ? [desc(products.soldCount), desc(products.id)]
          : parsed.sort === "newest"
            ? [desc(products.createdAt), desc(products.id)]
            : [bm25OrderSql(), desc(products.soldCount), desc(products.id)];

  const rows = conn
    .select(cardColumns)
    .from(productsFts)
    .innerJoin(products, eq(products.id, productsFts.rowid))
    .where(searchWhere)
    .orderBy(...orderBy)
    .limit(parsed.limit)
    .offset(offset)
    .all();

  const items = hydrateProductCards(conn, rows, cats, now);

  return {
    query: parsed.q,
    items,
    total,
    page: parsed.page,
    limit: parsed.limit,
    hasMore: offset + items.length < total,
    popular: [],
  };
}

/**
 * FR-3.1: Available filter facets (categories, brands, sizes, colours, price range, in-stock count)
 * scoped to products matching the FTS5 search query.
 */
export function getSearchFacets(
  conn: Conn,
  query: StorefrontSearchFacetsQueryInput = {},
  now = Date.now(),
): StorefrontFacets {
  const empty: StorefrontFacets = {
    categories: [],
    brands: [],
    sizes: [],
    colors: [],
    priceRange: { min: 0, max: 0 },
    inStockCount: 0,
  };

  const parsed = storefrontSearchFacetsQuerySchema.parse(query);
  const ftsQuery = buildFtsQuery(parsed.q, true);
  if (!ftsQuery) return empty;

  const cats = loadActiveCategories(conn);
  if (cats.activeIds.length === 0) return empty;

  const filters = resolveFilters(conn, cats, parsed);
  if (filters.impossible) return empty;

  const whereFor = (opts?: BuildWhereOptions) =>
    and(sql`products_fts MATCH ${ftsQuery}`, buildProductWhere(filters, cats.activeIds, now, opts))!;

  // 1. Root categories across all matching search results (ignoring selected category so users can switch).
  const catRows = conn
    .select({ categoryId: products.categoryId, n: count() })
    .from(productsFts)
    .innerJoin(products, eq(products.id, productsFts.rowid))
    .where(whereFor({ useAllActiveCategories: true }))
    .groupBy(products.categoryId)
    .all();
  const catCounts = new Map(catRows.map((r) => [r.categoryId, r.n]));

  const categoryFacets: StorefrontFacets["categories"] = cats.roots
    .map((root) => {
      const children = cats.childrenByParent.get(root.id) ?? [];
      const total = (catCounts.get(root.id) ?? 0) + children.reduce((s, c) => s + (catCounts.get(c.id) ?? 0), 0);
      return { slug: root.slug, label: root.name, count: total };
    })
    .filter((c) => c.count > 0);

  // 2. Brands (ignore brand filter itself so users can multi-select brands).
  const brandCountRows = conn
    .select({ brandId: products.brandId, n: count() })
    .from(productsFts)
    .innerJoin(products, eq(products.id, productsFts.rowid))
    .where(and(whereFor({ skipBrand: true }), isNotNull(products.brandId)))
    .groupBy(products.brandId)
    .all();
  const brandCountMap = new Map(
    brandCountRows.filter((r): r is { brandId: number; n: number } => r.brandId !== null).map((r) => [r.brandId, r.n]),
  );
  const brandFacets: StorefrontFacets["brands"] =
    brandCountMap.size === 0
      ? []
      : conn
          .select({ id: brands.id, name: brands.name, slug: brands.slug })
          .from(brands)
          .where(inArray(brands.id, Array.from(brandCountMap.keys())))
          .orderBy(asc(brands.name))
          .all()
          .map((b) => ({ slug: b.slug, label: b.name, count: brandCountMap.get(b.id) ?? 0 }));

  // 3. Price range (ignores min/max) & in-stock count (ignores inStock).
  const priceEff = effectivePriceSql(now);
  let priceRange = { min: 0, max: 0 };
  let inStockCount = 0;

  if (!filters.inStock && filters.min === undefined && filters.max === undefined) {
    const agg = conn
      .select({
        minPrice: sql<number | null>`min(${priceEff})`.mapWith((v) => (v === null ? null : Number(v))),
        maxPrice: sql<number | null>`max(${priceEff})`.mapWith((v) => (v === null ? null : Number(v))),
        inStock: sql<number>`coalesce(sum(CASE WHEN ${products.totalStock} > 0 THEN 1 ELSE 0 END), 0)`.mapWith(Number),
      })
      .from(productsFts)
      .innerJoin(products, eq(products.id, productsFts.rowid))
      .where(whereFor({ skipPrice: true }))
      .get();
    priceRange = { min: agg?.minPrice ?? 0, max: agg?.maxPrice ?? 0 };
    inStockCount = agg?.inStock ?? 0;
  } else {
    const priceAgg = conn
      .select({
        minPrice: sql<number | null>`min(${priceEff})`.mapWith((v) => (v === null ? null : Number(v))),
        maxPrice: sql<number | null>`max(${priceEff})`.mapWith((v) => (v === null ? null : Number(v))),
      })
      .from(productsFts)
      .innerJoin(products, eq(products.id, productsFts.rowid))
      .where(whereFor({ skipPrice: true }))
      .get();
    priceRange = { min: priceAgg?.minPrice ?? 0, max: priceAgg?.maxPrice ?? 0 };

    inStockCount =
      conn
        .select({ n: count() })
        .from(productsFts)
        .innerJoin(products, eq(products.id, productsFts.rowid))
        .where(and(whereFor({ skipInStock: true }), sql`${products.totalStock} > 0`))
        .get()?.n ?? 0;
  }

  // 4. Sizes & colours.
  const allAttrValues = conn
    .select({
      valueId: attributeValues.id,
      value: attributeValues.value,
      slug: attributeValues.slug,
      colorHex: attributeValues.colorHex,
      kind: attributes.kind,
    })
    .from(attributeValues)
    .innerJoin(attributes, eq(attributes.id, attributeValues.attributeId))
    .where(inArray(attributes.kind, ["size", "color"]))
    .orderBy(asc(attributes.sortOrder), asc(attributeValues.sortOrder), asc(attributeValues.value))
    .all();

  const countAttrValues = (opts?: BuildWhereOptions): Map<number, number> => {
    const rows = conn
      .select({
        valueId: variantOptionValues.attributeValueId,
        n: sql<number>`count(distinct ${productVariants.productId})`.mapWith(Number),
      })
      .from(productsFts)
      .innerJoin(products, eq(products.id, productsFts.rowid))
      .innerJoin(productVariants, and(eq(productVariants.productId, products.id), eq(productVariants.isActive, true)))
      .innerJoin(variantOptionValues, eq(variantOptionValues.variantId, productVariants.id))
      .where(whereFor(opts))
      .groupBy(variantOptionValues.attributeValueId)
      .all();
    return new Map(rows.map((r) => [r.valueId, r.n]));
  };

  let sizeCounts: Map<number, number>;
  let colorCounts: Map<number, number>;
  if (!filters.sizeValueIds && !filters.colorValueIds) {
    const combined = countAttrValues();
    sizeCounts = combined;
    colorCounts = combined;
  } else {
    sizeCounts = countAttrValues({ skipSize: true });
    colorCounts = countAttrValues({ skipColor: true });
  }

  const sizes: StorefrontFacets["sizes"] = [];
  const colors: StorefrontFacets["colors"] = [];
  const seenSize = new Set<string>();
  const seenColor = new Set<string>();

  for (const av of allAttrValues) {
    if (av.kind === "size") {
      const n = sizeCounts.get(av.valueId) ?? 0;
      if (n > 0 && !seenSize.has(av.slug)) {
        seenSize.add(av.slug);
        sizes.push({ slug: av.slug, label: av.value, count: n });
      }
    } else if (av.kind === "color") {
      const n = colorCounts.get(av.valueId) ?? 0;
      if (n > 0 && !seenColor.has(av.slug)) {
        seenColor.add(av.slug);
        colors.push({ slug: av.slug, label: av.value, count: n, colorHex: av.colorHex });
      }
    }
  }

  return {
    categories: categoryFacets,
    brands: brandFacets,
    sizes,
    colors,
    priceRange,
    inStockCount,
  };
}
