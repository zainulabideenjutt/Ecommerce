import {
  storefrontProductQuerySchema,
  storefrontSearchQuerySchema,
  type ProductSortOption,
  type SearchSortOption,
  type StorefrontProductQuery,
  type StorefrontSearchQuery,
} from "@/shared/storefront";

export type RawSearchParams = Record<string, string | string[] | undefined>;

function parseResilientQuery<T>(
  schema: {
    safeParse: (
      input: unknown,
    ) =>
      | { success: true; data: T }
      | { success: false; error: { issues: Array<{ path: PropertyKey[] }> } };
  },
  rawSearchParams: RawSearchParams,
  fallback: T,
  overrides?: Record<string, unknown>,
): T {
  const candidate: Record<string, unknown> = { ...rawSearchParams, ...overrides };
  const maxAttempts = Object.keys(candidate).length + 2;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const parsed = schema.safeParse(candidate);
    if (parsed.success) return parsed.data;

    let strippedAny = false;
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if (
        typeof key === "string" &&
        !(overrides && Object.hasOwn(overrides, key)) &&
        Object.hasOwn(candidate, key)
      ) {
        delete candidate[key];
        strippedAny = true;
      }
    }
    if (!strippedAny) break;
  }

  return fallback;
}

export function parseStorefrontProductQuery(
  rawSearchParams: RawSearchParams,
  fixedCategorySlug?: string,
): StorefrontProductQuery {
  const fallback: StorefrontProductQuery = {
    ...(fixedCategorySlug ? { category: fixedCategorySlug } : {}),
    sort: "newest",
    page: 1,
    limit: 12,
  };
  return parseResilientQuery(
    storefrontProductQuerySchema,
    rawSearchParams,
    fallback,
    fixedCategorySlug ? { category: fixedCategorySlug } : undefined,
  );
}

export function parseStorefrontSearchQuery(
  rawSearchParams: RawSearchParams,
): StorefrontSearchQuery {
  const fallback: StorefrontSearchQuery = {
    q: "",
    sort: "relevance",
    page: 1,
    limit: 12,
  };
  return parseResilientQuery(storefrontSearchQuerySchema, rawSearchParams, fallback);
}

export interface ActiveCatalogFilters {
  brand: string[];
  size: string[];
  color: string[];
  /** Minimum effective price in integer paisa. */
  min?: number;
  /** Maximum effective price in integer paisa. */
  max?: number;
  inStock: boolean;
  onSale: boolean;
  featured?: boolean;
}

/** What a product listing (`/shop`, `/[category]`) shows: its filters, sub-category and sort. */
export interface CatalogListingParams extends ActiveCatalogFilters {
  /** `/shop` only; a category page's own slug is not repeated here. */
  category?: string;
  sort: ProductSortOption;
}

/** What `/search` shows: the query, its filters and sort. */
export interface SearchListingParams extends ActiveCatalogFilters {
  q: string;
  category?: string;
  sort: SearchSortOption;
}

/** `URLSearchParams` (e.g. from `useSearchParams()`) in the shape the query parsers take. */
export function toRawSearchParams(searchParams: URLSearchParams): RawSearchParams {
  const raw: RawSearchParams = {};
  for (const key of new Set(searchParams.keys())) {
    const values = searchParams.getAll(key);
    raw[key] = values.length > 1 ? values : values[0];
  }
  return raw;
}

/** Listing params from a parsed query. Server pages and the client both use this, so they agree. */
export function toCatalogListingParams(
  query: StorefrontProductQuery,
  fixedCategorySlug?: string,
): CatalogListingParams {
  return {
    category: fixedCategorySlug ? undefined : query.category,
    brand: query.brand ?? [],
    size: query.size ?? [],
    color: query.color ?? [],
    min: query.min ?? query.minPrice,
    max: query.max ?? query.maxPrice,
    inStock: Boolean(query.inStock),
    onSale: Boolean(query.onSale),
    featured: Boolean(query.featured),
    sort: query.sort,
  };
}

/** Search params from a parsed query (see `toCatalogListingParams`). */
export function toSearchListingParams(query: StorefrontSearchQuery): SearchListingParams {
  return {
    q: query.q,
    category: query.category,
    brand: query.brand ?? [],
    size: query.size ?? [],
    color: query.color ?? [],
    min: query.min ?? query.minPrice,
    max: query.max ?? query.maxPrice,
    inStock: Boolean(query.inStock),
    onSale: Boolean(query.onSale),
    sort: query.sort,
  };
}

export function toggleSlug(list: string[], slug: string): string[] {
  return list.includes(slug) ? list.filter((s) => s !== slug) : [...list, slug];
}

export function buildCatalogApiParams(
  categorySlug: string | undefined,
  filters: ActiveCatalogFilters,
  sort: ProductSortOption,
  page?: number,
  limit?: number,
): URLSearchParams {
  const params = new URLSearchParams();
  if (categorySlug) params.set("category", categorySlug);
  if (filters.brand.length > 0) params.set("brand", filters.brand.join(","));
  if (filters.size.length > 0) params.set("size", filters.size.join(","));
  if (filters.color.length > 0) params.set("color", filters.color.join(","));
  if (filters.min !== undefined) params.set("min", String(filters.min));
  if (filters.max !== undefined) params.set("max", String(filters.max));
  if (filters.inStock) params.set("inStock", "true");
  if (filters.onSale) params.set("onSale", "true");
  if (filters.featured) params.set("featured", "true");
  if (page !== undefined) {
    params.set("sort", sort);
    params.set("page", String(page));
    if (limit !== undefined) params.set("limit", String(limit));
  }
  return params;
}

export function buildCatalogBrowserUrl(
  fixedCategorySlug: string | undefined,
  selectedCategorySlug: string | undefined,
  filters: ActiveCatalogFilters,
  sort: ProductSortOption,
): string {
  const params = new URLSearchParams();
  if (!fixedCategorySlug && selectedCategorySlug) {
    params.set("category", selectedCategorySlug);
  }
  if (filters.brand.length > 0) params.set("brand", filters.brand.join(","));
  if (filters.size.length > 0) params.set("size", filters.size.join(","));
  if (filters.color.length > 0) params.set("color", filters.color.join(","));
  if (filters.min !== undefined) params.set("min", String(filters.min));
  if (filters.max !== undefined) params.set("max", String(filters.max));
  if (filters.inStock) params.set("inStock", "true");
  if (filters.onSale) params.set("onSale", "1");
  if (filters.featured) params.set("featured", "1");
  if (sort !== "newest") params.set("sort", sort);
  const qs = params.toString();
  const basePath = fixedCategorySlug ? `/${fixedCategorySlug}` : "/shop";
  return qs ? `${basePath}?${qs}` : basePath;
}

export function countActiveCatalogFilters(
  filters: ActiveCatalogFilters,
  selectedCategory?: string,
): number {
  return (
    (selectedCategory ? 1 : 0) +
    filters.brand.length +
    filters.size.length +
    filters.color.length +
    (filters.min !== undefined || filters.max !== undefined ? 1 : 0) +
    (filters.inStock ? 1 : 0) +
    (filters.onSale ? 1 : 0) +
    (filters.featured ? 1 : 0)
  );
}

export function buildSearchApiParams(
  q: string,
  category: string | undefined,
  filters: ActiveCatalogFilters,
  sort: SearchSortOption,
  page?: number,
  limit?: number,
): URLSearchParams {
  const params = new URLSearchParams();
  if (q.trim()) params.set("q", q.trim());
  if (category) params.set("category", category);
  if (filters.brand.length > 0) params.set("brand", filters.brand.join(","));
  if (filters.size.length > 0) params.set("size", filters.size.join(","));
  if (filters.color.length > 0) params.set("color", filters.color.join(","));
  if (filters.min !== undefined) params.set("min", String(filters.min));
  if (filters.max !== undefined) params.set("max", String(filters.max));
  if (filters.inStock) params.set("inStock", "true");
  if (filters.onSale) params.set("onSale", "true");
  if (page !== undefined) {
    params.set("sort", sort);
    params.set("page", String(page));
    if (limit !== undefined) params.set("limit", String(limit));
  }
  return params;
}

export function buildBrowserSearchUrl(
  q: string,
  category: string | undefined,
  filters: ActiveCatalogFilters,
  sort: SearchSortOption,
): string {
  const params = new URLSearchParams();
  if (q.trim()) params.set("q", q.trim());
  if (category) params.set("category", category);
  if (filters.brand.length > 0) params.set("brand", filters.brand.join(","));
  if (filters.size.length > 0) params.set("size", filters.size.join(","));
  if (filters.color.length > 0) params.set("color", filters.color.join(","));
  if (filters.min !== undefined) params.set("min", String(filters.min));
  if (filters.max !== undefined) params.set("max", String(filters.max));
  if (filters.inStock) params.set("inStock", "true");
  if (filters.onSale) params.set("onSale", "1");
  if (sort !== "relevance") params.set("sort", sort);
  const qs = params.toString();
  return qs ? `/search?${qs}` : "/search";
}
