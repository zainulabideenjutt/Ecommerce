"use client";

import { trackAddToCart } from "@/client/analytics";
import type { AnalyticsItem } from "@/shared/analytics";
import * as React from "react";
import { createCollection, localStorageCollectionOptions } from "@tanstack/db";
import type { Parser, StorageApi } from "@tanstack/db";
import { useLiveQuery } from "@tanstack/react-db";
import {
  CART_MAX_ITEM_QUANTITY,
  guestCartItemSchema,
  type CartQuoteResult,
  type CustomerCartResponse,
  type GuestCartItem,
} from "@/shared/cart";

export const GUEST_CART_STORAGE_KEY = "zainwear_guest_cart_v1";

const EMPTY_ITEMS: GuestCartItem[] = [];
const CART_COUNT_EVENT = "zw:cart-count";

function broadcastCartCount(): void {
  if (typeof window === "undefined") return;
  try {
    let total = 0;
    for (const item of guestCartCollection.values()) total += item.quantity;
    window.dispatchEvent(new CustomEvent(CART_COUNT_EVENT, { detail: total }));
  } catch {
    // Ignore in environments without CustomEvent.
  }
}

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
  const fallback = createFallbackMemoryStorage();
  try {
    const ls = window.localStorage;
    return {
      getItem(key: string) {
        try {
          return ls.getItem(key);
        } catch {
          return fallback.getItem(key);
        }
      },
      setItem(key: string, value: string) {
        try {
          ls.setItem(key, value);
        } catch {
          fallback.setItem(key, value);
        }
      },
      removeItem(key: string) {
        try {
          ls.removeItem(key);
        } catch {
          fallback.removeItem(key);
        }
      },
    };
  } catch {
    return fallback;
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

// ── Signed-in mirror (FR-5.1) ──────────────────────────────────────────────
// The local collection is what the UI reads. For a signed-in customer every change is also written
// to the database cart. A change is first recorded in PENDING_KEY and removed once the server has it,
// so a write cut off by a page change is sent again at the next sync instead of being lost.
// OWNER_KEY records whose saved cart this browser is showing.
export const CART_OWNER_STORAGE_KEY = "zainwear_cart_owner_v1";
const PENDING_KEY = "zainwear_cart_pending_v1";

let remoteWrites: Promise<unknown> = Promise.resolve();
let mirrorUserId: string | null = null;
const inFlightPendingKeys = new Set<string>();

export function getCartOwner(): string | null {
  return resolveStorage()?.getItem(CART_OWNER_STORAGE_KEY) ?? null;
}

function setCartOwner(userId: string | null): void {
  const storage = resolveStorage();
  if (!storage) return;
  if (userId) void storage.setItem(CART_OWNER_STORAGE_KEY, userId);
  else void storage.removeItem(CART_OWNER_STORAGE_KEY);
}

type Pending = Record<string, number>;

function readPending(): Pending {
  try {
    const raw = resolveStorage()?.getItem(PENDING_KEY);
    const parsed: unknown = raw ? JSON.parse(String(raw)) : {};
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const clean: Pending = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (/^\d+$/.test(k) && Number.isInteger(v) && (v as number) >= 0) clean[k] = v as number;
    }
    return clean;
  } catch {
    return {};
  }
}

function writePending(pending: Pending): void {
  const storage = resolveStorage();
  if (!storage) return;
  if (Object.keys(pending).length === 0) void storage.removeItem(PENDING_KEY);
  else void storage.setItem(PENDING_KEY, JSON.stringify(pending));
}

// quantity 0 removes the line. Writes run one after another so the last change wins.
function sendToServer(variantId: number, quantity: number): Promise<void> {
  return fetch(`/api/cart/items/${variantId}`, {
    method: quantity > 0 ? "PUT" : "DELETE",
    credentials: "same-origin",
    keepalive: true,
    ...(quantity > 0
      ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ quantity }) }
      : {}),
  })
    .then((res) => {
      // 4xx (sold out, removed product) will never succeed, so stop retrying it.
      if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 401)) {
        const pending = readPending();
        if (pending[variantId] === quantity) {
          delete pending[variantId];
          writePending(pending);
        }
      }
    })
    .catch(() => undefined);
}

function pushToServer(variantId: number, quantity: number): void {
  if (typeof window === "undefined" || (!mirrorUserId && !getCartOwner())) return;
  const key = String(variantId);
  writePending({ ...readPending(), [variantId]: quantity });
  inFlightPendingKeys.add(key);
  remoteWrites = remoteWrites.then(async () => {
    await sendToServer(variantId, quantity);
    inFlightPendingKeys.delete(key);
  });
}

function replaceLocalCart(items: GuestCartItem[]): void {
  ensureCartSyncStarted();
  const next = new Map(items.map((i) => [i.variantId, i]));
  for (const key of Array.from(guestCartCollection.keys())) {
    if (!next.has(Number(key))) guestCartCollection.delete(key);
  }
  for (const item of next.values()) {
    if (!guestCartCollection.has(item.variantId)) guestCartCollection.insert(item);
    else if (guestCartCollection.get(item.variantId)!.quantity !== item.quantity) {
      guestCartCollection.update(item.variantId, (draft) => {
        draft.quantity = item.quantity;
      });
    }
  }
  broadcastCartCount();
}

/** Server lines with the not-yet-saved local changes laid on top. */
function withPending(serverItems: GuestCartItem[]): GuestCartItem[] {
  const pending = readPending();
  const merged = new Map(serverItems.map((i) => [i.variantId, i]));
  for (const [key, quantity] of Object.entries(pending)) {
    const variantId = Number(key);
    if (quantity === 0) merged.delete(variantId);
    else {
      const local = guestCartCollection.get(variantId);
      merged.set(variantId, { variantId, quantity, addedAt: local?.addedAt ?? merged.get(variantId)?.addedAt ?? Date.now() });
    }
  }
  return [...merged.values()];
}

/**
 * Call when a customer is signed in. A guest cart is merged into the saved cart once; after that the
 * saved cart (which may have changed on another device) replaces the local copy. Local changes that
 * the server has not confirmed yet are sent first and always win.
 */
export async function syncCartForUser(userId: string): Promise<void> {
  ensureCartSyncStarted();
  const owner = getCartOwner();
  // Pending writes belong to whoever owned this cart; never send them to a different account.
  if (owner && owner !== userId) {
    writePending({});
    replaceLocalCart([]);
    setCartOwner(null);
  }
  const merging = getCartOwner() !== userId;
  if (merging) writePending({});
  // Only enqueue pending keys that aren't already queued/in-flight from pushToServer.
  for (const [key, quantity] of Object.entries(readPending())) {
    if (inFlightPendingKeys.has(key)) continue;
    inFlightPendingKeys.add(key);
    remoteWrites = remoteWrites.then(async () => {
      await sendToServer(Number(key), quantity);
      inFlightPendingKeys.delete(key);
    });
  }
  // Serialize the merge/fetch behind pending writes and defer mirrorUserId mutations until done.
  const previousMirror = mirrorUserId;
  mirrorUserId = null;
  let body: CustomerCartResponse | null = null;
  try {
    await remoteWrites;
    const res = await fetch(merging ? "/api/cart/merge" : "/api/cart", {
      method: merging ? "POST" : "GET",
      credentials: "same-origin",
      cache: "no-store",
      ...(merging
        ? {
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ items: Array.from(guestCartCollection.values(), (i) => ({ ...i })) }),
          }
        : {}),
    });
    if (!res.ok) {
      mirrorUserId = previousMirror === userId ? userId : previousMirror;
      return;
    }
    body = (await res.json().catch(() => null)) as CustomerCartResponse | null;
  } catch {
    mirrorUserId = previousMirror === userId ? userId : previousMirror;
    return;
  }
  if (!body || body.userId !== userId) return;
  mirrorUserId = userId;
  setCartOwner(userId);
  replaceLocalCart(withPending(body.items));
}

/** Call when nobody is signed in: a customer's cart must not stay on a shared phone. */
export function forgetCustomerCart(): void {
  mirrorUserId = null;
  if (!getCartOwner()) return;
  setCartOwner(null);
  writePending({});
  replaceLocalCart([]);
}

/** Staff have no saved cart: stop mirroring but keep their own bag; never keep a customer's. */
export function keepCartOnDevice(userId: string): void {
  mirrorUserId = null;
  if (getCartOwner() === userId) {
    setCartOwner(null);
    writePending({});
  } else forgetCustomerCart();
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

/**
 * Adds to the bag. `track` (display data only) sends the add-to-cart analytics event
 * for the quantity actually added (NFR-11).
 */
export function addCartItem(
  variantId: number,
  quantity: number,
  maxStock?: number,
  track?: Omit<AnalyticsItem, "quantity">,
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

  if (target !== currentQty) {
    broadcastCartCount();
    pushToServer(variantId, target);
  }
  if (track && addedQuantity > 0) trackAddToCart({ ...track, quantity: addedQuantity });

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
  const before = existing?.quantity;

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

  if (before !== target) {
    broadcastCartCount();
    pushToServer(variantId, target);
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
    broadcastCartCount();
    pushToServer(variantId, 0);
  }
}

export function clearCart(): void {
  ensureCartSyncStarted();
  const keys = Array.from(guestCartCollection.keys());
  if (keys.length > 0) {
    for (const key of keys) pushToServer(Number(key), 0);
    guestCartCollection.delete(keys);
  }
  guestCartCollection.utils.clearStorage();
  broadcastCartCount();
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
    query: (q) =>
      q
        .from({ item: guestCartCollection })
        .orderBy(({ item }) => item.addedAt, "asc")
        .orderBy(({ item }) => item.variantId, "asc"),
  });

  const items = mounted ? data : EMPTY_ITEMS;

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
