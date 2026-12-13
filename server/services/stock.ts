import { and, asc, eq, isNull, lte, sql } from "drizzle-orm";
import type { z } from "zod";
import type { StockMovementReason, stockAdjustSchema } from "@/shared/catalog";
import type { Conn, DB } from "../db/client";
import {
  attributes,
  attributeValues,
  categories,
  productImages,
  products,
  productVariants,
  stockMovements,
  user,
  variantOptionValues,
} from "../db/schema";
import { AppError, notFound } from "../lib/errors";
import { logActivity, type Actor } from "./activity-log";
import { getSetting } from "./settings";

// Stock lives on variants. Every change goes through changeStock(): one atomic UPDATE
// that can never take stock below zero, plus a stock_movements row (audit trail).

export interface StockChange {
  variantId: number;
  delta: number;
  reason: StockMovementReason;
  note?: string | null;
  orderId?: number | null;
  actorUserId?: string | null;
  now?: number;
  allowNegative?: boolean;
}

export class InsufficientStockError extends AppError {
  constructor(readonly variantId: number) {
    super(422, "INSUFFICIENT_STOCK", "There isn't enough stock for this change.");
  }
}

/**
 * Atomically applies `delta` to a variant's stock and logs the movement. Run it inside
 * the caller's transaction. Throws InsufficientStockError when stock would go below zero
 * (the UPDATE matches zero rows), so nothing is written.
 */
export function changeStock(tx: Conn, change: StockChange): number {
  const now = change.now ?? Date.now();
  const guard = change.allowNegative
    ? eq(productVariants.id, change.variantId)
    : and(eq(productVariants.id, change.variantId), sql`${productVariants.stock} + ${change.delta} >= 0`);
  const updated = tx
    .update(productVariants)
    .set({ stock: sql`${productVariants.stock} + ${change.delta}`, updatedAt: now })
    .where(guard)
    .returning({ stock: productVariants.stock, productId: productVariants.productId })
    .get();
  if (!updated) {
    const exists = tx.select({ id: productVariants.id }).from(productVariants).where(eq(productVariants.id, change.variantId)).get();
    if (!exists) throw notFound("That variant doesn't exist.");
    throw new InsufficientStockError(change.variantId);
  }
  tx.insert(stockMovements)
    .values({
      variantId: change.variantId,
      delta: change.delta,
      stockAfter: updated.stock,
      reason: change.reason,
      note: change.note ?? null,
      orderId: change.orderId ?? null,
      actorUserId: change.actorUserId ?? null,
      createdAt: now,
    })
    .run();
  refreshProductTotals(tx, updated.productId, now);
  return updated.stock;
}

/** Keeps products.total_stock and products.min_price in step with the active variants. */
export function refreshProductTotals(tx: Conn, productId: number, now = Date.now()): void {
  const agg = tx
    .select({
      totalStock: sql<number>`coalesce(sum(${productVariants.stock}), 0)`.mapWith(Number),
      minPrice: sql<number | null>`min(coalesce(${productVariants.price}, ${products.price}))`.mapWith(Number),
    })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .where(and(eq(productVariants.productId, productId), eq(productVariants.isActive, true)))
    .get();
  const product = tx.select({ price: products.price }).from(products).where(eq(products.id, productId)).get();
  if (!product) return;
  tx.update(products)
    .set({ totalStock: agg?.totalStock ?? 0, minPrice: agg?.minPrice ?? product.price, updatedAt: now })
    .where(eq(products.id, productId))
    .run();
}

/** FR-A2.2: admin stock adjustment — change by an amount, or set the counted stock. */
export function adjustStock(
  db: DB,
  actor: Actor,
  variantId: number,
  input: z.output<typeof stockAdjustSchema>,
  meta: { ipAddress?: string | null } = {},
) {
  return db.transaction((tx) => {
    const variant = tx
      .select({ id: productVariants.id, sku: productVariants.sku, stock: productVariants.stock, productId: productVariants.productId })
      .from(productVariants)
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(and(eq(productVariants.id, variantId), isNull(products.deletedAt)))
      .get();
    if (!variant) throw notFound("That variant doesn't exist.");
    const delta = input.setTo !== undefined ? input.setTo - variant.stock : input.delta!;
    if (delta === 0) return { variantId, sku: variant.sku, stock: variant.stock, delta: 0 };
    let stock: number;
    try {
      stock = changeStock(tx, { variantId, delta, reason: "admin_adjust", note: input.note, actorUserId: actor.id, allowNegative: delta > 0 });
    } catch (err) {
      if (err instanceof InsufficientStockError) {
        const msg = `Only ${variant.stock} in stock, so you can remove at most ${variant.stock}.`;
        throw new AppError(422, "INSUFFICIENT_STOCK", msg, { delta: [msg] });
      }
      throw err;
    }
    logActivity(tx, actor, {
      action: "stock.adjust",
      entityType: "variant",
      entityId: String(variantId),
      meta: { sku: variant.sku, from: variant.stock, to: stock, delta, note: input.note ?? null },
      ipAddress: meta.ipAddress,
    });
    return { variantId, sku: variant.sku, stock, delta };
  });
}

export function listStockMovements(db: Conn, variantId: number, limit = 50) {
  return db
    .select({
      id: stockMovements.id,
      variantId: stockMovements.variantId,
      delta: stockMovements.delta,
      stockAfter: stockMovements.stockAfter,
      reason: stockMovements.reason,
      note: stockMovements.note,
      orderId: stockMovements.orderId,
      actorUserId: stockMovements.actorUserId,
      actorName: user.name,
      createdAt: stockMovements.createdAt,
    })
    .from(stockMovements)
    .leftJoin(user, eq(user.id, stockMovements.actorUserId))
    .where(eq(stockMovements.variantId, variantId))
    .orderBy(sql`${stockMovements.createdAt} desc, ${stockMovements.id} desc`)
    .limit(limit)
    .all();
}

/** FR-A2.4: active variants of live products at or below the admin-set threshold. */
export function listLowStock(db: DB) {
  const threshold = getSetting(db, "inventory.low_stock_threshold");
  const items = db
    .select({
      variantId: productVariants.id,
      sku: productVariants.sku,
      stock: productVariants.stock,
      productId: products.id,
      productName: products.name,
      productStatus: products.status,
      categoryId: categories.id,
      categoryName: categories.name,
      // "Black · M", in the attributes' own order; empty for a product without options.
      variantLabel: sql<string>`coalesce((select group_concat(value, ' · ') from (
        select ${attributeValues}.value as value from ${variantOptionValues}
        join ${attributeValues} on ${attributeValues}.id = ${variantOptionValues}.attribute_value_id
        join ${attributes} on ${attributes}.id = ${attributeValues}.attribute_id
        where ${variantOptionValues}.variant_id = ${productVariants}.id
        order by ${attributes}.sort_order, ${attributes}.id)), '')`,
      thumbKey: sql<string | null>`(select ${productImages}.storage_key from ${productImages} where ${productImages}.product_id = ${products}.id and ${productImages}.status = 'ready' order by ${productImages}.sort_order, ${productImages}.id limit 1)`,
    })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(and(eq(productVariants.isActive, true), isNull(products.deletedAt), lte(productVariants.stock, threshold)))
    .orderBy(asc(productVariants.stock), asc(products.name), asc(productVariants.sortOrder))
    .all();
  return { threshold, items };
}
