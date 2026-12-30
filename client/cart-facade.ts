"use client";

import * as React from "react";
import type { AnalyticsItem } from "@/shared/analytics";
import type { AddCartItemResult } from "@/client/cart-store";

export const GUEST_CART_STORAGE_KEY = "zainwear_guest_cart_v1";
export const CART_COUNT_EVENT = "zw:cart-count";

type CountListener = (count: number) => void;
const listeners = new Set<CountListener>();

function parseStoredCartCount(raw: string | null): number {
  if (!raw || raw === "{}" || raw === "[]") return 0;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return 0;
    let total = 0;
    for (const entry of Object.values(parsed as Record<string, unknown>)) {
      if (entry && typeof entry === "object" && "data" in entry) {
        const data = (entry as { data?: { quantity?: unknown } }).data;
        if (typeof data?.quantity === "number" && Number.isFinite(data.quantity) && data.quantity > 0) {
          total += Math.floor(data.quantity);
        }
      }
    }
    return total;
  } catch {
    return 0;
  }
}

export function readStoredCartCount(): number {
  if (typeof window === "undefined") return 0;
  try {
    return parseStoredCartCount(window.localStorage.getItem(GUEST_CART_STORAGE_KEY));
  } catch {
    return 0;
  }
}

export function emitCartCount(count: number): void {
  for (const listener of listeners) listener(count);
}

/**
 * Lightweight cart badge count hook for the header. Never imports `@tanstack/db` or `zod`
 * when an anonymous shopper has an empty cart; syncs live via `zw:cart-count` once cart-store loads.
 */
export function useCartBadgeCount(userId?: string | null): { count: number; isReady: boolean } {
  const [state, setState] = React.useState<{ count: number; isReady: boolean }>({
    count: 0,
    isReady: false,
  });

  React.useEffect(() => {
    const initial = readStoredCartCount();
    setState({ count: initial, isReady: true });

    const onCustomCount = (event: Event) => {
      const detail = (event as CustomEvent<number>).detail;
      if (typeof detail === "number" && Number.isFinite(detail)) {
        setState({ count: detail, isReady: true });
      }
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === GUEST_CART_STORAGE_KEY || event.key === null) {
        setState({ count: readStoredCartCount(), isReady: true });
      }
    };
    const onLocal: CountListener = (count) => setState({ count, isReady: true });

    listeners.add(onLocal);
    window.addEventListener(CART_COUNT_EVENT, onCustomCount);
    window.addEventListener("storage", onStorage);

    // Only load cart-store immediately if the user is signed in or already has items saved.
    if (userId || initial > 0) {
      void import("@/client/cart-store").then((m) => {
        let total = 0;
        for (const item of m.guestCartCollection.values()) total += item.quantity;
        setState({ count: total, isReady: true });
      });
    }

    return () => {
      listeners.delete(onLocal);
      window.removeEventListener(CART_COUNT_EVENT, onCustomCount);
      window.removeEventListener("storage", onStorage);
    };
  }, [userId]);

  return state;
}

/** Lazily loads `client/cart-store` (TanStack DB + Zod) on the shopper's first add-to-bag click. */
export async function addCartItemLazy(
  variantId: number,
  quantity: number,
  maxStock?: number,
  track?: Omit<AnalyticsItem, "quantity">,
): Promise<AddCartItemResult> {
  const { addCartItem } = await import("@/client/cart-store");
  return addCartItem(variantId, quantity, maxStock, track);
}
