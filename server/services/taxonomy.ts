import { and, asc, count, eq, inArray, isNotNull, isNull, sql, getTableColumns } from "drizzle-orm";
import type { z } from "zod";
import {
  RESERVED_CATEGORY_SLUGS,
  type attributeInputSchema,
  type attributeUpdateSchema,
  type attributeValueInputSchema,
  type attributeValueUpdateSchema,
  type brandInputSchema,
  type brandUpdateSchema,
  type categoryInputSchema,
  type categoryReorderSchema,
  type categoryUpdateSchema,
  type tagInputSchema,
  type tagUpdateSchema,
} from "@/shared/catalog";
import type { Conn, DB } from "../db/client";
import { attributes, attributeValues, brands, categories, products, productTags, productVariants, tags, variantOptionValues } from "../db/schema";
import { AppError, conflict, notFound, validationError } from "../lib/errors";
import { logActivity, type Actor } from "./activity-log";
import { syncBrandProductsFts, syncCategoryProductsFts, syncTagProductsFts } from "./search";
import { checkSizeGuideId } from "./size-guides";
import { resolveSlug } from "./slugs";

// Taxonomy management (FR-A2.6): categories (one sub-level, FR-2.1), brands,
// attributes + values (size, colour; FR-4.3) and tags. Admin only; every change is
// written to the activity log (FR-A8.2).

export interface Meta {
  ipAddress?: string | null;
}

type In<S extends z.ZodType> = z.output<S>;

const tooDeep = (msg: string) => new AppError(422, "CATEGORY_TOO_DEEP", msg, { parentId: [msg] });

// ── Categories ──────────────────────────────────────────────────────────────

export type CategoryRow = typeof categories.$inferSelect & { productCount: number };
export type CategoryTreeNode = CategoryRow & { children: CategoryRow[] };

/** Top-level categories with their sub-categories, in display order. */
export function listCategoryTree(db: Conn): CategoryTreeNode[] {
  const counts = new Map(
    db
      .select({ categoryId: products.categoryId, n: count() })
      .from(products)
      .where(isNull(products.deletedAt))
      .groupBy(products.categoryId)
      .all()
      .map((r) => [r.categoryId, r.n]),
  );
  const rows = db
    .select()
    .from(categories)
    .orderBy(asc(categories.sortOrder), asc(categories.name))
    .all()
    .map((c) => ({ ...c, productCount: counts.get(c.id) ?? 0 }));
  return rows
    .filter((c) => c.parentId === null)
    .map((parent) => ({ ...parent, children: rows.filter((c) => c.parentId === parent.id) }));
}

function getCategory(db: Conn, id: number) {
  const row = db.select().from(categories).where(eq(categories.id, id)).get();
  if (!row) throw notFound("That category doesn't exist.");
  return row;
}

function checkParent(db: Conn, parentId: number, selfId?: number) {
  if (parentId === selfId) throw tooDeep("A category can't be inside itself.");
  const parent = db.select().from(categories).where(eq(categories.id, parentId)).get();
  if (!parent) throw tooDeep("The parent category doesn't exist.");
  if (parent.parentId !== null) {
    throw tooDeep("Sub-categories can't have their own sub-categories. Pick a main category as the parent.");
  }
  if (selfId !== undefined) {
    const hasChildren = db.select({ id: categories.id }).from(categories).where(eq(categories.parentId, selfId)).get();
    if (hasChildren) throw tooDeep("This category has sub-categories, so it can't become a sub-category itself.");
  }
}

export function createCategory(db: DB, actor: Actor, input: In<typeof categoryInputSchema>, meta: Meta = {}) {
  return db.transaction((tx) => {
    if (input.parentId) checkParent(tx, input.parentId);
    checkSizeGuideId(tx, input.sizeGuideId);
    const now = Date.now();
    const slug = resolveSlug(tx, categories, {
      explicit: input.slug,
      name: input.name,
      reserved: RESERVED_CATEGORY_SLUGS,
      fallback: "category",
    });
    const row = tx
      .insert(categories)
      .values({
        name: input.name,
        slug,
        parentId: input.parentId ?? null,
        sizeGuideId: input.sizeGuideId ?? null,
        sortOrder: input.sortOrder ?? 0,
        isActive: input.isActive ?? true,
        metaTitle: input.metaTitle ?? null,
        metaDescription: input.metaDescription ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();
    logActivity(tx, actor, {
      action: "category.create",
      entityType: "category",
      entityId: String(row.id),
      meta: { name: row.name, slug: row.slug, parentId: row.parentId },
      ipAddress: meta.ipAddress,
    });
    return row;
  });
}

export function updateCategory(db: DB, actor: Actor, id: number, input: In<typeof categoryUpdateSchema>, meta: Meta = {}) {
  return db.transaction((tx) => {
    const current = getCategory(tx, id);
    if (input.parentId) checkParent(tx, input.parentId, id);
    checkSizeGuideId(tx, input.sizeGuideId);
    const slug =
      input.slug !== undefined && input.slug !== current.slug
        ? resolveSlug(tx, categories, { explicit: input.slug, name: current.name, excludeId: id, reserved: RESERVED_CATEGORY_SLUGS })
        : current.slug;
    const row = tx
      .update(categories)
      .set({
        name: input.name ?? current.name,
        slug,
        parentId: input.parentId === undefined ? current.parentId : input.parentId,
        sizeGuideId: input.sizeGuideId === undefined ? current.sizeGuideId : input.sizeGuideId,
        sortOrder: input.sortOrder ?? current.sortOrder,
        isActive: input.isActive ?? current.isActive,
        metaTitle: input.metaTitle === undefined ? current.metaTitle : input.metaTitle,
        metaDescription: input.metaDescription === undefined ? current.metaDescription : input.metaDescription,
        updatedAt: Date.now(),
      })
      .where(eq(categories.id, id))
      .returning()
      .get()!;
    syncCategoryProductsFts(tx, id);
    logActivity(tx, actor, {
      action: "category.update",
      entityType: "category",
      entityId: String(id),
      meta: { changes: Object.keys(input) },
      ipAddress: meta.ipAddress,
    });
    return row;
  });
}

/**
 * Reorder categories and/or move sub-categories across parents in one atomic transaction.
 * Enforces the one-sub-level nesting rule (FR-2.1) on the resulting tree.
 */
export function reorderCategories(db: DB, actor: Actor, input: In<typeof categoryReorderSchema>, meta: Meta = {}): CategoryTreeNode[] {
  return db.transaction((tx) => {
    const existing = tx.select({ id: categories.id, parentId: categories.parentId }).from(categories).all();
    const existingIds = new Set(existing.map((c) => c.id));
    const seen = new Set<number>();
    const nextParent = new Map<number, number | null>(existing.map((c) => [c.id, c.parentId]));

    for (const item of input.items) {
      if (!existingIds.has(item.id)) throw notFound("One of those categories doesn't exist.");
      if (seen.has(item.id)) throw new AppError(422, "DUPLICATE_CATEGORY", "Duplicate category in reorder list.");
      seen.add(item.id);
      if (item.parentId === item.id) throw tooDeep("A category can't be inside itself.");
      if (item.parentId !== null && !existingIds.has(item.parentId)) throw tooDeep("The parent category doesn't exist.");
      nextParent.set(item.id, item.parentId);
    }

    for (const [catId, pId] of nextParent) {
      if (pId === null) continue;
      if (nextParent.get(pId) !== null) {
        throw tooDeep("Sub-categories can't have their own sub-categories. Move them into a main category instead.");
      }
      if (pId === catId) throw tooDeep("A category can't be inside itself.");
    }

    const prevParent = new Map<number, number | null>(existing.map((c) => [c.id, c.parentId]));
    const now = Date.now();
    for (const item of input.items) {
      tx.update(categories)
        .set({ parentId: item.parentId, sortOrder: item.sortOrder, updatedAt: now })
        .where(eq(categories.id, item.id))
        .run();
    }
    for (const item of input.items) {
      if (item.parentId !== prevParent.get(item.id)) {
        syncCategoryProductsFts(tx, item.id);
      }
    }
    logActivity(tx, actor, {
      action: "category.reorder",
      entityType: "category",
      meta: { count: input.items.length },
      ipAddress: meta.ipAddress,
    });
    return listCategoryTree(tx);
  });
}

export function deleteCategory(db: DB, actor: Actor, id: number, meta: Meta = {}) {
  db.transaction((tx) => {
    const current = getCategory(tx, id);
    const child = tx.select({ id: categories.id }).from(categories).where(eq(categories.parentId, id)).get();
    if (child) throw conflict("CATEGORY_HAS_CHILDREN", "Delete or move its sub-categories first.");
    const used = tx
      .select({ live: sql<number>`sum(case when ${products.deletedAt} is null then 1 else 0 end)`.mapWith(Number), all: count() })
      .from(products)
      .where(eq(products.categoryId, id))
      .get();
    if (used && used.all > 0) {
      throw conflict(
        "CATEGORY_IN_USE",
        used.live > 0
          ? `This category has ${used.live} product(s). Move them to another category first.`
          : "Deleted products from this category are kept for order history. Hide the category instead.",
      );
    }
    tx.delete(categories).where(eq(categories.id, id)).run();
    logActivity(tx, actor, {
      action: "category.delete",
      entityType: "category",
      entityId: String(id),
      meta: { name: current.name, slug: current.slug },
      ipAddress: meta.ipAddress,
    });
  });
}

// ── Brands ──────────────────────────────────────────────────────────────────

export function listBrands(db: Conn) {
  return db.select().from(brands).orderBy(asc(brands.name)).all();
}

/** Brands with how many live products each has (admin Brands page). */
export function listBrandsWithCounts(db: Conn) {
  return db
    .select({ ...getTableColumns(brands), productCount: sql<number>`count(${products.id})`.mapWith(Number) })
    .from(brands)
    .leftJoin(products, and(eq(products.brandId, brands.id), isNull(products.deletedAt)))
    .groupBy(brands.id)
    .orderBy(asc(brands.name))
    .all();
}
export type BrandWithCount = ReturnType<typeof listBrandsWithCounts>[number];

/** Two brands (or tags) called "Winter" can't be told apart in pickers, filters or a CSV import. */
function assertNameFree(tx: Conn, table: typeof brands | typeof tags, name: string, message: string, excludeId?: number) {
  const wanted = name.trim().replace(/\s+/g, " ").toLowerCase();
  const taken = tx
    .select({ id: table.id, name: table.name })
    .from(table)
    .all()
    .some((r) => r.id !== excludeId && r.name.trim().replace(/\s+/g, " ").toLowerCase() === wanted);
  if (taken) throw validationError({ name: [message] });
}

function getBrand(db: Conn, id: number) {
  const row = db.select().from(brands).where(eq(brands.id, id)).get();
  if (!row) throw notFound("That brand doesn't exist.");
  return row;
}

export function createBrand(db: DB, actor: Actor, input: In<typeof brandInputSchema>, meta: Meta = {}) {
  return db.transaction((tx) => {
    const now = Date.now();
    assertNameFree(tx, brands, input.name, "A brand with this name already exists.");
    const slug = resolveSlug(tx, brands, { explicit: input.slug, name: input.name, fallback: "brand" });
    const row = tx.insert(brands).values({ name: input.name, slug, createdAt: now, updatedAt: now }).returning().get();
    logActivity(tx, actor, { action: "brand.create", entityType: "brand", entityId: String(row.id), meta: { name: row.name }, ipAddress: meta.ipAddress });
    return row;
  });
}

export function updateBrand(db: DB, actor: Actor, id: number, input: In<typeof brandUpdateSchema>, meta: Meta = {}) {
  return db.transaction((tx) => {
    const current = getBrand(tx, id);
    if (input.name !== undefined) assertNameFree(tx, brands, input.name, "A brand with this name already exists.", id);
    const slug =
      input.slug !== undefined && input.slug !== current.slug
        ? resolveSlug(tx, brands, { explicit: input.slug, name: current.name, excludeId: id })
        : current.slug;
    const row = tx
      .update(brands)
      .set({ name: input.name ?? current.name, slug, updatedAt: Date.now() })
      .where(eq(brands.id, id))
      .returning()
      .get()!;
    syncBrandProductsFts(tx, id);
    logActivity(tx, actor, { action: "brand.update", entityType: "brand", entityId: String(id), meta: { changes: Object.keys(input) }, ipAddress: meta.ipAddress });
    return row;
  });
}

export function deleteBrand(db: DB, actor: Actor, id: number, meta: Meta = {}) {
  db.transaction((tx) => {
    const current = getBrand(tx, id);
    const live = tx
      .select({ n: count() })
      .from(products)
      .where(and(eq(products.brandId, id), isNull(products.deletedAt)))
      .get();
    if (live && live.n > 0) {
      throw conflict("BRAND_IN_USE", `${live.n} product(s) use this brand. Change their brand first.`);
    }
    // Deleted products keep their history but lose the brand link.
    tx.update(products).set({ brandId: null }).where(and(eq(products.brandId, id), isNotNull(products.deletedAt))).run();
    tx.delete(brands).where(eq(brands.id, id)).run();
    logActivity(tx, actor, { action: "brand.delete", entityType: "brand", entityId: String(id), meta: { name: current.name }, ipAddress: meta.ipAddress });
  });
}

// ── Tags ────────────────────────────────────────────────────────────────────

export function listTags(db: Conn) {
  return db.select().from(tags).orderBy(asc(tags.name)).all();
}

/** Tags with how many live products carry each (admin Tags page). */
export function listTagsWithCounts(db: Conn) {
  return db
    .select({ id: tags.id, name: tags.name, slug: tags.slug, createdAt: tags.createdAt, productCount: sql<number>`count(${products.id})`.mapWith(Number) })
    .from(tags)
    .leftJoin(productTags, eq(productTags.tagId, tags.id))
    .leftJoin(products, and(eq(products.id, productTags.productId), isNull(products.deletedAt)))
    .groupBy(tags.id)
    .orderBy(asc(tags.name))
    .all();
}
export type TagWithCount = ReturnType<typeof listTagsWithCounts>[number];

function getTag(db: Conn, id: number) {
  const row = db.select().from(tags).where(eq(tags.id, id)).get();
  if (!row) throw notFound("That tag doesn't exist.");
  return row;
}

export function createTag(db: DB, actor: Actor, input: In<typeof tagInputSchema>, meta: Meta = {}) {
  return db.transaction((tx) => {
    const now = Date.now();
    assertNameFree(tx, tags, input.name, "A tag with this name already exists.");
    const slug = resolveSlug(tx, tags, { explicit: input.slug, name: input.name, fallback: "tag" });
    const row = tx.insert(tags).values({ name: input.name, slug, createdAt: now, updatedAt: now }).returning().get();
    logActivity(tx, actor, { action: "tag.create", entityType: "tag", entityId: String(row.id), meta: { name: row.name }, ipAddress: meta.ipAddress });
    return row;
  });
}

export function updateTag(db: DB, actor: Actor, id: number, input: In<typeof tagUpdateSchema>, meta: Meta = {}) {
  return db.transaction((tx) => {
    const current = getTag(tx, id);
    if (input.name !== undefined) assertNameFree(tx, tags, input.name, "A tag with this name already exists.", id);
    const slug =
      input.slug !== undefined && input.slug !== current.slug
        ? resolveSlug(tx, tags, { explicit: input.slug, name: current.name, excludeId: id })
        : current.slug;
    const row = tx.update(tags).set({ name: input.name ?? current.name, slug, updatedAt: Date.now() }).where(eq(tags.id, id)).returning().get()!;
    const taggedProductIds = tx
      .select({ productId: productTags.productId })
      .from(productTags)
      .where(eq(productTags.tagId, id))
      .all()
      .map((r) => r.productId);
    syncTagProductsFts(tx, taggedProductIds);
    logActivity(tx, actor, { action: "tag.update", entityType: "tag", entityId: String(id), meta: { changes: Object.keys(input) }, ipAddress: meta.ipAddress });
    return row;
  });
}

/** Removing a tag just untags its products. */
export function deleteTag(db: DB, actor: Actor, id: number, meta: Meta = {}) {
  db.transaction((tx) => {
    const current = getTag(tx, id);
    const taggedProductIds = tx
      .select({ productId: productTags.productId })
      .from(productTags)
      .where(eq(productTags.tagId, id))
      .all()
      .map((r) => r.productId);
    tx.delete(tags).where(eq(tags.id, id)).run();
    syncTagProductsFts(tx, taggedProductIds);
    logActivity(tx, actor, { action: "tag.delete", entityType: "tag", entityId: String(id), meta: { name: current.name }, ipAddress: meta.ipAddress });
  });
}

// ── Attributes and values ───────────────────────────────────────────────────

/** Usage counts skip deleted products (they only keep variants for order history). */
export type AttributeValueWithUsage = typeof attributeValues.$inferSelect & { productCount: number; variantCount: number };
export type AttributeWithValues = typeof attributes.$inferSelect & {
  values: AttributeValueWithUsage[];
  productCount: number;
  variantCount: number;
};

export function listAttributes(db: Conn): AttributeWithValues[] {
  const usage = new Map(
    db
      .select({
        valueId: variantOptionValues.attributeValueId,
        products: sql<number>`count(distinct ${productVariants.productId})`.mapWith(Number),
        variants: count(),
      })
      .from(variantOptionValues)
      .innerJoin(productVariants, eq(productVariants.id, variantOptionValues.variantId))
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(isNull(products.deletedAt))
      .groupBy(variantOptionValues.attributeValueId)
      .all()
      .map((r) => [r.valueId, r]),
  );
  const perAttribute = new Map(
    db
      .select({
        attributeId: attributeValues.attributeId,
        products: sql<number>`count(distinct ${productVariants.productId})`.mapWith(Number),
        variants: sql<number>`count(distinct ${productVariants.id})`.mapWith(Number),
      })
      .from(variantOptionValues)
      .innerJoin(attributeValues, eq(attributeValues.id, variantOptionValues.attributeValueId))
      .innerJoin(productVariants, eq(productVariants.id, variantOptionValues.variantId))
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(isNull(products.deletedAt))
      .groupBy(attributeValues.attributeId)
      .all()
      .map((r) => [r.attributeId, r]),
  );
  const values = db
    .select()
    .from(attributeValues)
    .orderBy(asc(attributeValues.sortOrder), asc(attributeValues.id))
    .all()
    .map((v) => ({ ...v, productCount: usage.get(v.id)?.products ?? 0, variantCount: usage.get(v.id)?.variants ?? 0 }));
  return db
    .select()
    .from(attributes)
    .orderBy(asc(attributes.sortOrder), asc(attributes.name))
    .all()
    .map((a) => ({
      ...a,
      values: values.filter((v) => v.attributeId === a.id),
      productCount: perAttribute.get(a.id)?.products ?? 0,
      variantCount: perAttribute.get(a.id)?.variants ?? 0,
    }));
}

/** Saves a new order for an option type's values; the list must hold exactly its values. */
export function reorderAttributeValues(db: DB, actor: Actor, attributeId: number, ids: number[], meta: Meta = {}) {
  return db.transaction((tx) => {
    getAttribute(tx, attributeId);
    const existing = tx
      .select({ id: attributeValues.id })
      .from(attributeValues)
      .where(eq(attributeValues.attributeId, attributeId))
      .all()
      .map((r) => r.id);
    if (existing.length !== ids.length || ids.some((id) => !existing.includes(id))) {
      throw new AppError(422, "VALIDATION_ERROR", "The values changed while you were sorting. Reload the page and try again.");
    }
    const now = Date.now();
    ids.forEach((id, sortOrder) => {
      tx.update(attributeValues).set({ sortOrder, updatedAt: now }).where(eq(attributeValues.id, id)).run();
    });
    logActivity(tx, actor, { action: "attribute_value.reorder", entityType: "attribute", entityId: String(attributeId), meta: { ids }, ipAddress: meta.ipAddress });
    return listAttributes(tx).find((a) => a.id === attributeId)!;
  });
}

function getAttribute(db: Conn, id: number) {
  const row = db.select().from(attributes).where(eq(attributes.id, id)).get();
  if (!row) throw notFound("That attribute doesn't exist.");
  return row;
}

function getAttributeValue(db: Conn, attributeId: number, valueId: number) {
  const row = db
    .select()
    .from(attributeValues)
    .where(and(eq(attributeValues.id, valueId), eq(attributeValues.attributeId, attributeId)))
    .get();
  if (!row) throw notFound("That option doesn't exist.");
  return row;
}

export function createAttribute(db: DB, actor: Actor, input: In<typeof attributeInputSchema>, meta: Meta = {}) {
  return db.transaction((tx) => {
    const now = Date.now();
    const slug = resolveSlug(tx, attributes, { explicit: input.slug, name: input.name, fallback: "attribute" });
    const row = tx
      .insert(attributes)
      .values({ name: input.name, slug, kind: input.kind ?? "other", sortOrder: input.sortOrder ?? 0, createdAt: now, updatedAt: now })
      .returning()
      .get();
    logActivity(tx, actor, { action: "attribute.create", entityType: "attribute", entityId: String(row.id), meta: { name: row.name, kind: row.kind }, ipAddress: meta.ipAddress });
    return { ...row, values: [] };
  });
}

export function updateAttribute(db: DB, actor: Actor, id: number, input: In<typeof attributeUpdateSchema>, meta: Meta = {}) {
  return db.transaction((tx) => {
    const current = getAttribute(tx, id);
    const slug =
      input.slug !== undefined && input.slug !== current.slug
        ? resolveSlug(tx, attributes, { explicit: input.slug, name: current.name, excludeId: id })
        : current.slug;
    tx.update(attributes)
      .set({
        name: input.name ?? current.name,
        slug,
        kind: input.kind ?? current.kind,
        sortOrder: input.sortOrder ?? current.sortOrder,
        updatedAt: Date.now(),
      })
      .where(eq(attributes.id, id))
      .run();
    logActivity(tx, actor, { action: "attribute.update", entityType: "attribute", entityId: String(id), meta: { changes: Object.keys(input) }, ipAddress: meta.ipAddress });
    return listAttributes(tx).find((a) => a.id === id)!;
  });
}

/** Variants of live (not deleted) products that use these values. */
function valuesInUse(db: Conn, valueIds: number[]): number {
  if (valueIds.length === 0) return 0;
  return (
    db
      .select({ n: count() })
      .from(variantOptionValues)
      .innerJoin(productVariants, eq(productVariants.id, variantOptionValues.variantId))
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(and(inArray(variantOptionValues.attributeValueId, valueIds), isNull(products.deletedAt)))
      .get()?.n ?? 0
  );
}

/**
 * Deleted products keep their variants for order history, but orders store their own size/colour
 * label, so their option links can go when the option itself is deleted.
 */
function unlinkFromDeletedProducts(tx: Conn, valueIds: number[]) {
  if (valueIds.length > 0) tx.delete(variantOptionValues).where(inArray(variantOptionValues.attributeValueId, valueIds)).run();
}

export function deleteAttribute(db: DB, actor: Actor, id: number, meta: Meta = {}) {
  db.transaction((tx) => {
    const current = getAttribute(tx, id);
    const valueIds = tx.select({ id: attributeValues.id }).from(attributeValues).where(eq(attributeValues.attributeId, id)).all().map((v) => v.id);
    if (valuesInUse(tx, valueIds) > 0) {
      throw conflict("ATTRIBUTE_IN_USE", `Products use "${current.name}" options. Remove them from those products first.`);
    }
    unlinkFromDeletedProducts(tx, valueIds);
    tx.delete(attributeValues).where(eq(attributeValues.attributeId, id)).run();
    tx.delete(attributes).where(eq(attributes.id, id)).run();
    logActivity(tx, actor, { action: "attribute.delete", entityType: "attribute", entityId: String(id), meta: { name: current.name }, ipAddress: meta.ipAddress });
  });
}

export function createAttributeValue(db: DB, actor: Actor, attributeId: number, input: In<typeof attributeValueInputSchema>, meta: Meta = {}) {
  return db.transaction((tx) => {
    const attribute = getAttribute(tx, attributeId);
    const now = Date.now();
    const slug = resolveSlug(tx, attributeValues, {
      explicit: input.slug,
      name: input.value,
      scope: eq(attributeValues.attributeId, attributeId),
      fallback: "option",
    });
    const row = tx
      .insert(attributeValues)
      .values({
        attributeId,
        value: input.value,
        slug,
        colorHex: input.colorHex ?? null,
        sortOrder: input.sortOrder ?? 0,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();
    logActivity(tx, actor, {
      action: "attribute_value.create",
      entityType: "attribute_value",
      entityId: String(row.id),
      meta: { attribute: attribute.name, value: row.value },
      ipAddress: meta.ipAddress,
    });
    return row;
  });
}

export function updateAttributeValue(
  db: DB,
  actor: Actor,
  attributeId: number,
  valueId: number,
  input: In<typeof attributeValueUpdateSchema>,
  meta: Meta = {},
) {
  return db.transaction((tx) => {
    const current = getAttributeValue(tx, attributeId, valueId);
    const slug =
      input.slug !== undefined && input.slug !== current.slug
        ? resolveSlug(tx, attributeValues, {
            explicit: input.slug,
            name: current.value,
            excludeId: valueId,
            scope: eq(attributeValues.attributeId, attributeId),
          })
        : current.slug;
    const row = tx
      .update(attributeValues)
      .set({
        value: input.value ?? current.value,
        slug,
        colorHex: input.colorHex === undefined ? current.colorHex : input.colorHex,
        sortOrder: input.sortOrder ?? current.sortOrder,
        updatedAt: Date.now(),
      })
      .where(eq(attributeValues.id, valueId))
      .returning()
      .get()!;
    logActivity(tx, actor, { action: "attribute_value.update", entityType: "attribute_value", entityId: String(valueId), meta: { changes: Object.keys(input) }, ipAddress: meta.ipAddress });
    return row;
  });
}

export function deleteAttributeValue(db: DB, actor: Actor, attributeId: number, valueId: number, meta: Meta = {}) {
  db.transaction((tx) => {
    const current = getAttributeValue(tx, attributeId, valueId);
    if (valuesInUse(tx, [valueId]) > 0) {
      throw conflict("VALUE_IN_USE", `Some product variants use "${current.value}". Remove it from those variants first.`);
    }
    unlinkFromDeletedProducts(tx, [valueId]);
    tx.delete(attributeValues).where(eq(attributeValues.id, valueId)).run();
    logActivity(tx, actor, { action: "attribute_value.delete", entityType: "attribute_value", entityId: String(valueId), meta: { value: current.value }, ipAddress: meta.ipAddress });
  });
}
