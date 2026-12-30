import { z } from "zod";
import type { AttributeKind, ProductSpec } from "./catalog";
import type { ImageSources } from "./images";
import type { PublicSizeGuide } from "./size-guides";

// Phase 4 storefront catalog, home banners, and home sections schemas & public DTOs.
// Money is integer paisa (Rs. 1,499 = 149900); time is unix ms UTC.

export const HOME_SECTION_KEYS = ["category_tiles", "featured", "new_arrivals", "on_sale"] as const;
export type HomeSectionKey = (typeof HOME_SECTION_KEYS)[number];
/** Sections that show products; only these can be hand-picked (FR-A5.2). */
export const HOME_PRODUCT_SECTION_KEYS = ["featured", "new_arrivals", "on_sale"] as const satisfies readonly HomeSectionKey[];
export const HOME_SECTION_MODES = ["auto", "manual"] as const;
export type HomeSectionMode = (typeof HOME_SECTION_MODES)[number];
export const isProductSection = (key: HomeSectionKey): boolean =>
  (HOME_PRODUCT_SECTION_KEYS as readonly HomeSectionKey[]).includes(key);

export const PRODUCT_SORT_OPTIONS = ["newest", "price_asc", "price_desc", "best_selling"] as const;
export type ProductSortOption = (typeof PRODUCT_SORT_OPTIONS)[number];

export const SEARCH_SORT_OPTIONS = ["relevance", "newest", "price_asc", "price_desc", "best_selling"] as const;
export type SearchSortOption = (typeof SEARCH_SORT_OPTIONS)[number];

export const BANNER_IMAGE_SLOTS = ["desktop", "mobile"] as const;
export type BannerImageSlot = (typeof BANNER_IMAGE_SLOTS)[number];

const id = z.number().int().positive();
const sortOrder = z.number().int().min(0).max(100_000);

// Accepts relative paths ("/men-tracksuits") or http(s) URLs; rejects javascript:/data: links (NFR-7).
const bannerLinkUrlSchema = z
  .string()
  .trim()
  .max(500, "Keep the link under 500 characters")
  .transform((v) => (v === "" ? null : v))
  .refine(
    (v) => v === null || v.startsWith("/") || /^https?:\/\/.+/i.test(v),
    "Use a store path starting with / or a full https:// link",
  )
  .nullable()
  .optional();

export const bannerInputSchema = z.object({
  title: z.string().trim().min(1, "Enter a banner title").max(120, "Keep the title under 120 characters"),
  linkUrl: bannerLinkUrlSchema,
  sortOrder: sortOrder.optional(),
  isActive: z.boolean().optional(),
});
export type BannerInput = z.input<typeof bannerInputSchema>;

export const bannerUpdateSchema = bannerInputSchema.partial();
export type BannerUpdate = z.input<typeof bannerUpdateSchema>;

export const bannerOrderSchema = z.object({
  ids: z.array(id).max(100),
});
export type BannerOrder = z.input<typeof bannerOrderSchema>;

export const bannerImageSlotQuerySchema = z.object({
  slot: z.enum(BANNER_IMAGE_SLOTS).default("desktop"),
});

export const homeSectionUpdateItemSchema = z.object({
  key: z.enum(HOME_SECTION_KEYS),
  title: z.string().trim().min(1, "Enter a section heading").max(80, "Keep the heading under 80 characters"),
  isActive: z.boolean(),
  sortOrder: z.number().int().min(0).max(100),
  itemLimit: z.number().int().min(4, "Show at least 4 items").max(24, "Show at most 24 items"),
  mode: z.enum(HOME_SECTION_MODES).default("auto"),
  /** Hand-picked products, in display order (used when mode is "manual"). */
  productIds: z
    .array(z.number().int().positive())
    .max(24, "Pick at most 24 products")
    .refine((ids) => new Set(ids).size === ids.length, "Each product can be picked only once")
    .default([]),
}).superRefine((s, ctx) => {
  if (!isProductSection(s.key) && (s.mode !== "auto" || s.productIds.length > 0)) {
    ctx.addIssue({ code: "custom", path: ["mode"], message: "This section can't have hand-picked products" });
  }
  if (s.mode === "manual" && s.productIds.length === 0) {
    ctx.addIssue({ code: "custom", path: ["productIds"], message: "Pick at least one product, or switch to Automatic" });
  }
});

export const homeSectionsUpdateSchema = z
  .object({
    sections: z.array(homeSectionUpdateItemSchema).min(1).max(HOME_SECTION_KEYS.length),
  })
  .refine(
    (data) => new Set(data.sections.map((s) => s.key)).size === data.sections.length,
    { message: "Each home section can appear only once", path: ["sections"] },
  );
export type HomeSectionsUpdate = z.input<typeof homeSectionsUpdateSchema>;

// Query helpers for GET /api/products and GET /api/products/facets.
const slugListParam = z.preprocess((raw) => {
  if (raw === undefined || raw === null) return undefined;
  const parts = (Array.isArray(raw) ? raw : [raw])
    .flatMap((item) => String(item).split(","))
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (parts.length === 0) return undefined;
  return Array.from(new Set(parts));
}, z.array(z.string().max(80)).max(30).optional());

const optionalSlugParam = z.preprocess((raw) => {
  if (raw === undefined || raw === null) return undefined;
  const trimmed = String(raw).trim().toLowerCase();
  return trimmed === "" ? undefined : trimmed;
}, z.string().max(80).optional());

const optionalPaisaParam = z.preprocess((raw) => {
  if (raw === undefined || raw === null || String(raw).trim() === "") return undefined;
  return raw;
}, z.coerce.number().int("Amounts must be whole paisa").min(0).max(1_000_000_000).optional());

const optionalBoolParam = z.preprocess((raw) => {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw === "boolean") return raw;
  const s = String(raw).trim().toLowerCase();
  if (s === "" ) return undefined;
  if (s === "true" || s === "1") return true;
  if (s === "false" || s === "0") return false;
  return raw;
}, z.boolean().optional());

const storefrontFilterFields = {
  category: optionalSlugParam,
  brand: slugListParam,
  size: slugListParam,
  color: slugListParam,
  /** Minimum effective price in integer paisa. */
  min: optionalPaisaParam,
  /** Maximum effective price in integer paisa. */
  max: optionalPaisaParam,
  /** Optional alias for `min` (integer paisa). */
  minPrice: optionalPaisaParam,
  /** Optional alias for `max` (integer paisa). */
  maxPrice: optionalPaisaParam,
  inStock: optionalBoolParam,
  onSale: optionalBoolParam,
  featured: optionalBoolParam,
};

export const storefrontFacetsQuerySchema = z.object(storefrontFilterFields);
export type StorefrontFacetsQuery = z.output<typeof storefrontFacetsQuerySchema>;
export type StorefrontFacetsQueryInput = z.input<typeof storefrontFacetsQuerySchema>;

const idListParam = z.preprocess((raw) => {
  if (raw === undefined || raw === null) return undefined;
  const parts = (Array.isArray(raw) ? raw : [raw])
    .flatMap((item) => String(item).split(","))
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n > 0);
  if (parts.length === 0) return undefined;
  return Array.from(new Set(parts)).slice(0, 50);
}, z.array(z.number().int().positive()).max(50).optional());

export const storefrontProductQuerySchema = z.object({
  ...storefrontFilterFields,
  ids: idListParam,
  sort: z.enum(PRODUCT_SORT_OPTIONS).default("newest"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
}).superRefine((val, ctx) => {
  if ((!val.ids || val.ids.length === 0) && (val.limit < 12 || val.limit > 24)) {
    ctx.addIssue({
      code: "custom",
      path: ["limit"],
      message: "Limit must be between 12 and 24",
    });
  }
});
export type StorefrontProductQuery = z.output<typeof storefrontProductQuerySchema>;
export type StorefrontProductQueryInput = z.input<typeof storefrontProductQuerySchema>;

// Phase 5 search query schemas (GET /api/search, /api/search/facets, /api/search/suggest).
const storefrontSearchFilterFields = {
  q: z.string().trim().max(100).default(""),
  category: optionalSlugParam,
  brand: slugListParam,
  size: slugListParam,
  color: slugListParam,
  /** Minimum effective price in integer paisa. */
  min: optionalPaisaParam,
  /** Maximum effective price in integer paisa. */
  max: optionalPaisaParam,
  /** Optional alias for `min` (integer paisa). */
  minPrice: optionalPaisaParam,
  /** Optional alias for `max` (integer paisa). */
  maxPrice: optionalPaisaParam,
  inStock: optionalBoolParam,
  onSale: optionalBoolParam,
};

export const storefrontSearchFacetsQuerySchema = z.object(storefrontSearchFilterFields);
export type StorefrontSearchFacetsQuery = z.output<typeof storefrontSearchFacetsQuerySchema>;
export type StorefrontSearchFacetsQueryInput = z.input<typeof storefrontSearchFacetsQuerySchema>;

export const storefrontSearchQuerySchema = z.object({
  ...storefrontSearchFilterFields,
  sort: z.enum(SEARCH_SORT_OPTIONS).default("relevance"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(12).max(24).default(12),
});
export type StorefrontSearchQuery = z.output<typeof storefrontSearchQuerySchema>;
export type StorefrontSearchQueryInput = z.input<typeof storefrontSearchQuerySchema>;

export const storefrontSuggestQuerySchema = z.object({
  q: z.string().trim().max(100).default(""),
});
export type StorefrontSuggestQuery = z.output<typeof storefrontSuggestQuerySchema>;
export type StorefrontSuggestQueryInput = z.input<typeof storefrontSuggestQuerySchema>;

// ── Public DTOs ─────────────────────────────────────────────────────────────

export interface StorefrontEffectivePrice {
  listPrice: number;
  effectivePrice: number;
  onSale: boolean;
  discountPercent: number;
}

export interface StorefrontCategory {
  id: number;
  parentId: number | null;
  name: string;
  slug: string;
  sortOrder: number;
  image: ImageSources | null;
  productCount: number;
  children?: StorefrontCategory[];
}

export interface StorefrontCategoryDetail {
  id: number;
  parentId: number | null;
  name: string;
  slug: string;
  image: ImageSources | null;
  productCount: number;
  metaTitle: string | null;
  metaDescription: string | null;
  parent: { id: number; name: string; slug: string } | null;
  children: StorefrontCategory[];
}

export interface StorefrontBrand {
  id: number;
  name: string;
  slug: string;
  logo: ImageSources | null;
  productCount: number;
}

export interface StorefrontProductCard {
  id: number;
  name: string;
  slug: string;
  category: { id: number; name: string; slug: string };
  brand: { id: number; name: string; slug: string } | null;
  listPrice: number;
  effectivePrice: number;
  onSale: boolean;
  discountPercent: number;
  inStock: boolean;
  totalStock: number;
  isFeatured: boolean;
  soldCount: number;
  ratingAvg: number;
  ratingCount: number;
  image: (ImageSources & { alt: string | null }) | null;
  /** Second photo shown on desktop hover (image rollover). Null when the product has one photo. */
  hoverImage: (ImageSources & { alt: string | null }) | null;
  /** Colour swatches for the card (distinct colour values of active variants, gallery order). */
  swatches: StorefrontCardSwatch[];
  /** What the card's quick add can do without opening the product page. */
  quickAdd: StorefrontQuickAdd;
  createdAt: number;
}

export interface StorefrontCardSwatch {
  label: string;
  colorHex: string | null;
}

/**
 * Quick add on product cards (spec v2):
 * - `single`: one active variant → one "Add to bag" button.
 * - `options`: variants differ by exactly one attribute (usually Size) → one button per value.
 * - `none`: variants differ by 2+ attributes → card links to the product page ("Choose options").
 * Prices are display-only; the cart re-prices on the server (NFR-15).
 */
export type StorefrontQuickAdd =
  | { kind: "single"; variantId: number; stock: number }
  | {
      kind: "options";
      attributeName: string;
      options: { label: string; variantId: number; stock: number }[];
    }
  | { kind: "none" };

export interface StorefrontProductListResult {
  items: StorefrontProductCard[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

export interface StorefrontFacetOption {
  slug: string;
  label: string;
  count: number;
  colorHex?: string | null;
}

export interface StorefrontFacets {
  categories: StorefrontFacetOption[];
  brands: StorefrontFacetOption[];
  sizes: StorefrontFacetOption[];
  colors: StorefrontFacetOption[];
  priceRange: { min: number; max: number };
  inStockCount: number;
}

export interface StorefrontProductImage extends ImageSources {
  id: number;
  width: number | null;
  height: number | null;
  alt: string | null;
}

export interface StorefrontVariantOption {
  attributeId: number;
  attributeName: string;
  attributeSlug: string;
  attributeKind: AttributeKind;
  valueId: number;
  value: string;
  slug: string;
  colorHex: string | null;
}

export interface StorefrontProductVariant {
  id: number;
  sku: string;
  listPrice: number;
  effectivePrice: number;
  onSale: boolean;
  discountPercent: number;
  stock: number;
  isDefault: boolean;
  options: StorefrontVariantOption[];
}

export interface StorefrontProductAttributeGroup {
  id: number;
  name: string;
  slug: string;
  kind: AttributeKind;
  values: Array<{
    id: number;
    value: string;
    slug: string;
    colorHex: string | null;
  }>;
}

export interface StorefrontProductDetail {
  id: number;
  name: string;
  slug: string;
  descriptionHtml: string;
  specifications: ProductSpec[];
  category: {
    id: number;
    name: string;
    slug: string;
    parent: { id: number; name: string; slug: string } | null;
  };
  brand: { id: number; name: string; slug: string } | null;
  tags: Array<{ id: number; name: string; slug: string }>;
  listPrice: number;
  effectivePrice: number;
  onSale: boolean;
  discountPercent: number;
  totalStock: number;
  inStock: boolean;
  isFeatured: boolean;
  codDisabled: boolean;
  gstPercent: number | null;
  weightGrams: number | null;
  ratingAvg: number;
  ratingCount: number;
  images: StorefrontProductImage[];
  variants: StorefrontProductVariant[];
  attributes: StorefrontProductAttributeGroup[];
  delivery: {
    chargeEnabled: boolean;
    freeAboveEnabled: boolean;
    freeAboveAmount: number | null;
    message: string;
  };
  openParcelText: string;
  /** FR-4.3: the product's size guide, else its category's, else the parent's. */
  sizeGuide: PublicSizeGuide | null;
  metaTitle: string | null;
  metaDescription: string | null;
}

export interface StorefrontBanner {
  id: number;
  title: string;
  linkUrl: string | null;
  sortOrder: number;
  image: ImageSources | null;
  mobileImage: ImageSources | null;
}

export type StorefrontHomeSection =
  | {
      key: "category_tiles";
      title: string;
      sortOrder: number;
      itemLimit: number;
      categories: StorefrontCategory[];
    }
  | {
      key: "featured" | "new_arrivals" | "on_sale";
      title: string;
      sortOrder: number;
      itemLimit: number;
      products: StorefrontProductCard[];
    };

export interface StorefrontHomeData {
  banners: StorefrontBanner[];
  sections: StorefrontHomeSection[];
}

// ── Search DTOs (Phase 5, FR-3.1–3.3) ───────────────────────────────────────

export interface SearchSuggestionItem {
  id: number;
  name: string;
  slug: string;
  categorySlug: string;
  categoryName: string;
  effectivePrice: number;
  listPrice: number;
  onSale: boolean;
  discountPercent: number | null;
  inStock: boolean;
  image: ImageSources | null;
}

export interface StorefrontSuggestResult {
  query: string;
  suggestions: SearchSuggestionItem[];
}

export interface StorefrontSearchResult {
  query: string;
  items: StorefrontProductCard[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
  popular: StorefrontProductCard[];
}
