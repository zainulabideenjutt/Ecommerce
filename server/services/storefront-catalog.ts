import { and, asc, count, desc, eq, inArray, isNotNull, isNull, ne, sql, type SQL } from "drizzle-orm";
import { CART_MAX_ITEM_QUANTITY } from "@/shared/cart";
import { imageSources } from "@/shared/images";
import type {
  ProductSortOption,
  StorefrontBrand,
  StorefrontCardSwatch,
  StorefrontCategory,
  StorefrontCategoryDetail,
  StorefrontEffectivePrice,
  StorefrontFacets,
  StorefrontFacetsQuery,
  StorefrontProductAttributeGroup,
  StorefrontProductCard,
  StorefrontProductDetail,
  StorefrontProductImage,
  StorefrontProductListResult,
  StorefrontProductQuery,
  StorefrontProductVariant,
  StorefrontQuickAdd,
  StorefrontVariantOption,
} from "@/shared/storefront";
import { chunk, type Conn, type DB } from "../db/client";
import {
  attributes,
  attributeValues,
  brands,
  categories,
  productImages,
  products,
  productTags,
  productVariants,
  tags,
  variantOptionValues,
} from "../db/schema";
import { getSettings } from "./settings";
import { getPublicStoreConfig } from "./store-config";
import { resolveProductSizeGuide } from "./size-guides";

// Storefront read-only catalog queries (FR-2.1–2.5, FR-4.1–4.7, NFR-5).
// All prices are integer paisa; time is unix ms UTC.

/** products.rating_avg holds the average × 100; the API shows one decimal (FR-4.6). */
export const ratingFromStored = (stored: number) => Math.round(stored / 10) / 10;

export interface PriceWindowInput {
  price: number;
  salePrice: number | null;
  saleStartsAt: number | null;
  saleEndsAt: number | null;
}

/**
 * Computes effective selling price for a product or variant at timestamp `now`.
 * Sale price applies only when lower than list price and within [saleStartsAt, saleEndsAt].
 */
export function computeEffectivePrice(input: PriceWindowInput, now = Date.now()): StorefrontEffectivePrice {
  const listPrice = input.price;
  const onSale =
    input.salePrice !== null &&
    input.salePrice < listPrice &&
    (input.saleStartsAt === null || now >= input.saleStartsAt) &&
    (input.saleEndsAt === null || now <= input.saleEndsAt);
  const effectivePrice = onSale ? input.salePrice! : listPrice;
  const discountPercent = onSale && listPrice > 0 ? Math.round(((listPrice - effectivePrice) / listPrice) * 100) : 0;
  return { listPrice, effectivePrice, onSale, discountPercent };
}

// ── Internal SQL helpers ────────────────────────────────────────────────────

export const baseListPriceSql = () =>
  sql<number>`CASE WHEN ${products.minPrice} > 0 THEN ${products.minPrice} ELSE ${products.price} END`;

export const isOnSaleSql = (now: number) =>
  sql`${products.salePrice} IS NOT NULL AND ${products.salePrice} < (${baseListPriceSql()}) AND (${products.saleStartsAt} IS NULL OR ${products.saleStartsAt} <= ${now}) AND (${products.saleEndsAt} IS NULL OR ${products.saleEndsAt} >= ${now})`;

export const effectivePriceSql = (now: number) =>
  sql<number>`CASE WHEN ${isOnSaleSql(now)} THEN ${products.salePrice} ELSE (${baseListPriceSql()}) END`;

export interface ActiveCategoryRow {
  id: number;
  parentId: number | null;
  name: string;
  slug: string;
  imagePath: string | null;
  sortOrder: number;
  metaTitle: string | null;
  metaDescription: string | null;
}

export interface ActiveCategoryIndex {
  all: ActiveCategoryRow[];
  byId: Map<number, ActiveCategoryRow>;
  bySlug: Map<string, ActiveCategoryRow>;
  childrenByParent: Map<number, ActiveCategoryRow[]>;
  roots: ActiveCategoryRow[];
  activeIds: number[];
}

/** Loads active categories whose parent (if any) is also active. */
export function loadActiveCategories(conn: Conn): ActiveCategoryIndex {
  const rows = conn
    .select({
      id: categories.id,
      parentId: categories.parentId,
      name: categories.name,
      slug: categories.slug,
      imagePath: categories.imagePath,
      sortOrder: categories.sortOrder,
      metaTitle: categories.metaTitle,
      metaDescription: categories.metaDescription,
    })
    .from(categories)
    .where(eq(categories.isActive, true))
    .orderBy(asc(categories.sortOrder), asc(categories.name))
    .all();

  const rawById = new Map(rows.map((r) => [r.id, r]));
  // Exclude sub-categories whose parent category is disabled.
  const visible = rows.filter((r) => r.parentId === null || rawById.has(r.parentId));

  const byId = new Map<number, ActiveCategoryRow>();
  const bySlug = new Map<string, ActiveCategoryRow>();
  const childrenByParent = new Map<number, ActiveCategoryRow[]>();
  const roots: ActiveCategoryRow[] = [];

  for (const row of visible) {
    byId.set(row.id, row);
    bySlug.set(row.slug, row);
    if (row.parentId === null) {
      roots.push(row);
    } else {
      const list = childrenByParent.get(row.parentId) ?? [];
      list.push(row);
      childrenByParent.set(row.parentId, list);
    }
  }

  return {
    all: visible,
    byId,
    bySlug,
    childrenByParent,
    roots,
    activeIds: visible.map((r) => r.id),
  };
}

function categoryScopeIds(cats: ActiveCategoryIndex, slug: string): number[] | null {
  const target = cats.bySlug.get(slug);
  if (!target) return null;
  if (target.parentId !== null) return [target.id];
  const children = cats.childrenByParent.get(target.id) ?? [];
  return [target.id, ...children.map((c) => c.id)];
}

function effectiveBackorderStock(stock: number, allow: boolean, threshold: number): number {
  return allow && stock <= threshold ? Math.max(stock, CART_MAX_ITEM_QUANTITY) : stock;
}

/** Hydrates raw product rows into public StorefrontProductCard objects in 4 batched queries max. */
export function hydrateProductCards(
  conn: Conn,
  rows: Array<{
    id: number;
    name: string;
    slug: string;
    categoryId: number;
    brandId: number | null;
    price: number;
    minPrice: number;
    salePrice: number | null;
    saleStartsAt: number | null;
    saleEndsAt: number | null;
    totalStock: number;
    isFeatured: boolean;
    soldCount: number;
    ratingAvg: number;
    ratingCount: number;
    createdAt: number;
  }>,
  cats: ActiveCategoryIndex,
  now: number,
): StorefrontProductCard[] {
  if (rows.length === 0) return [];

  const productIds = rows.map((r) => r.id);
  const brandIds = Array.from(new Set(rows.map((r) => r.brandId).filter((id): id is number => id !== null)));

  const brandMap = new Map<number, { id: number; name: string; slug: string }>();
  if (brandIds.length > 0) {
    for (const b of conn
      .select({ id: brands.id, name: brands.name, slug: brands.slug })
      .from(brands)
      .where(inArray(brands.id, brandIds))
      .all()) {
      brandMap.set(b.id, b);
    }
  }

  // Primary ready image per product in a single indexed query (no N+1).
  const imageMap = new Map<number, { src: string; srcSet: string; alt: string | null }>();
  const imgRows = conn
    .select({
      productId: productImages.productId,
      storageKey: productImages.storageKey,
      alt: productImages.alt,
    })
    .from(productImages)
    .where(and(inArray(productImages.productId, productIds), eq(productImages.status, "ready")))
    .orderBy(asc(productImages.sortOrder), asc(productImages.id))
    .all();
  // Second ready image (by sort order) is the desktop hover rollover (spec v2).
  const hoverImageMap = new Map<number, { src: string; srcSet: string; alt: string | null }>();
  for (const img of imgRows) {
    if (!imageMap.has(img.productId)) {
      const urls = imageSources(img.storageKey, "product");
      imageMap.set(img.productId, { ...urls, alt: img.alt });
    } else if (!hoverImageMap.has(img.productId)) {
      const urls = imageSources(img.storageKey, "product");
      hoverImageMap.set(img.productId, { ...urls, alt: img.alt });
    }
  }

  const invSettings = getSettings(conn, ["inventory.allow_backorders", "inventory.backorder_threshold"]);
  const allowBackorders = invSettings["inventory.allow_backorders"];
  const backorderThreshold = invSettings["inventory.backorder_threshold"];
  const variantInfo = loadCardVariantInfo(conn, productIds, allowBackorders, backorderThreshold);

  return rows.map((row) => {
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
      category: cat ? { id: cat.id, name: cat.name, slug: cat.slug } : { id: row.categoryId, name: "", slug: "" },
      brand: row.brandId !== null ? (brandMap.get(row.brandId) ?? null) : null,
      ...pricing,
      inStock: (allowBackorders && row.totalStock <= backorderThreshold) || row.totalStock > 0,
      totalStock: effectiveBackorderStock(row.totalStock, allowBackorders, backorderThreshold),
      isFeatured: row.isFeatured,
      soldCount: row.soldCount,
      ratingAvg: ratingFromStored(row.ratingAvg),
      ratingCount: row.ratingCount,
      image: imageMap.get(row.id) ?? null,
      hoverImage: hoverImageMap.get(row.id) ?? null,
      swatches: variantInfo.get(row.id)?.swatches ?? [],
      quickAdd: variantInfo.get(row.id)?.quickAdd ?? { kind: "none" },
      createdAt: row.createdAt,
    };
  });
}

interface CardVariantOption {
  attributeId: number;
  attributeName: string;
  attributeKind: string;
  attributeSort: number;
  valueId: number;
  value: string;
  colorHex: string | null;
  valueSort: number;
}

/**
 * Card swatches and quick add for many products in 2 batched queries (spec v2).
 * Only active variants count. Stock is per variant; the cart re-checks it on the server.
 */
function loadCardVariantInfo(
  conn: Conn,
  productIds: number[],
  allowBackorders = false,
  backorderThreshold = 10,
): Map<number, { swatches: StorefrontCardSwatch[]; quickAdd: StorefrontQuickAdd }> {
  const result = new Map<number, { swatches: StorefrontCardSwatch[]; quickAdd: StorefrontQuickAdd }>();
  if (productIds.length === 0) return result;

  const variantRows = conn
    .select({ id: productVariants.id, productId: productVariants.productId, stock: productVariants.stock })
    .from(productVariants)
    .where(and(inArray(productVariants.productId, productIds), eq(productVariants.isActive, true)))
    .orderBy(asc(productVariants.sortOrder), asc(productVariants.id))
    .all();
  if (variantRows.length === 0) return result;

  const optionsByVariant = new Map<number, CardVariantOption[]>();
  for (const batch of chunk(variantRows.map((v) => v.id), 50)) {
    const optRows = conn
      .select({
        variantId: variantOptionValues.variantId,
        attributeId: attributes.id,
        attributeName: attributes.name,
        attributeSlug: attributes.slug,
        attributeKind: attributes.kind,
        attributeSort: attributes.sortOrder,
        valueId: attributeValues.id,
        value: attributeValues.value,
        colorHex: attributeValues.colorHex,
        valueSort: attributeValues.sortOrder,
      })
      .from(variantOptionValues)
      .innerJoin(attributeValues, eq(attributeValues.id, variantOptionValues.attributeValueId))
      .innerJoin(attributes, eq(attributes.id, attributeValues.attributeId))
      .where(inArray(variantOptionValues.variantId, batch))
      .all();
    for (const o of optRows) {
      const list = optionsByVariant.get(o.variantId) ?? [];
      list.push(o);
      optionsByVariant.set(o.variantId, list);
    }
  }

  const variantsByProduct = new Map<number, Array<{ id: number; stock: number; options: CardVariantOption[] }>>();
  for (const v of variantRows) {
    const list = variantsByProduct.get(v.productId) ?? [];
    const effectiveStock = effectiveBackorderStock(v.stock, allowBackorders, backorderThreshold);
    list.push({ id: v.id, stock: effectiveStock, options: optionsByVariant.get(v.id) ?? [] });
    variantsByProduct.set(v.productId, list);
  }

  for (const [productId, variants] of variantsByProduct) {
    // Attributes used by this product's variants, with their distinct values.
    const attrs = new Map<
      number,
      { name: string; kind: string; sort: number; values: Map<number, CardVariantOption> }
    >();
    for (const v of variants) {
      for (const o of v.options) {
        let a = attrs.get(o.attributeId);
        if (!a) {
          a = { name: o.attributeName, kind: o.attributeKind, sort: o.attributeSort, values: new Map() };
          attrs.set(o.attributeId, a);
        }
        if (!a.values.has(o.valueId)) a.values.set(o.valueId, o);
      }
    }
    const byValueSort = (x: CardVariantOption, y: CardVariantOption) => x.valueSort - y.valueSort || x.valueId - y.valueId;

    // Swatches: the colour attribute (kind "color" or values carrying a hex).
    const colourAttr = Array.from(attrs.values())
      .sort((a, b) => a.sort - b.sort)
      .find((a) => a.kind === "color" || Array.from(a.values.values()).some((v) => v.colorHex));
    const swatches: StorefrontCardSwatch[] = colourAttr
      ? Array.from(colourAttr.values.values())
          .sort(byValueSort)
          .map((v) => ({ label: v.value, colorHex: v.colorHex }))
      : [];

    let quickAdd: StorefrontQuickAdd = { kind: "none" };
    if (variants.length === 1) {
      quickAdd = { kind: "single", variantId: variants[0].id, stock: variants[0].stock };
    } else {
      const varying = Array.from(attrs.entries()).filter(([, a]) => a.values.size > 1);
      if (varying.length === 1) {
        const [attrId, attr] = varying[0];
        // Each value must map to exactly one variant, otherwise the choice is ambiguous.
        const variantByValue = new Map<number, { id: number; stock: number }>();
        let ambiguous = false;
        for (const v of variants) {
          const opt = v.options.find((o) => o.attributeId === attrId);
          if (!opt || variantByValue.has(opt.valueId)) {
            ambiguous = true;
            break;
          }
          variantByValue.set(opt.valueId, { id: v.id, stock: v.stock });
        }
        if (!ambiguous) {
          quickAdd = {
            kind: "options",
            attributeName: attr.name,
            options: Array.from(attr.values.values())
              .sort(byValueSort)
              .map((val) => {
                const v = variantByValue.get(val.valueId)!;
                return { label: val.value, variantId: v.id, stock: v.stock };
              }),
          };
        }
      }
    }
    result.set(productId, { swatches, quickAdd });
  }
  return result;
}

// ── Filter resolution ───────────────────────────────────────────────────────

export interface ResolvedFilters {
  impossible: boolean;
  categoryIds: number[];
  brandIds: number[] | null;
  sizeValueIds: number[] | null;
  colorValueIds: number[] | null;
  min?: number;
  max?: number;
  inStock?: boolean;
  onSale?: boolean;
  featured?: boolean;
}

export function resolveFilters(conn: Conn, cats: ActiveCategoryIndex, query: StorefrontFacetsQuery): ResolvedFilters {
  const empty: ResolvedFilters = {
    impossible: true,
    categoryIds: [],
    brandIds: null,
    sizeValueIds: null,
    colorValueIds: null,
  };

  if (cats.activeIds.length === 0) return empty;

  let categoryIds = cats.activeIds;
  if (query.category) {
    const scope = categoryScopeIds(cats, query.category);
    if (!scope) return empty;
    categoryIds = scope;
  }

  let brandIds: number[] | null = null;
  if (query.brand && query.brand.length > 0) {
    brandIds = conn
      .select({ id: brands.id })
      .from(brands)
      .where(inArray(brands.slug, query.brand))
      .all()
      .map((r) => r.id);
    if (brandIds.length === 0) return empty;
  }

  let sizeValueIds: number[] | null = null;
  if (query.size && query.size.length > 0) {
    sizeValueIds = conn
      .select({ id: attributeValues.id })
      .from(attributeValues)
      .innerJoin(attributes, eq(attributes.id, attributeValues.attributeId))
      .where(and(eq(attributes.kind, "size"), inArray(attributeValues.slug, query.size)))
      .all()
      .map((r) => r.id);
    if (sizeValueIds.length === 0) return empty;
  }

  let colorValueIds: number[] | null = null;
  if (query.color && query.color.length > 0) {
    colorValueIds = conn
      .select({ id: attributeValues.id })
      .from(attributeValues)
      .innerJoin(attributes, eq(attributes.id, attributeValues.attributeId))
      .where(and(eq(attributes.kind, "color"), inArray(attributeValues.slug, query.color)))
      .all()
      .map((r) => r.id);
    if (colorValueIds.length === 0) return empty;
  }

  return {
    impossible: false,
    categoryIds,
    brandIds,
    sizeValueIds,
    colorValueIds,
    min: query.min ?? query.minPrice,
    max: query.max ?? query.maxPrice,
    inStock: query.inStock,
    onSale: query.onSale,
    featured: query.featured,
  };
}

export interface BuildWhereOptions {
  skipBrand?: boolean;
  skipSize?: boolean;
  skipColor?: boolean;
  skipPrice?: boolean;
  skipInStock?: boolean;
  useAllActiveCategories?: boolean;
}

export function buildProductWhere(
  filters: ResolvedFilters,
  allActiveCategoryIds: number[],
  now: number,
  opts: BuildWhereOptions = {},
): SQL {
  const clauses: SQL[] = [eq(products.status, "published"), isNull(products.deletedAt)];

  const catIds = opts.useAllActiveCategories ? allActiveCategoryIds : filters.categoryIds;
  clauses.push(inArray(products.categoryId, catIds));

  if (!opts.skipBrand && filters.brandIds) {
    clauses.push(inArray(products.brandId, filters.brandIds));
  }

  const sizeIds = opts.skipSize ? null : filters.sizeValueIds;
  const colorIds = opts.skipColor ? null : filters.colorValueIds;
  // With "In stock" on, the matching size/colour variant itself must have stock (not just the product).
  const variantStock = !opts.skipInStock && filters.inStock ? sql` AND pv.stock > 0` : sql``;
  if (sizeIds && colorIds) {
    clauses.push(
      sql`${products.id} IN (
        SELECT pv.product_id
        FROM variant_option_values v1
        INNER JOIN variant_option_values v2 ON v2.variant_id = v1.variant_id
        INNER JOIN product_variants pv ON pv.id = v1.variant_id
        WHERE pv.is_active = 1${variantStock}
          AND v1.attribute_value_id IN (${sql.join(sizeIds.map((v) => sql`${v}`), sql`, `)})
          AND v2.attribute_value_id IN (${sql.join(colorIds.map((v) => sql`${v}`), sql`, `)})
      )`,
    );
  } else if (sizeIds) {
    clauses.push(
      sql`${products.id} IN (
        SELECT pv.product_id
        FROM variant_option_values vov
        INNER JOIN product_variants pv ON pv.id = vov.variant_id
        WHERE pv.is_active = 1${variantStock}
          AND vov.attribute_value_id IN (${sql.join(sizeIds.map((v) => sql`${v}`), sql`, `)})
      )`,
    );
  } else if (colorIds) {
    clauses.push(
      sql`${products.id} IN (
        SELECT pv.product_id
        FROM variant_option_values vov
        INNER JOIN product_variants pv ON pv.id = vov.variant_id
        WHERE pv.is_active = 1${variantStock}
          AND vov.attribute_value_id IN (${sql.join(colorIds.map((v) => sql`${v}`), sql`, `)})
      )`,
    );
  }

  if (!opts.skipPrice) {
    if (filters.min !== undefined) {
      clauses.push(sql`${effectivePriceSql(now)} >= ${filters.min}`);
    }
    if (filters.max !== undefined) {
      clauses.push(sql`${effectivePriceSql(now)} <= ${filters.max}`);
    }
  }

  if (!opts.skipInStock && filters.inStock) {
    clauses.push(sql`${products.totalStock} > 0`);
  }

  if (filters.onSale) {
    clauses.push(isOnSaleSql(now));
  }

  if (filters.featured) {
    clauses.push(eq(products.isFeatured, true));
  }

  return and(...clauses)!;
}

// ── Public categories & brands ──────────────────────────────────────────────

function publishedCountsByCategory(conn: Conn, activeIds: number[]): Map<number, number> {
  if (activeIds.length === 0) return new Map();
  return new Map(
    conn
      .select({ categoryId: products.categoryId, n: count() })
      .from(products)
      .where(and(eq(products.status, "published"), isNull(products.deletedAt), inArray(products.categoryId, activeIds)))
      .groupBy(products.categoryId)
      .all()
      .map((r) => [r.categoryId, r.n]),
  );
}

/** FR-2.1: Active top-level categories with active sub-categories and published product counts. */
export function listPublicCategories(conn: Conn): StorefrontCategory[] {
  const cats = loadActiveCategories(conn);
  if (cats.roots.length === 0) return [];
  const counts = publishedCountsByCategory(conn, cats.activeIds);

  return cats.roots.map((root) => {
    const children: StorefrontCategory[] = (cats.childrenByParent.get(root.id) ?? []).map((child) => ({
      id: child.id,
      parentId: child.parentId,
      name: child.name,
      slug: child.slug,
      sortOrder: child.sortOrder,
      image: child.imagePath ? imageSources(child.imagePath, "category") : null,
      productCount: counts.get(child.id) ?? 0,
    }));
    const ownCount = counts.get(root.id) ?? 0;
    const childTotal = children.reduce((sum, c) => sum + c.productCount, 0);
    return {
      id: root.id,
      parentId: null,
      name: root.name,
      slug: root.slug,
      sortOrder: root.sortOrder,
      image: root.imagePath ? imageSources(root.imagePath, "category") : null,
      productCount: ownCount + childTotal,
      children,
    };
  });
}

/** FR-2.1, NFR-10: Active category detail with parent/children and SEO metadata. */
export function getPublicCategoryBySlug(conn: Conn, slug: string): StorefrontCategoryDetail | null {
  const cats = loadActiveCategories(conn);
  const target = cats.bySlug.get(slug.toLowerCase());
  if (!target) return null;

  const counts = publishedCountsByCategory(conn, cats.activeIds);
  const parentRow = target.parentId !== null ? (cats.byId.get(target.parentId) ?? null) : null;
  const children: StorefrontCategory[] = (cats.childrenByParent.get(target.id) ?? []).map((child) => ({
    id: child.id,
    parentId: child.parentId,
    name: child.name,
    slug: child.slug,
    sortOrder: child.sortOrder,
    image: child.imagePath ? imageSources(child.imagePath, "category") : null,
    productCount: counts.get(child.id) ?? 0,
  }));
  const ownCount = counts.get(target.id) ?? 0;
  const productCount = ownCount + children.reduce((sum, c) => sum + c.productCount, 0);

  return {
    id: target.id,
    parentId: target.parentId,
    name: target.name,
    slug: target.slug,
    image: target.imagePath ? imageSources(target.imagePath, "category") : null,
    productCount,
    metaTitle: target.metaTitle,
    metaDescription: target.metaDescription,
    parent: parentRow ? { id: parentRow.id, name: parentRow.name, slug: parentRow.slug } : null,
    children,
  };
}

/** FR-2.3: Public brand list with logo URLs and published product counts. */
export function listPublicBrands(conn: Conn): StorefrontBrand[] {
  const cats = loadActiveCategories(conn);
  const counts =
    cats.activeIds.length === 0
      ? new Map<number, number>()
      : new Map(
          conn
            .select({ brandId: products.brandId, n: count() })
            .from(products)
            .where(
              and(
                eq(products.status, "published"),
                isNull(products.deletedAt),
                inArray(products.categoryId, cats.activeIds),
                isNotNull(products.brandId),
              ),
            )
            .groupBy(products.brandId)
            .all()
            .filter((r): r is { brandId: number; n: number } => r.brandId !== null)
            .map((r) => [r.brandId, r.n]),
        );

  return conn
    .select()
    .from(brands)
    .orderBy(asc(brands.name))
    .all()
    .map((b) => ({
      id: b.id,
      name: b.name,
      slug: b.slug,
      logo: b.logoPath ? imageSources(b.logoPath, "brand") : null,
      productCount: counts.get(b.id) ?? 0,
    }));
}

// ── Product listing (NFR-5: < 500 ms on 10k products) ───────────────────────

export interface ListStorefrontProductsQuery extends Partial<StorefrontProductQuery> {
  sort?: ProductSortOption;
  page?: number;
  limit?: number;
}

export const cardColumns = {
  id: products.id,
  name: products.name,
  slug: products.slug,
  categoryId: products.categoryId,
  brandId: products.brandId,
  price: products.price,
  minPrice: products.minPrice,
  salePrice: products.salePrice,
  saleStartsAt: products.saleStartsAt,
  saleEndsAt: products.saleEndsAt,
  totalStock: products.totalStock,
  isFeatured: products.isFeatured,
  soldCount: products.soldCount,
  ratingAvg: products.ratingAvg,
  ratingCount: products.ratingCount,
  createdAt: products.createdAt,
};

/** FR-2.2–2.5, NFR-5: Filterable, sortable, paginated published product listing. */
export function listStorefrontProducts(
  conn: Conn,
  query: ListStorefrontProductsQuery & { ids?: number[] } = {},
  now = Date.now(),
): StorefrontProductListResult {
  if (query.ids && query.ids.length > 0) {
    const items = listStorefrontProductsByIds(conn, query.ids, Math.min(50, query.ids.length), now);
    return { items, total: items.length, page: 1, limit: items.length || 1, hasMore: false };
  }
  const page = Math.max(1, query.page ?? 1);
  const limit = Math.max(1, Math.min(24, query.limit ?? 12));
  const sort: ProductSortOption = query.sort ?? "newest";

  const cats = loadActiveCategories(conn);
  const filters = resolveFilters(conn, cats, query);
  if (filters.impossible) {
    return { items: [], total: 0, page, limit, hasMore: false };
  }

  const where = buildProductWhere(filters, cats.activeIds, now);
  const total = conn.select({ n: count() }).from(products).where(where).get()?.n ?? 0;
  if (total === 0) {
    return { items: [], total: 0, page, limit, hasMore: false };
  }

  const offset = (page - 1) * limit;
  if (offset >= total) {
    return { items: [], total, page, limit, hasMore: false };
  }

  const orderBy =
    sort === "price_asc"
      ? [asc(effectivePriceSql(now)), desc(products.id)]
      : sort === "price_desc"
        ? [desc(effectivePriceSql(now)), desc(products.id)]
        : sort === "best_selling"
          ? [desc(products.soldCount), desc(products.id)]
          : [desc(products.createdAt), desc(products.id)];

  const rows = conn.select(cardColumns).from(products).where(where).orderBy(...orderBy).limit(limit).offset(offset).all();
  const items = hydrateProductCards(conn, rows, cats, now);

  return {
    items,
    total,
    page,
    limit,
    hasMore: offset + items.length < total,
  };
}

/**
 * FR-A5.2: Hand-picked home section products, in the picked order. Only products
 * a shopper can open (published, not deleted, in an active category) are shown.
 */
export function listStorefrontProductsByIds(
  conn: Conn,
  ids: number[],
  limit: number,
  now = Date.now(),
): StorefrontProductCard[] {
  if (ids.length === 0) return [];
  const cats = loadActiveCategories(conn);
  if (cats.activeIds.length === 0) return [];
  const rows = chunk(ids, 40).flatMap((batch) =>
    conn
      .select(cardColumns)
      .from(products)
      .where(
        and(
          inArray(products.id, batch),
          eq(products.status, "published"),
          isNull(products.deletedAt),
          inArray(products.categoryId, cats.activeIds),
        ),
      )
      .all(),
  );
  const byId = new Map(rows.map((r) => [r.id, r]));
  const ordered = ids.flatMap((id) => {
    const row = byId.get(id);
    return row ? [row] : [];
  });
  return hydrateProductCards(conn, ordered.slice(0, limit), cats, now);
}

// ── Facets (FR-2.3) ─────────────────────────────────────────────────────────

/** FR-2.3: Available filter values and counts for the current listing scope. */
export function getStorefrontFacets(conn: Conn, query: StorefrontFacetsQuery = {}, now = Date.now()): StorefrontFacets {
  const empty: StorefrontFacets = {
    categories: [],
    brands: [],
    sizes: [],
    colors: [],
    priceRange: { min: 0, max: 0 },
    inStockCount: 0,
  };

  const cats = loadActiveCategories(conn);
  if (cats.activeIds.length === 0) return empty;

  const filters = resolveFilters(conn, cats, query);
  if (filters.impossible) return empty;

  // 1. Sub-categories (when viewing a parent) or root categories (when viewing all).
  const currentCat = query.category ? (cats.bySlug.get(query.category) ?? null) : null;
  const categoryWhere = buildProductWhere(filters, cats.activeIds, now);
  const catRows = conn
    .select({ categoryId: products.categoryId, n: count() })
    .from(products)
    .where(categoryWhere)
    .groupBy(products.categoryId)
    .all();
  const catCounts = new Map(catRows.map((r) => [r.categoryId, r.n]));

  let categoryFacets: StorefrontFacets["categories"] = [];
  if (!currentCat) {
    categoryFacets = cats.roots
      .map((root) => {
        const children = cats.childrenByParent.get(root.id) ?? [];
        const total = (catCounts.get(root.id) ?? 0) + children.reduce((s, c) => s + (catCounts.get(c.id) ?? 0), 0);
        return { slug: root.slug, label: root.name, count: total };
      })
      .filter((c) => c.count > 0);
  } else if (currentCat.parentId === null) {
    const children = cats.childrenByParent.get(currentCat.id) ?? [];
    categoryFacets = children
      .map((child) => ({ slug: child.slug, label: child.name, count: catCounts.get(child.id) ?? 0 }))
      .filter((c) => c.count > 0);
  }

  // 2. Brands (ignore brand filter itself so users can multi-select brands).
  const brandWhere = buildProductWhere(filters, cats.activeIds, now, { skipBrand: true });
  const brandCountRows = conn
    .select({ brandId: products.brandId, n: count() })
    .from(products)
    .where(and(brandWhere, isNotNull(products.brandId)))
    .groupBy(products.brandId)
    .all();
  const brandCountMap = new Map(
    brandCountRows.filter((r): r is { brandId: number; n: number } => r.brandId !== null).map((r) => [r.brandId, r.n]),
  );
  const brandFacets: StorefrontFacets["brands"] =
    brandCountMap.size === 0
      ? []
      : chunk(Array.from(brandCountMap.keys()), 50)
          .flatMap((batch) =>
            conn
              .select({ id: brands.id, name: brands.name, slug: brands.slug })
              .from(brands)
              .where(inArray(brands.id, batch))
              .all(),
          )
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((b) => ({ slug: b.slug, label: b.name, count: brandCountMap.get(b.id) ?? 0 }));

  // 3. Price range (ignores min/max) & in-stock count (ignores inStock).
  const priceWhere = buildProductWhere(filters, cats.activeIds, now, { skipPrice: true });
  const priceEff = effectivePriceSql(now);
  let priceRange = { min: 0, max: 0 };
  let inStockCount = 0;

  if (!filters.inStock && filters.min === undefined && filters.max === undefined) {
    // Fast single-pass aggregate for the common unfiltered case.
    const agg = conn
      .select({
        minPrice: sql<number | null>`min(${priceEff})`.mapWith((v) => (v === null ? null : Number(v))),
        maxPrice: sql<number | null>`max(${priceEff})`.mapWith((v) => (v === null ? null : Number(v))),
        inStock: sql<number>`coalesce(sum(CASE WHEN ${products.totalStock} > 0 THEN 1 ELSE 0 END), 0)`.mapWith(Number),
      })
      .from(products)
      .where(priceWhere)
      .get();
    priceRange = { min: agg?.minPrice ?? 0, max: agg?.maxPrice ?? 0 };
    inStockCount = agg?.inStock ?? 0;
  } else {
    const priceAgg = conn
      .select({
        minPrice: sql<number | null>`min(${priceEff})`.mapWith((v) => (v === null ? null : Number(v))),
        maxPrice: sql<number | null>`max(${priceEff})`.mapWith((v) => (v === null ? null : Number(v))),
      })
      .from(products)
      .where(priceWhere)
      .get();
    priceRange = { min: priceAgg?.minPrice ?? 0, max: priceAgg?.maxPrice ?? 0 };

    const stockWhere = buildProductWhere(filters, cats.activeIds, now, { skipInStock: true });
    inStockCount =
      conn
        .select({ n: count() })
        .from(products)
        .where(and(stockWhere, sql`${products.totalStock} > 0`))
        .get()?.n ?? 0;
  }

  // 4. Sizes & colours.
  const allAttrValues = conn
    .select({
      valueId: attributeValues.id,
      value: attributeValues.value,
      slug: attributeValues.slug,
      colorHex: attributeValues.colorHex,
      valueSort: attributeValues.sortOrder,
      kind: attributes.kind,
      attrSort: attributes.sortOrder,
    })
    .from(attributeValues)
    .innerJoin(attributes, eq(attributes.id, attributeValues.attributeId))
    .where(inArray(attributes.kind, ["size", "color"]))
    .orderBy(asc(attributes.sortOrder), asc(attributeValues.sortOrder), asc(attributeValues.value))
    .all();

  const countAttrValues = (whereSql: SQL): Map<number, number> => {
    const rows = conn
      .select({
        valueId: variantOptionValues.attributeValueId,
        n: sql<number>`count(distinct ${productVariants.productId})`.mapWith(Number),
      })
      .from(products)
      .innerJoin(productVariants, and(eq(productVariants.productId, products.id), eq(productVariants.isActive, true)))
      .innerJoin(variantOptionValues, eq(variantOptionValues.variantId, productVariants.id))
      .where(whereSql)
      .groupBy(variantOptionValues.attributeValueId)
      .all();
    return new Map(rows.map((r) => [r.valueId, r.n]));
  };

  let sizeCounts: Map<number, number>;
  let colorCounts: Map<number, number>;
  if (!filters.sizeValueIds && !filters.colorValueIds) {
    // Single pass for both sizes and colors.
    const combined = countAttrValues(categoryWhere);
    sizeCounts = combined;
    colorCounts = combined;
  } else {
    sizeCounts = countAttrValues(buildProductWhere(filters, cats.activeIds, now, { skipSize: true }));
    colorCounts = countAttrValues(buildProductWhere(filters, cats.activeIds, now, { skipColor: true }));
  }

  // Deduplicate by slug in case multiple attributes share a kind.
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

// ── Product detail & related products (FR-4.1–4.7) ──────────────────────────

/** FR-4.1–4.5, FR-4.7: Full published product detail by slug. Returns null if unavailable. */
export function getStorefrontProductDetail(db: DB, productSlug: string, now = Date.now()): StorefrontProductDetail | null {
  const row = db
    .select()
    .from(products)
    .where(and(eq(products.slug, productSlug.toLowerCase()), eq(products.status, "published"), isNull(products.deletedAt)))
    .get();
  if (!row) return null;

  const cats = loadActiveCategories(db);
  const cat = cats.byId.get(row.categoryId);
  if (!cat) return null;
  const parentCat = cat.parentId !== null ? (cats.byId.get(cat.parentId) ?? null) : null;

  const brand =
    row.brandId !== null
      ? (db.select({ id: brands.id, name: brands.name, slug: brands.slug }).from(brands).where(eq(brands.id, row.brandId)).get() ??
        null)
      : null;

  const tagRows = db
    .select({ id: tags.id, name: tags.name, slug: tags.slug })
    .from(productTags)
    .innerJoin(tags, eq(tags.id, productTags.tagId))
    .where(eq(productTags.productId, row.id))
    .orderBy(asc(tags.name))
    .all();

  const images: StorefrontProductImage[] = db
    .select()
    .from(productImages)
    .where(and(eq(productImages.productId, row.id), eq(productImages.status, "ready")))
    .orderBy(asc(productImages.sortOrder), asc(productImages.id))
    .all()
    .map((img) => {
      const urls = imageSources(img.storageKey, "product");
      return {
        id: img.id,
        src: urls.src,
        srcSet: urls.srcSet,
        width: img.width,
        height: img.height,
        alt: img.alt,
      };
    });

  const rawVariants = db
    .select()
    .from(productVariants)
    .where(and(eq(productVariants.productId, row.id), eq(productVariants.isActive, true)))
    .orderBy(asc(productVariants.sortOrder), asc(productVariants.id))
    .all();

  const variantIds = rawVariants.map((v) => v.id);
  const optionsByVariant = new Map<number, StorefrontVariantOption[]>();
  const attrGroupMap = new Map<
    number,
    {
      id: number;
      name: string;
      slug: string;
      kind: StorefrontProductAttributeGroup["kind"];
      sortOrder: number;
      values: Map<number, { id: number; value: string; slug: string; colorHex: string | null; sortOrder: number }>;
    }
  >();

  if (variantIds.length > 0) {
    const optRows = chunk(variantIds, 50).flatMap((batch) =>
      db
        .select({
          variantId: variantOptionValues.variantId,
          attributeId: attributes.id,
          attributeName: attributes.name,
          attributeSlug: attributes.slug,
          attributeKind: attributes.kind,
          attributeSort: attributes.sortOrder,
          valueId: attributeValues.id,
          value: attributeValues.value,
          valueSlug: attributeValues.slug,
          colorHex: attributeValues.colorHex,
          valueSort: attributeValues.sortOrder,
        })
        .from(variantOptionValues)
        .innerJoin(attributeValues, eq(attributeValues.id, variantOptionValues.attributeValueId))
        .innerJoin(attributes, eq(attributes.id, attributeValues.attributeId))
        .where(inArray(variantOptionValues.variantId, batch))
        .orderBy(asc(attributes.sortOrder), asc(attributes.id), asc(attributeValues.sortOrder), asc(attributeValues.id))
        .all(),
    );

    for (const o of optRows) {
      const list = optionsByVariant.get(o.variantId) ?? [];
      list.push({
        attributeId: o.attributeId,
        attributeName: o.attributeName,
        attributeSlug: o.attributeSlug,
        attributeKind: o.attributeKind,
        valueId: o.valueId,
        value: o.value,
        slug: o.valueSlug,
        colorHex: o.colorHex,
      });
      optionsByVariant.set(o.variantId, list);

      let group = attrGroupMap.get(o.attributeId);
      if (!group) {
        group = {
          id: o.attributeId,
          name: o.attributeName,
          slug: o.attributeSlug,
          kind: o.attributeKind,
          sortOrder: o.attributeSort,
          values: new Map(),
        };
        attrGroupMap.set(o.attributeId, group);
      }
      if (!group.values.has(o.valueId)) {
        group.values.set(o.valueId, {
          id: o.valueId,
          value: o.value,
          slug: o.valueSlug,
          colorHex: o.colorHex,
          sortOrder: o.valueSort,
        });
      }
    }
  }

  const invSettings = getSettings(db, ["inventory.allow_backorders", "inventory.backorder_threshold"]);
  const allowBackorders = invSettings["inventory.allow_backorders"];
  const backorderThreshold = invSettings["inventory.backorder_threshold"];

  const variants: StorefrontProductVariant[] = rawVariants.map((v) => {
    const listPrice = v.price ?? row.price;
    const rawSalePrice = v.salePrice ?? row.salePrice;
    const pricing = computeEffectivePrice(
      {
        price: listPrice,
        salePrice: rawSalePrice,
        saleStartsAt: row.saleStartsAt,
        saleEndsAt: row.saleEndsAt,
      },
      now,
    );
    return {
      id: v.id,
      sku: v.sku,
      ...pricing,
      stock: effectiveBackorderStock(v.stock, allowBackorders, backorderThreshold),
      isDefault: v.isDefault,
      options: optionsByVariant.get(v.id) ?? [],
    };
  });

  const attributesList: StorefrontProductAttributeGroup[] = Array.from(attrGroupMap.values())
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
    .map((g) => ({
      id: g.id,
      name: g.name,
      slug: g.slug,
      kind: g.kind,
      values: Array.from(g.values.values())
        .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
        .map(({ sortOrder: _s, ...v }) => v),
    }));

  const defaultVariant = variants.find((v) => v.isDefault) ?? variants[0];
  const topPricing = defaultVariant
    ? {
        listPrice: defaultVariant.listPrice,
        effectivePrice: defaultVariant.effectivePrice,
        onSale: defaultVariant.onSale,
        discountPercent: defaultVariant.discountPercent,
      }
    : computeEffectivePrice(
        {
          price: row.minPrice > 0 ? row.minPrice : row.price,
          salePrice: row.salePrice,
          saleStartsAt: row.saleStartsAt,
          saleEndsAt: row.saleEndsAt,
        },
        now,
      );

  const storeConfig = getPublicStoreConfig(db);

  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    descriptionHtml: row.descriptionHtml,
    specifications: row.specifications ?? [],
    category: {
      id: cat.id,
      name: cat.name,
      slug: cat.slug,
      parent: parentCat ? { id: parentCat.id, name: parentCat.name, slug: parentCat.slug } : null,
    },
    brand,
    tags: tagRows,
    ...topPricing,
    totalStock: effectiveBackorderStock(row.totalStock, allowBackorders, backorderThreshold),
    inStock: (allowBackorders && row.totalStock <= backorderThreshold) || row.totalStock > 0,
    isFeatured: row.isFeatured,
    codDisabled: row.codDisabled,
    gstPercent: row.gstPercent,
    weightGrams: row.weightGrams,
    ratingAvg: ratingFromStored(row.ratingAvg),
    ratingCount: row.ratingCount,
    images,
    variants,
    attributes: attributesList,
    delivery: storeConfig.delivery,
    openParcelText: storeConfig.openParcelText,
    sizeGuide: resolveProductSizeGuide(db, row.id),
    metaTitle: row.metaTitle,
    metaDescription: row.metaDescription,
  };
}

/** FR-4.6: Same-category published products (excluding self), falling back to sibling categories. */
export function getRelatedProducts(
  conn: Conn,
  productSlug: string,
  limit = 4,
  now = Date.now(),
): StorefrontProductCard[] {
  const safeLimit = Math.max(1, Math.min(12, limit));
  const target = conn
    .select({ id: products.id, categoryId: products.categoryId })
    .from(products)
    .where(and(eq(products.slug, productSlug.toLowerCase()), eq(products.status, "published"), isNull(products.deletedAt)))
    .get();
  if (!target) return [];

  const cats = loadActiveCategories(conn);
  const cat = cats.byId.get(target.categoryId);
  if (!cat) return [];

  const primaryRows = conn
    .select(cardColumns)
    .from(products)
    .where(
      and(
        eq(products.status, "published"),
        isNull(products.deletedAt),
        eq(products.categoryId, cat.id),
        ne(products.id, target.id),
      ),
    )
    .orderBy(desc(products.isFeatured), desc(products.soldCount), desc(products.createdAt), desc(products.id))
    .limit(safeLimit)
    .all();

  if (primaryRows.length >= safeLimit) {
    return hydrateProductCards(conn, primaryRows, cats, now);
  }

  // Fallback to parent/sibling active categories in the same category family.
  const rootId = cat.parentId ?? cat.id;
  const familyIds = [rootId, ...(cats.childrenByParent.get(rootId) ?? []).map((c) => c.id)].filter((id) => id !== cat.id);
  if (familyIds.length === 0) {
    return hydrateProductCards(conn, primaryRows, cats, now);
  }

  const remaining = safeLimit - primaryRows.length;
  const excludeIds = [target.id, ...primaryRows.map((r) => r.id)];
  const fallbackRows = conn
    .select(cardColumns)
    .from(products)
    .where(
      and(
        eq(products.status, "published"),
        isNull(products.deletedAt),
        inArray(products.categoryId, familyIds),
        sql`${products.id} NOT IN (${sql.join(excludeIds.map((id) => sql`${id}`), sql`, `)})`,
      ),
    )
    .orderBy(desc(products.isFeatured), desc(products.soldCount), desc(products.createdAt), desc(products.id))
    .limit(remaining)
    .all();

  return hydrateProductCards(conn, [...primaryRows, ...fallbackRows], cats, now);
}
