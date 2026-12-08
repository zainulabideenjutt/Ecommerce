import { z } from "zod";

// Catalog enums and input rules, shared by the API and (Phase 3 part 2) the admin forms.
// Money fields are integer paisa (Rs. 1,499 = 149900).

export const PRODUCT_STATUSES = ["draft", "published", "hidden"] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];

export const ATTRIBUTE_KINDS = ["size", "color", "other"] as const;
export type AttributeKind = (typeof ATTRIBUTE_KINDS)[number];

export const STOCK_MOVEMENT_REASONS = [
  "initial",
  "admin_adjust",
  "order_reserved",
  "order_cancelled",
  "order_edited",
  "return_restocked",
  "csv_import",
] as const;
export type StockMovementReason = (typeof STOCK_MOVEMENT_REASONS)[number];

export const IMAGE_STATUSES = ["processing", "ready", "failed"] as const;
export type ImageStatus = (typeof IMAGE_STATUSES)[number];

export interface ProductSpec {
  label: string;
  value: string;
}

// Category URLs live at /[category-slug] (decision D4), so a category may not take
// the name of a storefront route.
export const RESERVED_CATEGORY_SLUGS = new Set([
  "account",
  "admin",
  "api",
  "assets",
  "brands",
  "cart",
  "categories",
  "checkout",
  "contact",
  "dev",
  "faqs",
  "favicon",
  "icon",
  "login",
  "logout",
  "order-received",
  "orders",
  "pages",
  "products",
  "register",
  "robots",
  "search",
  "sitemap",
  "static",
  "track",
  "uploads",
  "wishlist",
]);

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Enter a URL name")
  .max(80, "Keep the URL name under 80 characters")
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use only letters, numbers and single dashes");

const name = (max = 80) => z.string().trim().min(1, "Enter a name").max(max, `Keep it under ${max} characters`);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep it under ${max} characters`)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional();
const id = z.number().int().positive();
const paisa = z.number().int("Amounts are in paisa (whole numbers)");
const sortOrder = z.number().int().min(0).max(100000);

export const categoryInputSchema = z.object({
  name: name(),
  slug: slugSchema.optional(),
  parentId: id.nullable().optional(),
  sizeGuideId: id.nullable().optional(),
  sortOrder: sortOrder.optional(),
  isActive: z.boolean().optional(),
  metaTitle: optionalText(70),
  metaDescription: optionalText(170),
});
export const categoryUpdateSchema = categoryInputSchema.partial();
export const categoryReorderSchema = z.object({
  items: z
    .array(
      z.object({
        id,
        parentId: id.nullable(),
        sortOrder,
      }),
    )
    .min(1)
    .max(500),
});

export const brandInputSchema = z.object({ name: name(), slug: slugSchema.optional() });
export const brandUpdateSchema = brandInputSchema.partial();

export const tagInputSchema = z.object({ name: name(40), slug: slugSchema.optional() });
export const tagUpdateSchema = tagInputSchema.partial();

export const attributeInputSchema = z.object({
  name: name(40),
  slug: slugSchema.optional(),
  kind: z.enum(ATTRIBUTE_KINDS).optional(),
  sortOrder: sortOrder.optional(),
});
export const attributeUpdateSchema = attributeInputSchema.partial();

export const attributeValueInputSchema = z.object({
  value: name(40),
  slug: slugSchema.optional(),
  colorHex: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, "Use a colour like #1A1A1A")
    .transform((v) => v.toUpperCase())
    .nullable()
    .optional(),
  sortOrder: sortOrder.optional(),
});
export const attributeValueUpdateSchema = attributeValueInputSchema.partial();
/** New order of an option type's values (every value id, first to last). */
export const attributeValueOrderSchema = z.object({
  ids: z
    .array(z.number().int().positive())
    .min(1)
    .max(200)
    .refine((ids) => new Set(ids).size === ids.length, "Each value can appear only once"),
});
export type AttributeValueOrder = z.input<typeof attributeValueOrderSchema>;

export const skuSchema = z
  .string()
  .trim()
  .toUpperCase()
  .min(1, "Enter a SKU")
  .max(40, "Keep the SKU under 40 characters")
  .regex(/^[A-Z0-9][A-Z0-9._-]*$/, "Use letters, numbers, dots, dashes or underscores");

export const variantInputSchema = z.object({
  /** Existing variant id when editing; leave out to add a new variant. */
  id: id.optional(),
  sku: skuSchema,
  /** Leave empty to use the product price. */
  price: paisa.positive("Price must be more than zero").nullable().optional(),
  salePrice: paisa.positive("Sale price must be more than zero").nullable().optional(),
  /** Opening stock for a new variant. Existing variants change stock only through stock adjustments. */
  stock: z.number().int().min(0, "Stock can't be negative").max(1_000_000).optional(),
  weightGrams: z.number().int().positive().max(100_000).nullable().optional(),
  optionValueIds: z.array(id).max(5).default([]),
  isActive: z.boolean().optional(),
});
export type VariantInput = z.input<typeof variantInputSchema>;

const productFields = {
  name: name(150),
  slug: slugSchema.optional(),
  descriptionHtml: z.string().max(50_000, "The description is too long").optional(),
  specifications: z
    .array(z.object({ label: z.string().trim().min(1).max(60), value: z.string().trim().min(1).max(300) }))
    .max(40)
    .optional(),
  categoryId: id,
  brandId: id.nullable().optional(),
  /** FR-A2.7: overrides the category's size guide; null = use the category's. */
  sizeGuideId: id.nullable().optional(),
  price: paisa.positive("Price must be more than zero").max(100_000_000),
  salePrice: paisa.positive("Sale price must be more than zero").nullable().optional(),
  saleStartsAt: z.number().int().positive().nullable().optional(),
  saleEndsAt: z.number().int().positive().nullable().optional(),
  weightGrams: z.number().int().positive().max(100_000).nullable().optional(),
  status: z.enum(PRODUCT_STATUSES).optional(),
  isFeatured: z.boolean().optional(),
  gstPercent: z.number().int().min(0).max(100).nullable().optional(),
  codDisabled: z.boolean().optional(),
  metaTitle: optionalText(70),
  metaDescription: optionalText(170),
  tagIds: z.array(id).max(30).optional(),
};

export const productInputSchema = z.object({
  ...productFields,
  variants: z.array(variantInputSchema).min(1, "Add at least one variant").max(100),
});
export type ProductInput = z.input<typeof productInputSchema>;

/**
 * PATCH: any field. When `variants` is sent it is the full list: existing variants
 * not in it are switched off (kept for order history), ones without an id are added.
 */
export const productUpdateSchema = z.object(productFields).partial().extend({
  variants: productInputSchema.shape.variants.optional(),
});
export type ProductUpdate = z.input<typeof productUpdateSchema>;

export const stockAdjustSchema = z
  .object({
    /** Change by this many (e.g. -2 for damaged items)… */
    delta: z.number().int().min(-1_000_000).max(1_000_000).optional(),
    /** …or set the counted stock directly. */
    setTo: z.number().int().min(0).max(1_000_000).optional(),
    note: optionalText(200),
  })
  .refine((v) => (v.delta === undefined) !== (v.setTo === undefined), "Send either delta or setTo")
  .refine((v) => v.delta !== 0, { message: "Change must not be zero", path: ["delta"] });
export type StockAdjust = z.input<typeof stockAdjustSchema>;

export const productListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(PRODUCT_STATUSES).optional(),
  categoryId: z.coerce.number().int().positive().optional(),
  brandId: z.coerce.number().int().positive().optional(),
  tagId: z.coerce.number().int().positive().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type ProductListQuery = z.input<typeof productListQuerySchema>;

// Admin forms keep an empty text box for "make the URL name from the name".
export const optionalSlugSchema = z.union([z.literal(""), slugSchema]);
export const categoryFormSchema = categoryInputSchema.extend({ slug: optionalSlugSchema });
export const brandFormSchema = brandInputSchema.extend({ slug: optionalSlugSchema });
export const attributeFormSchema = attributeInputSchema.extend({ slug: optionalSlugSchema });
