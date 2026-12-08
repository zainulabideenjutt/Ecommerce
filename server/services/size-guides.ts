import { and, asc, count, desc, eq, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { imageSources } from "@/shared/images";
import type { PublicSizeGuide, SizeGuideDetail, SizeGuideInput, SizeGuideSummary, SizeGuideUpdate } from "@/shared/size-guides";
import { sizeGuideInputSchema, sizeGuideUpdateSchema } from "@/shared/size-guides";
import type { Conn, DB } from "../db/client";
import { attributes, attributeValues, categories, products, sizeGuides } from "../db/schema";
import { notFound } from "../lib/errors";
import { sanitizeRichText } from "../lib/sanitize";
import { logActivity, type Actor } from "./activity-log";
import { removeSizeGuideFiles } from "./images";

// Size guides (FR-4.3, FR-A2.7). Measurements in cm. The storefront uses the product's
// own guide, else its category's, else the parent category's.

interface Meta {
  ipAddress?: string | null;
}

type Row = typeof sizeGuides.$inferSelect;

export function listSizeGuides(db: Conn): SizeGuideSummary[] {
  const rows = db.select().from(sizeGuides).orderBy(asc(sizeGuides.name)).all();
  const catCounts = new Map(
    db
      .select({ id: categories.sizeGuideId, n: count() })
      .from(categories)
      .groupBy(categories.sizeGuideId)
      .all()
      .map((r) => [r.id, r.n]),
  );
  const prodCounts = new Map(
    db
      .select({ id: products.sizeGuideId, n: count() })
      .from(products)
      .where(isNull(products.deletedAt))
      .groupBy(products.sizeGuideId)
      .all()
      .map((r) => [r.id, r.n]),
  );
  return rows.map((g) => ({
    id: g.id,
    name: g.name,
    sizes: g.rows.map((r) => r.size),
    columns: g.columns,
    categoryCount: catCounts.get(g.id) ?? 0,
    productCount: prodCounts.get(g.id) ?? 0,
    updatedAt: g.updatedAt,
  }));
}

/** Values of the Size attribute, in their order, for "Fill sizes from Size attribute". */
export function sizeAttributeValues(db: Conn): string[] {
  return db
    .select({ value: attributeValues.value })
    .from(attributeValues)
    .innerJoin(attributes, eq(attributes.id, attributeValues.attributeId))
    .where(eq(attributes.kind, "size"))
    .orderBy(asc(attributes.sortOrder), asc(attributeValues.sortOrder), asc(attributeValues.id))
    .all()
    .map((r) => r.value);
}

/** Id + name for the category / product pickers. */
export function sizeGuideOptions(db: Conn): { id: number; name: string }[] {
  return db.select({ id: sizeGuides.id, name: sizeGuides.name }).from(sizeGuides).orderBy(asc(sizeGuides.name)).all();
}

function getRow(db: Conn, id: number): Row {
  const row = db.select().from(sizeGuides).where(eq(sizeGuides.id, id)).get();
  if (!row) throw notFound("That size guide doesn't exist.");
  return row;
}

/** Throws a field error when a picked guide doesn't exist. */
export function checkSizeGuideId(db: Conn, id: number | null | undefined) {
  if (id == null) return;
  if (!db.select({ id: sizeGuides.id }).from(sizeGuides).where(eq(sizeGuides.id, id)).get()) {
    throw notFound("That size guide doesn't exist.");
  }
}

export function getSizeGuide(db: Conn, id: number): SizeGuideDetail {
  const g = getRow(db, id);
  const parent = alias(categories, "parent");
  const cats = db
    .select({ id: categories.id, name: categories.name, parentName: parent.name })
    .from(categories)
    .leftJoin(parent, eq(parent.id, categories.parentId))
    .where(eq(categories.sizeGuideId, id))
    .orderBy(asc(categories.name))
    .all();
  const prods = db
    .select({ id: products.id, name: products.name })
    .from(products)
    .where(and(eq(products.sizeGuideId, id), isNull(products.deletedAt)))
    .orderBy(desc(products.updatedAt))
    .limit(50)
    .all();
  return {
    id: g.id,
    name: g.name,
    columns: g.columns,
    rows: g.rows,
    fitNote: g.fitNote,
    howToMeasureHtml: g.howToMeasureHtml,
    image: g.imageKey ? imageSources(g.imageKey, "sizeGuide") : null,
    imageKey: g.imageKey,
    usedBy: { categories: cats, products: prods },
    updatedAt: g.updatedAt,
  };
}

export function createSizeGuide(db: DB, actor: Actor, raw: SizeGuideInput, meta: Meta = {}) {
  const input = sizeGuideInputSchema.parse(raw);
  return db.transaction((tx) => {
    const now = Date.now();
    const row = tx
      .insert(sizeGuides)
      .values({
        name: input.name,
        columns: input.columns,
        rows: input.rows,
        fitNote: input.fitNote ?? null,
        howToMeasureHtml: sanitizeRichText(input.howToMeasureHtml ?? ""),
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();
    logActivity(tx, actor, {
      action: "size_guide.create",
      entityType: "size_guide",
      entityId: String(row.id),
      meta: { name: row.name },
      ipAddress: meta.ipAddress,
    });
    return getSizeGuide(tx, row.id);
  });
}

export function updateSizeGuide(db: DB, actor: Actor, id: number, raw: SizeGuideUpdate, meta: Meta = {}) {
  const input = sizeGuideUpdateSchema.parse(raw);
  return db.transaction((tx) => {
    const current = getRow(tx, id);
    tx.update(sizeGuides)
      .set({
        name: input.name ?? current.name,
        columns: input.columns ?? current.columns,
        rows: input.rows ?? current.rows,
        fitNote: input.fitNote === undefined ? current.fitNote : input.fitNote,
        howToMeasureHtml: input.howToMeasureHtml === undefined ? current.howToMeasureHtml : sanitizeRichText(input.howToMeasureHtml),
        updatedAt: Date.now(),
      })
      .where(eq(sizeGuides.id, id))
      .run();
    logActivity(tx, actor, {
      action: "size_guide.update",
      entityType: "size_guide",
      entityId: String(id),
      meta: { changes: Object.keys(input) },
      ipAddress: meta.ipAddress,
    });
    return getSizeGuide(tx, id);
  });
}

/** Deleting a guide clears it from categories and products (they fall back as usual). */
export async function deleteSizeGuide(db: DB, actor: Actor, id: number, meta: Meta = {}) {
  const imageKey = db.transaction((tx) => {
    const current = getRow(tx, id);
    tx.update(categories).set({ sizeGuideId: null }).where(eq(categories.sizeGuideId, id)).run();
    tx.update(products).set({ sizeGuideId: null }).where(eq(products.sizeGuideId, id)).run();
    tx.delete(sizeGuides).where(eq(sizeGuides.id, id)).run();
    logActivity(tx, actor, {
      action: "size_guide.delete",
      entityType: "size_guide",
      entityId: String(id),
      meta: { name: current.name },
      ipAddress: meta.ipAddress,
    });
    return current.imageKey;
  });
  if (imageKey) await removeSizeGuideFiles(imageKey);
}

function toPublic(g: Row): PublicSizeGuide {
  return {
    name: g.name,
    columns: g.columns,
    rows: g.rows,
    fitNote: g.fitNote,
    howToMeasureHtml: sanitizeRichText(g.howToMeasureHtml),
    image: g.imageKey ? imageSources(g.imageKey, "sizeGuide") : null,
  };
}

/** The guide a product shows: its own, else its category's, else the parent category's. */
export function resolveProductSizeGuide(db: Conn, productId: number): PublicSizeGuide | null {
  const parent = alias(categories, "parent");
  const r = db
    .select({ own: products.sizeGuideId, cat: categories.sizeGuideId, parent: parent.sizeGuideId })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .leftJoin(parent, eq(parent.id, categories.parentId))
    .where(eq(products.id, productId))
    .get();
  const id = r ? (r.own ?? r.cat ?? r.parent) : null;
  if (id == null) return null;
  const g = db.select().from(sizeGuides).where(eq(sizeGuides.id, id)).get();
  return g ? toPublic(g) : null;
}
