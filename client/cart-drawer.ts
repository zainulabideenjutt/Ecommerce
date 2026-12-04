"use client";

import * as React from "react";

// Spec v2: "Add to cart" opens the slide-out bag drawer instead of a toast. One tiny store so the
// product page, product cards and the header bag button can open the same drawer.

interface CartDrawerState {
  open: boolean;
  /** Variant just added, so the drawer can highlight its line once. */
  highlightVariantId: number | null;
}

let state: CartDrawerState = { open: false, highlightVariantId: null };
const listeners = new Set<() => void>();

function emit(next: CartDrawerState) {
  state = next;
  for (const listener of listeners) listener();
}

export function openCartDrawer(options: { highlightVariantId?: number } = {}): void {
  emit({ open: true, highlightVariantId: options.highlightVariantId ?? null });
}

export function closeCartDrawer(): void {
  emit({ ...state, open: false });
}

export function setCartDrawerOpen(open: boolean): void {
  if (open) openCartDrawer();
  else closeCartDrawer();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const serverState: CartDrawerState = { open: false, highlightVariantId: null };

export function useCartDrawer(): CartDrawerState {
  return React.useSyncExternalStore(
    subscribe,
    () => state,
    () => serverState,
  );
}
