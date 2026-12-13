import { and, asc, count, desc, eq, exists, inArray, isNull, notInArray, or, sql } from "drizzle-orm";
import type { z } from "zod";
import type { productInputSchema, productListQuerySchema, productUpdateSchema, variantInputSchema } from "@/shared/catalog";
import { likePattern, type Conn, type DB } from "../db/client";
import {
  attributes,
  attributeValues,
  brands,
  categories,
  productImages,
  products,
  productTags,
  productVariants,
  sizeGuides,
  tags,
  variantOptionValues,
} from "../db/schema";
import { conflict, notFound, validationError } from "../lib/errors";
import { sanitizeRichText } from "../lib/sanitize";
import { logActivity, type Actor } from "./activity-log";
import { listProductImages, type ProductImageRow } from "./images";
import { removeProductFts, syncProductFts } from "./search";
import { resolveSlug } from "./slugs";
import { changeStock, refreshProductTotals } from "./stock";

// Products and variants (FR-A2.1–A2.3). Every product has at least one variant; SKU,
// stock and the optional price override live on the variant. Prices are paisa.

type ProductInput = z.output<typeof productInputSchema>;
type ProductUpdate = z.output<typeof productUpdateSchema>;
type VariantInput = z.output<typeof variantInputSchema>;
type ProductRow = typeof products.$inferSelect;
interface Meta {
  ipAddress?: string | null;
}

// ── Reading ─────────────────────────────────────────────────────────────────

export interface VariantOption {
  attributeId: number;
  attributeName: string;
  attributeKind: string;
  valueId: number;
  value: string;
  colorHex: string | null;
}

export type AdminVariant = typeof productVariants.$inferSelect & { optionValueIds: number[]; options: VariantOption[] };

export type AdminProduct = ProductRow & {
  category: { id: number; name: string; slug: string };
  brand: { id: number; name: string } | null;
  tags: { id: number; name: string; slug: string }[];
  variants: AdminVariant[];
  images: ProductImageRow[];
};

function variantOptions(conn: Conn, variantIds: number[]) {
  if (variantIds.length === 0) return new Map<number, VariantOption[]>();
  const rows = conn
    .select({
      variantId: variantOptionValues.variantId,
      attributeId: attributes.id,
      attributeName: attributes.name,
      attributeKind: attributes.kind,
      attributeSort: attributes.sortOrder,
      valueId: attributeValues.id,
      value: attributeValues.value,
      colorHex: attributeValues.colorHex,
    })
    .from(variantOptionValues)
    .innerJoin(attributeValues, eq(attributeValues.id, variantOptionValues.attributeValueId))
    .innerJoin(attributes, eq(attributes.id, attributeValues.attributeId))
    .where(inArray(variantOptionValues.variantId, variantIds))
    .orderBy(asc(attributes.sortOrder), asc(attributes.id))
    .all();
  const map = new Map<number, VariantOption[]>();
  for (const { variantId, attributeSort: _s, ...opt } of rows) {
    const list = map.get(variantId) ?? [];
    list.push(opt);
    map.set(variantId, list);
  }
  return map;
}

/** Full product for the admin editor. Deleted products are 404. */
export function getProduct(conn: Conn, id: number): AdminProduct {
  const row = conn
    .select({ product: products, category: { id: categories.id, name: categories.name, slug: categories.slug } })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(and(eq(products.id, id), isNull(products.deletedAt)))
    .get();
  if (!row) throw notFound("That product doesn't exist.");
  const brand = row.product.brandId
    ? (conn.select({ id: brands.id, name: brands.name }).from(brands).where(eq(brands.id, row.product.brandId)).get() ?? null)
    : null;
  const tagRows = conn
    .select({ id: tags.id, name: tags.name, slug: tags.slug })
    .from(productTags)
    .innerJoin(tags, eq(tags.id, productTags.tagId))
    .where(eq(productTags.productId, id))
    .orderBy(asc(tags.name))
    .all();
  const variants = conn
    .select()
    .from(productVariants)
    .where(eq(productVariants.productId, id))
    .orderBy(desc(productVariants.isActive), asc(productVariants.sortOrder), asc(productVariants.id))
    .all();
  const options = variantOptions(
    conn,
    variants.map((v) => v.id),
  );
  return {
    ...row.product,
    category: row.category,
    brand,
    tags: tagRows,
    variants: variants.map((v) => {
      const opts = options.get(v.id) ?? [];
      return { ...v, optionValueIds: opts.map((o) => o.valueId), options: opts };
    }),
    images: listProductImages(conn, id),
  };
}

/** Admin product list: search by name or SKU, filter by status/category/brand. */
export function listProducts(conn: Conn, query: z.output<typeof productListQuerySchema>) {
  const qPattern = query.q?.trim() ? likePattern(query.q.trim()) : null;
  const where = and(
    isNull(products.deletedAt),
    query.status ? eq(products.status, query.status) : undefined,
    query.categoryId
      ? or(
          eq(products.categoryId, query.categoryId),
          inArray(
            products.categoryId,
            conn.select({ id: categories.id }).from(categories).where(eq(categories.parentId, query.categoryId)),
          ),
        )
      : undefined,
    query.brandId ? eq(products.brandId, query.brandId) : undefined,
    query.tagId
      ? inArray(products.id, conn.select({ id: productTags.productId }).from(productTags).where(eq(productTags.tagId, query.tagId)))
      : undefined,
    qPattern
      ? or(
          sql`${products.name} like ${qPattern} escape '\\'`,
          exists(
            conn
              .select({ one: sql`1` })
              .from(productVariants)
              .where(and(eq(productVariants.productId, products.id), sql`${productVariants.sku} like ${qPattern} escape '\\'`)),
          ),
        )
      : undefined,
  );
  const items = conn
    .select({
      id: products.id,
      name: products.name,
      slug: products.slug,
      status: products.status,
      isFeatured: products.isFeatured,
      price: products.price,
      salePrice: products.salePrice,
      minPrice: products.minPrice,
      totalStock: products.totalStock,
      categoryId: products.categoryId,
      categoryName: categories.name,
      parentCategoryName: sql<string | null>`(select parent.name from ${categories} as parent where parent.id = ${categories}.parent_id)`,
      // The first active variant's SKU stands for the product in the admin list.
      sku: sql<string | null>`(select ${productVariants.sku} from ${productVariants} where ${productVariants.productId} = ${products.id} and ${productVariants.isActive} = 1 order by ${productVariants.id} limit 1)`,
      variantCount: sql<number>`(select count(*) from ${productVariants} where ${productVariants.productId} = ${products.id} and ${productVariants.isActive} = 1)`.mapWith(Number),
      updatedAt: products.updatedAt,
      thumbKey: sql<string | null>`(select ${productImages.storageKey} from ${productImages} where ${productImages.productId} = ${products.id} and ${productImages.status} = 'ready' order by ${productImages.sortOrder}, ${productImages.id} limit 1)`,
    })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(where)
    .orderBy(desc(products.updatedAt), desc(products.id))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize)
    .all();
  const total = conn.select({ n: count() }).from(products).where(where).get()?.n ?? 0;
  return { items, total, page: query.page, pageSize: query.pageSize };
}

// ── Validation shared by create and update ──────────────────────────────────

type Fields = Record<string, string[]>;
const add = (fields: Fields, key: string, msg: string) => (fields[key] ??= []).push(msg);

interface Pricing {
  price: number;
  salePrice: number | null;
  saleStartsAt: number | null;
  saleEndsAt: number | null;
}

function checkPricing(p: Pricing, fields: Fields) {
  if (p.salePrice !== null && p.salePrice >= p.price) add(fields, "salePrice", "The sale price must be lower than the price.");
  if ((p.saleStartsAt !== null || p.saleEndsAt !== null) && p.salePrice === null) {
    add(fields, "salePrice", "Enter a sale price for the sale dates.");
  }
  if (p.saleStartsAt !== null && p.saleEndsAt !== null && p.saleEndsAt <= p.saleStartsAt) {
    add(fields, "saleEndsAt", "The sale must end after it starts.");
  }
}

function checkReferences(
  conn: Conn,
  input: { categoryId?: number; brandId?: number | null; sizeGuideId?: number | null; tagIds?: number[] },
  fields: Fields,
) {
  if (input.categoryId !== undefined) {
    const ok = conn.select({ id: categories.id }).from(categories).where(eq(categories.id, input.categoryId)).get();
    if (!ok) add(fields, "categoryId", "Choose a category.");
  }
  if (input.brandId) {
    const ok = conn.select({ id: brands.id }).from(brands).where(eq(brands.id, input.brandId)).get();
    if (!ok) add(fields, "brandId", "That brand doesn't exist.");
  }
  if (input.sizeGuideId) {
    const ok = conn.select({ id: sizeGuides.id }).from(sizeGuides).where(eq(sizeGuides.id, input.sizeGuideId)).get();
    if (!ok) add(fields, "sizeGuideId", "That size guide doesn't exist.");
  }
  if (input.tagIds?.length) {
    const unique = [...new Set(input.tagIds)];
    const found = conn.select({ id: tags.id }).from(tags).where(inArray(tags.id, unique)).all();
    if (found.length !== unique.length) add(fields, "tagIds", "One or more tags don't exist.");
  }
}

/**
 * Variant rules: SKUs unique (in the list and in the whole store), option values exist,
 * at most one value per attribute, every variant uses the same attributes, no two
 * variants with the same options, sale price below the price, at least one active.
 */
function checkVariants(conn: Conn, basePrice: number, variants: VariantInput[], fields: Fields) {
  const seenSku = new Map<string, number>();
  variants.forEach((v, i) => {
    const prev = seenSku.get(v.sku);
    if (prev !== undefined) add(fields, `variants.${i}.sku`, `The same SKU is used on variant ${prev + 1}.`);
    else seenSku.set(v.sku, i);
  });

  // Variants being edited in this request may keep (or swap) their own SKUs.
  const ownIds = variants.flatMap((v) => (v.id !== undefined ? [v.id] : []));
  const skus = [...seenSku.keys()];
  if (skus.length) {
    const taken = conn
      .select({ sku: productVariants.sku })
      .from(productVariants)
      .where(and(inArray(productVariants.sku, skus), ownIds.length ? notInArray(productVariants.id, ownIds) : undefined))
      .all();
    for (const { sku } of taken) {
      add(fields, `variants.${seenSku.get(sku)}.sku`, `SKU ${sku} is already used by another product.`);
    }
  }

  const allValueIds = [...new Set(variants.flatMap((v) => v.optionValueIds))];
  const values = allValueIds.length
    ? conn
        .select({ id: attributeValues.id, attributeId: attributeValues.attributeId })
        .from(attributeValues)
        .where(inArray(attributeValues.id, allValueIds))
        .all()
    : [];
  const attrOf = new Map(values.map((v) => [v.id, v.attributeId]));

  let attrSignature: string | null = null;
  const seenCombo = new Map<string, number>();
  variants.forEach((v, i) => {
    const key = `variants.${i}`;
    const missing = v.optionValueIds.filter((id) => !attrOf.has(id));
    if (missing.length) {
      add(fields, `${key}.optionValueIds`, "One or more options don't exist.");
      return;
    }
    const attrs = v.optionValueIds.map((id) => attrOf.get(id)!);
    if (new Set(attrs).size !== attrs.length) {
      add(fields, `${key}.optionValueIds`, "Pick only one value per option (e.g. one size).");
      return;
    }
    if (variants.length > 1 && v.optionValueIds.length === 0) {
      add(fields, `${key}.optionValueIds`, "Pick the size/colour for each variant.");
      return;
    }
    const signature = [...attrs].sort((a, b) => a - b).join(",");
    if (attrSignature === null) attrSignature = signature;
    else if (signature !== attrSignature) {
      add(fields, `${key}.optionValueIds`, "Every variant must use the same options (e.g. all have size and colour).");
    }
    const combo = [...v.optionValueIds].sort((a, b) => a - b).join(",");
    const prev = seenCombo.get(combo);
    if (prev !== undefined) add(fields, `${key}.optionValueIds`, `Variant ${prev + 1} already has these options.`);
    else seenCombo.set(combo, i);

    const effective = v.price ?? basePrice;
    if (v.salePrice != null && v.salePrice >= effective) {
      add(fields, `${key}.salePrice`, "The sale price must be lower than the price.");
    }
  });

  if (!variants.some((v) => v.isActive !== false)) add(fields, "variants", "Keep at least one variant switched on.");
}

function throwIfInvalid(fields: Fields) {
  if (Object.keys(fields).length === 0) return;
  const skuTaken = Object.values(fields).flat().some((m) => m.includes("already used by another product"));
  if (skuTaken) throw conflict("SKU_TAKEN", "A SKU is already used by another product.", fields);
  throw validationError(fields);
}

// ── Writing ─────────────────────────────────────────────────────────────────

function writeOptions(tx: Conn, variantId: number, optionValueIds: number[]) {
  tx.delete(variantOptionValues).where(eq(variantOptionValues.variantId, variantId)).run();
  if (optionValueIds.length) {
    tx.insert(variantOptionValues).values(optionValueIds.map((attributeValueId) => ({ variantId, attributeValueId }))).run();
  }
}

function writeTags(tx: Conn, productId: number, tagIds: number[]) {
  tx.delete(productTags).where(eq(productTags.productId, productId)).run();
  const unique = [...new Set(tagIds)];
  if (unique.length) tx.insert(productTags).values(unique.map((tagId) => ({ productId, tagId }))).run();
}

function insertVariant(tx: Conn, productId: number, v: VariantInput, sortOrder: number, actorId: string, now: number) {
  const row = tx
    .insert(productVariants)
    .values({
      productId,
      sku: v.sku,
      price: v.price ?? null,
      salePrice: v.salePrice ?? null,
      stock: 0,
      weightGrams: v.weightGrams ?? null,
      isActive: v.isActive ?? true,
      sortOrder,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: productVariants.id })
    .get();
  writeOptions(tx, row.id, v.optionValueIds);
  // Opening stock is logged like any other stock change.
  if (v.stock) changeStock(tx, { variantId: row.id, delta: v.stock, reason: "initial", actorUserId: actorId, now });
  return row.id;
}

/** The first active variant is the one preselected on the product page. */
function setDefaultVariant(tx: Conn, productId: number) {
  const first = tx
    .select({ id: productVariants.id })
    .from(productVariants)
    .where(and(eq(productVariants.productId, productId), eq(productVariants.isActive, true)))
    .orderBy(asc(productVariants.sortOrder), asc(productVariants.id))
    .get();
  tx.update(productVariants).set({ isDefault: false }).where(eq(productVariants.productId, productId)).run();
  if (first) tx.update(productVariants).set({ isDefault: true }).where(eq(productVariants.id, first.id)).run();
}

export function createProduct(db: DB, actor: Actor, input: ProductInput, meta: Meta = {}): AdminProduct {
  return db.transaction((tx) => {
    const fields: Fields = {};
    checkPricing(
      { price: input.price, salePrice: input.salePrice ?? null, saleStartsAt: input.saleStartsAt ?? null, saleEndsAt: input.saleEndsAt ?? null },
      fields,
    );
    checkReferences(tx, input, fields);
    checkVariants(tx, input.price, input.variants, fields);
    throwIfInvalid(fields);

    const now = Date.now();
    const slug = resolveSlug(tx, products, { explicit: input.slug, name: input.name, fallback: "product" });
    const product = tx
      .insert(products)
      .values({
        name: input.name,
        slug,
        descriptionHtml: sanitizeRichText(input.descriptionHtml ?? ""),
        specifications: input.specifications ?? [],
        categoryId: input.categoryId,
        brandId: input.brandId ?? null,
        sizeGuideId: input.sizeGuideId ?? null,
        price: input.price,
        salePrice: input.salePrice ?? null,
        saleStartsAt: input.saleStartsAt ?? null,
        saleEndsAt: input.saleEndsAt ?? null,
        weightGrams: input.weightGrams ?? null,
        status: input.status ?? "draft",
        isFeatured: input.isFeatured ?? false,
        gstPercent: input.gstPercent ?? null,
        codDisabled: input.codDisabled ?? false,
        metaTitle: input.metaTitle ?? null,
        metaDescription: input.metaDescription ?? null,
        minPrice: input.price,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: products.id })
      .get();

    input.variants.forEach((v, i) => insertVariant(tx, product.id, v, i, actor.id, now));
    setDefaultVariant(tx, product.id);
    writeTags(tx, product.id, input.tagIds ?? []);
    refreshProductTotals(tx, product.id, now);
    syncProductFts(tx, product.id);

    logActivity(tx, actor, {
      action: "product.create",
      entityType: "product",
      entityId: String(product.id),
      meta: { name: input.name, variants: input.variants.length },
      ipAddress: meta.ipAddress,
    });
    return getProduct(tx, product.id);
  });
}

export function updateProduct(db: DB, actor: Actor, id: number, input: ProductUpdate, meta: Meta = {}): AdminProduct {
  return db.transaction((tx) => {
    const current = tx.select().from(products).where(and(eq(products.id, id), isNull(products.deletedAt))).get();
    if (!current) throw notFound("That product doesn't exist.");

    const pick = <K extends keyof ProductUpdate & keyof ProductRow>(k: K) =>
      (input[k] === undefined ? current[k] : input[k]) as ProductRow[K];
    const price = pick("price");
    const fields: Fields = {};
    checkPricing(
      { price, salePrice: pick("salePrice"), saleStartsAt: pick("saleStartsAt"), saleEndsAt: pick("saleEndsAt") },
      fields,
    );
    checkReferences(tx, input, fields);

    const existing = tx.select().from(productVariants).where(eq(productVariants.productId, id)).all();
    const existingIds = new Set(existing.map((v) => v.id));
    if (input.variants) {
      input.variants.forEach((v, i) => {
        if (v.id !== undefined && !existingIds.has(v.id)) add(fields, `variants.${i}.id`, "This variant belongs to another product.");
      });
      checkVariants(tx, price, input.variants, fields);
    } else if (input.price !== undefined) {
      // A lower product price must still sit above any variant sale price that uses it.
      for (const v of existing) {
        if (v.isActive && v.price === null && v.salePrice !== null && v.salePrice >= price) {
          add(fields, "price", `Variant ${v.sku} has a sale price of this amount or more. Change it first.`);
        }
      }
    }
    throwIfInvalid(fields);

    const now = Date.now();
    const slug =
      input.slug !== undefined && input.slug !== current.slug
        ? resolveSlug(tx, products, { explicit: input.slug, name: current.name, excludeId: id })
        : current.slug;

    tx.update(products)
      .set({
        name: pick("name"),
        slug,
        descriptionHtml: input.descriptionHtml === undefined ? current.descriptionHtml : sanitizeRichText(input.descriptionHtml),
        specifications: pick("specifications"),
        categoryId: pick("categoryId"),
        brandId: pick("brandId"),
        sizeGuideId: pick("sizeGuideId"),
        price,
        salePrice: pick("salePrice"),
        saleStartsAt: pick("saleStartsAt"),
        saleEndsAt: pick("saleEndsAt"),
        weightGrams: pick("weightGrams"),
        status: pick("status"),
        isFeatured: pick("isFeatured"),
        gstPercent: pick("gstPercent"),
        codDisabled: pick("codDisabled"),
        metaTitle: pick("metaTitle"),
        metaDescription: pick("metaDescription"),
        updatedAt: now,
      })
      .where(eq(products.id, id))
      .run();

    if (input.variants) {
      // Free the SKUs first so variants can swap SKUs without hitting the unique index.
      const keptIds = input.variants.flatMap((v) => (v.id !== undefined ? [v.id] : []));
      for (const vid of keptIds) {
        tx.update(productVariants).set({ sku: sql`'~tmp-' || ${productVariants.id}` }).where(eq(productVariants.id, vid)).run();
      }
      const activeIds = [...keptIds];
      input.variants.forEach((v, i) => {
        if (v.id === undefined) {
          activeIds.push(insertVariant(tx, id, v, i, actor.id, now));
          return;
        }
        // Stock on existing variants changes only through stock adjustments (logged).
        tx.update(productVariants)
          .set({
            sku: v.sku,
            price: v.price ?? null,
            salePrice: v.salePrice ?? null,
            weightGrams: v.weightGrams ?? null,
            isActive: v.isActive ?? true,
            sortOrder: i,
            updatedAt: now,
          })
          .where(eq(productVariants.id, v.id))
          .run();
        writeOptions(tx, v.id, v.optionValueIds);
      });
      // Variants left out are switched off, not deleted: orders and stock history point at them.
      tx.update(productVariants)
        .set({ isActive: false, updatedAt: now })
        .where(and(eq(productVariants.productId, id), notInArray(productVariants.id, activeIds)))
        .run();
      setDefaultVariant(tx, id);
    }
    if (input.tagIds) writeTags(tx, id, input.tagIds);
    refreshProductTotals(tx, id, now);
    syncProductFts(tx, id);

    logActivity(tx, actor, {
      action: "product.update",
      entityType: "product",
      entityId: String(id),
      meta: { name: pick("name"), changes: Object.keys(input) },
      ipAddress: meta.ipAddress,
    });
    return getProduct(tx, id);
  });
}

/** Unique SKU for a copy: ABC-M → ABC-M-COPY, ABC-M-COPY-2, … */
function copySku(tx: Conn, sku: string): string {
  for (let n = 1; ; n++) {
    const candidate = `${sku.slice(0, 32)}-COPY${n === 1 ? "" : `-${n}`}`;
    if (!tx.select({ id: productVariants.id }).from(productVariants).where(eq(productVariants.sku, candidate)).get()) return candidate;
  }
}

/** FR-A2.1: copy a product as a draft, with new SKUs and zero stock. */
export function duplicateProduct(db: DB, actor: Actor, id: number, meta: Meta = {}): AdminProduct {
  return db.transaction((tx) => {
    const source = getProduct(tx, id);
    const now = Date.now();
    const name = `${source.name} (copy)`.slice(0, 150);
    const slug = resolveSlug(tx, products, { name, fallback: "product" });
    const {
      id: _id,
      category: _c,
      brand: _b,
      tags: sourceTags,
      variants,
      images: _images,
      slug: _s,
      name: _n,
      totalStock: _t,
      soldCount: _sc,
      ratingAvg: _ra,
      ratingCount: _rc,
      ...rest
    } = source;
    const copy = tx
      .insert(products)
      .values({ ...rest, name, slug, status: "draft", isFeatured: false, deletedAt: null, createdAt: now, updatedAt: now })
      .returning({ id: products.id })
      .get();
    variants.forEach((v, i) => {
      const row = tx
        .insert(productVariants)
        .values({
          productId: copy.id,
          sku: copySku(tx, v.sku),
          price: v.price,
          salePrice: v.salePrice,
          stock: 0,
          weightGrams: v.weightGrams,
          isActive: v.isActive,
          sortOrder: i,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: productVariants.id })
        .get();
      writeOptions(tx, row.id, v.optionValueIds);
    });
    setDefaultVariant(tx, copy.id);
    writeTags(
      tx,
      copy.id,
      sourceTags.map((t) => t.id),
    );
    refreshProductTotals(tx, copy.id, now);
    syncProductFts(tx, copy.id);
    logActivity(tx, actor, {
      action: "product.duplicate",
      entityType: "product",
      entityId: String(copy.id),
      meta: { from: id, name },
      ipAddress: meta.ipAddress,
    });
    return getProduct(tx, copy.id);
  });
}

/**
 * Soft delete: the row stays for order history but disappears everywhere else. Its slug
 * and SKUs get a "deleted" suffix so they can be used again by a new product.
 */
export function deleteProduct(db: DB, actor: Actor, id: number, meta: Meta = {}): void {
  db.transaction((tx) => {
    const current = tx.select().from(products).where(and(eq(products.id, id), isNull(products.deletedAt))).get();
    if (!current) throw notFound("That product doesn't exist.");
    const now = Date.now();
    const skus = tx.select({ sku: productVariants.sku }).from(productVariants).where(eq(productVariants.productId, id)).all();
    tx.update(products)
      .set({ deletedAt: now, status: "hidden", isFeatured: false, slug: `${current.slug}~deleted-${id}`, updatedAt: now })
      .where(eq(products.id, id))
      .run();
    tx.update(productVariants)
      .set({ sku: sql`${productVariants.sku} || '~deleted-' || ${productVariants.id}`, isActive: false, updatedAt: now })
      .where(eq(productVariants.productId, id))
      .run();
    removeProductFts(tx, id);
    logActivity(tx, actor, {
      action: "product.delete",
      entityType: "product",
      entityId: String(id),
      meta: { name: current.name, slug: current.slug, skus: skus.map((s) => s.sku) },
      ipAddress: meta.ipAddress,
    });
  });
}
