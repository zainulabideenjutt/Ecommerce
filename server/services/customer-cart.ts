import { and, asc, eq, inArray } from "drizzle-orm";
import { CART_MAX_LINES, type CartMergeInput, type CustomerCartResponse, type GuestCartItem } from "@/shared/cart";
import type { Conn, DB } from "../db/client";
import { cartItems, carts } from "../db/schema";
import { AppError } from "../lib/errors";
import { quoteCart } from "./pricing";

// Signed-in customer's saved cart (FR-5.1). Only variant ids and quantities are stored;
// prices, stock warnings and totals always come from quoteCart (NFR-15).

function cartIdFor(db: Conn, userId: string): number | null {
  return db.select({ id: carts.id }).from(carts).where(eq(carts.userId, userId)).get()?.id ?? null;
}

function ensureCartId(db: Conn, userId: string, now: number): number {
  db.insert(carts).values({ userId, updatedAt: now }).onConflictDoUpdate({ target: carts.userId, set: { updatedAt: now } }).run();
  return cartIdFor(db, userId)!;
}

function storedItems(db: Conn, userId: string): GuestCartItem[] {
  const cartId = cartIdFor(db, userId);
  if (cartId === null) return [];
  return db
    .select({ variantId: cartItems.variantId, quantity: cartItems.qty, addedAt: cartItems.addedAt })
    .from(cartItems)
    .where(eq(cartItems.cartId, cartId))
    .orderBy(asc(cartItems.addedAt), asc(cartItems.variantId))
    .all();
}

export function getCustomerCart(db: Conn, userId: string): CustomerCartResponse {
  return { userId, items: storedItems(db, userId) };
}

/** Sets one line's quantity, capped at stock (FR-5.4). A sold-out or unavailable variant is rejected. */
export function setCustomerCartItem(
  db: DB,
  userId: string,
  variantId: number,
  quantity: number,
  now = Date.now(),
): CustomerCartResponse {
  return db.transaction((tx) => {
    const line = quoteCart(tx, { items: [{ variantId, quantity }] }, now).lines[0];
    const existing = storedItems(tx, userId);
    const current = existing.find((i) => i.variantId === variantId);
    if (!line) throw new AppError(422, "ITEM_UNAVAILABLE", "This item is no longer available.");
    // A sold-out line already in the cart stays, so the cart can show its warning.
    if (line.outOfStock && !current) throw new AppError(409, "STOCK_CHANGED", `${line.productName} is out of stock.`);
    if (!current && existing.length >= CART_MAX_LINES) {
      throw new AppError(422, "CART_FULL", `Your bag can hold up to ${CART_MAX_LINES} different items.`);
    }
    const qty = line.outOfStock ? quantity : line.quantity;
    const cartId = ensureCartId(tx, userId, now);
    tx.insert(cartItems)
      .values({ cartId, variantId, qty, addedAt: current?.addedAt ?? now })
      .onConflictDoUpdate({ target: [cartItems.cartId, cartItems.variantId], set: { qty } })
      .run();
    return getCustomerCart(tx, userId);
  });
}

export function removeCartVariants(db: Conn, userId: string, variantIds: number[]): void {
  const cartId = cartIdFor(db, userId);
  if (cartId === null || variantIds.length === 0) return;
  db.delete(cartItems)
    .where(and(eq(cartItems.cartId, cartId), inArray(cartItems.variantId, variantIds)))
    .run();
}

export function removeCustomerCartItem(db: DB, userId: string, variantId: number): CustomerCartResponse {
  removeCartVariants(db, userId, [variantId]);
  return getCustomerCart(db, userId);
}

/**
 * Merges the guest cart into the saved cart after sign-in. The same variant in both keeps the larger
 * quantity (so a repeated merge never doubles it); quantities are capped at stock and unavailable
 * items are dropped.
 */
export function mergeCustomerCart(db: DB, userId: string, input: CartMergeInput, now = Date.now()): CustomerCartResponse {
  return db.transaction((tx) => {
    const merged = new Map(storedItems(tx, userId).map((i) => [i.variantId, i]));
    for (const item of input.items) {
      const saved = merged.get(item.variantId);
      if (saved) merged.set(item.variantId, { ...saved, quantity: Math.max(saved.quantity, item.quantity) });
      else if (merged.size < CART_MAX_LINES) merged.set(item.variantId, item);
    }
    if (merged.size === 0) return { userId, items: [] };

    const quote = quoteCart(tx, { items: [...merged.values()] }, now);
    const cartId = ensureCartId(tx, userId, now);
    tx.delete(cartItems).where(eq(cartItems.cartId, cartId)).run();
    for (const line of quote.lines) {
      const item = merged.get(line.variantId)!;
      tx.insert(cartItems)
        .values({
          cartId,
          variantId: line.variantId,
          qty: line.outOfStock ? item.quantity : line.quantity,
          addedAt: item.addedAt,
        })
        .run();
    }
    return getCustomerCart(tx, userId);
  });
}
