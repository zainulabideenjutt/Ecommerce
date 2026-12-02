"use client";

import * as React from "react";
import { createCollection, localStorageCollectionOptions } from "@tanstack/db";
import type { Parser, StorageApi } from "@tanstack/db";
import { useLiveQuery } from "@tanstack/react-db";
import {
  CART_MAX_ITEM_QUANTITY,
  guestCartItemSchema,
  type CartQuoteResult,
  type GuestCartItem,
} from "@/shared/cart";

export const GUEST_CART_STORAGE_KEY = "zainwear_guest_cart_v1";

const EMPTY_ITEMS: GuestCartItem[] = [];

function createFallbackMemoryStorage(): StorageApi {
  const store = new Map<string, string>();
  return {
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
    removeItem(key: string) {
      store.delete(key);
    },
  };
}

function resolveStorage(): StorageApi | undefined {
  if (typeof window === "undefined") {
    return undefined;
  }
  try {
    return window.localStorage;
  } catch {
    return createFallbackMemoryStorage();
  }
}

const safeCartParser: Parser = {
  parse(raw: string): Record<string, { versionKey: string; data: GuestCartItem }> {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return {};
      }
      const clean: Record<string, { versionKey: string; data: GuestCartItem }> = {};
      for (const [encodedKey, entry] of Object.entries(parsed as Record<string, unknown>)) {
        if (
          entry &&
          typeof entry === "object" &&
          "versionKey" in entry &&
          typeof (entry as { versionKey: unknown }).versionKey === "string" &&
          "data" in entry
        ) {
          const item = guestCartItemSchema.safeParse((entry as { data: unknown }).data);
          if (item.success && encodedKey === `n:${item.data.variantId}`) {
            clean[encodedKey] = {
              versionKey: (entry as { versionKey: string }).versionKey,
              data: item.data,
            };
          }
        }
      }
      return clean;
    } catch {
      return {};
    }
  },
  stringify(data: unknown): string {
    return JSON.stringify(data);
  },
};

export const guestCartCollection = createCollection(
  localStorageCollectionOptions({
    id: "guest-cart",
    storageKey: GUEST_CART_STORAGE_KEY,
    schema: guestCartItemSchema,
    getKey: (item) => item.variantId,
    startSync: true,
    storage: resolveStorage(),
    parser: safeCartParser,
  }),
);

function ensureCartSyncStarted(): void {
  if (guestCartCollection.status === "idle" || guestCartCollection.status === "cleaned-up") {
    guestCartCollection.startSyncImmediate();
  }
}

export interface AddCartItemResult {
  addedQuantity: number;
  newQuantity: number;
  capped: boolean;
}

export function getCartItemQuantity(variantId: number): number {
  if (!Number.isInteger(variantId) || variantId <= 0) {
    return 0;
  }
  ensureCartSyncStarted();
  return guestCartCollection.get(variantId)?.quantity ?? 0;
}

export function addCartItem(
  variantId: number,
  quantity: number,
  maxStock?: number,
): AddCartItemResult {
  if (!Number.isInteger(variantId) || variantId <= 0) {
    return { addedQuantity: 0, newQuantity: 0, capped: false };
  }
  ensureCartSyncStarted();

  const qty = Number.isFinite(quantity) ? Math.max(1, Math.floor(quantity)) : 1;
  const existing = guestCartCollection.get(variantId);
  const currentQty = existing?.quantity ?? 0;
  const cap =
    maxStock !== undefined
      ? Math.max(0, Math.min(CART_MAX_ITEM_QUANTITY, Math.floor(maxStock)))
      : CART_MAX_ITEM_QUANTITY;

  if (cap === 0) {
    return { addedQuantity: 0, newQuantity: currentQty, capped: true };
  }

  const desired = currentQty + qty;
  const target = Math.min(cap, desired);
  const addedQuantity = Math.max(0, target - currentQty);

  if (existing) {
    if (target !== existing.quantity) {
      guestCartCollection.update(variantId, (draft) => {
        draft.quantity = target;
      });
    }
  } else if (target > 0) {
    guestCartCollection.insert({
      variantId,
      quantity: target,
      addedAt: Date.now(),
    });
  }

  return {
    addedQuantity,
    newQuantity: target,
    capped: desired > cap,
  };
}

export function setCartItemQuantity(
  variantId: number,
  quantity: number,
  maxStock?: number,
): number {
  if (!Number.isInteger(variantId) || variantId <= 0) {
    return 0;
  }
  if (!Number.isFinite(quantity) || quantity <= 0) {
    removeCartItem(variantId);
    return 0;
  }

  ensureCartSyncStarted();
  const cap =
    maxStock !== undefined
      ? Math.max(0, Math.min(CART_MAX_ITEM_QUANTITY, Math.floor(maxStock)))
      : CART_MAX_ITEM_QUANTITY;

  if (cap === 0) {
    removeCartItem(variantId);
    return 0;
  }

  const target = Math.min(cap, Math.max(1, Math.floor(quantity)));
  const existing = guestCartCollection.get(variantId);

  if (existing) {
    if (existing.quantity !== target) {
      guestCartCollection.update(variantId, (draft) => {
        draft.quantity = target;
      });
    }
  } else {
    guestCartCollection.insert({
      variantId,
      quantity: target,
      addedAt: Date.now(),
    });
  }

  return target;
}

export function removeCartItem(variantId: number): void {
  if (!Number.isInteger(variantId) || variantId <= 0) {
    return;
  }
  ensureCartSyncStarted();
  if (guestCartCollection.has(variantId)) {
    guestCartCollection.delete(variantId);
  }
}

export function clearCart(): void {
  ensureCartSyncStarted();
  const keys = Array.from(guestCartCollection.keys());
  if (keys.length > 0) {
    guestCartCollection.delete(keys);
  }
  guestCartCollection.utils.clearStorage();
}

export function reconcileCartWithQuote(quote: CartQuoteResult): void {
  ensureCartSyncStarted();

  for (const removedId of quote.removedVariantIds) {
    removeCartItem(removedId);
  }

  for (const line of quote.lines) {
    if (line.wasAdjusted && !line.outOfStock && line.quantity > 0) {
      const current = getCartItemQuantity(line.variantId);
      if (current !== line.quantity) {
        setCartItemQuantity(
          line.variantId,
          line.quantity,
          line.availableStock > 0 ? line.availableStock : undefined,
        );
      }
    }
  }
}

export function useCartItems(): { items: GuestCartItem[]; isReady: boolean } {
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  const { data } = useLiveQuery({
    query: (q) => q.from({ item: guestCartCollection }),
  });

  const items = React.useMemo<GuestCartItem[]>(() => {
    if (!mounted) return EMPTY_ITEMS;
    return [...data].sort((a, b) => a.addedAt - b.addedAt || a.variantId - b.variantId);
  }, [mounted, data]);

  return { items, isReady: mounted };
}

export function useCartCount(): { count: number; isReady: boolean } {
  const { items, isReady } = useCartItems();

  const count = React.useMemo(() => {
    if (!isReady) return 0;
    let total = 0;
    for (const item of items) {
      total += item.quantity;
    }
    return total;
  }, [items, isReady]);

  return { count, isReady };
}
